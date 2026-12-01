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

      renderNotifiche(area, user);
    }
  }


  // ---- Notifiche ----
  // Si accendono con un comando esplicito: su iPhone il permesso si puo'
  // chiedere solo mentre il dito e' ancora sul pulsante, e solo se l'app
  // e' stata aggiunta alla schermata Home.
  async function renderNotifiche(area, user) {
    var box = el('div', { class: 'stats-card', style: 'margin:22px 0 0' });
    box.appendChild(el('h2', { class: 'card-title', text: 'Avvisi quando qualcuno aggiunge qualcosa' }));
    area.appendChild(box);

    var stato;
    try {
      stato = await statoNotifiche();
    } catch (e) {
      stato = { stato: 'non-supportate' };
    }

    if (stato.stato === 'non-supportate') {
      box.appendChild(el('p', { class: 'stats-sub', text: 'Questo telefono non gestisce le notifiche.' }));
      return;
    }
    if (stato.stato === 'serve-installare') {
      box.appendChild(el('p', { class: 'stats-sub',
        text: "Per ricevere gli avvisi su iPhone, aggiungi prima l'app alla schermata Home: tasto Condividi, poi Aggiungi alla schermata Home. Poi torna qui." }));
      return;
    }
    if (stato.stato === 'negato') {
      box.appendChild(el('p', { class: 'stats-sub',
        text: 'Gli avvisi sono stati bloccati per questa app. Si riattivano dalle impostazioni del telefono, alla voce Notifiche.' }));
      return;
    }

    var accese = stato.stato === 'accese';
    var btn = el('button', {
      class: 'btn' + (accese ? ' btn-secondary' : ''),
      text: accese ? 'Spegni gli avvisi' : 'Accendi gli avvisi',
    });
    box.appendChild(btn);
    box.appendChild(el('p', { class: 'stats-sub', style: 'margin-top:8px',
      text: accese
        ? "Ricevi un avviso quando un altro della famiglia aggiunge un prodotto, con il pallino sull'icona."
        : 'Ti avvisano quando un altro della famiglia aggiunge un prodotto. Non ricevi avvisi per quello che aggiungi tu.' }));

    btn.addEventListener('click', async function () {
      busy(btn, true);
      try {
        if (accese) {
          await spegniNotifiche();
          toast('Avvisi spenti');
        } else {
          await accendiNotifiche(user.id);
          toast('Avvisi accesi');
        }
        box.remove();
        await renderNotifiche(area, user);
      } catch (e) {
        toast('Non è stato possibile: ' + (e.message || e), true);
        busy(btn, false);
      }
    });
  }

  init();
})();
