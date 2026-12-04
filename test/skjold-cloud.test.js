// Skjold Cloud (server/cloud/) mot en falsk Skjold Cloud: kobling med kode (start og poll), kobling med nøkkel (auto),
// adressene (PUT), Kalender av/på, koble fra, admin-krav og at ingen hemmelighet når frontend.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hl-cloud-'));
process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret-cloud';
process.env.USER_NAME = 'Sebastian';
process.env.NODE_ENV = 'test';
process.env.OCR_FALLBACK = '0';
process.env.PUBLIC_URL = 'https://lab.eksempel.no';
process.env.LOCAL_URL = 'http://192.168.1.20:3000';
process.env.SKJOLD_TAILSCALE_URL = 'http://homelab.tailnet-eksempel.ts.net:3000';
process.env.SKJOLD_CLOUD_URL = 'https://cloud.eksempel.no';
delete process.env.MOCK_DATA;
delete process.env.SKJOLD_CLOUD_KEY;
const { hashPassword } = await import('../server/auth/password.js');
process.env.APP_PASSWORD_HASH = hashPassword('testpassord1');

const { default: app } = await import('../server/index.js');
const cloud = await import('../server/cloud/kobling.js');
const { kv, OWNER } = await import('../server/db.js');
const { createUser } = await import('../server/auth/session.js');

/* ---------------- Den falske Skjold Cloud ---------------- */
const NOKKEL = 'skk_testnokkel1234567890ABCDEF';
const F = { kall: [], servere: new Map(), koder: new Map(), godkjent: new Set(), auto5xx: 0, n: 0, tunnel: false };
const hemmelighet = (id) => `sks_hemmelig_${id}_9f8e7d6c5b4a`;
function falskCloud(url, init = {}) {
  const u = new URL(url), body = init.body ? JSON.parse(init.body) : null, auth = init.headers?.authorization ?? '';
  F.kall.push({ metode: init.method, sti: u.pathname, body, auth });
  const svar = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }));
  assert.equal(u.origin, 'https://cloud.eksempel.no', 'Skjoldlab skal bare snakke med den valgte Skjold Cloud');
  const nyServer = (b) => {
    const id = `srv_${++F.n}abc`;
    F.servere.set(id, { kind: b.kind, name: b.name, urls: b.urls, instans: b.instance_id });
    return { server_id: id, server_secret: hemmelighet(id), oidc: null, account: { sub: 'sub1', email: 'eier@eksempel.no', name: 'Eier' },
      remote: F.tunnel ? { enabled: true, hostname: 'lab-hjemme.skjold-lab.com', url: 'https://lab-hjemme.skjold-lab.com', tunnel_id: 't1', tunnel_token: 'tunnel-token-hemmelig' } : { enabled: false } };
  };
  if (u.pathname === '/api/cloud/pair/start') {
    if (!['skjold-lab', 'skjold-kalender'].includes(body.kind)) return svar({ error: 'invalid_request' }, 400);
    const dc = `dc_${body.kind}`, kode = body.kind === 'skjold-lab' ? 'LABK-ODE1' : 'KALK-ODE2';
    F.koder.set(dc, body);
    return svar({ device_code: dc, user_code: kode, verification_uri: 'https://cloud.eksempel.no/koble', verification_uri_complete: `https://cloud.eksempel.no/koble?kode=${kode}`, expires_in: 600, interval: 3 });
  }
  if (u.pathname === '/api/cloud/pair/poll') {
    const b = F.koder.get(body.device_code);
    if (!b) return svar({ error: 'expired_token' }, 400);
    if (!F.godkjent.has(body.device_code)) return svar({ error: 'authorization_pending' }, 428);
    F.koder.delete(body.device_code);
    return svar(nyServer(b));
  }
  if (u.pathname === '/api/cloud/pair/auto') {
    if (auth !== `Bearer ${NOKKEL}`) return svar({ error: 'invalid_client' }, 401);
    if (F.auto5xx > 0) { F.auto5xx--; return svar({ error: 'unavailable' }, 503); }
    return svar(nyServer(body));
  }
  const m = /^\/api\/cloud\/servers\/(srv_[a-z0-9]+)(\/remote)?$/.exec(u.pathname);
  if (m) {
    const srv = F.servere.get(m[1]);
    if (!srv || auth !== `Basic ${Buffer.from(`${m[1]}:${hemmelighet(m[1])}`).toString('base64')}`) return svar({ error: 'invalid_client' }, 401);
    if (m[2]) return svar({ enabled: false });
    if (init.method === 'PUT') { Object.assign(srv, { name: body.name, urls: body.urls, version: body.version }); return svar({ ok: true, server_id: m[1] }); }
    if (init.method === 'DELETE') { F.servere.delete(m[1]); return svar({ ok: true }); }
  }
  return svar({ error: 'finnes ikke' }, 404);
}
cloud._setCloudFetch(falskCloud);
test.after(() => cloud._setCloudFetch(null));

/* ---------------- Innlogging ---------------- */
const login = async (username, password) => {
  const r = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
};
const adminCookie = await login('sebastian', 'testpassord1');
createUser({ username: 'kari', password: 'karipassord1', role: 'bruker', name: 'Kari' });
const brukerCookie = await login('kari', 'karipassord1');
const A = async (path, method = 'GET', body, cookie = adminCookie) => {
  const r = await app.request(`/api/admin/cloud${path}`, { method, headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, text, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
/** Ingen hemmelighet i noe svar til nettleseren. */
const utenHemmeligheter = (text) => {
  assert.ok(!/sks_/.test(text), 'server_secret sendes aldri til frontend');
  assert.ok(!text.includes(NOKKEL), 'koblingsnøkkelen sendes aldri til frontend');
  assert.ok(!text.includes('tunnel-token'), 'tunnel-tokenet sendes aldri til frontend');
  assert.ok(!/dc_skjold/.test(text), 'device_code blir på serveren');
};

beforeEach(async () => {
  cloud._nullstillCloud();
  kv.del(OWNER, 'skjold_cloud');
  Object.assign(F, { kall: [], koder: new Map(), godkjent: new Set(), auto5xx: 0, tunnel: false });
  F.servere.clear();
});

test('bare admin med økt: uinnlogget 401, vanlig bruker 403', async () => {
  assert.equal((await A('', 'GET', undefined, '')).status, 401);
  for (const [sti, metode, body] of [['', 'GET'], ['/pair', 'POST'], ['/key', 'PUT', { key: NOKKEL }], ['', 'DELETE'], ['/report', 'POST'], ['/settings', 'PUT', { kalender: false }]]) {
    assert.equal((await A(sti, metode, body, brukerCookie)).status, 403, `${metode} ${sti}`);
  }
  assert.equal(F.kall.length, 0, 'ingenting sendes til Skjold Cloud for en bruker som ikke er admin');
});

test('status før kobling: ikke koblet, Kalender på, adressene som skal sendes', async () => {
  const r = await A('');
  assert.equal(r.status, 200);
  assert.equal(r.body.koblet, false);
  assert.equal(r.body.kalender, true);
  assert.equal(r.body.cloudUrl, 'https://cloud.eksempel.no');
  const [lab, kal] = r.body.servere;
  assert.deepEqual([lab.kind, kal.kind], ['skjold-lab', 'skjold-kalender']);
  assert.deepEqual(lab.adresser, { remote: 'https://lab.eksempel.no', local: ['http://192.168.1.20:3000', 'http://homelab.tailnet-eksempel.ts.net:3000'] });
  assert.deepEqual(kal.adresser, { remote: 'https://lab.eksempel.no/kalender/', local: ['http://192.168.1.20:3000/kalender/', 'http://homelab.tailnet-eksempel.ts.net:3000/kalender/'] });
});

test('kode: én kode per tjeneste, poll venter (428), godkjent gir kobling, adressene meldes, ingen hemmeligheter ut', async () => {
  const s = await A('/pair', 'POST');
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.koder.map((k) => [k.hvem, k.kode]), [['lab', 'LABK-ODE1'], ['kalender', 'KALK-ODE2']]);
  assert.equal(s.body.koder[0].lenke, 'https://cloud.eksempel.no/koble?kode=LABK-ODE1');
  utenHemmeligheter(s.text);
  const start = F.kall.filter((k) => k.sti === '/api/cloud/pair/start');
  assert.equal(start.length, 2);
  assert.equal(start[0].body.kind, 'skjold-lab');
  assert.equal(start[0].body.name, 'Skjoldlab');
  assert.match(start[0].body.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(start[0].body.urls.local, ['http://192.168.1.20:3000', 'http://homelab.tailnet-eksempel.ts.net:3000']);
  assert.equal(start[1].body.kind, 'skjold-kalender');
  assert.equal(start[1].body.urls.remote, 'https://lab.eksempel.no/kalender/');
  assert.ok(!('redirect_uris' in start[0].body), 'ingen «Logg inn med Skjold»: ingen redirect_uris');

  const venter = await A('/pair/poll', 'POST');
  assert.equal(venter.body.koblet, false);
  assert.equal(venter.body.koder.length, 2);

  F.godkjent.add('dc_skjold-lab'); F.godkjent.add('dc_skjold-kalender');
  const ferdig = await A('/pair/poll', 'POST');
  utenHemmeligheter(ferdig.text);
  assert.equal(ferdig.body.koblet, true);
  assert.equal(ferdig.body.koder.length, 0);
  assert.ok(ferdig.body.servere.every((x) => x.koblet && x.med === 'kode' && /^srv_/.test(x.serverId)));
  assert.equal(ferdig.body.servere[0].konto.email, 'eier@eksempel.no');
  // Etter koblingen meldes adressene med Basic server_id:server_secret.
  const put = F.kall.filter((k) => k.metode === 'PUT' && /^\/api\/cloud\/servers\/srv_[a-z0-9]+$/.test(k.sti));
  assert.equal(put.length, 2);
  assert.ok(!('kind' in put[0].body), 'typen sendes ikke ved oppdatering');
  assert.ok(put.every((k) => k.auth.startsWith('Basic ')));
  assert.ok(ferdig.body.servere.every((x) => x.sistMeldt?.ok));
  // Hemmeligheten ligger kryptert i databasen, ikke i klartekst.
  const lagret = JSON.stringify(kv.get(OWNER, 'skjold_cloud'));
  assert.ok(!lagret.includes('sks_'), 'server_secret lagres kryptert');
  assert.match(lagret, /enc1:/);
});

test('kode som avvises eller utløper, og avbryt', async () => {
  await A('/pair', 'POST');
  F.koder.delete('dc_skjold-kalender'); // Skjold Cloud kjenner ikke koden lenger → expired_token
  const r = await A('/pair/poll', 'POST');
  assert.equal(r.body.koder.find((k) => k.hvem === 'kalender').tilstand, 'utlopt');
  assert.equal(r.body.koder.find((k) => k.hvem === 'lab').tilstand, 'venter');
  const av = await A('/pair', 'DELETE');
  assert.equal(av.body.koder.length, 0);
});

test('koblingsnøkkel: ugyldig format 400, avvist nøkkel 401 prøves ikke igjen, riktig nøkkel kobler begge med ett klikk', async () => {
  assert.equal((await A('/key', 'PUT', { key: 'feil' })).status, 400);
  const avvist = await A('/key', 'PUT', { key: 'skk_feilnokkel1234567890' });
  assert.equal(avvist.status, 200);
  assert.equal(avvist.body.nokkel.tilstand, 'ugyldig');
  assert.ok(!avvist.text.includes('skk_feilnokkel'), 'nøkkelen sendes ikke tilbake');
  const autoKall = () => F.kall.filter((k) => k.sti === '/api/cloud/pair/auto').length;
  const antall = autoKall();
  await cloud.jobb();
  assert.equal(autoKall(), antall, 'en avvist nøkkel prøves ikke igjen');

  const ok = await A('/key', 'PUT', { key: NOKKEL });
  utenHemmeligheter(ok.text);
  assert.equal(ok.body.koblet, true);
  assert.equal(ok.body.nokkel.lagret, true);
  assert.equal(ok.body.nokkel.tilstand, 'koblet');
  assert.ok(ok.body.servere.every((x) => x.koblet && x.med === 'nøkkel'));
  const auto = F.kall.filter((k) => k.sti === '/api/cloud/pair/auto' && k.auth === `Bearer ${NOKKEL}`);
  assert.deepEqual(auto.map((k) => k.body.kind), ['skjold-lab', 'skjold-kalender']);
  assert.deepEqual(auto[0].body.remote, { enabled: false }, 'Skjoldlab ber ikke om Skjold-adresse (tunnel)');
  assert.match(auto[0].body.instance_id, /^[A-Za-z0-9]{32}$/);
  assert.notEqual(auto[0].body.instance_id, auto[1].body.instance_id);
  assert.ok(!JSON.stringify(kv.get(OWNER, 'skjold_cloud')).includes(NOKKEL), 'nøkkelen lagres kryptert');
});

test('nøkkel: 503 gir nytt forsøk senere fra planleggeren', async () => {
  F.auto5xx = 1;
  const r = await A('/key', 'PUT', { key: NOKKEL });
  assert.equal(r.body.nokkel.tilstand, 'venter');
  assert.ok(r.body.nokkel.nesteForsok);
  await cloud.jobb(); // ikke på tide ennå
  assert.equal((await A('')).body.koblet, false);
  cloud._nullstillCloud(); // tiden er ute
  await cloud.jobb();
  assert.equal((await A('')).body.koblet, true);
});

test('adressene: meldes på nytt når de endrer seg, ellers ikke før det har gått 6 timer', async () => {
  await A('/key', 'PUT', { key: NOKKEL });
  const puts = () => F.kall.filter((k) => k.metode === 'PUT' && /^\/api\/cloud\/servers\/srv_[a-z0-9]+$/.test(k.sti)).length;
  const n0 = puts();
  await cloud.jobb();
  assert.equal(puts(), n0, 'uendrede adresser sendes ikke hvert femte minutt');
  process.env.LOCAL_URL = 'http://192.168.1.30:3000';
  try {
    await cloud.jobb();
    assert.equal(puts(), n0 + 2);
    const lab = [...F.servere.values()].find((x) => x.kind === 'skjold-lab'), kal = [...F.servere.values()].find((x) => x.kind === 'skjold-kalender');
    assert.equal(lab.urls.local[0], 'http://192.168.1.30:3000');
    assert.equal(kal.urls.local[0], 'http://192.168.1.30:3000/kalender/');
  } finally { process.env.LOCAL_URL = 'http://192.168.1.20:3000'; }
  const r = await A('/report', 'POST');
  assert.equal(r.status, 200);
  assert.equal(r.body.resultat.lab.ok, true);
  assert.equal(puts(), n0 + 4, '«Send adressene nå» sender uansett');
});

test('Skjold-adresse (tunnel) fra en kodekobling slås av og tokenet lagres aldri', async () => {
  F.tunnel = true;
  await A('/pair', 'POST');
  F.godkjent.add('dc_skjold-lab'); F.godkjent.add('dc_skjold-kalender');
  const r = await A('/pair/poll', 'POST');
  utenHemmeligheter(r.text);
  assert.equal(F.kall.filter((k) => /\/remote$/.test(k.sti) && k.body?.enabled === false).length, 2);
  assert.equal(r.body.servere[0].skjoldAdresseAv, 'av');
  assert.ok(!JSON.stringify(kv.get(OWNER, 'skjold_cloud')).includes('tunnel-token'));
});

test('Kalender av og på: av fjerner Kalender i Skjold Cloud, på kobler den igjen med nøkkelen', async () => {
  await A('/key', 'PUT', { key: NOKKEL });
  assert.equal(F.servere.size, 2);
  const av = await A('/settings', 'PUT', { kalender: false });
  assert.equal(av.body.kalender, false);
  assert.equal(F.servere.size, 1);
  assert.equal([...F.servere.values()][0].kind, 'skjold-lab');
  assert.equal(av.body.servere[1].koblet, false);
  const pa = await A('/settings', 'PUT', { kalender: true });
  assert.equal(pa.body.servere[1].koblet, true);
  assert.equal(F.servere.size, 2);
});

test('Kalender på uten nøkkel gir en egen kode for Kalender', async () => {
  await A('/settings', 'PUT', { kalender: false });
  await A('/pair', 'POST');
  F.godkjent.add('dc_skjold-lab');
  assert.equal((await A('/pair/poll', 'POST')).body.koblet, true);
  const pa = await A('/settings', 'PUT', { kalender: true });
  assert.deepEqual(pa.body.koder.map((k) => k.hvem), ['kalender']);
});

test('Cloud-adressen kan bare byttes når ingenting er koblet, og må være https', async () => {
  assert.equal((await A('/settings', 'PUT', { cloudUrl: 'http://usikker.eksempel.no' })).status, 400);
  await A('/key', 'PUT', { key: NOKKEL });
  assert.equal((await A('/settings', 'PUT', { cloudUrl: 'https://annen.eksempel.no' })).status, 409);
});

test('koble fra: fjerner begge i Skjold Cloud, glemmer hemmelighetene og bruker ikke SKJOLD_CLOUD_KEY igjen', async () => {
  process.env.SKJOLD_CLOUD_KEY = NOKKEL;
  try {
    await cloud.jobb(); // nøkkelen fra miljøet kobler til av seg selv
    assert.equal((await A('')).body.koblet, true);
    const r = await A('', 'DELETE');
    assert.equal(r.status, 200);
    assert.equal(r.body.koblet, false);
    assert.match(r.body.melding, /SKJOLD_CLOUD_KEY brukes ikke igjen/);
    assert.equal(F.servere.size, 0);
    assert.equal(F.kall.filter((k) => k.metode === 'DELETE').length, 2);
    const lagret = JSON.stringify(kv.get(OWNER, 'skjold_cloud'));
    assert.ok(!/serverId|enc1:/.test(lagret), 'ingen hemmeligheter igjen');
    const n = F.kall.length;
    await cloud.jobb();
    assert.equal(F.kall.length, n, 'kobler ikke til igjen av seg selv');
  } finally { delete process.env.SKJOLD_CLOUD_KEY; }
});
