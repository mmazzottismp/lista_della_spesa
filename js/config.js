// Configurazione dell'app — da compilare dopo aver creato il progetto Supabase.
// Dove trovare i valori: dashboard Supabase → Project Settings → API Keys.
//
// La chiave "publishable" è PENSATA per stare nel codice pubblico
// (https://supabase.com/docs/guides/api/api-keys): i dati sono protetti
// dalla Row Level Security, non dalla segretezza di questa chiave.
// La chiave "secret" (sb_secret_...) NON va MAI messa qui.
const APP_CONFIG = {
  SUPABASE_URL: 'https://khvsvcctuejdtzycymnz.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_lfZM3u9oTOrYqvHqs_bOHQ_kquff-Nj',

  // Recupero password via email. Tenerlo false finché il progetto Supabase
  // non ha un servizio di posta proprio: quello incluso scrive SOLO agli
  // indirizzi dei membri del progetto e rifiuta tutti gli altri
  // (https://supabase.com/docs/guides/auth/auth-smtp). Con false, la pagina
  // "password dimenticata" spiega cosa fare invece di provarci e fallire.
  EMAIL_RECOVERY_ENABLED: false,

  // Identifica questa app presso i servizi di notifica di Apple e Google.
  // È pubblica per necessità: sta nel codice del sito. La metà privata
  // vive solo fra i segreti di Supabase e non va messa qui.
  VAPID_PUBLIC_KEY: 'BLqc-OuEnnH616ajLO4EM_qIpZ1k-90_2p48WWiNEc-vkH6GmopLIKWwTY0SBG0kOgfP31mA5QsBcs4rzUM3xvQ',
};
