// Pagina di accesso: email + password (utenti creati dal dashboard Supabase).

(function () {
  if (configIsMissing()) {
    showSetupNotice();
    return;
  }

  // Se la sessione c'è già, dritti alla lista.
  sb.auth.getSession().then(function (res) {
    if (res.data && res.data.session) {
      window.location.replace('./index.html');
    }
  });

  var form = document.getElementById('login-form');
  var errorBox = document.getElementById('error');

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    errorBox.style.display = 'none';
    var btn = document.getElementById('btn-login');
    busy(btn, true);
    try {
      var res = await sb.auth.signInWithPassword({
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value,
      });
      if (res.error) {
        errorBox.textContent = 'Accesso non riuscito: controlla email e password.';
        errorBox.style.display = 'block';
        busy(btn, false);
        return;
      }
      window.location.replace('./index.html');
    } catch (e) {
      errorBox.textContent = 'Errore di rete: riprova tra qualche secondo.';
      errorBox.style.display = 'block';
      busy(btn, false);
    }
  });
})();
