// CNSA 1.0 rule engine. Pure functions: facts in, rule results out.
// Source: RFC 9151 (CNSA Suite Profile for TLS and DTLS 1.2 and 1.3), RFC 8603 (certificate profile).
// DRAFT: confirm against the current NSA CNSA advisory before using results for formal attestation.

export const ALLOWED_SUITES = new Set([
  'TLS_AES_256_GCM_SHA384',                       // RFC 9151 s7
  'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384',      // RFC 9151 s6
  'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384',
  'TLS_RSA_WITH_AES_256_GCM_SHA384',
  'TLS_DHE_RSA_WITH_AES_256_GCM_SHA384',
]);

export const RULES = [
  { id: 'TLS-VERSION', category: 'Protocol', title: 'TLS 1.2 or 1.3 negotiated', severity: 'high', ref: 'RFC 9151 s5' },
  { id: 'TLS-LEGACY', category: 'Protocol', title: 'No TLS 1.0 or 1.1 accepted', severity: 'high', ref: 'RFC 9151 s5' },
  { id: 'TLS-SUITE', category: 'Protocol', title: 'Negotiated suite is AES-256-GCM with SHA-384', severity: 'high', ref: 'RFC 9151 s6, s7' },
  { id: 'TLS-SUITE-OFFER', category: 'Protocol', title: 'Server rejects non-CNSA suites', severity: 'medium', ref: 'RFC 9151 s6' },
  { id: 'KX-GROUP', category: 'Key exchange', title: 'Key exchange is ECDHE P-384 or DHE 3072/4096', severity: 'high', ref: 'RFC 9151 s5.1, s5.3' },
  { id: 'CERT-KEY', category: 'Certificate', title: 'Leaf key is ECDSA P-384 or RSA 3072/4096', severity: 'high', ref: 'RFC 9151 s5.1, s5.2' },
  { id: 'CERT-SIG', category: 'Certificate', title: 'Leaf is signed with SHA-384', severity: 'high', ref: 'RFC 9151 s3, s6.3; RFC 8603' },
  { id: 'CHAIN-KEY', category: 'Chain', title: 'Chain keys are ECDSA P-384 or RSA 3072/4096', severity: 'medium', ref: 'RFC 9151 s6.3; RFC 8603' },
  { id: 'CHAIN-SIG', category: 'Chain', title: 'Chain certificates are signed with SHA-384', severity: 'medium', ref: 'RFC 9151 s6.3; RFC 8603' },
  { id: 'HYG-EXPIRY', category: 'Hygiene', title: 'Certificate is valid and not expiring within 30 days', severity: 'medium', ref: 'Not part of CNSA' },
  { id: 'HYG-TRUST', category: 'Hygiene', title: 'Chain is trusted and matches the name', severity: 'low', ref: 'Not part of CNSA' },
];
export const RULE_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

const keyOk = (c) =>
  (c.keyType === 'rsa' && (c.keyBits === 3072 || c.keyBits === 4096)) ||
  (c.keyType === 'ec' && c.curve === 'secp384r1');
const keyText = (c) =>
  c.keyType === 'rsa' ? `RSA ${c.keyBits}` : c.keyType === 'ec' ? `ECDSA ${c.curve}` : c.keyType || 'unknown';

function res(id, status, detail, actual) {
  const r = RULE_BY_ID[id];
  return { id, category: r.category, title: r.title, severity: r.severity, ref: r.ref, status, detail, actual: actual ?? null };
}

// status: pass | fail | warn | na
export function evaluate(f) {
  const out = [];
  if (f.error) return out;
  const leaf = f.chain[0];
  const rest = f.chain.slice(1).filter((c) => !c.selfSigned); // trust anchors are out of scope
  const days = (d) => Math.floor((new Date(d) - Date.now()) / 86400000);

  // Protocol
  out.push(['TLSv1.2', 'TLSv1.3'].includes(f.protocol)
    ? res('TLS-VERSION', 'pass', `Negotiated ${f.protocol}.`, f.protocol)
    : res('TLS-VERSION', 'fail', `Negotiated ${f.protocol}. CNSA allows only TLS 1.2 or 1.3.`, f.protocol));
  const legacy = [f.legacy?.tls10 && 'TLS 1.0', f.legacy?.tls11 && 'TLS 1.1'].filter(Boolean);
  out.push(legacy.length
    ? res('TLS-LEGACY', 'fail', `Server accepts ${legacy.join(' and ')}.`, legacy.join(', '))
    : res('TLS-LEGACY', f.legacy?.probed ? 'pass' : 'na', f.legacy?.probed ? 'No legacy versions accepted.' : 'Legacy probe did not run.'));
  out.push(ALLOWED_SUITES.has(f.cipher)
    ? res('TLS-SUITE', 'pass', `Negotiated ${f.cipher}.`, f.cipher)
    : res('TLS-SUITE', 'fail', `Negotiated ${f.cipher}. Expected AES-256-GCM with SHA-384.`, f.cipher));
  out.push(f.nonCnsaAccepted?.length
    ? res('TLS-SUITE-OFFER', 'warn', `Server also accepts non-CNSA suites: ${f.nonCnsaAccepted.join(', ')}.`, f.nonCnsaAccepted.join(', '))
    : res('TLS-SUITE-OFFER', f.nonCnsaProbed ? 'pass' : 'na', f.nonCnsaProbed ? 'Probed non-CNSA suites were rejected.' : 'Suite probe did not run.'));

  // Key exchange
  const kx = f.kx;
  if (!kx) out.push(res('KX-GROUP', 'na', 'Static RSA key transport, no ephemeral exchange reported.'));
  else if (kx.type === 'ECDH') out.push(kx.name === 'secp384r1'
    ? res('KX-GROUP', 'pass', 'ECDHE on secp384r1.', 'ECDHE secp384r1')
    : res('KX-GROUP', 'fail', `ECDHE on ${kx.name}. CNSA requires secp384r1 (P-384).`, `ECDHE ${kx.name}`));
  else if (kx.type === 'DH') out.push(kx.size === 3072 || kx.size === 4096
    ? res('KX-GROUP', 'pass', `DHE ${kx.size}-bit.`, `DHE ${kx.size}`)
    : res('KX-GROUP', 'fail', `DHE ${kx.size}-bit. CNSA allows ffdhe3072 or ffdhe4096.`, `DHE ${kx.size}`));
  else out.push(res('KX-GROUP', 'fail', `Key exchange ${kx.type} ${kx.name || ''} is not allowed.`, `${kx.type} ${kx.name || ''}`.trim()));

  // Leaf
  out.push(keyOk(leaf)
    ? res('CERT-KEY', 'pass', `Leaf key is ${keyText(leaf)}.`, keyText(leaf))
    : res('CERT-KEY', 'fail', `Leaf key is ${keyText(leaf)}. Needs ECDSA P-384 or RSA 3072/4096.`, keyText(leaf)));
  out.push(leaf.sigHash === 'sha384'
    ? res('CERT-SIG', 'pass', `Leaf signed with ${leaf.sigAlg}.`, leaf.sigAlg)
    : res('CERT-SIG', 'fail', `Leaf signed with ${leaf.sigAlg}. Needs SHA-384.`, leaf.sigAlg));

  // Chain (non-root intermediates)
  if (!rest.length) {
    out.push(res('CHAIN-KEY', 'na', 'No intermediates presented.'));
    out.push(res('CHAIN-SIG', 'na', 'No intermediates presented.'));
  } else {
    const badK = rest.filter((c) => !keyOk(c));
    const badS = rest.filter((c) => c.sigHash !== 'sha384');
    out.push(badK.length
      ? res('CHAIN-KEY', 'fail', badK.map((c) => `${c.cn}: ${keyText(c)}`).join('; '), badK.map(keyText).join(', '))
      : res('CHAIN-KEY', 'pass', `${rest.length} intermediate(s) use allowed keys.`));
    out.push(badS.length
      ? res('CHAIN-SIG', 'fail', badS.map((c) => `${c.cn}: ${c.sigAlg}`).join('; '), badS.map((c) => c.sigAlg).join(', '))
      : res('CHAIN-SIG', 'pass', `${rest.length} intermediate(s) signed with SHA-384.`));
  }

  // Hygiene
  const left = days(leaf.notAfter);
  out.push(left < 0 ? res('HYG-EXPIRY', 'fail', `Expired ${-left} days ago.`, `${left}d`)
    : left <= 30 ? res('HYG-EXPIRY', 'warn', `Expires in ${left} days.`, `${left}d`)
    : res('HYG-EXPIRY', 'pass', `Valid for ${left} more days.`, `${left}d`));
  const trustBits = [];
  if (!f.authorized) trustBits.push(`not trusted (${f.authError || 'unknown'})`);
  if (f.hostMatch === false) trustBits.push('name does not match');
  out.push(trustBits.length ? res('HYG-TRUST', 'warn', `Certificate ${trustBits.join(', ')}.`) : res('HYG-TRUST', 'pass', 'Trusted and name matches.'));
  return out;
}

// Overall status. Hygiene rules cannot make a site non-compliant, only "warnings".
export function summarize(results, error) {
  if (error) return { status: 'error', fail: 0, warn: 0, pass: 0 };
  const cnsa = results.filter((r) => r.category !== 'Hygiene');
  const fail = cnsa.filter((r) => r.status === 'fail').length;
  const warn = results.filter((r) => r.status === 'warn' || (r.category === 'Hygiene' && r.status === 'fail')).length;
  const pass = results.filter((r) => r.status === 'pass').length;
  return { status: fail ? 'noncompliant' : warn ? 'warnings' : 'compliant', fail, warn, pass };
}
