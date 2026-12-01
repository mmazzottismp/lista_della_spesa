-- Collega la lista alla funzione che spedisce le notifiche.
-- Da lanciare nel SQL Editor DOPO aver pubblicato la funzione "notifica-lista".
--
-- PRIMA DI LANCIARLO: sostituisci INCOLLA_QUI_LA_PAROLA_DORDINE (due righe
-- piu' sotto) con la stessa parola messa nel segreto WEBHOOK_SECRET della
-- funzione. Senza, la funzione risponde "non autorizzato" e non parte niente.
--
-- Fa quello che farebbe la voce Database → Webhooks del pannello, ma scritto
-- qui: si rilancia quando serve e non dipende da dove spostano i menu.

create extension if not exists pg_net with schema extensions;

create or replace function public.avvisa_la_famiglia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- La chiamata parte e non aspetta risposta: se il servizio di notifiche
  -- fosse lento, nessuno deve restare fermo davanti al telefono mentre
  -- aggiunge un prodotto.
  perform net.http_post(
    url := 'https://khvsvcctuejdtzycymnz.supabase.co/functions/v1/notifica-lista',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      -- chiave pubblica dell'app: serve solo a farsi aprire la porta
      'Authorization', 'Bearer sb_publishable_lfZM3u9oTOrYqvHqs_bOHQ_kquff-Nj',
      -- la parola d'ordine vera, quella che la funzione controlla
      'x-webhook-secret', 'INCOLLA_QUI_LA_PAROLA_DORDINE'
    ),
    body := jsonb_build_object('record', to_jsonb(new))
  );
  return new;
end;
$$;

drop trigger if exists avvisa_la_famiglia on public.list_items;
create trigger avvisa_la_famiglia
  after insert on public.list_items
  for each row execute function public.avvisa_la_famiglia();

-- Verifica: il trigger c'è?
select tgname as trigger_attivo
from pg_trigger
where tgrelid = 'public.list_items'::regclass
  and not tgisinternal;
