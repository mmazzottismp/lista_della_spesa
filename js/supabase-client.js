// Client Supabase condiviso da tutte le pagine.
// Richiede: config.js e la libreria supabase-js (CDN) caricati prima.

var sb = null;

function configIsMissing() {
  return (
    typeof APP_CONFIG === 'undefined' ||
    APP_CONFIG.SUPABASE_URL.indexOf('INSERIRE') !== -1 ||
    APP_CONFIG.SUPABASE_PUBLISHABLE_KEY.indexOf('INSERIRE') !== -1
  );
}

function showSetupNotice() {
  document.body.innerHTML = '';
  var box = document.createElement('div');
  box.className = 'setup-notice';
  var h = document.createElement('h2');
  h.textContent = 'App non ancora configurata';
  var p = document.createElement('p');
  p.textContent =
    'Compilare js/config.js con URL e chiave publishable del progetto ' +
    'Supabase (istruzioni nel README della repo).';
  box.appendChild(h);
  box.appendChild(p);
  document.body.appendChild(box);
}

if (!configIsMissing()) {
  sb = supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_PUBLISHABLE_KEY);
}

// Pagine protette: senza sessione si torna al login.
// Restituisce l'utente autenticato, oppure null (dopo aver avviato il redirect).
async function requireAuth() {
  if (configIsMissing()) {
    showSetupNotice();
    return null;
  }
  var res = await sb.auth.getSession();
  var session = res.data ? res.data.session : null;
  if (!session) {
    window.location.replace('./login.html');
    return null;
  }
  return session.user;
}

async function doLogout() {
  if (sb) {
    await sb.auth.signOut();
  }
  window.location.replace('./login.html');
}
