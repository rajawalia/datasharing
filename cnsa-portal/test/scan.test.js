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

const ids = (r, st) => r.results.filter((x) => x.status === st).map((x) => x.id);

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
  assert.deepEqual(r.results.filter((x) => x.category !== 'Hygiene' && x.status === 'fail'), []);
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
