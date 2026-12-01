// Richiesta del link di recupero password.
// Funziona solo se il progetto Supabase ha un servizio email proprio: quello
// incluso scrive esclusivamente agli indirizzi dei membri del progetto e
// rifiuta tutti gli altri. Finché non è configurato, qui si spiega cosa fare
// invece di far premere un pulsante che non può funzionare.

(function () {
  function init() {
    if (configIsMissing()) { showSetupNotice(); return; }
    var area = document.getElementById('recupera-area');

    var emailAbilitata = typeof APP_CONFIG.EMAIL_RECOVERY_ENABLED !== 'undefined'
      ? APP_CONFIG.EMAIL_RECOVERY_ENABLED
      : false;

    if (!emailAbilitata) {
      renderSenzaEmail(area);
      return;
    }
    renderConEmail(area);
  }

  function tornaAllAccesso() {
    return el('button', {
      class: 'btn btn-secondary',
      style: 'margin-top:10px',
      text: 'Torna all\'accesso',
      onclick: function () { window.location.href = './login.html'; },
    });
  }

  function renderSenzaEmail(area) {
    clearNode(area);
    area.appendChild(el('p', { style: 'text-align:left' },
      'Su questa app il recupero automatico via email non è attivo, perché il servizio ' +
      'di posta incluso scrive solo a chi amministra il progetto.'));
    area.appendChild(el('p', { style: 'text-align:left' },
      'Chiedi a chi gestisce l\'app di reimpostarti la password: ci mette un minuto, ' +
      'e tu rientri subito con quella nuova.'));
    area.appendChild(tornaAllAccesso());
  }

  function renderConEmail(area) {
    clearNode(area);
    area.appendChild(el('p', { style: 'text-align:left' },
      'Scrivi l\'indirizzo con cui entri nell\'app: ti arriva un messaggio con un ' +
      'link per scegliere una password nuova.'));

    var email = el('input', { type: 'email', autocomplete: 'username' });
    var btn = el('button', { class: 'btn', text: 'Mandami il link' });
    area.appendChild(el('div', { class: 'field field-required', style: 'text-align:left' },
      el('label', { text: 'Email' }), email));
    area.appendChild(btn);
    area.appendChild(tornaAllAccesso());

    btn.addEventListener('click', async function () {
      var indirizzo = email.value.trim();
      if (!indirizzo || indirizzo.indexOf('@') === -1) {
        toast('Scrivi un indirizzo email valido', true);
        email.focus();
        return;
      }
      busy(btn, true);
      // Il link riporta alla pagina dell'accesso, che riconosce il permesso
      // temporaneo e fa scegliere la password nuova.
      var ritorno = new URL('./account.html', window.location.href).href;
      var res = await sb.auth.resetPasswordForEmail(indirizzo, { redirectTo: ritorno });
      busy(btn, false);

      if (res.error) {
        var msg = String(res.error.message || '');
        if (msg.toLowerCase().indexOf('not authorized') !== -1) {
          toast('Il servizio di posta rifiuta questo indirizzo: va configurato un servizio email proprio.', true);
        } else if (msg.toLowerCase().indexOf('rate') !== -1) {
          toast('Troppi messaggi in poco tempo: riprova fra un\'ora.', true);
        } else {
          toast('Invio non riuscito: ' + msg, true);
        }
        return;
      }

      // Risposta volutamente identica anche se l'indirizzo non esiste:
      // altrimenti si potrebbe scoprire chi ha un account e chi no.
      clearNode(area);
      area.appendChild(el('div', { class: 'empty-state' },
        el('div', { class: 'big', text: '📬' }),
        el('div', { text: 'Se quell\'indirizzo è registrato, il messaggio è partito. Controlla la posta, anche nella cartella indesiderata.' })
      ));
      area.appendChild(tornaAllAccesso());
    });
  }

  init();
})();
