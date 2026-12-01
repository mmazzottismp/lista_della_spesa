// Service worker: cache dell'app shell per apertura istantanea e offline.
// I dati (Supabase) passano SEMPRE dalla rete: la verità sta sul server.
// Ad ogni modifica dell'app va alzata la versione, così i telefoni si aggiornano.
var CACHE_NAME = 'lista-spesa-v11';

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
  './css/style.css?v=11',
  './js/config.js?v=11',
  './js/supabase-client.js?v=11',
  './js/common.js?v=11',
  './js/notifiche.js?v=11',
  './js/lista.js?v=11',
  './js/spesa.js?v=11',
  './js/catalogo.js?v=11',
  './js/statistiche.js?v=11',
  './js/categorie.js?v=11',
  './js/account.js?v=11',
  './js/recupera.js?v=11',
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
      // cache: 'reload' è indispensabile: senza, il precaricamento passa dalla
      // memoria del browser e può salvare file vecchi. Il risultato è il
      // peggiore possibile — stile nuovo e programma vecchio insieme, con la
      // pagina che si scompone.
      var shell = cache.addAll(SHELL.map(function (u) {
        return new Request(u, { cache: 'reload' });
      }));
      // I CDN non devono far fallire l'installazione: se uno non risponde,
      // l'app resta usabile online e la libreria si caricherà più avanti.
      var cdn = Promise.allSettled(CDN.map(function (url) {
        return fetch(new Request(url, { mode: 'cors', credentials: 'omit', cache: 'reload' }))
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

  // Le PAGINE si chiedono sempre alla rete, con un tetto di tre secondi:
  // sono loro a dire quale versione dell'app si sta usando, e servirle dalla
  // cache significa mostrare l'app di ieri a chi l'ha appena aggiornata.
  // Se la rete tarda o manca, risponde la copia salvata.
  var isPagina = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').indexOf('text/html') !== -1;

  if (isPagina) {
    event.respondWith(
      Promise.race([
        fetch(req).then(function (res) {
          if (res && res.ok) {
            var copia = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(function (c) { return c.put(req, copia); }));
          }
          return res;
        }),
        new Promise(function (resolve) {
          setTimeout(function () { resolve(null); }, 3000);
        }),
      ]).catch(function () { return null; }).then(function (res) {
        if (res) return res;
        return caches.match(req, { ignoreSearch: true }).then(function (cached) {
          return cached || caches.match('./index.html') || new Response(
            'Pagina non disponibile offline',
            { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
          );
        });
      })
    );
    return;
  }

  // Stile, script e librerie: prima la copia salvata, aggiornata in sottofondo.
  // Qui la cache va bene, perché la pagina appena scaricata chiede già i nomi
  // giusti e la versione del magazzino cambia a ogni rilascio.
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

// ---- Notifiche in arrivo ----
// Il messaggio lo prepara la funzione "notifica-lista" su Supabase: qui si
// mostra e si aggiorna il pallino sull'icona con quanti prodotti mancano.
self.addEventListener('push', function (event) {
  var dati = { titolo: 'Lista della spesa', testo: 'Qualcosa di nuovo nella lista', quante: 0 };
  if (event.data) {
    try { dati = Object.assign(dati, event.data.json()); }
    catch (e) { dati.testo = event.data.text(); }
  }

  event.waitUntil(Promise.all([
    self.registration.showNotification(dati.titolo, {
      body: dati.testo,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'lista-spesa',          // una notifica sola, non una pila
      renotify: true,
      data: { url: './index.html' },
    }),
    ('setAppBadge' in navigator) && dati.quante > 0
      ? navigator.setAppBadge(dati.quante)
      : Promise.resolve(),
  ]));
});

// Toccando la notifica si apre la lista, riusando la finestra già aperta
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (finestre) {
      for (var i = 0; i < finestre.length; i++) {
        if (finestre[i].url.indexOf('index.html') !== -1 && 'focus' in finestre[i]) {
          return finestre[i].focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
    })
  );
});
