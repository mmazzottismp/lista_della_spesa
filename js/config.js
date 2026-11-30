// Configurazione dell'app — da compilare dopo aver creato il progetto Supabase.
// Dove trovare i valori: dashboard Supabase → Project Settings → API Keys.
//
// La chiave "publishable" è PENSATA per stare nel codice pubblico
// (https://supabase.com/docs/guides/api/api-keys): i dati sono protetti
// dalla Row Level Security, non dalla segretezza di questa chiave.
// La chiave "secret" (sb_secret_...) NON va MAI messa qui.
const APP_CONFIG = {
  SUPABASE_URL: 'INSERIRE-URL-PROGETTO', // es. https://abcdefgh.supabase.co
  SUPABASE_PUBLISHABLE_KEY: 'INSERIRE-CHIAVE-PUBLISHABLE', // sb_publishable_...
};
