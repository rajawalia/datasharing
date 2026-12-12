import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scanTarget } from './scanner.js';
import { saveScan, listSites, getSite, deleteSite, siteTarget } from './db.js';
import { RULES, PROFILES } from './cnsa.js';
const profileOf = (url) => (url.searchParams.get('profile') in PROFILES ? url.searchParams.get('profile') : 'cnsa1');

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = +process.env.PORT || 3000;
const CODE = process.env.ACCESS_CODE || '';      // optional shared access code
const READONLY = process.env.READONLY === '1';   // viewers can browse, nobody can scan or delete
const SECRET = crypto.randomBytes(32);
const token = () => crypto.createHmac('sha256', SECRET).update(CODE).digest('hex');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok, no) => {
  let b = ''; req.on('data', (d) => { b += d; if (b.length > 1e5) { no(new Error('Body too large')); req.destroy(); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('Bad JSON')); } });
});
const authed = (req) => !CODE || (req.headers.cookie || '').split(/;\s*/).includes(`cnsa=${token()}`);

// Simple per-IP limit on scan calls so a shared instance can't be used as a port scanner.
const hits = new Map();
function limited(req) {
  const ip = req.socket.remoteAddress; const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000); arr.push(now); hits.set(ip, arr);
  return arr.length > 20;
}

async function scanMany(targets) {
  const out = []; const queue = [...targets];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const t = queue.shift();
      try { const s = await scanTarget(t); out.push({ target: s.target, id: saveScan(s), status: s.status, error: s.facts.error || null }); }
      catch (e) { out.push({ target: String(t), error: e.message }); }
    }
  }));
  return out;
}

function summary(profile) {
  const sites = listSites(profile);
  const by = (f) => { const m = {}; for (const s of sites) { const k = f(s); if (k != null) m[k] = (m[k] || 0) + 1; } return m; };
  const ruleFails = {};
  for (const s of sites) for (const r of s.results) if (r.status === 'fail' || r.status === 'warn') {
    (ruleFails[r.id] ||= { id: r.id, title: r.title, category: r.category, fail: 0, warn: 0 })[r.status === 'fail' ? 'fail' : 'warn']++;
  }
  const soon = (s) => s.not_after && (new Date(s.not_after) - Date.now()) / 86400000 <= 30;
  return {
    total: sites.length, byStatus: by((s) => s.status), byProtocol: by((s) => s.protocol), byKey: by((s) => s.leaf_key),
    rules: Object.values(ruleFails).sort((a, b) => b.fail + b.warn - (a.fail + a.warn)),
    expiring: sites.filter(soon).length, lastScan: sites.map((s) => s.ts).sort().pop() || null,
  };
}

function filtered(url) {
  const q = url.searchParams; let rows = listSites(profileOf(url));
  if (q.get('status')) rows = rows.filter((s) => s.status === q.get('status'));
  if (q.get('rule')) rows = rows.filter((s) => s.results.some((r) => r.id === q.get('rule') && (r.status === 'fail' || r.status === 'warn')));
  if (q.get('protocol')) rows = rows.filter((s) => s.protocol === q.get('protocol'));
  if (q.get('key')) rows = rows.filter((s) => s.leaf_key === q.get('key'));
  if (q.get('expiring')) rows = rows.filter((s) => s.not_after && (new Date(s.not_after) - Date.now()) / 86400000 <= 30);
  if (q.get('q')) rows = rows.filter((s) => `${s.host} ${s.ip}`.toLowerCase().includes(q.get('q').toLowerCase()));
  return rows;
}

const csv = (rows) => ['Target,IP,Status,Failures,Warnings,Protocol,Cipher,Leaf key,Leaf signature,Expires,Failed rules,Demo']
  .concat(rows.map((s) => [s.target, s.ip, s.status, s.fail, s.warn, s.protocol, s.cipher, s.leaf_key, s.leaf_sig, s.not_after,
    s.results.filter((r) => r.status === 'fail').map((r) => r.id).join(' '), s.demo ? 'yes' : '']
    .map((v) => { v = String(v ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(','))).join('\n');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true });
    if (url.pathname === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      if (CODE && b.code === CODE) { res.setHeader('set-cookie', `cnsa=${token()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`); return send(res, 200, { ok: true }); }
      return send(res, 401, { error: 'Wrong access code' });
    }
    if (url.pathname.startsWith('/api/')) {
      if (!authed(req)) return send(res, 401, { error: 'Access code required', login: true });
      const m = url.pathname.match(/^\/api\/sites\/(\d+)(\/rescan)?$/);
      if (req.method === 'GET') {
        if (url.pathname === '/api/config') return send(res, 200, { readonly: READONLY, protected: !!CODE, rules: RULES, profiles: PROFILES });
        if (url.pathname === '/api/summary') return send(res, 200, summary(profileOf(url)));
        if (url.pathname === '/api/sites') return send(res, 200, filtered(url).map(({ results, ...s }) => ({ ...s, issues: results.filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => ({ id: r.id, status: r.status })) })));
        if (url.pathname === '/api/export.csv') return send(res, 200, csv(filtered(url)), 'text/csv');
        if (m && !m[2]) { const s = getSite(+m[1], profileOf(url)); return s ? send(res, 200, s) : send(res, 404, { error: 'Not found' }); }
      } else if (['POST', 'DELETE'].includes(req.method)) {
        if (READONLY) return send(res, 403, { error: 'This instance is read-only' });
        if (url.pathname === '/api/scan' && req.method === 'POST') {
          if (limited(req)) return send(res, 429, { error: 'Too many scans, wait a minute' });
          const { targets } = await readBody(req);
          const list = (Array.isArray(targets) ? targets : []).map(String).filter(Boolean);
          if (!list.length || list.length > 25) return send(res, 400, { error: 'Send 1 to 25 targets' });
          return send(res, 200, { results: await scanMany(list) });
        }
        if (m && m[2] && req.method === 'POST') {
          if (limited(req)) return send(res, 429, { error: 'Too many scans, wait a minute' });
          const t = siteTarget(+m[1]); if (!t) return send(res, 404, { error: 'Not found' });
          return send(res, 200, { results: await scanMany([t]) });
        }
        if (m && !m[2] && req.method === 'DELETE') return deleteSite(+m[1]) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
      }
      return send(res, 404, { error: 'Not found' });
    }
    const file = path.join(PUB, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) { send(res, 400, { error: e.message }); }
});
server.listen(PORT, () => console.log(`CNSA portal on http://localhost:${PORT}${CODE ? ' (access code on)' : ''}${READONLY ? ' (read-only)' : ''}`));
