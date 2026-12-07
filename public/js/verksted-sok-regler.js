// Søkeskjermen for Verksted (/verksted/sok): rene hjelpere uten DOM, så de kan testes i Node (test/verksted-sok.test.js).
// Skjermen er laget for en Raspberry Pi med tastatur, mus og skjerm ved hylla: skriv, pil opp/ned, Enter lyser opp skuffen.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Hvor lenge skjermen står urørt før søket tømmes (ms). */
export const IDLE_MS = 5 * 60_000;
/** Ventetid etter siste tastetrykk før søket sendes (ms). Pi 3 er treg, så ikke for kort. */
export const DEBOUNCE_MS = 140;
/** Antall treff som hentes. */
export const LIMIT = 40;

/** Tall med norsk mellomrom som tusenskille: 1 234. Desimaler med komma. */
export function nbNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  const [i, d] = (Number.isInteger(n) ? String(Math.abs(n)) : Math.abs(n).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${d ? `,${d}` : ''}`;
}

/** «12 stk», «3,5 m». Lavt lager får varsel. */
export const qtyText = (p) => (p?.qty == null ? '' : `${nbNum(p.qty)} ${p.unit || 'stk'}`);

/** Kort plassering i lista: «Rad 4 · Skuff 2» uten skapnavnet (skapet står over), eller «Uten plass». */
export function placeText(p) {
  const l = p?.location;
  if (!l || !l.row || !l.col) return 'Uten plass';
  return String(l.text ?? '').replace(/^.*? · (Rad )/, '$1') || `Rad ${l.row} · Skuff ${l.col}`;
}

/** Spesifikasjonene som én linje: «10 kΩ · 0,25 W · 1 %». Maks 4 verdier. */
export function specsText(p) {
  const s = p?.specs && typeof p.specs === 'object' ? p.specs : {};
  return Object.values(s).filter((v) => v != null && String(v).trim() !== '').slice(0, 4).map((v) => String(v).trim()).join(' · ');
}

const fold = (s) => String(s ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a');

/** Navnet med søkeordene merket (<mark>). Søket er uten store/små bokstaver og æøå-ufølsomt, som på serveren. */
export function markHtml(text, q) {
  const t = String(text ?? ''), words = fold(q).split(/\s+/).filter((w) => w.length >= 1).slice(0, 6);
  if (!words.length) return esc(t);
  const ft = fold(t);
  if (ft.length !== t.length) return esc(t); // sikkerhet: posisjonene må stemme
  const hit = new Array(t.length).fill(false);
  for (const w of words) { let i = ft.indexOf(w); while (i >= 0) { for (let k = i; k < i + w.length; k++) hit[k] = true; i = ft.indexOf(w, i + w.length); } }
  let out = '', on = false;
  for (let i = 0; i < t.length; i++) {
    if (hit[i] !== on) { out += hit[i] ? '<mark>' : '</mark>'; on = hit[i]; }
    out += esc(t[i]);
  }
  return on ? `${out}</mark>` : out;
}

/** Ny valgt rad etter piltast (går ikke rundt). n = antall treff. */
export function moveSel(i, n, dir) {
  if (!n) return -1;
  if (i < 0) return dir > 0 ? 0 : n - 1;
  return Math.max(0, Math.min(n - 1, i + dir));
}

/** Tastene på søkeskjermen → handling. Bokstaver går alltid til søkefeltet. */
export function keyAction(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case 'ArrowDown': return 'next';
    case 'ArrowUp': return 'prev';
    case 'PageDown': return 'next5';
    case 'PageUp': return 'prev5';
    case 'Enter': return 'light';
    case 'Escape': return 'clear';
    default: return null;
  }
}

/** Én rad i trefflista. */
export function rowHtml(p, i, sel, q) {
  const low = p.low ? ' low' : '';
  return `<li role="option" id="vs-r${i}" class="vs-row${i === sel ? ' on' : ''}" aria-selected="${i === sel}" data-i="${i}">
    ${p.thumbUrl ? `<img class="vs-th" src="${esc(p.thumbUrl)}" alt="" loading="lazy" decoding="async">` : '<span class="vs-th none" aria-hidden="true"></span>'}
    <span class="vs-main"><b class="vs-name">${markHtml(p.name, q)}</b><small class="vs-spec">${esc([p.category, specsText(p)].filter(Boolean).join(' · '))}</small></span>
    <span class="vs-where"><b>${esc(placeText(p))}</b><small class="vs-qty${low}">${esc(qtyText(p))}${p.low ? ' · lavt' : ''}</small></span>
  </li>`;
}

/** Tekst under søkefeltet. */
export function statusText({ q, total, loading, offline }) {
  if (offline) return 'Ingen kontakt med serveren. Prøver igjen …';
  if (!String(q ?? '').trim()) return 'Skriv navnet, verdien eller en etikett. Pil opp/ned velger, Enter lyser opp skuffen, Esc tømmer.';
  if (loading) return 'Søker …';
  if (!total) return `Ingen treff på «${String(q).trim()}»`;
  return `${nbNum(total)} treff`;
}

/** Svar fra POST /locate → melding. */
export function lightText(r, p) {
  if (r?.ok && r.lit?.length) return `Skuffen lyser: ${placeText(p)}`;
  return r?.error || 'Kunne ikke lyse opp skuffen';
}
