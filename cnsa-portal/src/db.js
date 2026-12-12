// SQLite via node:sqlite (built in, no dependencies). Set DB_PATH to a persistent disk when deployed.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { summarize, forProfile } from './cnsa.js';

const file = process.env.DB_PATH || path.join(process.cwd(), 'data', 'cnsa.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS sites (
  id INTEGER PRIMARY KEY, target TEXT UNIQUE NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_scan_id INTEGER);
CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY, site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  ts TEXT NOT NULL, ip TEXT, status TEXT NOT NULL, fail INTEGER, warn INTEGER, pass INTEGER,
  protocol TEXT, cipher TEXT, leaf_key TEXT, leaf_sig TEXT, not_after TEXT, error TEXT,
  facts TEXT NOT NULL, results TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS scans_site ON scans(site_id, ts);
`);

const keyLabel = (c) => !c ? null : c.keyType === 'rsa' ? `RSA ${c.keyBits}` : c.keyType === 'ec' ? `ECDSA ${c.curve}` : c.keyType;

export function saveScan(s, demo = 0) {
  db.exec('BEGIN');
  try {
    let site = db.prepare('SELECT id FROM sites WHERE target = ?').get(s.target);
    if (!site) {
      const r = db.prepare('INSERT INTO sites (target, host, port, demo, created_at) VALUES (?,?,?,?,?)').run(s.target, s.host, s.port, demo, s.ts);
      site = { id: Number(r.lastInsertRowid) };
    }
    const leaf = s.facts.chain?.[0];
    const r = db.prepare(`INSERT INTO scans (site_id, ts, ip, status, fail, warn, pass, protocol, cipher, leaf_key, leaf_sig, not_after, error, facts, results)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(site.id, s.ts, s.ip, s.status, s.fail, s.warn, s.pass, s.facts.protocol || null,
      s.facts.cipher || null, keyLabel(leaf), leaf?.sigAlg || null, leaf?.notAfter || null, s.facts.error || null, JSON.stringify(s.facts), JSON.stringify(s.results));
    db.prepare('UPDATE sites SET last_scan_id = ? WHERE id = ?').run(Number(r.lastInsertRowid), site.id);
    db.exec('COMMIT');
    return site.id;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Latest scan per site, joined. Parsed JSON for results only.
export function listSites(profile = 'cnsa1') {
  return db.prepare(`SELECT s.id, s.target, s.host, s.port, s.demo, c.ts, c.ip, c.status, c.fail, c.warn, c.pass, c.protocol, c.cipher,
      c.leaf_key, c.leaf_sig, c.not_after, c.error, c.results
    FROM sites s JOIN scans c ON c.id = s.last_scan_id ORDER BY s.host`).all().map((r) => {
    const all = JSON.parse(r.results);
    return { ...r, ...summarize(all, r.error, profile), results: forProfile(all, profile) };
  });
}
export function getSite(id, profile = 'cnsa1') {
  const s = db.prepare('SELECT * FROM sites WHERE id = ?').get(id);
  if (!s) return null;
  const cur = db.prepare('SELECT * FROM scans WHERE id = ?').get(s.last_scan_id);
  const history = db.prepare('SELECT id, ts, error, results FROM scans WHERE site_id = ? ORDER BY ts DESC LIMIT 20').all(id)
    .map((h) => ({ id: h.id, ts: h.ts, ...summarize(JSON.parse(h.results), h.error, profile) }));
  return { ...s, scan: { ...cur, facts: JSON.parse(cur.facts), results: JSON.parse(cur.results) }, history };
}
export const deleteSite = (id) => db.prepare('DELETE FROM sites WHERE id = ?').run(id).changes > 0;
export const siteTarget = (id) => db.prepare('SELECT target FROM sites WHERE id = ?').get(id)?.target;
