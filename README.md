# Lista Spesa 🛒

App di lista della spesa condivisa per la famiglia: funziona su iPhone e Android
come **PWA** (web app installabile sulla schermata Home), senza App Store e senza
costi. Chiunque della famiglia aggiunge prodotti (con categoria obbligatoria,
foto e commenti), chi fa la spesa li spunta, chiude la spesa registrando i
prezzi (pre-compilati con l'ultimo prezzo noto) e la foto dello scontrino, e le
statistiche mostrano la torta delle spese per categoria nel periodo scelto.

- **Frontend**: HTML/CSS/JS vanilla, nessun build step. Librerie da CDN con
  versione pinnata e hash di integrità: [supabase-js](https://supabase.com/docs/reference/javascript/installing)
  e [Chart.js](https://www.chartjs.org/).
- **Backend**: [Supabase](https://supabase.com) piano Free (database Postgres,
  autenticazione, foto, aggiornamenti in tempo reale).
- **Hosting**: GitHub Pages (gratuito su repository pubblica).

---

## Messa in opera (una volta sola, ~20 minuti)

### 1. Progetto Supabase

1. Creare un account su [supabase.com](https://supabase.com) (gratuito, senza carta).
2. Creare un nuovo progetto, scegliendo una **region europea** (es. Frankfurt).
3. **Disattivare le iscrizioni pubbliche**: *Authentication → Sign In / Up →
   Allow new users to sign up = OFF*. Solo così la famiglia resta l'unico accesso.
4. Creare gli utenti della famiglia: *Authentication → Users → Add user →
   Create new user*, uno per persona, con email e password (spuntare
   *Auto Confirm User*).
5. Aprire il **SQL Editor**, incollare l'intero contenuto di
   [`setup_supabase.sql`](./setup_supabase.sql) ed eseguirlo. Crea tabelle,
   categorie, permessi (RLS), bucket foto, realtime e le due funzioni che
   l'app usa per chiudere la spesa e calcolare le statistiche. È rilanciabile
   senza danni, e va rilanciato ogni volta che quel file cambia.
6. (Facoltativo) In *Table Editor → profiles* correggere i `display_name`
   (nascono dalla parte dell'email prima della `@`).

### 2. Configurazione dell'app

In *Project Settings → API Keys* copiare:

- **Project URL** (es. `https://abcdefgh.supabase.co`)
- la chiave **publishable** (`sb_publishable_...`)

e incollarli in [`js/config.js`](./js/config.js). La chiave publishable è
[pensata per stare nel codice pubblico](https://supabase.com/docs/guides/api/api-keys):
i dati sono protetti dalla Row Level Security. La chiave **secret**
(`sb_secret_...`) non va MAI messa in questa repo.

### 3. Pubblicazione su GitHub Pages

1. Creare una repository **pubblica** su GitHub (su piano Free, Pages funziona
   solo con repo pubbliche) e caricarci questi file.
2. *Settings → Pages → Source: Deploy from a branch → Branch: `main`, cartella
   `/ (root)` → Save*.
3. Dopo qualche minuto l'app è su `https://<utente>.github.io/<repo>/`.

### 4. Keep-alive (importante!)

Supabase Free **mette in pausa** i progetti con bassa attività su 7 giorni
([docs](https://supabase.com/docs/guides/platform/free-project-pausing)). Il
workflow [`.github/workflows/keepalive.yml`](./.github/workflows/keepalive.yml)
fa ogni giorno una query leggera, e una volta a settimana un commit di
timestamp (nelle repo pubbliche GitHub [disabilita i workflow schedulati](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/disabling-and-enabling-a-workflow)
dopo 60 giorni senza attività: il commit azzera il contatore).

Per attivarlo: *Settings → Secrets and variables → Actions → New repository
secret*, due volte:

| Secret | Valore |
|---|---|
| `SUPABASE_URL` | lo stesso URL di `js/config.js` |
| `SUPABASE_KEY` | la stessa chiave publishable di `js/config.js` |

Poi *Actions → Keep-alive Supabase → Run workflow* per una prova: deve finire
verde. Se un giorno il progetto risultasse comunque in pausa, si riattiva senza
perdere nulla dal dashboard Supabase con *Resume project*.

### 5. Installazione sui telefoni

L'app va **installata sulla Home**, non solo aperta nel browser:

- **iPhone (Safari)**: aprire l'URL → tasto Condividi → *Aggiungi alla
  schermata Home*.
- **Android (Chrome)**: aprire l'URL → menu ⋮ → *Aggiungi a schermata Home* /
  *Installa app*.

Ognuno accede con la propria email e password (restano memorizzate).

---

## Uso quotidiano

- **Aggiungere**: nella pagina Lista, cercare il prodotto; se esiste si
  aggiunge con quantità/commento/foto, se non esiste si crea (nome e categoria
  obbligatori, descrizione e foto consigliate per ritrovarlo domani).
- **Al supermercato**: tap su una tessera = nel carrello; ri-tap = torna in
  lista. Il badge con l'iniziale dice chi l'ha chiesto; 💬/📷 aprono commento e
  foto della richiesta (da lì si può anche rimuovere un prodotto dalla lista).
- **In cassa**: *Chiudi spesa* → prezzi pre-compilati con l'ultimo prezzo noto,
  da confermare o ritoccare; negozio, data, foto scontrino e totale scontrino
  facoltativi (il totale serve solo da controllo: se non coincide con la somma
  degli articoli l'app lo segnala). Il salvataggio è in un colpo solo: se cade
  la rete o se un altro telefono ha già chiuso la stessa spesa, non resta
  niente a metà e l'app lo dice.
- **Statistiche**: torta per categoria e dettaglio importi, su mese corrente,
  mese scorso, 3 mesi, anno o periodo personalizzato.

## Password dimenticata

Ognuno può cambiare la propria password da solo: tocca il **proprio nome** in alto
a destra e arriva alla pagina dell'accesso, dove la cambia e può uscire da quel
telefono.

Chi la password l'ha **dimenticata** invece non può fare da solo, e non per una
dimenticanza di progetto: il servizio di posta incluso in Supabase
[scrive solo agli indirizzi dei membri del progetto](https://supabase.com/docs/guides/auth/auth-smtp)
e rifiuta tutti gli altri con "Email address not authorized" (oltre a un limite di
2 messaggi all'ora). Un link di recupero verso la gmail di un figlio non partirebbe.

Finché resta così, si rimedia dal pannello Supabase in *Authentication → Users*:
si elimina l'utente e lo si ricrea con *Add user → Create new user* e una password
nuova (spuntando *Auto Confirm User*). Non si perde nulla di quello che la persona
aveva scritto: prodotti, richieste e spese restano, sparisce solo l'attribuzione
"chiesto da" sulle sue vecchie richieste.

### Per attivare il recupero via email

Serve un servizio di posta proprio. Gratis e sufficiente per una famiglia va bene
qualunque fornitore SMTP (Brevo, Resend, o la posta che già usi).

1. Nel pannello Supabase: *Project Settings → Authentication → SMTP Settings*,
   attiva *Enable Custom SMTP* e inserisci i dati del fornitore.
2. Sempre in *Authentication → URL Configuration*, metti come **Site URL**
   l'indirizzo dell'app (`https://<utente>.github.io/<repo>/`) e aggiungi lo stesso
   indirizzo con `account.html` in fondo fra i **Redirect URLs**: è la pagina a cui
   il link di recupero deve riportare.
3. In [`js/config.js`](./js/config.js) porta `EMAIL_RECOVERY_ENABLED` a `true`,
   poi commit e push.

Da quel momento il collegamento "Password dimenticata?" nella pagina d'accesso
manda davvero il messaggio, e chi lo riceve sceglie la password nuova da solo.

## Avvisi quando qualcuno aggiunge un prodotto

Chi vuole riceverli li accende dal proprio telefono: tocca il **proprio nome**
in alto a destra, poi **Accendi gli avvisi**. Da quel momento, quando un altro
della famiglia aggiunge un prodotto alla lista, arriva la notifica e sull'icona
compare il pallino con quanti prodotti mancano. Il pallino si spegne appena si
apre la lista. Nessuno riceve avvisi per quello che aggiunge lui stesso.

Su iPhone funzionano **solo se l'app è stata aggiunta alla schermata Home**:
dal browser non arrivano, e l'app lo spiega al posto di mostrare un pulsante
che non funzionerebbe.

### Come si accende, una volta sola

1. **SQL Editor**: lanciare [`aggiungi_notifiche.sql`](./aggiungi_notifiche.sql).
2. **Edge Functions → Deploy a new function → Via Editor**: nome esatto
   `notifica-lista`, e incollare il contenuto di
   [`supabase/functions/notifica-lista/index.ts`](./supabase/functions/notifica-lista/index.ts).
   Poi *Deploy function*.
3. **Edge Functions → Secrets**, tre segreti:
   - `VAPID_KEYS` — il JSON con le due chiavi, su una riga sola
   - `VAPID_SUBJECT` — un recapito, es. `mailto:tuo@indirizzo.it`
   - `WEBHOOK_SECRET` — una parola d'ordine inventata, lunga e a caso
4. **SQL Editor**: aprire [`collega_notifiche.sql`](./collega_notifiche.sql),
   sostituire `INCOLLA_QUI_LA_PAROLA_DORDINE` con la stessa parola del punto 3,
   e lanciarlo. Crea il collegamento fra la lista e la funzione.

   (Nel pannello esisterebbe anche *Database → Webhooks*, ma quella voce si
   sposta da una versione all'altra: lo script fa la stessa cosa e si rilancia
   quando serve.)

La parola d'ordine serve perché l'indirizzo della funzione è pubblico: senza,
chiunque lo conoscesse potrebbe far squillare i telefoni di casa quando vuole.
La funzione rifiuta chi non la presenta, e se il segreto non è configurato
rifiuta tutti.

La chiave pubblica corrispondente sta già in [`js/config.js`](./js/config.js):
è pubblica per necessità, mentre quella privata vive solo fra i segreti di
Supabase. Se un domani vanno rigenerate, ogni telefono dovrà riaccendere gli
avvisi.

### Rigenerare le chiavi VAPID

```
node genera_chiavi_vapid.js
```

Stampa le due parti da aggiornare **insieme**: `VAPID_KEYS` fra i segreti di
Supabase (contiene la privata, non va mai nella repo) e `VAPID_PUBLIC_KEY` in
[`js/config.js`](./js/config.js). Cambiarne una sola fa rifiutare le notifiche
da Apple con `403 BadJwtToken`.

Dopo averle cambiate, **ogni telefono deve spegnere e riaccendere gli avvisi**
dal profilo: l'iscrizione salvata è legata alla chiave pubblica di quando è
stata creata, quindi resta sbagliata anche a server corretto.

### Se non arrivano

Lo strumento è [`diagnosi_notifiche.sql`](./diagnosi_notifiche.sql): cinque
query che dicono a quale anello si è rotto il giro. La più importante è la
**parte 2**, che legge `net._http_response`: il trigger chiama la funzione e
non aspetta risposta, quindi è l'unico posto dove un rifiuto resta scritto.

Due trappole scoperte il 02/12/2026, nessuna delle due intuibile:

- **Uno spazio in `VAPID_SUBJECT`.** Incollando il segreto nel pannello è
  facile scrivere `mailto: tizio@dominio.it`. Quello spazio rende l'URI del
  claim `sub` malformato e Apple risponde `403 BadJwtToken`, che sembra un
  problema di chiavi e non lo è. La funzione adesso toglie gli spazi da sola e
  avvisa se il recapito non ha una forma valida, ma il segreto va scritto bene.
  Il pannello non mostra il valore di un segreto, solo il suo digest SHA256:
  per sapere cosa contiene davvero si calcola l'SHA256 del valore sospetto e
  si confronta.
- **`net.http_post` non spedisce dentro la transazione.** Accoda la richiesta,
  e chi la spedisce vede la coda solo dopo il commit. Il SQL Editor esegue
  tutto in una transazione sola, quindi inserire una riga di prova e leggere
  subito dopo la risposta — anche con `pg_sleep` in mezzo — legge sempre il
  nulla, pure quando tutto funziona. L'inserimento e la lettura vanno lanciati
  **separatamente**.

Altre cose utili:

- **Edge Functions → notifica-lista → Logs**: lì si vede se la funzione è stata
  chiamata e quante notifiche ha spedito.
- Un telefono che disinstalla l'app o revoca il permesso smette di rispondere:
  la funzione se ne accorge e cancella da sola la sua registrazione.
- Se compare `403 non autorizzato`, la parola d'ordine nell'intestazione del
  webhook non coincide con quella nei segreti della funzione.
- `inviate: 0` **senza** `motivo` vuol dire che un telefono c'era ma il servizio
  ha rifiutato: il perché è nel campo `errori` della risposta.
- Il piano gratuito include 500.000 chiamate al mese: per una famiglia non è
  un limite che si possa sfiorare.

## Manutenzione

- **Aggiornare l'app**: modificare i file, alzare `CACHE_NAME` in
  [`sw.js`](./sw.js) (es. `lista-spesa-v2`), commit e push: GitHub Pages
  ripubblica da solo e i telefoni si aggiornano alla prima apertura.
- **Backup**: il piano Free non ha backup automatici. Export manuale:
  *Database → Backups* oppure `supabase db dump` con la
  [CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
  Le foto si riscaricano dal bucket `photos` (*Storage*).
- **Limiti del piano Free**: 500 MB di database e 1 GB di foto. L'app comprime
  ogni foto a ~150 KB, quindi 1 GB ≈ oltre 6.000 foto: anni di uso familiare.
  Avvicinandosi al limite Supabase avvisa via email.
