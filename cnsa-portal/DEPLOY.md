# Deploying the CNSA portal with a shared, live database (DRAFT)

## Recommendation

Run the Docker image on a small always-on host with a **persistent disk**, SQLite on that disk, and `ACCESS_CODE` set. One instance, one file, everyone sees the same data live. Good for a few dozen to a few hundred users and thousands of sites. I have not load tested it.

I haven't checked current host pricing or free tiers. Check before you pick.

## Options

| Option | Shared DB | Effort | Fits when |
|---|---|---|---|
| **A. Fly.io, Render or Railway with a volume** | SQLite on the volume | Low. `Dockerfile` and `fly.toml` are in this folder | Demo to colleagues, customers, SEs |
| **B. DigiCert internal VM or Kubernetes** | SQLite on a PVC, or Postgres | Medium. Needs engineering and security review | Anything that scans internal hosts or holds real customer inventory |
| **C. Managed Postgres (Neon, Supabase, RDS) plus any app host** | Postgres | Medium. `src/db.js` is about 60 lines, so swap it for `pg` | More than one app instance, or you want backups and point-in-time restore for free |
| **D. Claude artifact with its built-in database** | Artifact database | Low, but dashboard and inventory only | Sharing results without live scanning. A browser page can't open raw TLS connections, so it can't scan |

## Things that decide the choice

1. **Where scans run from.** The scanner connects out from the server. A cloud host can't reach private or internal sites. For those, run it inside the network (option B), or add a small scan agent that posts results to the API. That agent is the natural next feature.
2. **Scanning is an outbound probe.** On a public host, anyone with access can make it connect to arbitrary hosts. Built in: private ranges blocked, 20 scans per minute per IP, 25 targets per request, `ACCESS_CODE`. Before sharing widely, add proper SSO and an allow list of domains. Talk to security first.
3. **Backups.** SQLite on one volume is one point of failure. Snapshot the volume, or copy `cnsa.db` nightly.
4. **Scale-out.** SQLite means one writer, so run one instance. Move to option C to run more.

## Steps for option A (Fly.io shown)

```
cd cnsa-portal
fly launch --no-deploy --copy-config      # accepts fly.toml
fly volumes create cnsa_data --size 1
fly secrets set ACCESS_CODE='pick-something-long'
fly deploy
```

Then share the URL and the code. Set `READONLY=1` on a second deployment, or the same one, if you want viewers who can't scan.
Render and Railway: point at this folder, mount a disk at `/data`, set `PORT=8080`, `DB_PATH=/data/cnsa.db`, `ACCESS_CODE`.

## Not done yet

- Real accounts, SSO and roles. The access code is a single shared secret.
- Scheduled rescans and trend history charts. Scan history is stored, only listed per site.
- Scan agent for internal networks.
- CNSA 2.0 (post-quantum) rules, which fit your PQC work. The rule list in `src/cnsa.js` is built to extend.
