-- Diagnosi: perché la notifica non è arrivata.
-- Da lanciare nel SQL Editor di Supabase. NON modifica niente: legge e basta.
--
-- Il giro delle notifiche ha cinque anelli. Da fuori è già verificato il
-- quarto: la funzione "notifica-lista" è pubblicata, gira, e il segreto
-- WEBHOOK_SECRET è configurato. Questo script guarda gli altri quattro.
--
-- Le due parti si lanciano SEPARATE: seleziona la prima, lancia, guarda il
-- risultato; poi seleziona la seconda e rilancia. Il SQL Editor mostra solo
-- il risultato dell ultima query, quindi lanciarle insieme nasconde la prima.


-- ============================================================
-- PARTE 1 — Lo stato dei pezzi
-- ============================================================
select * from (

  select
    1 as n,
    'Trigger su list_items'::text as controllo,
    coalesce(
      (select string_agg(
          format('%s — %s',
            tgname,
            case tgenabled
              when 'O' then 'acceso'
              when 'D' then 'SPENTO'
              else format('stato %s', tgenabled)
            end),
          ', ')
       from pg_trigger
       where tgrelid = 'public.list_items'::regclass
         and not tgisinternal),
      'NESSUNO -> il trigger non esiste: collega_notifiche.sql non è mai passato'
    ) as esito

  union all
  select
    2,
    'Estensione pg_net (fa partire la chiamata)',
    coalesce(
      (select format('installata, versione %s', extversion)
       from pg_extension where extname = 'pg_net'),
      'NON INSTALLATA -> nessuna chiamata può partire'
    )

  union all
  select
    3,
    'Telefoni registrati per gli avvisi',
    case
      when count(*) = 0
        then 'NESSUNO -> nessuno ha acceso gli avvisi dal profilo'
      else format('%s telefono/i, di %s persona/e', count(*), count(distinct user_id))
    end
  from public.push_subscriptions

  union all
  select
    4,
    'Ultima riga aggiunta alla lista',
    coalesce(
      (select format('id %s, aggiunta il %s',
                id,
                to_char(requested_at, 'DD/MM/YYYY alle HH24:MI'))
       from public.list_items
       order by id desc limit 1),
      'nessuna riga in lista'
    )

  union all
  select
    5,
    'La funzione che prepara il testo',
    case
      when exists (
        select 1 from pg_proc p
        join pg_namespace ns on ns.oid = p.pronamespace
        where ns.nspname = 'public' and p.proname = 'dettaglio_richiesta')
      then 'esiste'
      else 'NON ESISTE -> aggiungi_notifiche.sql non è mai passato'
    end

) x order by n;


-- ============================================================
-- PARTE 2 — La prova decisiva: cosa ha risposto la funzione
-- ============================================================
-- Il trigger chiama e non aspetta risposta, apposta: nessuno deve restare
-- fermo davanti al telefono mentre aggiunge un prodotto. Il rovescio è che
-- un rifiuto non si vede da nessuna parte. Qui invece si vede.
--
-- Come si legge il risultato:
--
--   nessuna riga         il trigger non è scattato (oppure sono passate più
--                        di 6 ore: pg_net fa pulizia da solo)
--   403 non autorizzato  la parola d ordine del trigger non combacia con il
--                        segreto WEBHOOK_SECRET della funzione
--   200 inviate: 0       con "nessun telefono registrato": nessuno ha acceso
--                        gli avvisi. Senza quel motivo: la chiave VAPID
--                        privata non è la coppia di quella pubblica
--   200 inviate: 1       la notifica è PARTITA: il guasto è sul telefono
--   500                  errore dentro la funzione: guardare i suoi Logs

select
  id,
  status_code as stato,
  -- 600 e non 200: con 200 la risposta si taglia proprio dove comincia la
  -- parte diagnostica, e si perde quello per cui si è lanciata la query.
  left(coalesce(content, error_msg, '(vuoto)'), 600) as risposta,
  to_char(created, 'DD/MM/YYYY HH24:MI:SS') as quando
from net._http_response
order by id desc
limit 10;


-- Se la risposta è lunga e la colonna resta scomoda da leggere, questa la
-- apre in verticale, un campo per riga:
--
--   select chiave, valore
--   from net._http_response r,
--        lateral jsonb_each_text(r.content::jsonb) as c(chiave, valore)
--   where r.id = (select max(id) from net._http_response);


-- ============================================================
-- PARTE 3 — Di che telefono si tratta
-- ============================================================
-- Apple e Google rifiutano per motivi diversi: sapere quale dei due ha
-- detto di no restringe le cause.

select
  case
    when endpoint like 'https://web.push.apple.com/%'  then 'iPhone / Safari (Apple)'
    when endpoint like 'https://fcm.googleapis.com/%'  then 'Android / Chrome (Google)'
    else 'altro servizio'
  end as servizio,
  to_char(created_at, 'DD/MM/YYYY alle HH24:MI') as avvisi_accesi_il,
  left(user_agent, 70) as telefono
from public.push_subscriptions
order by id;


-- ============================================================
-- PARTE 4 — La prova, senza passare dal telefono di nessuno
-- ============================================================
-- Aggiunge un prodotto alla lista intestandolo a una persona che NON ha
-- telefoni registrati: per la funzione è esattamente come se lo avesse
-- aggiunto lei dal suo telefono, quindi la notifica deve arrivare a Manuel.
--
-- SI LANCIA DA SOLA, e la risposta si legge DOPO, rilanciando la PARTE 2.
--
-- Non si possono mettere qui l attesa e la lettura: il SQL Editor esegue
-- tutto in una transazione sola, e net.http_post non spedisce subito — mette
-- la richiesta in coda, e chi la spedisce vede quella coda solo dopo il
-- commit. Attendere e leggere dentro la stessa transazione legge sempre il
-- nulla, anche quando tutto funziona a dovere.
--
-- ATTENZIONE: aggiunge davvero una riga alla lista. In fondo c è la query
-- per toglierla.
--
-- La riga si inserisce con lo stato 'done'. Il motivo: l indice unico che
-- impedisce lo stesso prodotto due volte vale SOLO per i pendenti e per il
-- carrello, quindi una riga 'done' non va mai in conflitto e la prova si
-- rilancia quante volte serve, anche con il catalogo tutto in lista.
-- Per il trigger non cambia niente: scatta su qualunque inserimento.
-- Una riga così non compare in lista, non compare nella spesa e non entra
-- nelle statistiche, che leggono purchases.
insert into public.list_items (product_id, requested_by, status)
select
  p.id,
  (select pr.id
     from public.profiles pr
    where not exists (select 1 from public.push_subscriptions s where s.user_id = pr.id)
    limit 1),
  'done'
from public.products p
where p.archived_at is null
order by p.id
limit 1;

-- Adesso rilancia la PARTE 2 (qui sopra): la riga nuova ci mette un paio di
-- secondi a comparire, perché la chiamata parte dopo il commit di questa.


-- ------------------------------------------------------------
-- Per togliere le righe delle prove, quando hai finito:
--
--   delete from public.list_items
--   where status = 'done' and trip_id is null;
--
-- Toglie solo le prove e nient altro: una riga comprata davvero riceve
-- stato e numero di spesa nello stesso momento, quindi 'done' senza spesa
-- può essere soltanto una di queste.
-- ------------------------------------------------------------


-- ============================================================
-- PARTE 5 — Perché la prova della parte 4 non ha fatto partire niente
-- ============================================================
-- Due sospetti: o l insert non ha inserito nulla (tutti i prodotti del
-- catalogo erano già in lista), oppure la chiamata è partita ed è rimasta
-- in coda. Questa query li distingue. Sola lettura.

select * from (

  select 1 as n,
    'Prodotti nel catalogo (non archiviati)'::text as controllo,
    count(*)::text as esito
  from public.products where archived_at is null

  union all
  select 2,
    'Prodotti LIBERI (quelli che la parte 4 può usare)',
    (select count(*)::text
       from public.products p
      where p.archived_at is null
        and not exists (
          select 1 from public.list_items li
          where li.product_id = p.id and li.status in ('pending', 'in_cart')))

  union all
  select 3,
    'Righe in lista adesso (pendenti o nel carrello)',
    (select count(*)::text from public.list_items where status in ('pending', 'in_cart'))

  union all
  select 4,
    'Ultima riga di list_items',
    coalesce(
      (select format('id %s, del %s', id, to_char(requested_at, 'DD/MM/YYYY HH24:MI:SS'))
         from public.list_items order by id desc limit 1),
      'nessuna')

  union all
  select 5,
    'Chiamate ancora IN CODA (pg_net non le ha spedite)',
    (select count(*)::text from net.http_request_queue)

  union all
  select 6,
    'Risposte registrate in tutto',
    (select count(*)::text from net._http_response)

  union all
  select 7,
    'Persone SENZA telefono registrato (la parte 4 usa una di queste)',
    (select count(*)::text
       from public.profiles pr
      where not exists (select 1 from public.push_subscriptions s where s.user_id = pr.id))

) x order by n;
