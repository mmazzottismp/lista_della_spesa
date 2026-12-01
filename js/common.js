// Utility condivise: DOM sicuro, toast, attese, prezzi, foto, navigazione.

// ---- Costruzione DOM senza innerHTML (il testo passa da textContent) ----
function el(tag, attrs) {
  var node = document.createElement(tag);
  attrs = attrs || {};
  Object.keys(attrs).forEach(function (k) {
    if (k === 'text') {
      node.textContent = attrs[k];
    } else if (k === 'class') {
      node.className = attrs[k];
    } else if (k === 'dataset') {
      Object.keys(attrs[k]).forEach(function (d) { node.dataset[d] = attrs[k][d]; });
    } else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') {
      node.addEventListener(k.slice(2), attrs[k]);
    } else if (attrs[k] !== null && attrs[k] !== undefined) {
      // Un attributo con valore null va omesso, non impostato: scriverlo
      // metterebbe la stringa "null", e per disabled/readonly/checked
      // qualunque valore vale quanto "sì".
      node.setAttribute(k, attrs[k]);
    }
  });
  for (var i = 2; i < arguments.length; i++) {
    var child = arguments[i];
    if (child === null || child === undefined) continue;
    if (typeof child === 'string') {
      node.appendChild(document.createTextNode(child));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

// ---- Toast ----
function toast(message, isError) {
  var existing = document.querySelector('.toast');
  if (existing) existing.remove();
  var t = el('div', { class: 'toast' + (isError ? ' toast-error' : ''), text: message });
  document.body.appendChild(t);
  setTimeout(function () { t.classList.add('toast-show'); }, 10);
  setTimeout(function () {
    t.classList.remove('toast-show');
    setTimeout(function () { t.remove(); }, 300);
  }, isError ? 5000 : 3000);
}

// Errore che resta sullo schermo finché non si riprova: per i guasti
// di caricamento un toast da tre secondi lascia solo una pagina vuota.
function renderErrorState(container, message, retryFn) {
  clearNode(container);
  container.appendChild(el('div', { class: 'empty-state' },
    el('div', { class: 'big', text: '⚠️' }),
    el('div', { text: message }),
    el('div', { style: 'margin-top:18px' },
      el('button', { class: 'btn', text: 'Riprova', onclick: retryFn }))
  ));
}

// ---- L'attesa si deve vedere: stato di caricamento sui pulsanti ----
function busy(button, on) {
  if (!button) return;
  if (on) {
    button.dataset.label = button.textContent;
    button.textContent = 'Attendere…';
    button.classList.add('btn-busy');
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.classList.remove('btn-busy');
    button.disabled = false;
  }
}

// Velo di attesa a pagina intera (caricamenti iniziali)
function pageLoading(on) {
  var veil = document.getElementById('loading-veil');
  if (on) {
    if (!veil) {
      veil = el('div', { id: 'loading-veil' }, el('div', { class: 'spinner' }));
      document.body.appendChild(veil);
    }
  } else if (veil) {
    veil.remove();
  }
}

// Rientro nell'app dopo che è stata in background (iOS la sospende e gli
// aggiornamenti in tempo reale persi in quel periodo non tornano da soli).
function onPageVisible(fn) {
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') fn();
  });
}

// ---- Prezzi ----
// Accetta la virgola italiana e il punto della tastiera numerica:
// "3,50" "3.50" "3,5" "12" "1.234,56" → ok ; il punto con tre cifre
// ("1.234") è letto come separatore delle migliaia, come si scrive in Italia.
// Tutto il resto (lettere, notazione esponenziale, esadecimali, negativi)
// viene rifiutato: Number() da solo accetterebbe "0x10" e "1e5".
var MAX_PRICE = 99999.99;

function parsePrice(str) {
  if (str === null || str === undefined) return NaN;
  var s = String(str).trim().replace(/[\s €]/g, '');
  if (s === '') return NaN;

  var hasComma = s.indexOf(',') !== -1;
  var hasDot = s.indexOf('.') !== -1;

  if (hasComma && hasDot) {
    // L'ultimo dei due separatori è quello decimale, l'altro è le migliaia
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    s = s.replace(',', '.');
  } else if (hasDot) {
    // Punto seguito da esattamente 3 cifre = migliaia (1.234 → 1234)
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  var n = Number(s);
  if (!isFinite(n) || n > MAX_PRICE) return NaN;
  return Math.round(n * 100) / 100;
}

// Confronto in centesimi interi: 0.1+0.2 non fa 0.3 in virgola mobile
function toCents(n) {
  return Math.round(n * 100);
}

function fmtEuro(n) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n);
}

function fmtDate(isoDate) {
  if (!isoDate) return '';
  var d = new Date(isoDate);
  return d.toLocaleDateString('it-IT');
}

function todayLocalISO() {
  var d = new Date();
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var g = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + g;
}

// ---- Foto: compressione lato client (requisito: 1 GB deve durare anni) ----
// Ridimensiona al massimo a 1024px e ricodifica JPEG qualità 0.75 (~100-200 KB).
var MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function compressImage(file) {
  return new Promise(function (resolve, reject) {
    if (!file.type || file.type.indexOf('image/') !== 0) {
      reject(new Error('Il file scelto non è un\'immagine'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      reject(new Error('Immagine troppo grande (oltre 25 MB)'));
      return;
    }
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      URL.revokeObjectURL(url);
      var max = 1024;
      var w = img.width;
      var h = img.height;
      if (!w || !h) { reject(new Error('Immagine non leggibile')); return; }
      if (w > max || h > max) {
        if (w >= h) { h = Math.round(h * max / w); w = max; }
        else { w = Math.round(w * max / h); h = max; }
      }
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Compressione foto fallita'));
      }, 'image/jpeg', 0.75);
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error('File immagine non leggibile'));
    };
    img.src = url;
  });
}

// Carica una foto compressa nel bucket privato. Restituisce il path salvato.
async function uploadPhoto(file, folder) {
  var blob = await compressImage(file);
  var name = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
  var path = folder + '/' + name;
  var res = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (res.error) throw res.error;
  return path;
}

// Elimina una foto non più referenziata (sostituita o cancellata con la riga):
// senza questo il GB gratuito si riempie di file orfani. Non interrompe mai il
// flusso principale: una foto rimasta lì è meno grave di un'operazione fallita.
async function removePhoto(path) {
  if (!path) return;
  try {
    await sb.storage.from('photos').remove([path]);
    delete signedUrlCache[path];
  } catch (e) {
    // foto orfana: non blocca niente
  }
}

// URL firmati (bucket privato) validi un'ora, con cache che tiene conto
// della scadenza: senza, dopo un'ora di app aperta le foto non caricano più.
var SIGNED_URL_TTL = 3600;
var signedUrlCache = {};

async function signedUrl(path) {
  if (!path) return null;
  var cached = signedUrlCache[path];
  if (cached && cached.expiresAt > Date.now()) return cached.url;
  var res = await sb.storage.from('photos').createSignedUrl(path, SIGNED_URL_TTL);
  if (res.error || !res.data) return null;
  signedUrlCache[path] = {
    url: res.data.signedUrl,
    expiresAt: Date.now() + (SIGNED_URL_TTL - 300) * 1000, // 5 minuti di margine
  };
  return res.data.signedUrl;
}

// Applica (in asincrono) una foto a un elemento <img>; nel frattempo resta il placeholder.
function applyPhoto(imgNode, path) {
  if (!path) return;
  signedUrl(path).then(function (url) {
    if (url) {
      imgNode.src = url;
      imgNode.classList.add('has-photo');
    }
  });
}

// ---- Profili: nomi di chi ha chiesto i prodotti ----
var profilesCache = null;
async function getProfiles() {
  if (profilesCache) return profilesCache;
  var res = await sb.from('profiles').select('id, display_name');
  if (res.error) throw res.error;
  profilesCache = {};
  res.data.forEach(function (p) { profilesCache[p.id] = p.display_name; });
  return profilesCache;
}

// ---- Categorie (cache di pagina) ----
var categoriesCache = null;
async function getCategories() {
  if (categoriesCache) return categoriesCache;
  var res = await sb.from('categories').select('*').order('sort_order');
  if (res.error) throw res.error;
  categoriesCache = res.data;
  return categoriesCache;
}

function categoryById(categories, id) {
  for (var i = 0; i < categories.length; i++) {
    if (categories[i].id === id) return categories[i];
  }
  return { id: 0, name: 'Altro', emoji: '📦', color: '#7F9779' };
}

// Sulle insegne chiare il testo bianco sparisce: si usa l'inchiostro.
// Il calcolo è quello del contrasto WCAG, applicato al bianco sopra il fondo.
function insegnaChiara(hex) {
  if (!hex || hex.charAt(0) !== '#' || hex.length < 7) return false;
  var lin = function (c) {
    c = c / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  var L = 0.2126 * lin(parseInt(hex.slice(1, 3), 16)) +
          0.7152 * lin(parseInt(hex.slice(3, 5), 16)) +
          0.0722 * lin(parseInt(hex.slice(5, 7), 16));
  return (1.05 / (L + 0.05)) < 4.5;
}

// ---- Modale condivisa ----
function showModal(contentNode) {
  var backdrop = el('div', { class: 'modal-backdrop' });
  var modal = el('div', { class: 'modal' });
  modal.appendChild(contentNode);
  backdrop.appendChild(modal);
  backdrop.addEventListener('click', function (ev) {
    if (ev.target === backdrop) backdrop.remove();
  });
  document.body.appendChild(backdrop);
  return backdrop;
}

function modalIsOpen() {
  return document.querySelector('.modal-backdrop') !== null;
}

// ---- Barra di navigazione in basso ----
function renderTabbar(active) {
  var tabs = [
    { id: 'lista', label: 'Lista', emoji: '📝', href: './index.html' },
    { id: 'catalogo', label: 'Catalogo', emoji: '🧺', href: './catalogo.html' },
    { id: 'statistiche', label: 'Statistiche', emoji: '📊', href: './statistiche.html' },
  ];
  var bar = el('nav', { class: 'tabbar' });
  tabs.forEach(function (t) {
    bar.appendChild(el('a', {
      class: 'tab' + (t.id === active ? ' tab-active' : ''),
      href: t.href,
    }, el('span', { class: 'tab-emoji', text: t.emoji }), el('span', { text: t.label })));
  });
  document.body.appendChild(bar);
}

function renderHeader(title, userName) {
  var header = el('header', { class: 'app-header' },
    el('h1', { text: title }),
    el('div', { class: 'header-right' },
      // Il proprio nome porta alla pagina dell'accesso: è lì che si cambia
      // la password e si esce, invece di avere un comando "esci" a portata
      // di pollice che si tocca per sbaglio.
      el('a', { class: 'user-name', href: './account.html', text: userName || '' })
    )
  );
  document.body.insertBefore(header, document.body.firstChild);
}

function setHeaderUser(name) {
  var node = document.querySelector('.user-name');
  if (node) node.textContent = name || '';
}

// ---- Registrazione del service worker (tutte le pagine) ----
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').then(function (reg) {
      // Si controlla se c'è una versione nuova a ogni avvio e al rientro
      // dallo sfondo: senza, l'app aggiornata può restare quella vecchia
      // per giorni, perché il controllo automatico è raro.
      reg.update().catch(function () {});
      onPageVisible(function () { reg.update().catch(function () {}); });
    }).catch(function () {
      // Senza service worker l'app funziona comunque, solo senza cache offline.
    });

    // Quando la versione nuova prende il comando, la pagina si ricarica una
    // volta sola: altrimenti si continuerebbe a vedere l'app vecchia con
    // sotto il motore nuovo.
    var giaRicaricata = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (giaRicaricata) return;
      giaRicaricata = true;
      window.location.reload();
    });
  });
}
