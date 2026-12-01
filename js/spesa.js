// Chiusura spesa: prezzi per articolo (pre-compilati dall'ultimo prezzo noto),
// negozio, foto dello scontrino.
// Il salvataggio passa dalla funzione close_trip del database, che scrive
// spesa, righe e spunte in un'unica transazione: o entra tutto o niente,
// anche se cade la rete o se due telefoni chiudono la spesa insieme.

(function () {
  var currentUser = null;
  var cartItems = [];
  var lastPrices = {};
  var categories = [];
  var saving = false;

  async function init() {
    currentUser = await requireAuth();
    if (!currentUser) return;

    renderHeader('🧾 Chiudi spesa', '');
    renderTabbar('lista');
    await load();
  }

  async function load() {
    pageLoading(true);
    try {
      var profiles = await getProfiles();
      setHeaderUser(profiles[currentUser.id] || '');
      categories = await getCategories();

      var res = await sb.from('list_items')
        .select('id, product_id, quantity, comment, products(id, name, category_id)')
        .eq('status', 'in_cart')
        .order('requested_at');
      if (res.error) throw res.error;
      cartItems = res.data;

      lastPrices = {};
      if (cartItems.length > 0) {
        var ids = cartItems.map(function (i) { return i.product_id; });
        var lpRes = await sb.from('last_prices').select('product_id, price').in('product_id', ids);
        if (!lpRes.error && lpRes.data) {
          lpRes.data.forEach(function (lp) { lastPrices[lp.product_id] = lp.price; });
        }
      }
      render();
    } catch (e) {
      renderErrorState(
        document.getElementById('checkout-area'),
        'Impossibile caricare il carrello. Controlla la connessione.',
        function () { load(); }
      );
    }
    pageLoading(false);
  }

  function render() {
    var area = document.getElementById('checkout-area');
    clearNode(area);

    if (cartItems.length === 0) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '🛒' }),
        el('div', { text: 'Nessun articolo spuntato. Torna alla lista e spunta quello che hai comprato.' }),
        el('div', { style: 'margin-top:16px' },
          el('button', { class: 'btn', text: 'Torna alla lista', onclick: function () { window.location.href = './index.html'; } }))
      ));
      return;
    }

    area.appendChild(el('p', { class: 'stats-sub', text: 'Per ogni articolo inserisci l\'importo della riga dello scontrino (pre-compilato con l\'ultima volta).' }));

    // Righe articolo con prezzo
    cartItems.forEach(function (item) {
      var price = el('input', {
        class: 'price',
        type: 'text',
        inputmode: 'decimal',
        placeholder: '0,00',
        'aria-label': 'Prezzo di ' + item.products.name,
        oninput: updateTotal,
      });
      var last = lastPrices[item.product_id];
      if (last !== undefined && last !== null) {
        price.value = Number(last).toFixed(2).replace('.', ',');
      }
      item._priceInput = price;

      var cat = categoryById(categories, item.products.category_id);
      area.appendChild(el('div', { class: 'checkout-row', style: '--cat:' + cat.color },
        el('div', { class: 'row-name' },
          el('div', { class: 'nm', text: item.products.name }),
          el('div', { class: 'sub', text: item.quantity ? item.quantity + ' · ' + cat.name : cat.name })
        ),
        el('span', { class: 'stats-sub', text: '€' }),
        price
      ));
    });

    // Totale calcolato
    area.appendChild(el('div', { class: 'checkout-total' },
      el('span', { text: 'Totale' }),
      el('span', { class: 'cifra', id: 'calc-total', text: fmtEuro(0) })
    ));
    area.appendChild(el('div', { class: 'mismatch', id: 'mismatch', style: 'display:none' }));

    // Dati scontrino
    var store = el('input', { type: 'text', id: 'f-store', placeholder: 'es. Esselunga, Farmacia…', list: 'store-list' });
    var storeList = el('datalist', { id: 'store-list' });
    sb.from('trips').select('store').not('store', 'is', null)
      .order('created_at', { ascending: false }).limit(50)
      .then(function (res) {
        if (res.error || !res.data) return;
        var seen = {};
        res.data.forEach(function (t) {
          if (t.store && !seen[t.store]) {
            seen[t.store] = true;
            storeList.appendChild(el('option', { value: t.store }));
          }
        });
      }, function () { /* il datalist è un di più: se manca, si scrive a mano */ });

    var date = el('input', { type: 'date', id: 'f-date', value: todayLocalISO() });
    var receiptTotal = el('input', { type: 'text', id: 'f-receipt-total', inputmode: 'decimal', placeholder: 'es. 54,30', oninput: updateTotal });
    // Niente capture: così iOS e Android lasciano scegliere tra fotocamera
    // e foto già scattata, invece di aprire solo l'obiettivo.
    var receiptPhoto = el('input', { type: 'file', id: 'f-receipt', accept: 'image/*' });
    var photoPreview = el('img', { class: 'photo-preview', alt: 'Anteprima scontrino' });
    receiptPhoto.addEventListener('change', function () {
      if (receiptPhoto.files && receiptPhoto.files[0]) {
        photoPreview.src = URL.createObjectURL(receiptPhoto.files[0]);
        photoPreview.classList.add('has-photo');
      }
    });

    area.appendChild(el('div', { class: 'field' }, el('label', { text: 'Negozio (facoltativo)' }), store, storeList));
    area.appendChild(el('div', { class: 'field' }, el('label', { text: 'Data' }), date));
    area.appendChild(el('div', { class: 'field' }, el('label', { text: 'Totale scontrino (facoltativo, per controllo)' }), receiptTotal));
    area.appendChild(el('div', { class: 'field' }, el('label', { text: 'Foto scontrino (facoltativa)' }), receiptPhoto, photoPreview));

    var btnSave = el('button', { class: 'btn', text: 'Salva spesa' });
    btnSave.addEventListener('click', function () { saveTrip(btnSave); });
    area.appendChild(btnSave);

    updateTotal();
  }

  function computedTotal() {
    var sum = 0;
    var allValid = true;
    cartItems.forEach(function (item) {
      var v = parsePrice(item._priceInput.value);
      if (isNaN(v)) { allValid = false; return; }
      sum += v;
    });
    return { sum: Math.round(sum * 100) / 100, allValid: allValid };
  }

  function updateTotal() {
    var t = computedTotal();
    var label = document.getElementById('calc-total');
    if (label) label.textContent = fmtEuro(t.sum);

    var mismatch = document.getElementById('mismatch');
    var receiptEl = document.getElementById('f-receipt-total');
    if (!mismatch || !receiptEl) return;

    var raw = receiptEl.value.trim();
    var receipt = parsePrice(raw);

    if (raw !== '' && isNaN(receipt)) {
      mismatch.textContent = 'Totale scontrino non valido: scrivilo come 54,30 (verrà ignorato).';
      mismatch.style.display = 'block';
      return;
    }
    // Confronto in centesimi: in virgola mobile 54,30 può non essere 54,30
    if (!isNaN(receipt) && t.allValid && toCents(receipt) !== toCents(t.sum)) {
      mismatch.textContent = 'Attenzione: il totale articoli (' + fmtEuro(t.sum) +
        ') non coincide con lo scontrino (' + fmtEuro(receipt) + '). Differenza: ' +
        fmtEuro((toCents(receipt) - toCents(t.sum)) / 100) + '.';
      mismatch.style.display = 'block';
    } else {
      mismatch.style.display = 'none';
    }
  }

  async function saveTrip(btnSave) {
    if (saving) return; // doppio tap sul pulsante
    for (var i = 0; i < cartItems.length; i++) {
      var v = parsePrice(cartItems[i]._priceInput.value);
      if (isNaN(v)) {
        toast('Prezzo mancante o non valido per "' + cartItems[i].products.name + '"', true);
        cartItems[i]._priceInput.focus();
        return;
      }
    }

    saving = true;
    busy(btnSave, true);
    var receiptPhotoPath = null;
    try {
      var photoInput = document.getElementById('f-receipt');
      if (photoInput.files && photoInput.files[0]) {
        receiptPhotoPath = await uploadPhoto(photoInput.files[0], 'receipts');
      }

      var receiptTotal = parsePrice(document.getElementById('f-receipt-total').value);
      var res = await sb.rpc('close_trip', {
        p_shopped_at: document.getElementById('f-date').value || todayLocalISO(),
        p_store: document.getElementById('f-store').value.trim() || null,
        p_receipt_total: isNaN(receiptTotal) ? null : receiptTotal,
        p_receipt_photo_path: receiptPhotoPath,
        p_items: cartItems.map(function (item) {
          return { item_id: item.id, price: parsePrice(item._priceInput.value) };
        }),
      });
      if (res.error) throw res.error;

      var totale = computedTotal().sum;
      // La transazione è chiusa. Se nel frattempo qualcuno ha spuntato altro,
      // quegli articoli sono ancora nel carrello: meglio dirlo subito.
      var restanti = await sb.from('list_items')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'in_cart');
      if (!restanti.error && restanti.count > 0) {
        toast('Spesa salvata (' + fmtEuro(totale) + '). Attenzione: ' + restanti.count +
          ' articoli spuntati nel frattempo sono ancora nel carrello.');
      } else {
        toast('Spesa salvata: ' + fmtEuro(totale));
      }
      setTimeout(function () { window.location.replace('./index.html'); }, 1500);
    } catch (e) {
      var msg = String(e.message || e);
      // Niente da ripulire nel database: la funzione è transazionale, se è
      // fallita non ha lasciato nulla. La foto invece sì — ma la si cancella
      // solo se il database ha davvero risposto (e.code presente). Su un
      // errore di rete la spesa potrebbe essere passata lo stesso, e
      // cancellare la foto vorrebbe dire perdere lo scontrino di una spesa
      // registrata.
      if (receiptPhotoPath && e.code) await removePhoto(receiptPhotoPath);

      if (e.code === 'PT409' || msg.indexOf('CONFLITTO') !== -1) {
        toast('La spesa risulta già registrata o modificata da un altro telefono: ricarico il carrello.', true);
        saving = false;
        busy(btnSave, false);
        await load();
        return;
      }
      toast('Spesa NON salvata: ' + msg + ' — controlla la rete e riprova.', true);
      saving = false;
      busy(btnSave, false);
    }
  }

  init();
})();
