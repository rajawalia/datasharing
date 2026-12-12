// Demo data: synthetic hosts (example.test), scored by the real rule engine. Flagged demo=1 in the UI.
// Usage: node src/seed.js [--reset]
import { evaluate, summarize } from './cnsa.js';
import { saveScan, db } from './db.js';

if (process.argv.includes('--reset')) db.exec('DELETE FROM sites WHERE demo = 1');
if (db.prepare('SELECT COUNT(*) n FROM sites WHERE demo = 1').get().n && !process.argv.includes('--reset')) {
  console.log('Demo data already present. Use --reset to rebuild.'); process.exit(0);
}

let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const day = 86400000;
const cert = (cn, k, sig, from, days, extra = {}) => ({
  cn, subject: `CN=${cn}`, issuer: extra.selfSigned ? `CN=${cn}` : 'CN=Demo Issuing CA', selfSigned: !!extra.selfSigned,
  keyType: k.t, keyBits: k.bits || null, curve: k.curve || null, sigAlg: sig[0], sigHash: sig[1],
  notBefore: new Date(Date.now() + from * day).toISOString(), notAfter: new Date(Date.now() + (from + days) * day).toISOString(),
  fingerprint: Math.floor(rnd() * 1e15).toString(16).padStart(16, '0').toUpperCase(), san: `DNS:${cn}`,
});
const K = { p384: { t: 'ec', curve: 'secp384r1' }, p256: { t: 'ec', curve: 'prime256v1' }, r3072: { t: 'rsa', bits: 3072 }, r4096: { t: 'rsa', bits: 4096 }, r2048: { t: 'rsa', bits: 2048 }, r8192: { t: 'rsa', bits: 8192 } };
const S = { e384: ['ecdsaWithSHA384', 'sha384'], e256: ['ecdsaWithSHA256', 'sha256'], r384: ['sha384WithRSA', 'sha384'], r256: ['sha256WithRSA', 'sha256'], r1: ['sha1WithRSA', 'sha1'] };
const SUITE = { gcm384: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', ecdsa384: 'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384', t13: 'TLS_AES_256_GCM_SHA384', g128: 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256', cc: 'TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256', t13_128: 'TLS_AES_128_GCM_SHA256' };

// profile: [weight, leaf key, leaf sig, intermediate key, intermediate sig, protocol, suite, kx, extras]
const PROFILES = [
  [10, K.p384, S.e384, K.p384, S.e384, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'secp384r1' }, {}],
  [7, K.r3072, S.r384, K.r3072, S.r384, 'TLSv1.2', SUITE.gcm384, { type: 'ECDH', name: 'secp384r1' }, {}],
  [4, K.r4096, S.r384, K.r4096, S.r384, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'secp384r1' }, {}],
  [6, K.p384, S.e384, K.p384, S.e384, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'x25519' }, {}],
  [5, K.r3072, S.r384, K.r3072, S.r384, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'secp384r1' }, { weak: true }],
  [9, K.r2048, S.r256, K.r2048, S.r256, 'TLSv1.2', SUITE.g128, { type: 'ECDH', name: 'prime256v1' }, {}],
  [7, K.p256, S.e256, K.p256, S.e256, 'TLSv1.3', SUITE.t13_128, { type: 'ECDH', name: 'x25519' }, {}],
  [4, K.r2048, S.r256, K.r2048, S.r256, 'TLSv1.2', SUITE.gcm384, { type: 'ECDH', name: 'prime256v1' }, { legacy: true }],
  [3, K.r2048, S.r1, K.r2048, S.r256, 'TLSv1.2', SUITE.cc, { type: 'ECDH', name: 'prime256v1' }, { legacy: true, expired: true }],
  [3, K.r3072, S.r256, K.r3072, S.r384, 'TLSv1.2', SUITE.gcm384, { type: 'DH', size: 2048 }, {}],
  [2, K.r8192, S.r384, K.r4096, S.r384, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'secp384r1' }, {}],
  [2, K.p384, S.e384, K.p256, S.e256, 'TLSv1.3', SUITE.t13, { type: 'ECDH', name: 'secp384r1' }, { selfSignedTrust: true }],
];
const names = ['api', 'pay', 'sso', 'vpn', 'mail', 'portal', 'hr', 'crm', 'edge', 'git', 'ci', 'vault', 'cdn', 'iot', 'billing', 'docs', 'status', 'auth', 'files', 'sftp'];
const zones = ['us-east', 'eu-west', 'apac', 'lab'];
const total = PROFILES.reduce((a, p) => a + p[0], 0);
let n = 0;
for (let i = 0; i < 48; i++) {
  let r = rnd() * total, p = PROFILES[0];
  for (const x of PROFILES) { if ((r -= x[0]) < 0) { p = x; break; } }
  const host = `${names[i % names.length]}.${zones[Math.floor(i / names.length) % zones.length]}.example.test`;
  const ex = p[8];
  const leafLife = pick([90, 200, 365, 397]);
  const from = ex.expired ? -leafLife - 20 : -Math.floor(rnd() * leafLife * 0.9);
  const leaf = cert(host, p[1], p[2], from, leafLife);
  if (rnd() < 0.12 && !ex.expired) leaf.notAfter = new Date(Date.now() + Math.floor(rnd() * 25 + 2) * day).toISOString(); // expiring soon
  const inter = cert('Demo Issuing CA', p[3], p[4], -900, 2000);
  const root = cert('Demo Root CA', p[3], p[4], -3000, 6000, { selfSigned: true });
  const facts = {
    protocol: p[5], cipher: p[6], kx: p[7], authorized: !ex.selfSignedTrust, authError: ex.selfSignedTrust ? 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' : null,
    hostMatch: true, chain: [leaf, inter, root], legacy: { probed: true, tls10: !!ex.legacy, tls11: !!ex.legacy },
    nonCnsaProbed: true, nonCnsaAccepted: ex.weak ? ['TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256'] : [],
    // Most TLS 1.3 sites accept X25519+ML-KEM-768 today. A few accept ML-KEM-1024 hybrids.
    pq: { probed: true, groups: { MLKEM1024: false,
      SecP384r1MLKEM1024: p[5] === 'TLSv1.3' && rnd() < 0.2,
      X25519MLKEM768: p[5] === 'TLSv1.3' && rnd() < 0.55 } },
  };
  if (rnd() < 0.03) { leaf.sigAlg = 'ML-DSA-87'; leaf.sigHash = 'none'; } // rare early adopter
  const results = evaluate(facts);
  const ts = new Date(Date.now() - Math.floor(rnd() * 3 * day)).toISOString();
  saveScan({ target: `${host}:443`, host, port: 443, ip: `203.0.113.${(i * 5) % 250 + 1}`, ts, facts, results, ...summarize(results) }, 1);
  n++;
}
console.log(`Seeded ${n} demo sites.`);
