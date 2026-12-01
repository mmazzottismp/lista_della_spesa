// Gestione delle categorie dall'app: aggiungere, modificare, riordinare,
// eliminare. Prima servivano il pannello del database e una query a mano.

(function () {
  var categories = [];
  var usage = {}; // quanti prodotti usano ciascuna categoria

  // Colori già distinti fra loro e leggibili anche da chi confonde
  // rosso e verde: sono quelli che diventano le fette della torta.
  // Gli stessi colori della scala verificata: hanno tutti abbastanza
  // contrasto per il testo sopra e non si confondono fra loro.
  // Lo strumento che lo controlla è in design/verifica-colori.js
  var PALETTE = [
    '#469535', '#A95B12', '#E7A400', '#B72A22', '#825423', '#CB3E7A',
    '#723C98', '#1C5FA9', '#009285', '#4BB4DB', '#A52B7E', '#2E5F75',
    '#F28837', '#7F9779',
  ];

  async function init() {
    var user = await requireAuth();
    if (!user) return;
    renderHeader('🎨 Categorie', '');
    renderTabbar('catalogo');
    document.getElementById('btn-new').addEventListener('click', function () { openModal(null); });
    await load();
  }

  async function load() {
    pageLoading(true);
    try {
      var res = await sb.from('categories').select('*').order('sort_order');
      if (res.error) throw res.error;
      categories = res.data;

      // Anche i prodotti messi da parte tengono occupata la categoria: il
      // database non lascia cancellarne una finché qualcuno la usa.
      var prods = await sb.from('products').select('category_id');
      usage = {};
      if (!prods.error) {
        prods.data.forEach(function (p) {
          usage[p.category_id] = (usage[p.category_id] || 0) + 1;
        });
      }
      render();
    } catch (e) {
      renderErrorState(document.getElementById('cat-area'),
        'Impossibile caricare le categorie. Controlla la connessione.',
        function () { load(); });
    }
    pageLoading(false);
  }

  function render() {
    var area = document.getElementById('cat-area');
    clearNode(area);

    categories.forEach(function (cat, i) {
      var count = usage[cat.id] || 0;
      area.appendChild(el('div', { class: 'cat-row', style: '--cat:' + cat.color },
        el('span', { class: 'cat-emoji', text: cat.emoji }),
        el('button', {
          class: 'cat-name',
          type: 'button',
          onclick: function () { openModal(cat); },
        },
          el('span', { class: 'nm', text: cat.name }),
          el('span', { class: 'sub', text: count === 0 ? 'nessun prodotto' : count === 1 ? '1 prodotto' : count + ' prodotti' })
        ),
        el('button', {
          class: 'cat-move', type: 'button', text: '↑',
          'aria-label': 'Sposta ' + cat.name + ' in alto',
          disabled: i === 0 ? 'disabled' : null,
          onclick: function () { move(i, -1); },
        }),
        el('button', {
          class: 'cat-move', type: 'button', text: '↓',
          'aria-label': 'Sposta ' + cat.name + ' in basso',
          disabled: i === categories.length - 1 ? 'disabled' : null,
          onclick: function () { move(i, 1); },
        })
      ));
    });
  }

  // Scambia due categorie di posto, scrivendo i nuovi valori d'ordine.
  async function move(index, delta) {
    var other = index + delta;
    if (other < 0 || other >= categories.length) return;
    var a = categories[index];
    var b = categories[other];
    var ordA = a.sort_order;
    var ordB = b.sort_order;
    // Se due categorie hanno lo stesso valore d'ordine lo scambio non
    // sposterebbe niente: si rinumera dando a ciascuna un valore distinto.
    if (ordA === ordB) {
      ordA = index * 10;
      ordB = other * 10;
    }
    pageLoading(true);
    var r1 = await sb.from('categories').update({ sort_order: ordB }).eq('id', a.id);
    var r2 = await sb.from('categories').update({ sort_order: ordA }).eq('id', b.id);
    pageLoading(false);
    if (r1.error || r2.error) {
      toast('Non è stato possibile riordinare', true);
      return;
    }
    await load();
  }

  function openModal(cat) {
    var isNew = !cat;
    var content = el('div', {});
    content.appendChild(el('h2', { text: isNew ? 'Nuova categoria' : 'Modifica categoria' }));

    var name = el('input', { type: 'text', value: cat ? cat.name : '', placeholder: 'es. Pasta e riso' });
    var emoji = el('input', {
      type: 'text', value: cat ? cat.emoji : '🛒', maxlength: '4',
      class: 'emoji-input', 'aria-label': 'Emoji della categoria',
    });

    content.appendChild(el('div', { class: 'field field-required' }, el('label', { text: 'Nome' }), name));
    content.appendChild(el('div', { class: 'field' },
      el('label', { text: 'Emoji (usa la tastiera emoji del telefono)' }), emoji));

    // Tavolozza: il colore della fetta nella torta
    var chosen = cat ? cat.color : PALETTE[categories.length % PALETTE.length];
    var swatches = el('div', { class: 'palette' });
    PALETTE.forEach(function (c) {
      var b = el('button', {
        class: 'swatch' + (c === chosen ? ' swatch-on' : ''),
        type: 'button',
        style: 'background:' + c,
        'aria-label': 'Colore ' + c,
        onclick: function () {
          chosen = c;
          swatches.querySelectorAll('.swatch').forEach(function (s) { s.classList.remove('swatch-on'); });
          b.classList.add('swatch-on');
        },
      });
      swatches.appendChild(b);
    });
    content.appendChild(el('div', { class: 'field' },
      el('label', { text: 'Colore nella torta delle statistiche' }), swatches));

    var btnSave = el('button', { class: 'btn', text: isNew ? 'Crea categoria' : 'Salva' });
    var actions = el('div', { class: 'modal-actions' },
      el('button', { class: 'btn btn-secondary', text: 'Annulla', onclick: function () { backdrop.remove(); } }),
      btnSave);
    content.appendChild(actions);

    // L'eliminazione compare solo quando è possibile: una categoria
    // ancora usata dai prodotti il database si rifiuta di cancellarla.
    if (!isNew) {
      var count = usage[cat.id] || 0;
      if (count === 0) {
        var btnDel = el('button', { class: 'btn btn-danger', text: 'Elimina categoria', style: 'margin-top:10px' });
        btnDel.addEventListener('click', async function () {
          if (btnDel.dataset.confirm !== 'yes') {
            btnDel.dataset.confirm = 'yes';
            btnDel.textContent = 'Sicuro? Tocca di nuovo per eliminare';
            btnDel.classList.add('btn-danger-armed');
            return;
          }
          busy(btnDel, true);
          var res = await sb.from('categories').delete().eq('id', cat.id);
          if (res.error) {
            toast('Non è stato possibile eliminare: ' + res.error.message, true);
            busy(btnDel, false);
            return;
          }
          backdrop.remove();
          toast('Categoria eliminata');
          await load();
        });
        content.appendChild(btnDel);
      } else {
        content.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:12px' },
          count === 1
            ? 'Per eliminarla, sposta prima altrove il prodotto che la usa, dalla pagina Catalogo.'
            : 'Per eliminarla, sposta prima altrove i ' + count + ' prodotti che la usano, dalla pagina Catalogo.'));
      }
    }

    var backdrop = showModal(content);

    btnSave.addEventListener('click', async function () {
      var nameVal = name.value.trim();
      if (!nameVal) { toast('Il nome è obbligatorio', true); return; }
      var emojiVal = emoji.value.trim() || '🛒';
      busy(btnSave, true);
      var res;
      if (isNew) {
        // In fondo all'elenco, lasciando spazio per inserimenti futuri
        var maxOrder = categories.reduce(function (m, c) { return Math.max(m, c.sort_order); }, 0);
        res = await sb.from('categories').insert({
          name: nameVal, emoji: emojiVal, color: chosen, sort_order: maxOrder + 10,
        });
      } else {
        res = await sb.from('categories').update({
          name: nameVal, emoji: emojiVal, color: chosen,
        }).eq('id', cat.id);
      }
      if (res.error) {
        var msg = res.error.code === '23505'
          ? 'Esiste già una categoria con questo nome'
          : res.error.message;
        toast(msg, true);
        busy(btnSave, false);
        return;
      }
      backdrop.remove();
      toast(isNew ? 'Categoria creata' : 'Categoria aggiornata');
      await load();
    });
  }

  init();
})();
