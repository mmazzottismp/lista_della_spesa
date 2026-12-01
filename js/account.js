// Pagina dell'accesso personale: cambiare la propria password ed uscire.
// Serve anche come approdo del link di recupero via email: in quel caso
// Supabase apre una sessione temporanea e qui si imposta la password nuova.

(function () {
  var MIN_PASSWORD = 8;
  var arrivoDaRecupero = false;

  async function init() {
    if (configIsMissing()) { showSetupNotice(); return; }

    // Il link di recupero porta con sé un permesso temporaneo: la libreria lo
    // riconosce da sola e annuncia PASSWORD_RECOVERY. Va intercettato subito,
    // prima di chiedere la sessione.
    sb.auth.onAuthStateChange(function (event) {
      if (event === 'PASSWORD_RECOVERY') {
        arrivoDaRecupero = true;
        render(null);
      }
    });

    var res = await sb.auth.getSession();
    var session = res.data ? res.data.session : null;

    if (!session) {
      // Nessuna sessione: o si è arrivati qui per sbaglio, o il link è scaduto
      renderHeader('🔑 Accesso', '');
      render(null, true);
      return;
    }

    renderHeader('🔑 Il tuo accesso', '');
    renderTabbar('');
    var profiles = {};
    try { profiles = await getProfiles(); } catch (e) { /* si mostra l'email */ }
    render(session.user, false, profiles[session.user.id]);
  }

  function render(user, linkNonValido, displayName) {
    var area = document.getElementById('account-area');
    clearNode(area);

    if (linkNonValido) {
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '⏳' }),
        el('div', { text: 'Il link non è più valido, oppure sei arrivato qui senza aver fatto l\'accesso.' }),
        el('div', { style: 'margin-top:18px' },
          el('button', { class: 'btn', text: 'Vai all\'accesso', onclick: function () { window.location.href = './login.html'; } }))
      ));
      return;
    }

    if (arrivoDaRecupero) {
      area.appendChild(el('p', { class: 'stats-sub', text: 'Scegli la tua nuova password. Da qui in avanti userai questa per entrare.' }));
    } else if (user) {
      area.appendChild(el('div', { class: 'stats-card' },
        el('div', { class: 'stats-total', style: 'font-size:1.2rem', text: displayName || user.email }),
        el('div', { class: 'stats-sub', text: user.email })
      ));
      area.appendChild(el('h2', { class: 'card-title', style: 'margin-top:20px', text: 'Cambia la password' }));
    }

    var nuova = el('input', { type: 'password', autocomplete: 'new-password' });
    var conferma = el('input', { type: 'password', autocomplete: 'new-password' });
    var btn = el('button', { class: 'btn', text: 'Salva la nuova password' });

    area.appendChild(el('div', { class: 'field field-required' },
      el('label', { text: 'Nuova password (almeno ' + MIN_PASSWORD + ' caratteri)' }), nuova));
    area.appendChild(el('div', { class: 'field field-required' },
      el('label', { text: 'Ripetila, per sicurezza' }), conferma));
    area.appendChild(btn);

    btn.addEventListener('click', async function () {
      var p1 = nuova.value;
      var p2 = conferma.value;
      if (p1.length < MIN_PASSWORD) {
        toast('La password deve avere almeno ' + MIN_PASSWORD + ' caratteri', true);
        nuova.focus();
        return;
      }
      if (p1 !== p2) {
        toast('Le due password non coincidono', true);
        conferma.focus();
        return;
      }
      busy(btn, true);
      var res = await sb.auth.updateUser({ password: p1 });
      if (res.error) {
        toast('Non è stato possibile cambiarla: ' + res.error.message, true);
        busy(btn, false);
        return;
      }
      nuova.value = '';
      conferma.value = '';
      busy(btn, false);
      toast('Password cambiata');
      if (arrivoDaRecupero) {
        setTimeout(function () { window.location.replace('./index.html'); }, 1200);
      }
    });

    if (user && !arrivoDaRecupero) {
      var esci = el('button', {
        class: 'btn btn-secondary',
        style: 'margin-top:22px',
        text: 'Esci da questo telefono',
        onclick: function () { doLogout(); },
      });
      area.appendChild(esci);
      area.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:8px' },
        'Uscendo dovrai reinserire email e password la prossima volta.'));
    }
  }

  init();
})();
