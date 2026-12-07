// Søkeskjermen for Verksted (/verksted/sok): én side i fullskjerm for en Raspberry Pi med tastatur, mus og skjerm ved hylla.
// Tynn klient mot /api/skjold (samme database og søk som web og appene). Ingenting lagres lokalt.
// - Søkefeltet har alltid fokus. Treffene kommer mens man skriver (GET /parts?q=).
// - Pil opp/ned (og Page Up/Down) velger, Enter lyser opp skuffen (POST /locate), Esc tømmer søket og slår av lyset.
// - Til høyre: plassering i stor skrift, antall, bilde og tegningen av skapet med skuffen uthevet (skjold-tegning.js).
// - Etter 5 minutter uten bruk tømmes søket. Utløpt økt → innloggingen med retur hit.
import { drawCabinet76 } from './skjold-tegning.js';
import { esc, rowHtml, statusText, keyAction, moveSel, qtyText, placeText, specsText, lightText, nbNum, IDLE_MS, DEBOUNCE_MS, LIMIT } from './verksted-sok-regler.js';

const $ = (s) => document.querySelector(s);
const S = { q: '', items: [], total: 0, sel: -1, loading: false, offline: false, cabs: new Map(), maps: new Map(), seq: 0, msg: '', msgT: 0, idleT: 0 };
const input = $('#vs-q'), list = $('#vs-list'), status = $('#vs-status'), detail = $('#vs-detail'), toast = $('#vs-toast');

async function api(path, opts = {}) {
  const init = { credentials: 'same-origin', headers: { Accept: 'application/json' }, ...opts };
  if (opts.json !== undefined) { init.body = JSON.stringify(opts.json); init.headers['Content-Type'] = 'application/json'; delete init.json; }
  const r = await fetch('/api/skjold' + path, init);
  if (r.status === 401) { location.href = `/login?next=${encodeURIComponent('/verksted/sok')}`; throw new Error('Ikke innlogget'); }
  const d = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) throw Object.assign(new Error(d?.error || `Feil ${r.status}`), { status: r.status, body: d });
  return d;
}

function say(text, ms = 4000) {
  toast.textContent = text; toast.hidden = !text;
  clearTimeout(S.msgT);
  if (text) S.msgT = setTimeout(() => { toast.hidden = true; }, ms);
}

/* ---------------- Søk ---------------- */

let debT = 0;
function onInput() {
  S.q = input.value;
  clearTimeout(debT);
  if (!S.q.trim()) { S.items = []; S.total = 0; S.sel = -1; S.loading = false; paint(); return; }
  S.loading = true; paintStatus();
  debT = setTimeout(search, DEBOUNCE_MS);
}
async function search() {
  const q = S.q.trim(), my = ++S.seq;
  if (!q) return;
  try {
    const d = await api(`/parts?q=${encodeURIComponent(q)}&limit=${LIMIT}`);
    if (my !== S.seq) return; // et nyere søk er på vei
    S.items = d.items ?? []; S.total = d.total ?? S.items.length; S.sel = S.items.length ? 0 : -1; S.offline = false;
  } catch (e) {
    if (my !== S.seq) return;
    S.offline = e instanceof TypeError; if (!S.offline) say(e.message);
  }
  S.loading = false;
  paint();
}

/* ---------------- Tegning ---------------- */

async function loadCabs() {
  try { for (const c of await api('/cabinets')) S.cabs.set(String(c.id), c); } catch { /* tegningen faller bort, resten virker */ }
}
async function mapOf(cabId) {
  const k = String(cabId);
  if (!S.maps.has(k)) S.maps.set(k, api(`/cabinets/${encodeURIComponent(k)}/map`).catch(() => null));
  return S.maps.get(k);
}

/* ---------------- Visning ---------------- */

function paintStatus() { status.textContent = statusText(S); }
function paint() {
  paintStatus();
  list.innerHTML = S.items.map((p, i) => rowHtml(p, i, S.sel, S.q)).join('');
  input.setAttribute('aria-activedescendant', S.sel >= 0 ? `vs-r${S.sel}` : '');
  list.querySelector('.vs-row.on')?.scrollIntoView({ block: 'nearest' });
  paintDetail();
}
let detSeq = 0;
async function paintDetail() {
  const p = S.items[S.sel], my = ++detSeq;
  document.body.classList.toggle('has-q', !!S.q.trim());
  if (!p) { detail.innerHTML = S.q.trim() ? '' : '<p class="vs-hint">Verksted · søk i delene</p>'; return; }
  const l = p.location ?? {}, cab = l.cabinetId != null ? S.cabs.get(String(l.cabinetId)) : null;
  const head = `<span class="vs-kick">${esc(l.cabinet || 'Uten skap')}</span>
    <h2 class="vs-place">${esc(placeText(p))}</h2>
    ${l.label && !/^R\d+·S\d+$/.test(l.label) ? `<p class="vs-label">Etikett: ${esc(l.label)}</p>` : ''}
    <p class="vs-pname">${esc(p.name)}</p>
    <p class="vs-facts"><b class="${p.low ? 'low' : ''}">${esc(qtyText(p))}</b>${p.low && p.minQty != null ? ` <span>(min. ${esc(nbNum(p.minQty))})</span>` : ''}${specsText(p) ? ` · ${esc(specsText(p))}` : ''}</p>
    ${p.description ? `<p class="vs-desc">${esc(p.description)}</p>` : ''}
    ${l.row ? '<p class="vs-keys"><kbd>Enter</kbd> lyser opp skuffen</p>' : ''}`;
  const photo = p.photos?.[0]?.url ? `<img class="vs-photo" src="${esc(p.photos[0].thumbUrl || p.photos[0].url)}" alt="">` : '';
  detail.innerHTML = `<div class="vs-dtop"><div>${head}</div>${photo}</div><div class="vs-draw" aria-hidden="true"></div>`;
  if (!cab || !l.row) return;
  const map = await mapOf(cab.id);
  if (my !== detSeq || !map) return;
  detail.querySelector('.vs-draw').innerHTML = `<div class="sk76 vs-sk">${drawCabinet76(cab, map, { sel: { row: l.row, col: l.col, compartment: l.compartment }, pulse: true })}</div>`;
}

/* ---------------- Handlinger ---------------- */

async function light() {
  const p = S.items[S.sel];
  if (!p) return;
  if (!p.location?.row) { say('Delen har ingen plass i et skap'); return; }
  try { say(lightText(await api('/locate', { method: 'POST', json: { partId: p.id } }), p)); } catch (e) { say(lightText(e.body ?? { error: e.message }, p), 6000); }
}
function clear() {
  input.value = ''; onInput();
  api('/locate/off', { method: 'POST' }).catch(() => {});
}

document.addEventListener('keydown', (e) => {
  bump();
  const a = keyAction(e);
  if (!a) { if (document.activeElement !== input && e.key.length === 1 && !e.ctrlKey && !e.metaKey) input.focus(); return; }
  e.preventDefault();
  const n = S.items.length;
  if (a === 'next' || a === 'prev' || a === 'next5' || a === 'prev5') {
    S.sel = moveSel(S.sel, n, a.startsWith('next') ? (a.endsWith('5') ? 5 : 1) : (a.endsWith('5') ? -5 : -1));
    paint();
  } else if (a === 'light') { clearTimeout(debT); if (S.loading) search().then(light); else light(); } else if (a === 'clear') clear();
});
input.addEventListener('input', onInput);
// Kiosk: fokus tilbake til søkefeltet når man klikker et annet sted.
input.addEventListener('blur', () => setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) input.focus(); }, 0));
list.addEventListener('click', (e) => {
  const li = e.target.closest('[data-i]'); if (!li) return;
  bump();
  const i = +li.dataset.i;
  if (i === S.sel) light(); else { S.sel = i; paint(); }
  input.focus();
});
list.addEventListener('dblclick', (e) => { if (e.target.closest('[data-i]')) light(); });

/* ---------------- Tomgang og nett ---------------- */

function bump() {
  clearTimeout(S.idleT);
  S.idleT = setTimeout(() => { if (input.value) clear(); S.cabs.clear(); S.maps.clear(); loadCabs(); }, IDLE_MS);
}
addEventListener('online', () => { S.offline = false; if (S.q.trim()) search(); else paint(); });
addEventListener('offline', () => { S.offline = true; paintStatus(); });

const tick = () => { $('#vs-clock').textContent = new Date().toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' }); };
tick(); setInterval(tick, 15_000);
loadCabs().then(() => { paint(); input.focus(); });
bump();
