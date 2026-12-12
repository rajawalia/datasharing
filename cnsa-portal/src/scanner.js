// TLS scanner: connect, read facts, probe a few extra things, hand off to the rule engine.
import tls from 'node:tls';
import net from 'node:net';
import dns from 'node:dns/promises';
import { X509Certificate } from 'node:crypto';
import { sigAlgOf } from './asn1.js';
import { evaluate, summarize, ALLOWED_SUITES } from './cnsa.js';

const TIMEOUT = 6000;
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE === '1';

export function parseTarget(raw) {
  let s = String(raw || '').trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  if (!s) throw new Error('Empty target');
  let host = s, port = 443;
  const v6 = s.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (v6) { host = v6[1]; if (v6[2]) port = +v6[2]; }
  else if (net.isIPv6(s)) host = s;
  else if (s.includes(':')) { const i = s.lastIndexOf(':'); host = s.slice(0, i); port = +s.slice(i + 1); }
  if (!/^[A-Za-z0-9._-]+$/.test(host) && !net.isIP(host)) throw new Error('Not a valid host or IP');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Bad port');
  return { host: host.toLowerCase(), port, key: `${host.toLowerCase()}:${port}` };
}

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fe80') || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('::ffff:');
}

async function resolve(host) {
  if (net.isIP(host)) return host;
  const { address } = await dns.lookup(host);
  return address;
}

function connect(ip, port, host, opts = {}) {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({
      host: ip, port, rejectUnauthorized: false, timeout: TIMEOUT,
      ...(net.isIP(host) ? {} : { servername: host }), ...opts,
    });
    sock.once('secureConnect', () => resolve(sock));
    sock.once('error', reject);
    sock.once('timeout', () => { sock.destroy(); reject(new Error('Connection timed out')); });
  });
}

const probe = (ip, port, host, opts) => connect(ip, port, host, opts).then((s) => { const c = s.getCipher(); s.destroy(); return c; }, () => null);

function certFacts(raw, issuerRaw) {
  const x = new X509Certificate(raw);
  const k = x.publicKey; const d = k.asymmetricKeyDetails || {};
  const cn = (x.subject.match(/CN=([^\n]+)/) || [])[1] || x.subject.replace(/\n/g, ', ');
  return {
    cn, subject: x.subject.replace(/\n/g, ', '), issuer: x.issuer.replace(/\n/g, ', '),
    selfSigned: x.subject === x.issuer,
    keyType: k.asymmetricKeyType, keyBits: d.modulusLength || null, curve: d.namedCurve || null,
    ...sigAlgOf(raw), notBefore: new Date(x.validFrom).toISOString(), notAfter: new Date(x.validTo).toISOString(),
    fingerprint: x.fingerprint256, san: x.subjectAltName || '', _x: x,
  };
}

export async function scanTarget(raw) {
  const t = parseTarget(raw);
  const base = { target: t.key, host: t.host, port: t.port, ip: null, ts: new Date().toISOString() };
  let facts;
  try {
    const ip = await resolve(t.host);
    base.ip = ip;
    if (!ALLOW_PRIVATE && isPrivate(ip)) throw new Error('Private and loopback addresses are blocked on this server');
    const sock = await connect(ip, t.port, t.host);
    const cipher = sock.getCipher();
    const protocol = sock.getProtocol();
    const kx = sock.getEphemeralKeyInfo?.() || null;
    const authorized = sock.authorized; const authError = sock.authorizationError ? String(sock.authorizationError) : null;
    const peer = sock.getPeerCertificate(true);
    sock.destroy();
    if (!peer?.raw) throw new Error('No certificate presented');

    const chain = []; let cur = peer; const seen = new Set();
    while (cur?.raw && !seen.has(cur.fingerprint256)) {
      seen.add(cur.fingerprint256); chain.push(certFacts(cur.raw)); cur = cur.issuerCertificate;
    }
    const hostMatch = net.isIP(t.host) ? !!chain[0]._x.checkIP(t.host) : !!chain[0]._x.checkHost(t.host);
    chain.forEach((c) => delete c._x);

    // Extra probes, in parallel. Each only reports "accepted" when the handshake completes.
    const PQ = ['MLKEM1024', 'SecP384r1MLKEM1024', 'X25519MLKEM768'];
    const [v10, v11, weak, ...pqRes] = await Promise.all([
      probe(ip, t.port, t.host, { minVersion: 'TLSv1', maxVersion: 'TLSv1', ciphers: 'ALL:@SECLEVEL=0' }),
      probe(ip, t.port, t.host, { minVersion: 'TLSv1.1', maxVersion: 'TLSv1.1', ciphers: 'ALL:@SECLEVEL=0' }),
      probe(ip, t.port, t.host, {
        minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2',
        ciphers: 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-SHA256:AES128-GCM-SHA256:AES256-SHA:ECDHE-RSA-CHACHA20-POLY1305',
      }),
      // Offer exactly one post-quantum group. A completed handshake means the server supports it.
      ...PQ.map((g) => probe(ip, t.port, t.host, { minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', ecdhCurve: g })),
    ]);
    facts = {
      pq: { probed: true, groups: Object.fromEntries(PQ.map((g, i) => [g, !!pqRes[i]])) },
      protocol, cipher: cipher.standardName || cipher.name, kx, authorized, authError, hostMatch, chain,
      legacy: { probed: true, tls10: !!v10, tls11: !!v11 },
      nonCnsaProbed: true,
      nonCnsaAccepted: weak && !ALLOWED_SUITES.has(weak.standardName) ? [weak.standardName || weak.name] : [],
    };
  } catch (e) {
    facts = { error: e.code === 'ENOTFOUND' ? 'DNS lookup failed' : e.code === 'ECONNREFUSED' ? 'Connection refused' : e.message };
  }
  const results = evaluate(facts);
  return { ...base, facts, results, ...summarize(results, facts.error, 'cnsa1') };
}
