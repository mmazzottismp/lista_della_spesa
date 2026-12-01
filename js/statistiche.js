// Statistiche: torta per categoria di prodotto nel periodo scelto.
// I totali li calcola il database (funzione stats_by_category): una query
// diretta su purchases si fermerebbe in silenzio a 1000 righe, falsando
// i totali di un anno intero.

(function () {
  var categories = [];
  var chart = null;
  var currentPeriod = 'month';

  var PERIODS = [
    { id: 'month', label: 'Questo mese' },
    { id: 'prev-month', label: 'Mese scorso' },
    { id: '3months', label: 'Ultimi 3 mesi' },
    { id: 'year', label: 'Quest\'anno' },
    { id: 'custom', label: 'Personalizzato' },
  ];

  async function init() {
    var user = await requireAuth();
    if (!user) return;

    renderHeader('📊 Statistiche', '');
    renderTabbar('statistiche');
    try {
      var profiles = await getProfiles();
      setHeaderUser(profiles[user.id] || '');
      categories = await getCategories();
      renderChips();
      document.getElementById('from').addEventListener('change', maybeReloadCustom);
      document.getElementById('to').addEventListener('change', maybeReloadCustom);
      await reload();
    } catch (e) {
      renderErrorState(
        document.getElementById('stats-area'),
        'Impossibile caricare le statistiche. Controlla la connessione.',
        function () { init(); }
      );
    }
  }

  function renderChips() {
    var wrap = document.getElementById('chips');
    clearNode(wrap);
    PERIODS.forEach(function (p) {
      wrap.appendChild(el('button', {
        class: 'chip' + (p.id === currentPeriod ? ' chip-active' : ''),
        text: p.label,
        onclick: function () {
          currentPeriod = p.id;
          renderChips();
          document.getElementById('custom-range').classList.toggle('visible', p.id === 'custom');
          if (p.id !== 'custom') reload();
          else maybeReloadCustom();
        },
      }));
    });
  }

  function maybeReloadCustom() {
    if (currentPeriod !== 'custom') return;
    var from = document.getElementById('from').value;
    var to = document.getElementById('to').value;
    if (!from || !to) return;
    if (from > to) {
      toast('La data iniziale è successiva a quella finale', true);
      return;
    }
    reload();
  }

  // Intervallo [from, to] compreso, come stringhe YYYY-MM-DD in ora locale
  function periodRange() {
    var now = new Date();
    var y = now.getFullYear();
    var m = now.getMonth();
    function iso(d) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    if (currentPeriod === 'month') {
      return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    }
    if (currentPeriod === 'prev-month') {
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    }
    if (currentPeriod === '3months') {
      return { from: iso(new Date(y, m - 2, 1)), to: iso(new Date(y, m + 1, 0)) };
    }
    if (currentPeriod === 'year') {
      return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) };
    }
    return {
      from: document.getElementById('from').value,
      to: document.getElementById('to').value,
    };
  }

  async function reload() {
    var range = periodRange();
    if (!range.from || !range.to) return;
    pageLoading(true);
    try {
      var res = await sb.rpc('stats_by_category', { p_from: range.from, p_to: range.to });
      if (res.error) throw res.error;

      // Le spese del periodo, una riga per scontrino: servono sia per il
      // conteggio, sia per poterne cancellare una sbagliata.
      var tripsRes = await sb.from('trips')
        .select('id, shopped_at, store, receipt_total, receipt_photo_path')
        .gte('shopped_at', range.from)
        .lte('shopped_at', range.to)
        .order('shopped_at', { ascending: false });
      var trips = tripsRes.error ? [] : tripsRes.data;

      renderStats(res.data || [], range, trips);
    } catch (e) {
      renderErrorState(
        document.getElementById('stats-area'),
        'Impossibile caricare le statistiche: ' + (e.message || e),
        function () { reload(); }
      );
    }
    pageLoading(false);
  }

  function renderStats(rowsRaw, range, trips) {
    var area = document.getElementById('stats-area');
    clearNode(area);

    if (rowsRaw.length === 0) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '📊' }),
        el('div', { text: 'Nessuna spesa registrata nel periodo ' + fmtDate(range.from) + ' – ' + fmtDate(range.to) + '.' })
      ));
      // Anche senza importi possono esserci spese da zero euro da cancellare
      if (trips && trips.length) area.appendChild(tripsSection(trips));
      return;
    }

    var totalCents = 0;
    var itemCount = 0;
    var rows = rowsRaw.map(function (r) {
      var cents = toCents(Number(r.total));
      totalCents += cents;
      itemCount += Number(r.item_count);
      return { cat: categoryById(categories, r.category_id), cents: cents };
    }).sort(function (a, b) { return b.cents - a.cents; });

    var total = totalCents / 100;

    // Riepilogo
    var tripCount = trips ? trips.length : null;
    var spese = tripCount === null ? '' : ' in ' + tripCount + (tripCount === 1 ? ' spesa' : ' spese');
    var articoli = itemCount + (itemCount === 1 ? ' articolo' : ' articoli');
    area.appendChild(el('div', { class: 'stats-card' },
      el('div', { class: 'stats-total', text: fmtEuro(total) }),
      el('div', { class: 'stats-sub', text: articoli + spese + ', dal ' + fmtDate(range.from) + ' al ' + fmtDate(range.to) })
    ));

    // Torta, con la percentuale scritta dentro le fette che la reggono:
    // una campitura senza numeri non dice niente.
    var canvas = el('canvas', { id: 'pie' });
    area.appendChild(el('div', { class: 'stats-card' }, el('div', { class: 'chart-wrap' }, canvas)));
    if (chart) chart.destroy();

    var etichetteDentro = {
      id: 'etichetteDentro',
      afterDatasetsDraw: function (c) {
        var ctx = c.ctx;
        var meta = c.getDatasetMeta(0);
        meta.data.forEach(function (fetta, i) {
          var pct = totalCents > 0 ? Math.round(rows[i].cents / totalCents * 100) : 0;
          if (pct < 8) return; // sotto questa fetta il numero non ci sta
          var p = fetta.tooltipPosition();
          ctx.save();
          ctx.font = '700 15px Archivo, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = insegnaChiara(rows[i].cat.color) ? '#19271F' : '#FFFFFF';
          ctx.fillText(pct + '%', p.x, p.y);
          ctx.restore();
        });
      },
    };

    chart = new Chart(canvas, {
      type: 'pie',
      data: {
        labels: rows.map(function (r) { return r.cat.name; }),
        datasets: [{
          data: rows.map(function (r) { return r.cents / 100; }),
          backgroundColor: rows.map(function (r) { return r.cat.color; }),
          borderColor: '#FFFFFF',
          borderWidth: 2,
        }],
      },
      options: {
        animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : undefined,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var pct = totalCents > 0 ? Math.round(toCents(ctx.parsed) / totalCents * 100) : 0;
                return ' ' + fmtEuro(ctx.parsed) + ' (' + pct + '%)';
              },
            },
          },
        },
      },
      plugins: [etichetteDentro],
    });

    // Dettaglio per categoria
    var legend = el('div', { class: 'stats-card' });
    rows.forEach(function (r) {
      var pct = totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0;
      legend.appendChild(el('div', { class: 'legend-row' },
        el('span', { class: 'cat-dot', style: 'background:' + r.cat.color }),
        el('span', { text: r.cat.name }),
        el('span', { class: 'amount', text: fmtEuro(r.cents / 100) }),
        el('span', { class: 'pct', text: pct + '%' })
      ));
    });
    area.appendChild(legend);

    // Le singole spese, da cui si cancella quella sbagliata
    if (trips && trips.length) area.appendChild(tripsSection(trips));
  }

  // ---------- Spese del periodo ----------
  function tripsSection(trips) {
    var card = el('div', { class: 'stats-card' });
    card.appendChild(el('h2', { class: 'card-title', text: 'Spese del periodo' }));
    card.appendChild(el('p', { class: 'stats-sub', text: 'Tocca una spesa per vederne il dettaglio o cancellarla.' }));
    trips.forEach(function (t) {
      card.appendChild(el('button', {
        class: 'trip-row',
        type: 'button',
        onclick: function () { openTripModal(t); },
      },
        el('span', { class: 'trip-date', text: fmtDate(t.shopped_at) }),
        el('span', { class: 'trip-store', text: t.store || 'senza negozio' }),
        el('span', { class: 'trip-amount', text: '›' })
      ));
    });
    return card;
  }

  async function openTripModal(trip) {
    var content = el('div', {});
    content.appendChild(el('h2', { text: 'Spesa del ' + fmtDate(trip.shopped_at) }));
    if (trip.store) content.appendChild(el('p', { class: 'stats-sub', text: trip.store }));

    var listBox = el('div', { class: 'trip-detail' }, el('p', { class: 'stats-sub', text: 'Carico gli articoli…' }));
    content.appendChild(listBox);

    if (trip.receipt_photo_path) {
      var img = el('img', { class: 'photo-preview', alt: 'Scontrino' });
      content.appendChild(img);
      applyPhoto(img, trip.receipt_photo_path);
    }

    var btnDelete = el('button', { class: 'btn btn-danger', text: 'Cancella questa spesa' });
    var btnClose = el('button', { class: 'btn btn-secondary', text: 'Chiudi' });
    content.appendChild(el('div', { class: 'modal-actions' }, btnClose, btnDelete));
    var backdrop = showModal(content);
    btnClose.addEventListener('click', function () { backdrop.remove(); });

    // Dettaglio articoli della spesa
    var detail = await sb.from('purchases')
      .select('price, products(name)')
      .eq('trip_id', trip.id);
    clearNode(listBox);
    if (detail.error) {
      listBox.appendChild(el('p', { class: 'stats-sub', text: 'Dettaglio non disponibile.' }));
    } else {
      var somma = 0;
      detail.data.forEach(function (p) {
        somma += toCents(Number(p.price));
        listBox.appendChild(el('div', { class: 'legend-row' },
          el('span', { text: p.products ? p.products.name : 'articolo' }),
          el('span', { class: 'amount', text: fmtEuro(p.price) })
        ));
      });
      listBox.appendChild(el('div', { class: 'checkout-total' },
        el('span', { text: 'Totale' }),
        el('span', { text: fmtEuro(somma / 100) })
      ));
    }

    btnDelete.addEventListener('click', async function () {
      if (btnDelete.dataset.confirm !== 'yes') {
        // Prima pressione: si chiede conferma sul pulsante stesso, senza
        // finestre di sistema che su iOS si possono bloccare.
        btnDelete.dataset.confirm = 'yes';
        btnDelete.textContent = 'Sicuro? Tocca di nuovo per cancellare';
        btnDelete.classList.add('btn-danger-armed');
        return;
      }
      busy(btnDelete, true);
      var photoPath = trip.receipt_photo_path;
      var res = await sb.from('trips').delete().eq('id', trip.id);
      if (res.error) {
        toast('Non è stato possibile cancellare: ' + res.error.message, true);
        busy(btnDelete, false);
        return;
      }
      await removePhoto(photoPath);
      backdrop.remove();
      toast('Spesa cancellata');
      reload();
    });
  }

  init();
})();
