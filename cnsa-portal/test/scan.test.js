// Spins up local TLS servers with different cert/cipher setups and checks the verdicts.
import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
process.env.ALLOW_PRIVATE = '1';
const { scanTarget, parseTarget } = await import('../src/scanner.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsa-'));
function mk(name, keyArgs, hash, days = 365) {
  const k = path.join(dir, `${name}.key`), c = path.join(dir, `${name}.crt`);
  execFileSync('openssl', ['req', '-x509', '-newkey', ...keyArgs, '-nodes', `-${hash}`, '-days', String(days), '-keyout', k, '-out', c, '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
  return { key: fs.readFileSync(k), cert: fs.readFileSync(c) };
}
const servers = [];
function serve(opts) {
  return new Promise((ok) => { const s = tls.createServer(opts, (c) => c.end()); s.listen(0, '127.0.0.1', () => { servers.push(s); ok(s.address().port); }); });
}
test.after(() => servers.forEach((s) => s.close()));

const ids = (r, st) => r.results.filter((x) => x.profile === 'cnsa1' && x.status === st).map((x) => x.id);

test('parseTarget', () => {
  assert.equal(parseTarget('https://Example.com/path').key, 'example.com:443');
  assert.equal(parseTarget('10.0.0.1:8443').port, 8443);
  assert.equal(parseTarget('[::1]:444').host, '::1');
  assert.throws(() => parseTarget('bad host!'));
});

test('EC P-384 + SHA-384 + AES-256-GCM only: compliant on all CNSA rules', async () => {
  const c = mk('p384', ['ec', '-pkeyopt', 'ec_paramgen_curve:secp384r1'], 'sha384');
  const port = await serve({ ...c, minVersion: 'TLSv1.2', ciphers: 'ECDHE-ECDSA-AES256-GCM-SHA384', ecdhCurve: 'secp384r1' });
  const r = await scanTarget(`127.0.0.1:${port}`);
  assert.deepEqual(r.results.filter((x) => x.profile === 'cnsa1' && x.category !== 'Hygiene' && x.status === 'fail'), []);
  assert.equal(r.facts.chain[0].sigHash, 'sha384');
  assert.ok(['compliant', 'warnings'].includes(r.status), r.status);
});

test('RSA 2048 + SHA-256 + AES-128: fails key, sig, suite', async () => {
  const c = mk('rsa2k', ['rsa:2048'], 'sha256');
  const port = await serve({ ...c, maxVersion: 'TLSv1.2', ciphers: 'ECDHE-RSA-AES128-GCM-SHA256' });
  const r = await scanTarget(`127.0.0.1:${port}`);
  assert.equal(r.status, 'noncompliant');
  for (const id of ['CERT-KEY', 'CERT-SIG', 'TLS-SUITE']) assert.ok(ids(r, 'fail').includes(id), id);
});

test('RSA 3072 + SHA-384 on TLS 1.2 with P-256 kx: only KX fails', async () => {
  const c = mk('rsa3k', ['rsa:3072'], 'sha384');
  const port = await serve({ ...c, maxVersion: 'TLSv1.2', ciphers: 'ECDHE-RSA-AES256-GCM-SHA384', ecdhCurve: 'prime256v1' });
  const r = await scanTarget(`127.0.0.1:${port}`);
  assert.deepEqual(ids(r, 'fail').filter((i) => !i.startsWith('HYG')), ['KX-GROUP']);
  assert.equal(r.facts.protocol, 'TLSv1.2');
});

test('EC P-256 leaf fails key and sig', async () => {
  const c = mk('p256', ['ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'], 'sha256');
  const port = await serve({ ...c });
  const r = await scanTarget(`127.0.0.1:${port}`);
  assert.ok(ids(r, 'fail').includes('CERT-KEY'));
  assert.ok(ids(r, 'fail').includes('CERT-SIG'));
});

test('unreachable target reports error, no throw', async () => {
  const r = await scanTarget('127.0.0.1:1');
  assert.equal(r.status, 'error');
  assert.match(r.facts.error, /refused/i);
});

test('private addresses blocked when ALLOW_PRIVATE is off', async () => {
  process.env.ALLOW_PRIVATE = '0';
  const mod = await import('../src/scanner.js?strict');
  const r = await mod.scanTarget('127.0.0.1:443');
  process.env.ALLOW_PRIVATE = '1';
  assert.match(r.facts.error, /blocked/i);
});

test('CNSA 2.0: server accepting hybrid ML-KEM-1024 and TLS 1.3 gets KEM pass, classical cert fails SIG', async () => {
  const c = mk('pq1', ['ec', '-pkeyopt', 'ec_paramgen_curve:secp384r1'], 'sha384');
  const port = await serve({ ...c, minVersion: 'TLSv1.3', ecdhCurve: 'SecP384r1MLKEM1024:X25519MLKEM768:secp384r1' });
  const r = await scanTarget(`127.0.0.1:${port}`);
  const c2 = Object.fromEntries(r.results.filter((x) => x.profile === 'cnsa2').map((x) => [x.id, x.status]));
  assert.deepEqual(c2, { 'C2-TLS13': 'pass', 'C2-KEM': 'pass', 'C2-SYM': 'pass', 'C2-SIG': 'fail', 'C2-CHAIN': 'na' });
  const { summarize } = await import('../src/cnsa.js');
  assert.equal(summarize(r.results, null, 'cnsa2').status, 'warnings'); // in transition: PQ key exchange, classical cert
});

test('CNSA 2.0: ML-KEM-768 hybrid only is a warning, classical only is a failure', async () => {
  const c = mk('pq2', ['ec', '-pkeyopt', 'ec_paramgen_curve:secp384r1'], 'sha384');
  const p768 = await serve({ ...c, minVersion: 'TLSv1.3', ecdhCurve: 'X25519MLKEM768:X25519' });
  const pClassic = await serve({ ...c, minVersion: 'TLSv1.3', ecdhCurve: 'X25519:secp384r1' });
  const get = async (port) => (await scanTarget(`127.0.0.1:${port}`));
  const a = await get(p768), b = await get(pClassic);
  assert.equal(a.results.find((x) => x.id === 'C2-KEM').status, 'warn');
  assert.equal(b.results.find((x) => x.id === 'C2-KEM').status, 'fail');
  const { summarize } = await import('../src/cnsa.js');
  assert.equal(summarize(b.results, null, 'cnsa2').status, 'noncompliant');
});

test('CNSA 2.0: ML-DSA-87 signature OID recognised and passes (synthetic facts)', async () => {
  const { evaluate, summarize } = await import('../src/cnsa.js');
  const leaf = { cn: 'x', keyType: 'ml-dsa-87', sigAlg: 'ML-DSA-87', sigHash: 'none', notAfter: new Date(Date.now() + 1e10).toISOString(), selfSigned: false };
  const f = { protocol: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384', kx: null, authorized: true, hostMatch: true, chain: [leaf],
    legacy: { probed: true }, pq: { probed: true, groups: { MLKEM1024: true } } };
  assert.equal(summarize(evaluate(f), null, 'cnsa2').status, 'compliant');
});
