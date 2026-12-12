const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const L1 = { compliant: 'Compliant', warnings: 'Warnings', noncompliant: 'Non-compliant', error: 'Unreachable', unscanned: 'Rescan needed' };
const L2 = { compliant: 'Ready', warnings: 'In transition', noncompliant: 'Not ready', error: 'Unreachable', unscanned: 'Rescan needed' };
let P = 'cnsa1'; // active profile, from the #p=2 hash param
const LABEL = new Proxy({}, { get: (_, k) => (P === 'cnsa2' ? L2 : L1)[k] });
const ICON = { compliant: '✓', warnings: '!', noncompliant: '✕', error: '?', unscanned: '?' };
const COLOR = { compliant: '#59c3c3', warnings: '#0174c3', noncompliant: '#f1583b', error: '#909ca5', unscanned: '#c1cbd3' };
const ORDER = ['noncompliant', 'warnings', 'compliant', 'error', 'unscanned'];
const NAME = () => (P === 'cnsa2' ? 'CNSA 2.0' : 'CNSA 1.0');
let config = { rules: [], readonly: false };

async function api(path, opts) {
  const r = await fetch(path, opts && opts.body ? { method: 'POST', headers: { 'content-type': 'application/json' }, ...opts } : opts);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.login) { renderLogin(); throw new Error('login'); }
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const badge = (s) => `<span class="badge ${s}"><span aria-hidden="true">${ICON[s]}</span>${LABEL[s] || s}</span>`;
const route = () => { const [p, q = ''] = location.hash.slice(1).split('?'); const qs = new URLSearchParams(q); P = qs.get('p') === '2' ? 'cnsa2' : 'cnsa1'; return { path: p || '/', q: qs }; };
const go = (path, params = {}) => { const q = new URLSearchParams(Object.entries({ ...params, ...(P === 'cnsa2' ? { p: '2' } : {}) }).filter(([, v]) => v)); location.hash = path + (q.toString() ? '?' + q : ''); };
const H = (params = {}) => '#/inventory' + (P === 'cnsa2' || Object.keys(params).length ? '?' + new URLSearchParams({ ...params, ...(P === 'cnsa2' ? { p: '2' } : {}) }) : '');
const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
const daysLeft = (d) => d ? Math.floor((new Date(d) - Date.now()) / 864e5) : null;
const ago = (d) => { const m = Math.round((Date.now() - new Date(d)) / 6e4); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 6000); }

function renderLogin() {
  $('#scanbar').hidden = true;
  $('#app').innerHTML = `<form class="card login" id="lf"><h2>Enter the access code</h2><p class="muted">This portal is shared by invitation.</p>
    <input type="password" id="code" aria-label="Access code" autofocus><button>Continue</button><p id="lerr" class="small" style="color:#b83a22"></p></form>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { body: JSON.stringify({ code: $('#code').value }) }); location.reload(); }
    catch (er) { $('#lerr').textContent = er.message; }
  };
}

// ---------- Dashboard ----------
function donut(by, total) {
  const R = 70, C = 2 * Math.PI * R; let off = 0;
  const segs = ORDER.filter((k) => by[k]).map((k) => {
    const len = (by[k] / total) * C; const s = `<a href="${H({ status: k })}" aria-label="${LABEL[k]}: ${by[k]} sites, show in inventory">
      <circle class="slice" cx="90" cy="90" r="${R}" fill="none" stroke="${COLOR[k]}" stroke-width="28" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"><title>${LABEL[k]}: ${by[k]}</title></circle></a>`;
    off += len; return s;
  }).join('');
  return `<svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Sites by compliance status">${segs}
    <text x="90" y="88" text-anchor="middle" font-family="Roboto Condensed, Arial" font-weight="600" font-size="34">${total}</text>
    <text x="90" y="108" text-anchor="middle" font-size="12" fill="#48565e">sites</text></svg>`;
}
function bars(rows, total, makeHref, colors) {
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((a, b) => a + b, 0)));
  return `<div class="bars">${rows.map((r) => `<a class="brow" href="${makeHref(r)}"><span class="t">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
    <span class="track">${r.parts.map((p, i) => p ? `<i style="width:${(p / max) * 100}%;background:${colors[i]}"></i>` : '').join('')}</span>
    <span class="v">${r.parts.reduce((a, b) => a + b, 0)}</span></a>`).join('')}</div>`;
}

async function renderDash() {
  const s = await api('/api/summary?profile=' + P);
  if (!s.total) { $('#app').innerHTML = `<div class="card empty"><h2>No sites yet</h2><p>Scan a domain or IP above to start building your inventory.</p></div>`; return; }
  const by = s.byStatus; const pct = Math.round(((by.compliant || 0) / s.total) * 100);
  const tile = (cls, n, label, href) => `<a class="kpi ${cls}" href="${href}" style="text-decoration:none"><span class="n">${n}</span><span class="l">${label}</span><span class="go">View in inventory →</span></a>`;
  const failing = s.rules.filter((r) => r.category !== 'Hygiene');
  const hyg = s.rules.filter((r) => r.category === 'Hygiene');
  const kv = (obj, param) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, parts: [v], param, k }));
  $('#app').innerHTML = `
    <div class="eyebrow">${NAME()} compliance</div><h1>${pct}% of scanned sites ${P === 'cnsa2' ? 'are CNSA 2.0 ready' : 'meet CNSA 1.0'}</h1>
    <p class="muted">${s.total} sites, last scan ${s.lastScan ? ago(s.lastScan) : 'never'}. Select any tile, slice or bar to open the matching sites in the inventory.</p>
    <div class="grid kpis">
      ${tile('', s.total, 'Sites scanned', H())}
      ${tile('compliant', by.compliant || 0, P === 'cnsa2' ? 'CNSA 2.0 ready' : 'Compliant', H({ status: 'compliant' }))}
      ${tile('warnings', by.warnings || 0, P === 'cnsa2' ? 'In transition' : 'Compliant with warnings', H({ status: 'warnings' }))}
      ${tile('noncompliant', by.noncompliant || 0, P === 'cnsa2' ? 'Not ready' : 'Non-compliant', H({ status: 'noncompliant' }))}
      ${tile('error', by.error || 0, 'Unreachable', H({ status: 'error' }))}
      ${tile('warnings', s.expiring, 'Expiring in 30 days', H({ expiring: 1 }))}
    </div>
    <div class="grid cols">
      <section class="card"><h2>Compliance by status</h2>
        <div class="donutwrap">${donut(by, s.total)}<ul class="legend">${ORDER.filter((k) => by[k]).map((k) => `<li><a href="${H({ status: k })}"><span class="sw" style="background:${COLOR[k]}"></span><b>${by[k]}</b> ${LABEL[k]}</a></li>`).join('')}</ul></div></section>
      <section class="card"><h2>Most common ${NAME()} failures</h2><p class="muted small">Sites failing each rule. Red is a failure, blue is a warning.</p>
        ${failing.length ? bars(failing.slice(0, 8).map((r) => ({ label: r.title, sub: r.id, parts: [r.fail, r.warn], id: r.id })), s.total, (r) => H({ rule: r.id }), ['#f1583b', '#0174c3']) : '<p class="muted">No failures.</p>'}</section>
      <section class="card"><h2>Leaf key types</h2><p class="muted small">${P === 'cnsa2' ? 'CNSA 2.0 needs ML-DSA-87. Every classical key type here is a future migration.' : 'Only ECDSA P-384 and RSA 3072 or 4096 pass.'}</p>
        ${bars(kv(s.byKey), s.total, (r) => H({ key: r.k }), ['#0174c3'])}</section>
      <section class="card"><h2>Negotiated protocol</h2><p class="muted small">${P === 'cnsa2' ? 'Post-quantum key exchange exists only in TLS 1.3.' : 'TLS 1.2 and 1.3 are allowed.'}</p>
        ${bars(kv(s.byProtocol), s.total, (r) => H({ protocol: r.k }), ['#0174c3'])}
        ${hyg.length ? `<h3 style="margin-top:18px">Certificate hygiene</h3><p class="muted small">Not part of CNSA, but worth fixing.</p>${bars(hyg.map((r) => ({ label: r.title, sub: r.id, parts: [r.fail, r.warn] })), s.total, (r) => H({ rule: r.sub }), ['#f1583b', '#0174c3'])}` : ''}</section>
    </div>
    <p class="note"><b>DRAFT criteria.</b> ${P === 'cnsa2'
      ? 'CNSA 2.0 rules follow the NSA CNSA 2.0 FAQ (ML-KEM-1024, ML-DSA-87, AES-256, SHA-384). "Not ready" means no TLS 1.3, no ML-KEM, or no AES-256. "In transition" means quantum-resistant key exchange but classical certificates, or ML-KEM-768 only. NSA lists web servers and cloud services as support-and-prefer by 2025 and exclusive by 2033, per a secondary summary. Confirm dates against the NSA FAQ.'
      : 'CNSA 1.0 rules follow RFC 9151 (CNSA Suite profile for TLS 1.2 and 1.3) and RFC 8603 (certificate profile). Confirm against the current NSA CNSA advisory before using results for formal attestation.'} A scan checks what a client sees on the wire. It can't see keys held offline or other services on the same host.</p>`;
}

// ---------- Inventory ----------
const FILTERS = ['status', 'rule', 'protocol', 'key', 'expiring', 'q'];
async function renderInv() {
  const { q } = route();
  const params = Object.fromEntries(FILTERS.filter((k) => q.get(k)).map((k) => [k, q.get(k)]));
  const [rows, sum] = await Promise.all([api('/api/sites?' + new URLSearchParams({ ...params, profile: P })), api('/api/summary?profile=' + P)]);
  const open = q.get('open');
  const chipLabel = { status: (v) => LABEL[v], rule: (v) => config.rules.find((r) => r.id === v)?.title || v, protocol: (v) => v, key: (v) => `Key: ${v}`, expiring: () => 'Expiring in 30 days' };
  const set = (k, v) => { const p = { ...params, [k]: v }; if (!v) delete p[k]; go('/inventory', p); };
  $('#app').innerHTML = `
    <div class="eyebrow">Inventory</div><h1>${rows.length} site${rows.length === 1 ? '' : 's'}${Object.keys(params).length ? ' match' : ''}</h1>
    <div class="filters">
      <input id="fq" type="search" placeholder="Search host or IP" value="${esc(params.q || '')}" aria-label="Search host or IP">
      <select id="fs" aria-label="Status"><option value="">All statuses</option>${ORDER.map((k) => `<option value="${k}" ${params.status === k ? 'selected' : ''}>${LABEL[k]}</option>`).join('')}</select>
      <select id="fr" aria-label="Rule"><option value="">Any rule issue</option>${config.rules.filter((r) => r.profile === P).map((r) => `<option value="${r.id}" ${params.rule === r.id ? 'selected' : ''}>${esc(r.id)}: ${esc(r.title)}</option>`).join('')}</select>
      <a class="btn ghost" style="text-decoration:none" href="/api/export.csv?${new URLSearchParams({ ...params, profile: P })}">Export CSV</a>
    </div>
    <div class="chips">${Object.entries(params).filter(([k]) => k !== 'q').map(([k, v]) => `<span class="chip">${esc(chipLabel[k]?.(v) ?? v)}<button data-clear="${k}" aria-label="Remove filter">×</button></span>`).join('')}</div>
    ${rows.length ? `<table><thead><tr><th>Site</th><th>Status</th><th>Issues</th><th>Protocol</th><th>Leaf key</th><th>Signature</th><th>Expires</th><th>Scanned</th></tr></thead><tbody>
      ${rows.map((s) => { const d = daysLeft(s.not_after); return `<tr class="row ${String(s.id) === open ? 'open' : ''}" data-id="${s.id}" tabindex="0" aria-expanded="${String(s.id) === open}">
        <td><b>${esc(s.host)}</b>${s.port !== 443 ? ':' + s.port : ''}${s.demo ? '<span class="demo">demo</span>' : ''}<div class="muted small">${esc(s.ip || '')}</div></td>
        <td>${badge(s.status)}</td>
        <td>${s.status === 'error' ? `<span class="muted small">${esc(s.error)}</span>` : s.issues.length ? s.issues.map((i) => `<span class="rid ${i.status}" title="${i.status === 'fail' ? 'Fails' : 'Warning'}">${esc(i.id)}</span>`).join('') : '<span class="muted">None</span>'}</td>
        <td>${esc(s.protocol || '—')}</td><td>${esc(s.leaf_key || '—')}</td><td>${esc(s.leaf_sig || '—')}</td>
        <td>${fmtDate(s.not_after)}${d !== null && d <= 30 ? `<div class="small" style="color:#b83a22">${d < 0 ? 'Expired' : d + ' days left'}</div>` : ''}</td>
        <td class="muted small">${ago(s.ts)}</td></tr>${String(s.id) === open ? '<tr class="detail"><td colspan="8">Loading…</td></tr>' : ''}`; }).join('')}
    </tbody></table>` : `<div class="card empty">No sites match these filters.</div>`}`;
  $('#fq').onchange = (e) => set('q', e.target.value.trim());
  $('#fs').onchange = (e) => set('status', e.target.value);
  $('#fr').onchange = (e) => set('rule', e.target.value);
  document.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => set(b.dataset.clear, '')));
  document.querySelectorAll('tr.row').forEach((tr) => {
    const t = () => { const p = { ...params }; if (String(tr.dataset.id) !== open) p.open = tr.dataset.id; go('/inventory', p); };
    tr.onclick = t; tr.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t(); } };
  });
  if (open) loadDetail(open);
}

async function loadDetail(id) {
  const cell = document.querySelector('tr.detail td'); if (!cell) return;
  const s = await api(`/api/sites/${id}?profile=${P}`); const sc = s.scan; const f = sc.facts;
  const rules = sc.results.filter((x) => x.profile === P);
  const rank = { fail: 0, warn: 1, pass: 2, na: 3 };
  cell.innerHTML = `
    <div class="grid cols" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr))">
    <div><h3>Rule results</h3>${f.error ? `<p>${esc(f.error)}</p>` : `<table><thead><tr><th>Result</th><th>Rule</th><th>Finding</th></tr></thead><tbody>
      ${[...rules].sort((a, b) => rank[a.status] - rank[b.status]).map((r) => `<tr><td class="st ${r.status}">${{ fail: '✕ Fail', warn: '! Warn', pass: '✓ Pass', na: 'n/a' }[r.status]}</td>
        <td><span class="rid">${esc(r.id)}</span><div class="small">${esc(r.title)}</div><div class="small muted">${esc(r.ref)}</div></td><td class="small">${esc(r.detail)}</td></tr>`).join('')}</tbody></table>`}</div>
    <div><h3>Certificate chain</h3>${f.chain ? `<table><thead><tr><th>Certificate</th><th>Key</th><th>Signature</th><th>Valid to</th></tr></thead><tbody>
      ${f.chain.map((c, i) => `<tr><td><b>${esc(c.cn)}</b><div class="small muted">${i === 0 ? 'Leaf' : c.selfSigned ? 'Root (out of scope)' : 'Intermediate'}</div><div class="small muted">Issuer: ${esc(c.issuer)}</div></td>
        <td>${esc(c.keyType === 'rsa' ? 'RSA ' + c.keyBits : c.keyType === 'ec' ? 'ECDSA ' + c.curve : c.keyType)}</td><td>${esc(c.sigAlg)}</td><td>${fmtDate(c.notAfter)}</td></tr>`).join('')}</tbody></table>
      <p class="small muted">Negotiated: ${esc(f.protocol)}, ${esc(f.cipher)}${f.kx ? ', ' + esc(f.kx.type + ' ' + (f.kx.name || f.kx.size)) : ''}<br>SHA-256 fingerprint: ${esc(f.chain[0].fingerprint)}</p>` : ''}
      <h3>Scan history (${NAME()})</h3><p class="small muted">${s.history.map((h) => `${fmtDate(h.ts)}: ${LABEL[h.status]} (${h.fail} fail, ${h.warn} warn)`).join('<br>')}</p>
      ${config.readonly ? '' : `<div class="acts"><button id="rescan">Rescan now</button><button class="danger" id="del">Remove from inventory</button></div>`}</div></div>`;
  if (!config.readonly) {
    $('#rescan').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Scanning…'; try { await api(`/api/sites/${id}/rescan`, { method: 'POST', body: '{}' }); toast('Rescan complete.'); } catch (er) { toast(er.message); } render(); };
    $('#del').onclick = async () => { if (confirm(`Remove ${s.target} and its scan history?`)) { await api('/api/sites/' + id, { method: 'DELETE' }); const { q } = route(); q.delete('open'); go('/inventory', Object.fromEntries(q)); } };
  }
}

// ---------- Shell ----------
async function render() {
  const { path } = route();
  document.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', (b.dataset.p === '2') === (P === 'cnsa2')));
  $('#nav-dash').href = P === 'cnsa2' ? '#/?p=2' : '#/'; $('#nav-inv').href = H();
  $('#nav-dash').className = path === '/' ? 'on' : ''; $('#nav-inv').className = path.startsWith('/inventory') ? 'on' : '';
  try { await (path.startsWith('/inventory') ? renderInv() : renderDash()); }
  catch (e) { if (e.message !== 'login') $('#app').innerHTML = `<div class="card empty">Something went wrong: ${esc(e.message)}</div>`; }
}
$('#scanform').onsubmit = async (e) => {
  e.preventDefault();
  const targets = $('#targets').value.split(/[\s,;]+/).filter(Boolean);
  if (!targets.length) return;
  const btn = $('#scanbtn'); btn.disabled = true; btn.textContent = `Scanning ${targets.length}…`;
  try {
    const { results } = await api('/api/scan', { body: JSON.stringify({ targets }) });
    const c = (st) => results.filter((r) => r.status === st).length; const bad = results.filter((r) => r.error);
    toast(`Scanned ${results.length}: ${c('compliant')} compliant, ${c('warnings')} warnings, ${c('noncompliant')} non-compliant${bad.length ? `, ${bad.length} failed (${bad[0].target}: ${bad[0].error})` : ''}.`);
    $('#targets').value = '';
    if (results.length === 1 && results[0].id) go('/inventory', { open: results[0].id }); else render();
  } catch (er) { toast(er.message); }
  btn.disabled = false; btn.textContent = 'Scan and check';
};
document.querySelectorAll('#seg button').forEach((b) => (b.onclick = () => {
  const { path, q } = route(); const params = Object.fromEntries(q); delete params.rule; delete params.p; delete params.open;
  P = b.dataset.p === '2' ? 'cnsa2' : 'cnsa1'; go(path, params);
}));
window.addEventListener('hashchange', render);
try { config = await api('/api/config'); $('#scanbar').hidden = config.readonly; render(); } catch (e) { if (e.message !== 'login') $('#app').textContent = e.message; }
