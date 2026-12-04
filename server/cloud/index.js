// Skjold Cloud: Skjoldlab og Skjold Kalender som tjenester i Skjold Cloud (docs/skjold-cloud.md). server/index.js kaller mountCloud(app).
//   adresser.js  adressene som meldes (offentlig, lokal, Tailscale; Kalender med /kalender/)
//   kobling.js   protokollen: kode, nøkkel, adressene og koble fra. Hemmelighetene lagres kryptert og sendes aldri ut
//   api.js       /api/admin/cloud/* (bare admin, økt)
//   konto.js     /api/me/skjold-konto: hver bruker kobler Skjold-kontoen sin (bare identitet, aldri innlogging)
//   status.js    /api/admin/cloud/status (bare admin, økt eller app-token): sammendraget appene viser, og «Send adressene nå»
// Jobben går i den felles planleggeren (server/jobs/), så den ikke kjører i test eller i sandkassen.
import { registerJob } from '../jobs/index.js';
import { jobb } from './kobling.js';
import { cloudApi } from './api.js';
import { skjoldKontoApi } from './konto.js';
import { cloudStatusApi } from './status.js';

registerJob('cloud.adresser', 5 * 60_000, () => jobb(), { note: 'Skjold Cloud: kobler med nøkkelen når den finnes, og melder adressene når de endrer seg (ellers hver 6. time)', firstRunAfterMs: 20_000 });

export function mountCloud(app) {
  // Først: /status godtar app-token, og må derfor ikke nå mellomvaren i api.js (som krever økt).
  app.route('/api/admin/cloud/status', cloudStatusApi);
  app.route('/api/admin/cloud', cloudApi);
  app.route('/api/me/skjold-konto', skjoldKontoApi);
}
