# CNSA compliance portal (DRAFT)

Scan any domain or IP for its TLS certificate chain, check it against CNSA 1.0 and CNSA 2.0, and browse the results. A toggle in the header switches the whole portal between the two.

- **Dashboard**: compliance by status, top failing rules, key types, protocols. Every tile, slice and bar drills into the inventory with the filter applied.
- **Inventory**: one row per site with its issues. Click a row for the per-rule results, the chain and scan history. Filter, export CSV, rescan, remove.
- **Zero dependencies**: Node 22.13+ only. SQLite is built in (`node:sqlite`).

```
cd cnsa-portal
npm run seed        # optional: 48 synthetic demo sites (flagged "demo")
npm start           # http://localhost:3000
npm test            # spins up local TLS servers with good and bad certs
```

## What it checks (source: RFC 9151, RFC 8603)

| Rule | Pass when |
|---|---|
| TLS-VERSION | Negotiated TLS 1.2 or 1.3 |
| TLS-LEGACY | TLS 1.0 and 1.1 handshakes are refused |
| TLS-SUITE | Negotiated suite is AES-256-GCM with SHA-384 (the five suites in RFC 9151 s6, s7) |
| TLS-SUITE-OFFER | Server refuses a probe set of AES-128, CBC and ChaCha20 suites (warning only) |
| KX-GROUP | ECDHE on secp384r1, or DHE of 3072 or 4096 bits |
| CERT-KEY | Leaf is ECDSA P-384, or RSA of exactly 3072 or 4096 bits |
| CERT-SIG | Leaf signed with SHA-384 (RSASSA-PSS hash is read from its parameters) |
| CHAIN-KEY, CHAIN-SIG | Same two checks on every intermediate. Self-signed roots are skipped as trust anchors |
| HYG-EXPIRY, HYG-TRUST | Not CNSA. Expiry within 30 days, untrusted chain or name mismatch. Warnings only |

Status: **Non-compliant** if any CNSA rule fails, **Warnings** if only warnings, else **Compliant**.

## CNSA 2.0 checks (source: NSA CNSA 2.0 FAQ)

| Rule | Pass when |
|---|---|
| C2-TLS13 | TLS 1.3 negotiated (post-quantum key exchange only exists there) |
| C2-KEM | Server completes a handshake offering only ML-KEM-1024 or SecP384r1+ML-KEM-1024. Warning if only X25519+ML-KEM-768 works. Fail if classical only |
| C2-SYM | AES-256 with SHA-384 negotiated |
| C2-SIG, C2-CHAIN | Leaf and intermediates are signed with ML-DSA-87 |

Status: **Not ready** if TLS 1.3, ML-KEM or AES-256 fails. **In transition** if those pass but certificates are still classical, or only ML-KEM-768 works. **Ready** when all pass. Expect almost no public site to be fully ready today because ML-DSA certificates aren't issued publicly. I haven't tested ML-DSA certificate parsing against a real certificate, only with synthetic facts. LMS and XMSS (firmware and software signing) don't apply to TLS and aren't checked.

Limits to know about:
- A scan sees what a client sees on the wire. It can't see offline keys or other services on the host.
- Probes sample suites. They don't enumerate every suite the server accepts.
- The TLS 1.3 key exchange group is the one the server chose for this client, not every group it supports.
- RFC 9151 says clients must offer P-384 first, but servers may accept others. I flag any non-P-384 choice as a failure. Confirm that reading with security before using it for attestation.

## Settings (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | Listen port |
| `DB_PATH` | `./data/cnsa.db` | SQLite file. Point it at a persistent disk |
| `ACCESS_CODE` | none | If set, everyone must enter this code first |
| `READONLY` | 0 | `1` lets people browse but not scan or delete |
| `ALLOW_PRIVATE` | 0 | `1` allows scanning private and loopback IPs. Leave off on any shared host |
| `SEED_DEMO` | 0 | Docker only. `1` loads demo data on first start |

See `DEPLOY.md` for hosting.
