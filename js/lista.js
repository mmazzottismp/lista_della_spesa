// Pagina Lista: la lista della spesa condivisa.
// Tap su una tessera = spuntato (nel carrello) / ri-tap = torna in lista.
// Il pulsante ⋯ apre il dettaglio (commento, foto, rimozione).
// La ricerca aggiunge dal catalogo o crea un prodotto nuovo (categoria obbligatoria).

(function () {
  var currentUser = null;
  var allProducts = [];   // catalogo per la ricerca
  var activeItems = [];   // list_items pending + in_cart, con prodotto annesso
  var categories = [];
  var profiles = {};
  var reloadTimer = null;
  var channel = null;

  // ---------- Avvio ----------
  async function init() {
    currentUser = await requireAuth();
    if (!currentUser) return;

    renderHeader('📝 Lista della spesa', '');
    renderTabbar('lista');
    await loadAll();
    setupSearch();
    subscribeRealtime();
    // iOS sospende la web app in background: al rientro gli aggiornamenti
    // persi non arrivano più, quindi si ricarica dalla rete.
    onPageVisible(refreshQuietly);
  }

  async function loadAll() {
    pageLoading(true);
    try {
      profiles = await getProfiles();
      setHeaderUser(profiles[currentUser.id] || '');
      categories = await getCategories();
      await Promise.all([loadProducts(), loadItems()]);
      renderList();
    } catch (e) {
      renderErrorState(
        document.getElementById('list-area'),
        'Impossibile caricare la lista. Controlla la connessione.',
        function () { loadAll(); }
      );
    }
    pageLoading(false);
  }

  // Ricarica senza velo né messaggi: per realtime e rientro in primo piano
  async function refreshQuietly() {
    try {
      await loadItems();
      renderList();
    } catch (e) {
      // si riprova alla prossima occasione
    }
  }

  async function loadProducts() {
    // I prodotti tolti dal catalogo non compaiono fra i suggerimenti:
    // restano nel database solo perché le loro spese passate non si perdano.
    var res = await sb.from('products')
      .select('id, name, description, category_id, photo_path')
      .is('archived_at', null)
      .order('name');
    if (res.error) throw res.error;
    allProducts = res.data;
  }

  async function loadItems() {
    var res = await sb.from('list_items')
      .select('id, product_id, requested_by, comment, photo_path, quantity, status, requested_at, products(id, name, category_id, photo_path)')
      .in('status', ['pending', 'in_cart'])
      .order('requested_at');
    if (res.error) throw res.error;
    activeItems = res.data;
  }

  // ---------- Rendering ----------
  // Una riga della lista: cassetta da spuntare a sinistra, nome in grande,
  // e sotto chi l'ha chiesto. Tutta la riga è toccabile — al supermercato
  // il pollice non deve centrare un quadratino.
  function rigaFor(item) {
    var product = item.products;
    var cat = categoryById(categories, product.category_id);
    var inCart = item.status === 'in_cart';
    var requester = profiles[item.requested_by];

    var testo = el('span', { class: 'testo' });
    var nome = el('span', { class: 'nome', text: product.name });
    if (item.quantity) {
      nome.appendChild(document.createTextNode(' '));
      nome.appendChild(el('span', { class: 'qta', text: item.quantity }));
    }
    testo.appendChild(nome);
    if (requester) {
      testo.appendChild(el('span', { class: 'meta', text: 'chiesto da ' + requester }));
    }
    if (item.comment) {
      testo.appendChild(el('span', { class: 'nota', text: item.comment }));
    }
    if (item.photo_path) {
      testo.appendChild(el('span', { class: 'meta', text: '📷 con foto' }));
    }

    // La riga è una fila: la parte larga spunta, il cestino a destra toglie.
    // Sono due bersagli separati, nessuno dei due nascosto dietro un gesto.
    var riga = el('div', {
      class: 'riga' + (inCart ? ' presa' : ''),
      style: '--cat:' + cat.color,
      dataset: { itemId: String(item.id) },
    });

    var zonaSpunta = el('button', {
      class: 'zona-spunta',
      type: 'button',
      'aria-label': (inCart ? 'Rimetti in lista ' : 'Segna come preso ') + product.name,
      onclick: function () { toggleItem(item, riga); },
    },
      el('span', { class: 'quadro', text: inCart ? '✓' : '' }),
      testo
    );

    var cestino = el('button', {
      class: 'cestino',
      type: 'button',
      'aria-label': 'Togli ' + product.name + ' dalla lista',
      title: 'Togli dalla lista',
      text: '🗑',
      onclick: function () { chiediConferma(item, riga); },
    });

    riga.appendChild(zonaSpunta);
    riga.appendChild(cestino);

    // Scorciatoia per chi la trova: apre il dettaglio con la foto grande
    if (item.photo_path || item.comment) {
      zonaSpunta.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        openDetailModal(item);
      });
    }

    return riga;
  }

  // Al posto di una finestra: la riga stessa chiede conferma, così si vede
  // quale prodotto si sta togliendo e si annulla con un tocco.
  function chiediConferma(item, riga) {
    if (riga.classList.contains('conferma')) return;
    riga.classList.add('conferma');

    var originale = Array.prototype.slice.call(riga.childNodes);
    clearNode(riga);

    var btnAnnulla = el('button', {
      class: 'conferma-no',
      type: 'button',
      text: 'Annulla',
      onclick: function () {
        riga.classList.remove('conferma');
        clearNode(riga);
        originale.forEach(function (n) { riga.appendChild(n); });
      },
    });

    var btnSi = el('button', {
      class: 'conferma-si',
      type: 'button',
      text: 'Togli dalla lista',
      onclick: async function () {
        btnSi.disabled = true;
        btnAnnulla.disabled = true;
        btnSi.textContent = 'Attendere…';
        var photoPath = item.photo_path;
        var res = await sb.from('list_items').delete().eq('id', item.id);
        if (res.error) {
          toast('Non è stato possibile togliere "' + item.products.name + '": ' + res.error.message, true);
          riga.classList.remove('conferma');
          clearNode(riga);
          originale.forEach(function (n) { riga.appendChild(n); });
          return;
        }
        await removePhoto(photoPath);
        activeItems = activeItems.filter(function (i) { return i.id !== item.id; });
        renderList();
        toast('"' + item.products.name + '" tolto dalla lista');
      },
    });

    riga.appendChild(el('span', { class: 'conferma-testo', text: 'Togliere ' + item.products.name + '?' }));
    riga.appendChild(btnAnnulla);
    riga.appendChild(btnSi);
  }


  function renderList() {
    var area = document.getElementById('list-area');
    clearNode(area);

    var pending = activeItems.filter(function (i) { return i.status === 'pending'; });
    var inCart = activeItems.filter(function (i) { return i.status === 'in_cart'; });

    if (pending.length === 0 && inCart.length === 0) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '🧺' }),
        el('div', { text: 'Lista vuota. Cerca un prodotto qui sopra per aggiungerlo.' })
      ));
    }

    // Un banco per categoria, nell'ordine in cui si gira il supermercato
    categories.forEach(function (cat) {
      var itemsInCat = pending.filter(function (i) { return i.products.category_id === cat.id; });
      if (itemsInCat.length === 0) return;
      area.appendChild(el('div', {
        class: 'reparto' + (insegnaChiara(cat.color) ? ' chiaro' : ''),
        style: '--cat:' + cat.color,
      },
        el('span', { text: cat.name }),
        el('span', { class: 'n', text: String(itemsInCat.length) })
      ));
      itemsInCat.forEach(function (item) { area.appendChild(rigaFor(item)); });
    });

    // Quello che è già nel carrello, in fondo
    if (inCart.length > 0) {
      area.appendChild(el('div', { class: 'cart-header' },
        el('span', { text: 'Nel carrello' }),
        el('span', { class: 'n', text: String(inCart.length) })
      ));
      inCart.forEach(function (item) { area.appendChild(rigaFor(item)); });
    }

    // Il pallino sull'icona si spegne qui: la lista l'hai appena vista,
    // tenerlo acceso sarebbe un avviso che non avvisa piu' di niente.
    if (typeof azzeraPallino === 'function') azzeraPallino();

    // La barra di chiusura, con sotto lo spazio per non coprire l'ultima riga
    var oldFab = document.getElementById('fab-checkout');
    if (oldFab) oldFab.remove();
    if (inCart.length > 0) {
      document.body.appendChild(el('button', {
        id: 'fab-checkout',
        class: 'fab',
        onclick: function () { window.location.href = './spesa.html'; },
      },
        el('span', { text: 'Chiudi la spesa' }),
        el('span', { text: inCart.length + (inCart.length === 1 ? ' articolo' : ' articoli') })
      ));
      document.body.style.paddingBottom = '172px';
    } else {
      document.body.style.paddingBottom = '';
    }
  }

  // ---------- Spunta / de-spunta ----------
  async function toggleItem(item, rigaNode) {
    if (modalIsOpen()) return;
    var newStatus = item.status === 'pending' ? 'in_cart' : 'pending';
    rigaNode.classList.add('in-attesa');
    // L'update è condizionato allo stato di partenza: se un altro telefono
    // è arrivato prima, non tocca niente e ce ne accorgiamo dal .select().
    var res = await sb.from('list_items')
      .update({ status: newStatus })
      .eq('id', item.id)
      .eq('status', item.status)
      .select();
    rigaNode.classList.remove('in-attesa');

    if (res.error) {
      toast('Errore: ' + res.error.message, true);
      return;
    }
    if (!res.data || res.data.length === 0) {
      // Nessuna riga toccata: lo stato sul server è diverso da quello mostrato
      toast('Articolo modificato da un altro telefono, ricarico');
      await refreshQuietly();
      return;
    }
    item.status = newStatus;
    renderList();
  }

  // ---------- Dettaglio richiesta (commento, foto, rimozione) ----------
  function openDetailModal(item) {
    var content = el('div', {});
    content.appendChild(el('h2', { text: item.products.name }));
    var requester = profiles[item.requested_by];
    if (requester) {
      content.appendChild(el('p', { class: 'stats-sub', text: 'Chiesto da ' + requester + ' il ' + fmtDate(item.requested_at) }));
    }
    if (item.quantity) content.appendChild(el('p', { text: 'Quantità: ' + item.quantity }));
    if (item.comment) content.appendChild(el('p', { text: '💬 ' + item.comment }));
    if (item.photo_path) {
      var img = el('img', { class: 'photo-preview', alt: 'Foto della richiesta' });
      content.appendChild(img);
      applyPhoto(img, item.photo_path);
    }
    var btnRemove = el('button', { class: 'btn btn-danger', text: 'Rimuovi dalla lista' });
    var btnClose = el('button', { class: 'btn btn-secondary', text: 'Chiudi' });
    content.appendChild(el('div', { class: 'modal-actions' }, btnClose, btnRemove));

    var backdrop = showModal(content);
    btnClose.addEventListener('click', function () { backdrop.remove(); });
    btnRemove.addEventListener('click', async function () {
      busy(btnRemove, true);
      var photoPath = item.photo_path;
      var res = await sb.from('list_items').delete().eq('id', item.id);
      if (res.error) {
        toast('Errore: ' + res.error.message, true);
        busy(btnRemove, false);
        return;
      }
      await removePhoto(photoPath); // la foto della richiesta non serve più
      backdrop.remove();
      activeItems = activeItems.filter(function (i) { return i.id !== item.id; });
      renderList();
      toast('Rimosso dalla lista');
    });
  }

  // ---------- Ricerca e aggiunta ----------
  function setupSearch() {
    var input = document.getElementById('search');
    var box = document.getElementById('suggestions');

    function hideSuggestions() {
      box.style.display = 'none';
      clearNode(box);
    }

    input.addEventListener('input', function () {
      var typed = input.value.trim();
      var q = typed.toLowerCase();
      clearNode(box);
      if (q.length < 1) { hideSuggestions(); return; }

      var matches = allProducts.filter(function (p) {
        return p.name.toLowerCase().indexOf(q) !== -1;
      }).slice(0, 8);

      matches.forEach(function (p) {
        var cat = categoryById(categories, p.category_id);
        box.appendChild(el('button', {
          class: 'suggestion', type: 'button',
          onclick: function () {
            hideSuggestions();
            input.value = '';
            openAddToListModal(p);
          },
        }, el('span', { text: p.name }),
           el('span', { class: 'sug-cat', style: '--cat:' + cat.color, text: cat.name })));
      });

      var exact = allProducts.some(function (p) { return p.name.toLowerCase() === q; });
      if (!exact) {
        box.appendChild(el('button', {
          class: 'suggestion suggestion-new', type: 'button',
          onclick: function () {
            hideSuggestions();
            openNewProductModal(typed);
            input.value = '';
          },
        }, el('span', { text: '➕' }),
           el('span', { text: 'Crea "' + typed + '"' })));
      }
      box.style.display = 'block';
    });

    document.addEventListener('click', function (ev) {
      if (!box.contains(ev.target) && ev.target !== input) hideSuggestions();
    });
  }

  function hasActiveItem(productId) {
    return activeItems.some(function (i) { return i.product_id === productId; });
  }

  // Modale: aggiungi alla lista un prodotto già in catalogo
  function openAddToListModal(product) {
    if (hasActiveItem(product.id)) {
      toast('"' + product.name + '" è già in lista');
      return;
    }
    var content = el('div', {});
    content.appendChild(el('h2', { text: 'Aggiungi: ' + product.name }));

    var qty = el('input', { type: 'text', placeholder: 'es. 2 confezioni, 1,5 kg' });
    var comment = el('textarea', { placeholder: 'es. quelli della marca solita' });
    var photo = el('input', { type: 'file', accept: 'image/*' });
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Quantità (facoltativa)' }), qty));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Commento (facoltativo)' }), comment));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Foto (facoltativa)' }), photo));

    var btnSave = el('button', { class: 'btn', text: 'Aggiungi alla lista' });
    var btnCancel = el('button', { class: 'btn btn-secondary', text: 'Annulla' });
    content.appendChild(el('div', { class: 'modal-actions' }, btnCancel, btnSave));
    var backdrop = showModal(content);
    btnCancel.addEventListener('click', function () { backdrop.remove(); });

    btnSave.addEventListener('click', async function () {
      busy(btnSave, true);
      var photoPath = null;
      try {
        if (photo.files && photo.files[0]) {
          photoPath = await uploadPhoto(photo.files[0], 'requests');
        }
        var res = await sb.from('list_items').insert({
          product_id: product.id,
          requested_by: currentUser.id,
          quantity: qty.value.trim() || null,
          comment: comment.value.trim() || null,
          photo_path: photoPath,
        });
        if (res.error) {
          if (res.error.code === '23505') throw new Error('"' + product.name + '" è già in lista');
          throw res.error;
        }
      } catch (e) {
        if (photoPath) await removePhoto(photoPath); // la richiesta non è passata
        toast('Errore: ' + (e.message || e), true);
        busy(btnSave, false);
        return;
      }
      // Salvato: da qui in poi un guasto riguarda solo la ricarica
      backdrop.remove();
      toast('"' + product.name + '" aggiunto alla lista');
      await refreshQuietly();
    });
  }

  // Modale: prodotto nuovo (nome + categoria obbligatori) + richiesta in un colpo solo
  function openNewProductModal(prefillName) {
    var content = el('div', {});
    content.appendChild(el('h2', { text: 'Nuovo prodotto' }));

    var name = el('input', { type: 'text', value: prefillName || '' });
    var desc = el('textarea', { placeholder: 'es. marca, formato, dove si trova' });
    var catSelect = el('select', {});
    catSelect.appendChild(el('option', { value: '', text: '— scegli la categoria —' }));
    categories.forEach(function (c) {
      catSelect.appendChild(el('option', { value: String(c.id), text: c.emoji + ' ' + c.name }));
    });
    var prodPhoto = el('input', { type: 'file', accept: 'image/*' });
    var qty = el('input', { type: 'text', placeholder: 'es. 2 confezioni' });
    var comment = el('textarea', { placeholder: 'commento per chi compra' });

    content.appendChild(el('div', { class: 'field field-required' }, el('label', { text: 'Nome' }), name));
    content.appendChild(el('div', { class: 'field field-required' }, el('label', { text: 'Categoria' }), catSelect));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Descrizione (per ritrovarlo domani)' }), desc));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Foto del prodotto (facoltativa)' }), prodPhoto));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Quantità (facoltativa)' }), qty));
    content.appendChild(el('div', { class: 'field' }, el('label', { text: 'Commento (facoltativo)' }), comment));

    var btnSave = el('button', { class: 'btn', text: 'Crea e aggiungi alla lista' });
    var btnCancel = el('button', { class: 'btn btn-secondary', text: 'Annulla' });
    content.appendChild(el('div', { class: 'modal-actions' }, btnCancel, btnSave));
    var backdrop = showModal(content);
    btnCancel.addEventListener('click', function () { backdrop.remove(); });

    btnSave.addEventListener('click', async function () {
      var nameVal = name.value.trim();
      if (!nameVal) { toast('Il nome è obbligatorio', true); return; }
      if (!catSelect.value) { toast('La categoria è obbligatoria', true); return; }
      busy(btnSave, true);
      var photoPath = null;
      try {
        if (prodPhoto.files && prodPhoto.files[0]) {
          photoPath = await uploadPhoto(prodPhoto.files[0], 'products');
        }
        var prodRes = await sb.from('products').insert({
          name: nameVal,
          description: desc.value.trim() || null,
          category_id: Number(catSelect.value),
          photo_path: photoPath,
          created_by: currentUser.id,
        }).select().single();

        if (prodRes.error) {
          // Il nome esiste già. Due casi, e nessuno dei due è un vicolo cieco:
          // o qualcuno l'ha creato da un altro telefono, oppure era stato
          // tolto dal catalogo e vive ancora nel database per le sue spese
          // passate. In quel caso lo si rimette in circolazione.
          if (prodRes.error.code === '23505') {
            if (photoPath) await removePhoto(photoPath);
            var tolto = await sb.from('products')
              .select('id, name, description, category_id, photo_path, archived_at')
              .ilike('name', nameVal)
              .limit(1);
            var trovato = (!tolto.error && tolto.data && tolto.data[0]) ? tolto.data[0] : null;

            if (trovato && trovato.archived_at) {
              var risveglio = await sb.from('products')
                .update({ archived_at: null, category_id: Number(catSelect.value) })
                .eq('id', trovato.id);
              if (risveglio.error) {
                toast('Errore: ' + risveglio.error.message, true);
                busy(btnSave, false);
                return;
              }
              trovato.archived_at = null;
            }

            await loadProducts();
            backdrop.remove();
            if (trovato) {
              toast('"' + trovato.name + '" era già nel catalogo: completa la richiesta');
              openAddToListModal(trovato);
            } else {
              toast('"' + nameVal + '" esiste già nel catalogo', true);
            }
            return;
          }
          throw prodRes.error;
        }

        var itemRes = await sb.from('list_items').insert({
          product_id: prodRes.data.id,
          requested_by: currentUser.id,
          quantity: qty.value.trim() || null,
          comment: comment.value.trim() || null,
        });
        if (itemRes.error && itemRes.error.code !== '23505') throw itemRes.error;
      } catch (e) {
        if (photoPath) await removePhoto(photoPath);
        toast('Errore: ' + (e.message || e), true);
        busy(btnSave, false);
        return;
      }
      backdrop.remove();
      toast('"' + nameVal + '" creato e aggiunto alla lista');
      try {
        await Promise.all([loadProducts(), loadItems()]);
        renderList();
      } catch (e) {
        // salvato comunque: si rivedrà alla prossima apertura
      }
    });
  }

  // ---------- Aggiornamento in tempo reale dagli altri telefoni ----------
  function subscribeRealtime() {
    channel = sb.channel('list-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'list_items' }, function () {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(refreshQuietly, 400);
      })
      .subscribe(function (status) {
        // Vale al primo collegamento e a ogni riaggancio dopo una caduta:
        // gli eventi persi mentre si era scollegati non arrivano mai.
        if (status === 'SUBSCRIBED') refreshQuietly();
      });
  }

  init();
})();
