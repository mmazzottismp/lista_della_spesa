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

      // Quante spese (scontrini) nel periodo: conteggio esatto lato server
      var tripsRes = await sb.from('trips')
        .select('id', { count: 'exact', head: true })
        .gte('shopped_at', range.from)
        .lte('shopped_at', range.to);
      var tripCount = tripsRes.error ? null : tripsRes.count;

      renderStats(res.data || [], range, tripCount);
    } catch (e) {
      renderErrorState(
        document.getElementById('stats-area'),
        'Impossibile caricare le statistiche: ' + (e.message || e),
        function () { reload(); }
      );
    }
    pageLoading(false);
  }

  function renderStats(rowsRaw, range, tripCount) {
    var area = document.getElementById('stats-area');
    clearNode(area);

    if (rowsRaw.length === 0) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '📊' }),
        el('div', { text: 'Nessuna spesa registrata nel periodo ' + fmtDate(range.from) + ' – ' + fmtDate(range.to) + '.' })
      ));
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
    var spese = tripCount === null ? '' : ' in ' + tripCount + (tripCount === 1 ? ' spesa' : ' spese');
    area.appendChild(el('div', { class: 'stats-card' },
      el('div', { class: 'stats-total', text: fmtEuro(total) }),
      el('div', { class: 'stats-sub', text: itemCount + ' articoli' + spese + ', dal ' + fmtDate(range.from) + ' al ' + fmtDate(range.to) })
    ));

    // Torta
    var canvas = el('canvas', { id: 'pie' });
    area.appendChild(el('div', { class: 'stats-card' }, el('div', { class: 'chart-wrap' }, canvas)));
    if (chart) chart.destroy();
    chart = new Chart(canvas, {
      type: 'pie',
      data: {
        labels: rows.map(function (r) { return r.cat.emoji + ' ' + r.cat.name; }),
        datasets: [{
          data: rows.map(function (r) { return r.cents / 100; }),
          backgroundColor: rows.map(function (r) { return r.cat.color; }),
          borderColor: '#faf6f1',
          borderWidth: 2,
        }],
      },
      options: {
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
    });

    // Dettaglio per categoria
    var legend = el('div', { class: 'stats-card' });
    rows.forEach(function (r) {
      var pct = totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0;
      legend.appendChild(el('div', { class: 'legend-row' },
        el('span', { class: 'cat-dot', style: 'background:' + r.cat.color }),
        el('span', { text: r.cat.emoji + ' ' + r.cat.name }),
        el('span', { class: 'amount', text: fmtEuro(r.cents / 100) }),
        el('span', { class: 'pct', text: pct + '%' })
      ));
    });
    area.appendChild(legend);
  }

  init();
})();
