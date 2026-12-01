// Service worker: cache dell'app shell per apertura istantanea e offline.
// I dati (Supabase) passano SEMPRE dalla rete: la verità sta sul server.
// Ad ogni modifica dell'app va alzata la versione, così i telefoni si aggiornano.
var CACHE_NAME = 'lista-spesa-v5';

// File dell'app: senza uno di questi l'app non parte, quindi il precaricamento
// deve riuscire per tutti (se fallisce, il service worker non si installa).
var SHELL = [
  './',
  './index.html',
  './login.html',
  './spesa.html',
  './catalogo.html',
  './statistiche.html',
  './categorie.html',
  './account.html',
  './recupera.html',
  './css/style.css',
  './js/config.js',
  './js/supabase-client.js',
  './js/common.js',
  './js/lista.js',
  './js/spesa.js',
  './js/catalogo.js',
  './js/statistiche.js',
  './js/categorie.js',
  './js/account.js',
  './js/recupera.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
];

// Librerie da CDN: senza queste l'app non funziona offline, quindi vanno
// precaricate anche loro. Richiesta esplicita in modalità cors: una risposta
// opaca (no-cors) farebbe fallire la cache e non supererebbe il controllo
// di integrità SRI degli attributi integrity nelle pagine.
var CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.6.2/dist/chart.umd.min.js',
  'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Instrument+Sans:wght@400;500;600;700&display=swap',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      var shell = cache.addAll(SHELL);
      // I CDN non devono far fallire l'installazione: se uno non risponde,
      // l'app resta usabile online e la libreria si caricherà più avanti.
      var cdn = Promise.allSettled(CDN.map(function (url) {
        return fetch(new Request(url, { mode: 'cors', credentials: 'omit' }))
          .then(function (res) {
            if (res && res.ok) return cache.put(url, res);
          });
      }));
      return Promise.all([shell, cdn]);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME) return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);

  // Supabase (API, storage, auth): sempre rete, mai cache.
  if (url.hostname.indexOf('supabase.co') !== -1) return;

  // App shell e librerie: si risponde subito con la copia in cache e si
  // aggiorna in sottofondo. Con campo scarso l'app parte lo stesso, invece
  // di restare su schermo bianco ad aspettare la rete.
  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(req).then(function (res) {
          if (res && res.ok && res.type !== 'opaque') {
            cache.put(req, res.clone());
          }
          return res;
        }).catch(function () {
          return null;
        });

        if (cached) {
          // La cache risponde ora; l'aggiornamento continua dopo la risposta.
          event.waitUntil(network);
          return cached;
        }
        return network.then(function (res) {
          return res || new Response('Contenuto non disponibile offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        });
      });
    })
  );
});
