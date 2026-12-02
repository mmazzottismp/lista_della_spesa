# Stato — Lista Spesa

Aggiornato: 02/12/2026

## Cosa fa questo progetto

App di lista della spesa condivisa per la famiglia di Manuel (lui, moglie, due
figli adolescenti), su iPhone e Android. Chiunque aggiunge prodotti da comprare
scegliendo una categoria obbligatoria; Manuel li spunta al supermercato e in
cassa registra il prezzo di ogni articolo; le statistiche mostrano una torta
delle spese per categoria di prodotto nel periodo scelto.

È una PWA: si installa sulla schermata Home, non passa dagli store, non costa
niente. Vive su `https://mmazzottismp.github.io/lista_della_spesa/`.

## Dove siamo

Tutto quello che segue è **in esercizio e verificato**.

- **Frontend** in HTML/CSS/JS senza build step, cartella del progetto
  `C:\Users\mmazzotti\Desktop\LS`. Pagine: `index.html` (lista), `spesa.html`
  (chiusura spesa), `catalogo.html`, `categorie.html`, `statistiche.html`,
  `account.html` (profilo, password, avvisi), `recupera.html`, `login.html`.
  Programmi corrispondenti in `js/`, più `js/common.js` (utilità condivise),
  `js/config.js` (chiavi), `js/notifiche.js`, `js/supabase-client.js`.
- **Aspetto**: direzione visiva "Insegna e Cassetta". Fasce di colore pieno per
  reparto con il nome scritto sopra, righe su carta bianca con cassetta da
  spuntare da 44px, caratteri Archivo (insegne, numeri) e Instrument Sans
  (testo). I quattro mockup di partenza sono in `design/`, la pagina di
  confronto è `design/index.html`.
- **Backend** Supabase piano Free, progetto `khvsvcctuejdtzycymnz`, region
  europea. Schema in `setup_supabase.sql`. Tabelle: `profiles`, `categories`,
  `products`, `trips`, `purchases`, `list_items`, `push_subscriptions`; vista
  `last_prices`; funzioni `close_trip`, `stats_by_category`,
  `dettaglio_richiesta`, `avvisa_la_famiglia` (trigger).
- **Hosting** GitHub Pages da repo pubblica `mmazzottismp/lista_della_spesa`.
- **Keep-alive** attivo e verificato: `.github/workflows/keepalive.yml`.
- **Notifiche** quando un altro aggiunge un prodotto: Edge Function
  `notifica-lista` pubblicata, trigger `avvisa_la_famiglia` su `list_items`.
  **Provate per intero il 02/12/2026**: notifica e pallino arrivano davvero
  sull'iPhone. Strumento di diagnosi: `diagnosi_notifiche.sql` (cinque query,
  una per anello della catena). Per rigenerare le chiavi:
  `node genera_chiavi_vapid.js`.
- Versione corrente dell'app: **v13** (`CACHE_NAME` in `sw.js`). Tutti i commit
  sono caricati su GitHub.

## Punti aperti

1. **`collega_notifiche.sql` va modificato a mano prima di ogni lancio**:
   contiene il segnaposto `INCOLLA_QUI_LA_PAROLA_DORDINE`, da sostituire con il
   valore del segreto `WEBHOOK_SECRET` (sta solo fra i segreti della Edge
   Function su Supabase, mai nella repo). Dopo l'uso va rimesso il segnaposto,
   altrimenti la parola finisce sulla repo pubblica.
2. **Recupero password via email spento** (`EMAIL_RECOVERY_ENABLED: false` in
   `js/config.js`). Si accende solo dopo aver configurato un servizio SMTP
   proprio: istruzioni nel README.
3. **Solo Manuel accende le notifiche.** Deciso il 01/12/2026: i ragazzi non le
   vogliono, e il meccanismo lo regge già (chi non le accende non riceve nulla).

## Decisioni prese

- **PWA invece di app nativa.** Pubblicare su App Store costerebbe 99 USD/anno
  di Apple Developer Program. Su iOS 26 ogni sito aggiunto alla Home è una web
  app, con fotocamera, offline e notifiche push.
- **Statistiche per categoria di prodotto, non per luogo.** Scelta di Manuel il
  30/11/2026: "per luogo non ha senso". Comporta registrare il prezzo di ogni
  articolo in cassa, non il solo totale dello scontrino. Per non renderlo
  pesante, l'app ripropone l'ultimo prezzo pagato per quel prodotto.
- **Niente OCR degli scontrini.** Gratis non è affidabile (Tesseract.js: 0 su 6
  scontrini reali in un test documentato; Splitwise tiene la scansione nel piano
  a pagamento). Si fotografa lo scontrino e si digita il totale.
- **Compressione foto lato client obbligatoria** (~150 KB, canvas a 1024px):
  foto native da 3-5 MB esaurirebbero il gigabyte gratuito in ~250 scatti, con
  la compressione ne entrano oltre 6.000.
- **La chiusura spesa passa da una funzione transazionale** (`close_trip`).
  Prima erano tre scritture separate: con la rete che cadeva in cassa o due
  telefoni che salvavano insieme, la spesa finiva registrata due volte nelle
  statistiche, in silenzio. Ora o entra tutto o niente; il conflitto torna come
  errore `PT409` e l'app ricarica il carrello.
- **Le statistiche le aggrega il database** (`stats_by_category`). Una query
  REST diretta su `purchases` si ferma a 1000 righe senza dirlo, falsando i
  totali di un anno.
- **Scala colori dei reparti verificata**, non scelta a occhio: contrasto del
  testo sopra ogni fascia almeno 4.5:1, e nessuna coppia che collassa per chi
  confonde rosso e verde. Lo strumento che lo controlla è
  `design/verifica-colori.js`, da rilanciare quando si aggiunge una categoria.
  Pretendere 14 tinte tutte distinte anche in daltonismo è impossibile: il
  vincolo si regge perché il colore non porta mai l'informazione da solo (il
  nome del reparto è scritto sulla fascia, la legenda ha nome e importo).
- **Niente schermata dei "messi da parte".** Tolta su richiesta di Manuel il
  01/12/2026. Resta la distinzione dietro le quinte: un prodotto mai comprato
  si elimina davvero, uno con storico resta nel database invisibile (colonna
  `archived_at`), perché cancellarlo porterebbe via le sue spese dalle
  statistiche dei mesi passati. Ricreandolo con lo stesso nome, torna in
  circolazione da solo.
- **Cestino visibile su ogni riga**, al posto della pressione prolungata:
  "poco intuitivo, ho dovuto tener premuto" (Manuel, 01/12/2026). La conferma
  nasce dentro la riga stessa e dice quale prodotto, invece di una finestra.
- **Lo stato "preso" ha un colore fisso** (verde), non quello del reparto: deve
  riconoscersi di sbieco senza distinguere una tinta.
- **Keep-alive a doppia mandata.** Supabase Free mette in pausa dopo ~7 giorni
  di bassa attività, ma il guardiano gira su GitHub Actions, che disabilita i
  lavori programmati dopo 60 giorni senza attività nella repo. Quindi: ping
  giornaliero (tre letture, non una: la documentazione parla di "poche
  richieste al giorno") più un commit settimanale con `if: always()`, così un
  ping rotto non spegne anche l'altra protezione.
- **Il service worker chiede le pagine alla rete** (con tetto di 3 secondi),
  non alla cache: erano le pagine a tenere in vita la versione vecchia. E il
  precaricamento usa `cache: 'reload'`, senza il quale salvava file vecchi
  accanto a file nuovi — il guasto peggiore, perché la pagina si scompone
  invece di restare indietro.
- **`rilascia.js` alza la versione ovunque serve** (`CACHE_NAME` e i `?v=N` sui
  riferimenti a css e js). Si lancia `node rilascia.js` prima di ogni commit che
  tocca il frontend: evita che il problema di cui sopra torni per dimenticanza.
- **La funzione delle notifiche vuole una parola d'ordine.** Sta su un indirizzo
  pubblico: senza controllo, chiunque lo conoscesse potrebbe far squillare i
  telefoni di casa. Confronto a tempo costante, e rifiuto totale se il segreto
  non è configurato. Inoltre accetta di scrivere solo ai recapiti dei servizi
  di notifica veri (Apple, Google, Mozilla, Microsoft), con il controllo sia
  nel database sia nella funzione.
- **Chi scrive non riceve l'avviso di quello che ha scritto.**
- **La funzione riporta il motivo del rifiuto, non lo ingoia.** Prima scriveva
  solo `invio fallito` e buttava via la risposta del servizio di notifiche: il
  02/12/2026 è costato una mattina di diagnosi per scoprire uno spazio. Adesso
  legge il campo `reason` del corpo e lo mette nella risposta, insieme alla
  chiave pubblica in uso e al recapito di contatto, così il confronto si fa
  senza aprire i segreti. Nel messaggio d'errore non finisce mai il testo
  dell'eccezione di `JSON.parse`, che ricopia un pezzo di quello che stava
  leggendo — e quello che legge lì è la chiave privata.
- **Uno spazio in `VAPID_SUBJECT` fa rifiutare tutto, e sembra altro.**
  `mailto: tizio@…` rende malformato il claim `sub` del token, Apple risponde
  `403 BadJwtToken`, che punta sulle chiavi mentre le chiavi sono giuste. La
  funzione adesso toglie gli spazi da sola e avvisa se il recapito non ha una
  forma valida. Il pannello non mostra i segreti, solo il loro digest SHA256:
  per sapere cosa contengono si calcola l'SHA256 del valore sospetto e si
  confronta — è così che la causa è stata dimostrata invece che supposta.
- **`net.http_post` non spedisce dentro la transazione.** Accoda, e chi
  spedisce vede la coda solo dopo il commit. Il SQL Editor esegue tutto in una
  transazione sola, quindi inserire una riga di prova e leggere subito la
  risposta — anche con `pg_sleep` in mezzo — legge sempre il nulla, pure
  quando tutto funziona. Inserimento e lettura vanno lanciati separatamente.
- **Il pallino conta la lista intera, non le novità.** È il totale dei prodotti
  ancora da comprare di chiunque, non quelli appena aggiunti: la notifica dice
  cos'è successo, il pallino dice quanto lavoro aspetta. Si azzera aprendo la
  lista, non leggendo la notifica.
- **Il recupero password via email non può funzionare con il servizio incluso**:
  Supabase scrive solo agli indirizzi dei membri del progetto e rifiuta gli
  altri con "Email address not authorized". Finché non c'è un SMTP proprio, si
  rimedia dal pannello eliminando e ricreando l'utente: non si perde nulla di
  quello che la persona aveva scritto, grazie alle chiavi esterne con
  `ON DELETE SET NULL`.

## Da lanciare / da portare in esercizio

**Niente da lanciare, niente da caricare.** Verificato il 01/12/2026: tutte le
tabelle rispondono (`categories`, `products`, `list_items`, `trips`,
`purchases`, `push_subscriptions`), la funzione `notifica-lista` risponde 403
come deve, e `git log origin/main..HEAD` è vuoto.

Gli script SQL del progetto sono tutti già stati lanciati: `setup_supabase.sql`,
`aggiungi_categorie.sql`, `aggiorna_colori.sql`, `aggiungi_archivio.sql`,
`aggiungi_notifiche.sql`, `collega_notifiche.sql`.

## Prossimo passo

Niente di aperto sulle notifiche: funzionano, provate per intero. L'app è
completa rispetto a quello che era stato chiesto. Il prossimo passo lo decide
l'uso vero — la prima spesa chiusa con i prezzi dirà se la registrazione in
cassa è comoda abbastanza.

## Storico completo

Trascrizioni integrali di questo progetto, dove cercare con Grep i dettagli
tolti dalle compattazioni:

`C:\Users\mmazzotti\.claude\projects\c--Users-mmazzotti-Desktop-LS\`
