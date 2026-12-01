// Catalogo prodotti: ricerca, modifica (nome, descrizione, categoria, foto),
// ultimo prezzo noto e aggiunta rapida alla lista.

(function () {
  var currentUser = null;
  var products = [];
  var categories = [];
  var lastPrices = {};
  var activeProductIds = {};  // prodotti già in lista (pending/in_cart)
  var acquistati = {};        // prodotti con almeno un acquisto alle spalle
  var mostraArchivio = false;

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
    var prodRes = await sb.from('products')
      .select('id, name, description, category_id, photo_path, archived_at')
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

    var daParte = products.filter(function (p) { return p.archived_at; });

    var filtered = products.filter(function (p) {
      if (mostraArchivio ? !p.archived_at : p.archived_at) return false;
      if (!query) return true;
      return p.name.toLowerCase().indexOf(query) !== -1 ||
        (p.description || '').toLowerCase().indexOf(query) !== -1;
    });

    if (filtered.length === 0) {
      var messaggio = mostraArchivio
        ? 'Nessun prodotto messo da parte.'
        : products.length === 0
          ? 'Il catalogo è vuoto: i prodotti si creano dalla pagina Lista.'
          : 'Nessun prodotto trovato.';
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '🧺' }),
        el('div', { text: messaggio })
      ));
    } else {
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

    // Il passaggio al ripostiglio e ritorno, solo se c'è qualcosa da vedere
    if (daParte.length > 0 || mostraArchivio) {
      area.appendChild(el('button', {
        class: 'btn btn-secondary',
        style: 'margin-top:18px',
        text: mostraArchivio
          ? 'Torna al catalogo'
          : 'Messi da parte (' + daParte.length + ')',
        onclick: function () {
          mostraArchivio = !mostraArchivio;
          render(document.getElementById('search').value.trim().toLowerCase());
          window.scrollTo(0, 0);
        },
      }));
    }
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

  // Togliere un prodotto dal catalogo: tre strade diverse, perché le
  // conseguenze lo sono. Un prodotto mai comprato si elimina e basta. Uno
  // con uno storico di acquisti no: cancellarlo porterebbe via le sue spese
  // e cambierebbe i totali dei mesi passati. Quello si mette da parte.
  function aggiungiComandiFineVita(content, product, chiudi) {
    if (product.archived_at) {
      var btnRiprendi = el('button', {
        class: 'btn btn-secondary',
        style: 'margin-top:12px',
        text: 'Rimetti nel catalogo',
      });
      btnRiprendi.addEventListener('click', async function () {
        busy(btnRiprendi, true);
        var res = await sb.from('products').update({ archived_at: null }).eq('id', product.id);
        if (res.error) {
          toast('Non è stato possibile rimetterlo: ' + res.error.message, true);
          busy(btnRiprendi, false);
          return;
        }
        chiudi();
        toast('"' + product.name + '" è tornato nel catalogo');
        await ricaricaEDisegna();
      });
      content.appendChild(btnRiprendi);
      content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:8px' },
        'Messo da parte il ' + fmtDate(product.archived_at) + '. Le sue spese sono sempre contate nelle statistiche.'));
      return;
    }

    if (activeProductIds[product.id]) {
      content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:14px' },
        'Per toglierlo dal catalogo, rimuovilo prima dalla lista della spesa.'));
      return;
    }

    var haStorico = !!acquistati[product.id];

    var btn = el('button', {
      class: 'btn btn-danger',
      style: 'margin-top:12px',
      text: haStorico ? 'Metti da parte' : 'Elimina dal catalogo',
    });
    btn.addEventListener('click', async function () {
      if (btn.dataset.confirm !== 'yes') {
        btn.dataset.confirm = 'yes';
        btn.textContent = 'Sicuro? Tocca di nuovo';
        btn.classList.add('btn-danger-armed');
        return;
      }
      busy(btn, true);
      var res;
      if (haStorico) {
        res = await sb.from('products')
          .update({ archived_at: new Date().toISOString() })
          .eq('id', product.id);
      } else {
        res = await sb.from('products').delete().eq('id', product.id);
      }
      if (res.error) {
        // 23503 = qualcuno lo sta ancora usando (una richiesta vecchia, una
        // spesa registrata nel frattempo): si mette da parte invece di perderlo
        if (res.error.code === '23503') {
          var ripiego = await sb.from('products')
            .update({ archived_at: new Date().toISOString() })
            .eq('id', product.id);
          if (!ripiego.error) {
            chiudi();
            toast('"' + product.name + '" risulta usato in una spesa: l\'ho messo da parte invece di eliminarlo');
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
      toast(haStorico
        ? '"' + product.name + '" messo da parte'
        : '"' + product.name + '" eliminato');
      await ricaricaEDisegna();
    });
    content.appendChild(btn);

    content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:8px' },
      haStorico
        ? 'Lo hai già comprato, quindi non si elimina: sparisce dal catalogo e dalla ricerca, ma le sue spese restano nelle statistiche.'
        : 'Non lo hai mai comprato: viene eliminato davvero, con la sua foto.'));
  }

  async function ricaricaEDisegna() {
    try {
      await reloadData();
      // Svuotato il ripostiglio, non si resta a guardarlo vuoto
      if (mostraArchivio && !products.some(function (p) { return p.archived_at; })) {
        mostraArchivio = false;
      }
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
