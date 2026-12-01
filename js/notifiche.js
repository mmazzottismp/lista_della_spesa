// Notifiche quando qualcun altro aggiunge un prodotto alla lista,
// e pallino con il numero sull'icona nella schermata Home.
//
// Su iPhone funzionano a due condizioni, nessuna aggirabile: l'app deve
// essere stata aggiunta alla schermata Home, e il permesso va chiesto
// mentre il dito è ancora sul pulsante. Per questo l'accensione è un
// comando esplicito e non parte da sola all'avvio.

function notificheSupportate() {
  return 'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
}

// Su iOS le notifiche arrivano solo all'app installata sulla Home.
function appInstallata() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
}

function iPhone() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Dallo stato si decide cosa mostrare: un pulsante, una spiegazione, o niente
async function statoNotifiche() {
  if (!notificheSupportate()) return { stato: 'non-supportate' };
  if (iPhone() && !appInstallata()) return { stato: 'serve-installare' };
  if (Notification.permission === 'denied') return { stato: 'negato' };

  var reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { stato: 'spente' };
  var sub = await reg.pushManager.getSubscription();
  return { stato: sub ? 'accese' : 'spente', sub: sub };
}

function chiaveServer() {
  var b64 = (APP_CONFIG.VAPID_PUBLIC_KEY || '').trim();
  if (!b64) return null;
  // da base64url ai byte che vuole il browser
  var padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4) padded += '=';
  var raw = atob(padded);
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function accendiNotifiche(utenteId) {
  if (!notificheSupportate()) throw new Error('Questo telefono non le gestisce');
  var chiave = chiaveServer();
  if (!chiave) throw new Error('Manca la chiave delle notifiche in js/config.js');

  // Il permesso va chiesto mentre il dito è ancora sul pulsante
  var permesso = await Notification.requestPermission();
  if (permesso !== 'granted') throw new Error('Permesso non concesso');

  var reg = await navigator.serviceWorker.ready;
  var sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: chiave,
    });
  }

  var dati = sub.toJSON();
  var res = await sb.from('push_subscriptions').upsert({
    user_id: utenteId,
    endpoint: dati.endpoint,
    p256dh: dati.keys.p256dh,
    auth: dati.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200),
  }, { onConflict: 'endpoint' });
  if (res.error) throw res.error;
  return true;
}

async function spegniNotifiche() {
  var reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  var sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  var endpoint = sub.endpoint;
  await sub.unsubscribe();
  await sb.from('push_subscriptions').delete().eq('endpoint', endpoint);
  await azzeraPallino();
}

// ---- Il pallino sull'icona ----
// Mostra quanti prodotti mancano. Si azzera aprendo la lista: il pallino
// deve dire "c'è qualcosa da fare", non restare acceso per sempre.
async function aggiornaPallino(quanti) {
  if (!('setAppBadge' in navigator)) return;
  try {
    if (quanti > 0) await navigator.setAppBadge(quanti);
    else await navigator.clearAppBadge();
  } catch (e) {
    // su alcuni telefoni non è concesso: non è un guasto
  }
}

async function azzeraPallino() {
  if (!('clearAppBadge' in navigator)) return;
  try { await navigator.clearAppBadge(); } catch (e) { /* vedi sopra */ }
}
