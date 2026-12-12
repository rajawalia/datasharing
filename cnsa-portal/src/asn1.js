// Minimal DER reader: just enough to read a certificate's signatureAlgorithm.
const OIDS = {
  '1.2.840.113549.1.1.4': ['md5WithRSA', 'md5'], '1.2.840.113549.1.1.5': ['sha1WithRSA', 'sha1'],
  '1.2.840.113549.1.1.11': ['sha256WithRSA', 'sha256'], '1.2.840.113549.1.1.12': ['sha384WithRSA', 'sha384'],
  '1.2.840.113549.1.1.13': ['sha512WithRSA', 'sha512'], '1.2.840.113549.1.1.10': ['RSASSA-PSS', null],
  '1.2.840.10045.4.1': ['ecdsaWithSHA1', 'sha1'], '1.2.840.10045.4.3.2': ['ecdsaWithSHA256', 'sha256'],
  '1.2.840.10045.4.3.3': ['ecdsaWithSHA384', 'sha384'], '1.2.840.10045.4.3.4': ['ecdsaWithSHA512', 'sha512'],
  '2.16.840.1.101.3.4.3.17': ['ML-DSA-44', 'none'], '2.16.840.1.101.3.4.3.18': ['ML-DSA-65', 'none'], '2.16.840.1.101.3.4.3.19': ['ML-DSA-87', 'none'],
  '1.3.101.112': ['Ed25519', 'none'], '1.3.101.113': ['Ed448', 'none'],
};
const HASHES = { '1.3.14.3.2.26': 'sha1', '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512' };

function tlv(b, o) {
  const tag = b[o]; let len = b[o + 1]; let h = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[o + 2 + i]; h = 2 + n; }
  return { tag, start: o + h, end: o + h + len, next: o + h + len };
}
function oid(b, t) {
  const p = []; const first = b[t.start]; p.push(Math.floor(first / 40), first % 40);
  let v = 0;
  for (let i = t.start + 1; i < t.end; i++) { v = v * 128 + (b[i] & 0x7f); if (!(b[i] & 0x80)) { p.push(v); v = 0; } }
  return p.join('.');
}

export function sigAlgOf(der) {
  try {
    const cert = tlv(der, 0);
    const tbs = tlv(der, cert.start);
    const alg = tlv(der, tbs.next);
    const o = tlv(der, alg.start);
    const id = oid(der, o);
    let [name, hash] = OIDS[id] || [`oid:${id}`, 'unknown'];
    if (id === '1.2.840.113549.1.1.10') { // RSASSA-PSS: hash lives in params [0]
      hash = 'sha1'; // DER default when absent
      const params = tlv(der, o.next);
      if (params.tag === 0x30) {
        const f = tlv(der, params.start);
        if (f.tag === 0xa0) {
          const hs = tlv(der, f.start); const ho = tlv(der, hs.start);
          hash = HASHES[oid(der, ho)] || 'unknown';
        }
      }
      name = `RSASSA-PSS-${hash}`;
    }
    return { sigAlg: name, sigHash: hash };
  } catch { return { sigAlg: 'unparsed', sigHash: 'unknown' }; }
}
