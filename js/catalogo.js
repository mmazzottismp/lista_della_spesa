// Catalogo prodotti: ricerca, modifica (nome, descrizione, categoria, foto),
// ultimo prezzo noto e aggiunta rapida alla lista.

(function () {
  var currentUser = null;
  var products = [];
  var categories = [];
  var lastPrices = {};
  var activeProductIds = {};  // prodotti già in lista (pending/in_cart)
  var acquistati = {};        // prodotti con almeno un acquisto alle spalle

  async function init() {
    currentUser = await requireAuth();
    if (!currentUser) return;

    renderHeader('🧺 Catalogo', '');
    renderTabbar('catalogo');
    // Da qui si gestiscono le categorie: è il posto dove si ragiona di
    // com'è organizzato quello che si compra.
    document.querySelector('.app-header .header-right').insertBefore(
      el('button', {
        class: 'header-btn', title: 'Gestisci le categorie',
        'aria-label': 'Gestisci le categorie', text: '🎨',
        onclick: function () { window.location.href = './categorie.html'; },
      }),
      document.querySelector('.app-header .user-name')
    );
    var input = document.getElementById('search');
    input.addEventListener('input', function () { render(input.value.trim().toLowerCase()); });
    await load();
    onPageVisible(function () {
      reloadData().then(function () { render(input.value.trim().toLowerCase()); }).catch(function () {});
    });
  }

  async function load() {
    pageLoading(true);
    try {
      var profiles = await getProfiles();
      setHeaderUser(profiles[currentUser.id] || '');
      categories = await getCategories();
      await reloadData();
      render(document.getElementById('search').value.trim().toLowerCase());
    } catch (e) {
      renderErrorState(
        document.getElementById('catalog-area'),
        'Impossibile caricare il catalogo. Controlla la connessione.',
        function () { load(); }
      );
    }
    pageLoading(false);
  }

  async function reloadData() {
    // Fuori i prodotti tolti dal catalogo: restano nel database solo perché
    // le loro spese passate non si perdano, ma non si devono più vedere.
    var prodRes = await sb.from('products')
      .select('id, name, description, category_id, photo_path')
      .is('archived_at', null)
      .order('name');
    if (prodRes.error) throw prodRes.error;
    products = prodRes.data;

    var lpRes = await sb.from('last_prices').select('product_id, price, shopped_at');
    lastPrices = {};
    if (!lpRes.error && lpRes.data) {
      lpRes.data.forEach(function (lp) { lastPrices[lp.product_id] = lp; });
    }

    var activeRes = await sb.from('list_items').select('product_id').in('status', ['pending', 'in_cart']);
    activeProductIds = {};
    if (!activeRes.error && activeRes.data) {
      activeRes.data.forEach(function (i) { activeProductIds[i.product_id] = true; });
    }

    // Chi ha uno storico di acquisti non si può cancellare: le sue spese
    // sparirebbero dalle statistiche dei mesi passati.
    var acqRes = await sb.from('purchases').select('product_id');
    acquistati = {};
    if (!acqRes.error && acqRes.data) {
      acqRes.data.forEach(function (p) { acquistati[p.product_id] = true; });
    }
  }

  function render(query) {
    var area = document.getElementById('catalog-area');
    clearNode(area);

    var filtered = products.filter(function (p) {
      if (!query) return true;
      return p.name.toLowerCase().indexOf(query) !== -1 ||
        (p.description || '').toLowerCase().indexOf(query) !== -1;
    });

    if (filtered.length === 0) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '🧺' }),
        el('div', {
          text: products.length === 0
            ? 'Il catalogo è vuoto: i prodotti si creano dalla pagina Lista.'
            : 'Nessun prodotto trovato.',
        })
      ));
      return;
    }

    categories.forEach(function (cat) {
      var inCat = filtered.filter(function (p) { return p.category_id === cat.id; });
      if (inCat.length === 0) return;
      area.appendChild(el('div', {
        class: 'reparto' + (insegnaChiara(cat.color) ? ' chiaro' : ''),
        style: '--cat:' + cat.color,
      },
        el('span', { text: cat.name }),
        el('span', { class: 'n', text: String(inCat.length) })
      ));
      inCat.forEach(function (p) { area.appendChild(rowFor(p, cat)); });
    });
  }

  function rowFor(product, cat) {
    var imgNode;
    if (product.photo_path) {
      imgNode = el('img', { class: 'p-img', alt: product.name });
      applyPhoto(imgNode, product.photo_path);
    } else {
      imgNode = el('div', { class: 'p-img', text: cat.emoji });
    }
    var lp = lastPrices[product.id];
    return el('div', {
      class: 'product-row',
      style: '--cat:' + cat.color,
      onclick: function () { openEditModal(product); },
    }, imgNode,
      el('div', { class: 'p-info' },
        el('div', { class: 'p-name', text: product.name }),
        el('div', { class: 'p-sub', text: product.description || '' })
      ),
      el('div', { class: 'p-price', text: lp ? fmtEuro(lp.price) : '—' })
    );
  }

  // Togliere un prodotto dal catalogo. Dal di fuori è un comando solo e il
  // prodotto sparisce comunque. Dentro ci sono due strade, perché un prodotto
  // già comprato non si può cancellare: se ne andrebbero le sue spese e i
  // totali dei mesi passati cambierebbero. Quello resta nel database, segnato
  // come fuori uso, e nessuno lo vede più.
  function aggiungiComandiFineVita(content, product, chiudi) {
    if (activeProductIds[product.id]) {
      content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:14px' },
        'Per toglierlo dal catalogo, rimuovilo prima dalla lista della spesa.'));
      return;
    }

    var haStorico = !!acquistati[product.id];

    var btn = el('button', {
      class: 'btn btn-danger',
      style: 'margin-top:12px',
      text: 'Elimina dal catalogo',
    });
    btn.addEventListener('click', async function () {
      if (btn.dataset.confirm !== 'yes') {
        btn.dataset.confirm = 'yes';
        btn.textContent = 'Sicuro? Tocca di nuovo';
        btn.classList.add('btn-danger-armed');
        return;
      }
      busy(btn, true);
      var res = haStorico
        ? await sb.from('products').update({ archived_at: new Date().toISOString() }).eq('id', product.id)
        : await sb.from('products').delete().eq('id', product.id);

      if (res.error) {
        // 23503 = qualcuno lo sta ancora usando (una spesa registrata da un
        // altro telefono nel frattempo): si segna fuori uso invece di fallire
        if (res.error.code === '23503') {
          var ripiego = await sb.from('products')
            .update({ archived_at: new Date().toISOString() })
            .eq('id', product.id);
          if (!ripiego.error) {
            chiudi();
            toast('"' + product.name + '" tolto dal catalogo');
            await ricaricaEDisegna();
            return;
          }
        }
        toast('Non è stato possibile: ' + res.error.message, true);
        busy(btn, false);
        return;
      }
      if (!haStorico) await removePhoto(product.photo_path);
      chiudi();
      toast('"' + product.name + '" tolto dal catalogo');
      await ricaricaEDisegna();
    });
    content.appendChild(btn);

    if (haStorico) {
      content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:8px' },
        'Sparisce dal catalogo e dalla ricerca. Le spese già fatte per questo prodotto restano contate nelle statistiche dei mesi passati.'));
    }
  }

  async function ricaricaEDisegna() {
    try {
      await reloadData();
      render(document.getElementById('search').value.trim().toLowerCase());
    } catch (e) {
      // la modifica è salvata: si rivedrà alla prossima apertura
    }
  }

  function openEditModal(product) {
    var content = el('div', {});
    content.appendChild(el('h2', { text: product.name }));

    var lp = lastPrices[product.id];
    if (lp) {
      content.appendChild(el('p', { class: 'stats-sub', text: 'Ultimo prezzo: ' + fmtEuro(lp.price) + ' (' + fmtDate(lp.shopped_at) + ')' }));
    }

    var name = el('input', { type: 'text', value: product.name });
    var desc = el('textarea', {});
    desc.value = product.description || '';
    var catSelect = el('select', {});
    categories.forEach(function (c) {
      var opt = el('option', { value: String(c.id), text: c.emoji + ' ' + c.name });
      if (c.id === product.category_id) opt.selected = true;
      catSelect.appendChild(opt);
    });
    var photo = el('input', { type: 'file', accept: 'image/*' });
    var preview = el('img', { class: 'photo-preview', alt: 'Foto prodotto' });
    if (product.photo_path) applyPhoto(preview, product.photo_path);

    content.appendChild(el('div', { class: 'field field-required' }, el('label', { text: 'Nome' }), name));
    content.appendChild(el('div', { class: 'field field-required' }, el('label', { text: 'Categoria' }), catSelect));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Descrizione' }), desc));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Foto (scegli per sostituirla)' }), photo, preview));

    var alreadyInList = !!activeProductIds[product.id];
    var btnAddToList = el('button', {
      class: 'btn btn-secondary',
      text: alreadyInList ? 'Già in lista' : 'Metti in lista',
    });
    if (alreadyInList || product.archived_at) btnAddToList.disabled = true;
    var btnSave = el('button', { class: 'btn', text: 'Salva modifiche' });
    content.appendChild(el('div', { class: 'modal-actions' }, btnAddToList, btnSave));

    aggiungiComandiFineVita(content, product, function () { backdrop.remove(); });

    var backdrop = showModal(content);

    btnAddToList.addEventListener('click', async function () {
      busy(btnAddToList, true);
      var res = await sb.from('list_items').insert({
        product_id: product.id,
        requested_by: currentUser.id,
      });
      busy(btnAddToList, false);
      if (res.error) {
        // 23505 = il vincolo del database ha fermato un doppione che la
        // verifica locale non poteva vedere (aggiunto da un altro telefono)
        if (res.error.code === '23505') {
          activeProductIds[product.id] = true;
          toast('"' + product.name + '" era già in lista');
          backdrop.remove();
          return;
        }
        toast('Errore: ' + res.error.message, true);
        return;
      }
      activeProductIds[product.id] = true;
      backdrop.remove();
      toast('"' + product.name + '" messo in lista');
    });

    btnSave.addEventListener('click', async function () {
      var nameVal = name.value.trim();
      if (!nameVal) { toast('Il nome è obbligatorio', true); return; }
      busy(btnSave, true);
      var newPhotoPath = null;
      try {
        var photoPath = product.photo_path;
        if (photo.files && photo.files[0]) {
          newPhotoPath = await uploadPhoto(photo.files[0], 'products');
          photoPath = newPhotoPath;
        }
        var res = await sb.from('products').update({
          name: nameVal,
          description: desc.value.trim() || null,
          category_id: Number(catSelect.value),
          photo_path: photoPath,
        }).eq('id', product.id);
        if (res.error) {
          if (res.error.code === '23505') throw new Error('Esiste già un prodotto con questo nome');
          throw res.error;
        }
        // Salvato: la foto vecchia non serve più e libera spazio
        if (newPhotoPath && product.photo_path) await removePhoto(product.photo_path);
      } catch (e) {
        if (newPhotoPath) await removePhoto(newPhotoPath);
        toast('Errore: ' + (e.message || e), true);
        busy(btnSave, false);
        return;
      }
      backdrop.remove();
      toast('Prodotto aggiornato');
      try {
        await reloadData();
        render(document.getElementById('search').value.trim().toLowerCase());
      } catch (e) {
        // modifica salvata: si rivedrà alla prossima apertura
      }
    });
  }

  init();
})();
