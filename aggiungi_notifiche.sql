-- Notifiche quando qualcun altro aggiunge un prodotto alla lista.
-- Da lanciare nel SQL Editor di Supabase. Rilanciabile senza danni.
--
-- Come funziona il giro: ogni telefono che accende le notifiche si registra
-- qui con il proprio indirizzo di recapito. Quando qualcuno inserisce una
-- riga in list_items, un webhook chiama la funzione "notifica-lista", che
-- spedisce il messaggio a tutti i telefoni registrati TRANNE quello di chi
-- ha appena scritto.

-- ------------------------------------------------------------
-- I telefoni registrati per le notifiche
-- ------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,          -- l'indirizzo di recapito del telefono
  p256dh text not null,                   -- chiavi per cifrare il messaggio
  auth text not null,
  user_agent text,                        -- per riconoscere quale telefono è
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,                 -- ultima consegna riuscita
  -- Si accettano solo i recapiti dei servizi di notifica veri. Ci scrive solo
  -- la famiglia, ma un indirizzo salvato qui diventa una richiesta che parte
  -- dai server di Supabase: meglio che non possa puntare dove capita.
  constraint recapito_di_un_servizio_vero check (
    endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|notify\.windows\.com)/'
  )
);

-- Su un database dove la tabella esisteva già senza questo controllo
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recapito_di_un_servizio_vero') then
    alter table public.push_subscriptions add constraint recapito_di_un_servizio_vero check (
      endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|notify\.windows\.com)/'
    );
  end if;
end;
$$;

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Ognuno vede e gestisce solo le registrazioni dei propri telefoni.
-- La funzione che spedisce usa la chiave di servizio e passa sopra alle RLS.
drop policy if exists "i propri telefoni" on public.push_subscriptions;
create policy "i propri telefoni" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ------------------------------------------------------------
-- Cosa dire nella notifica: nome del prodotto e chi l'ha chiesto.
-- Lo prepara il database, così la funzione non deve fare altre query.
-- ------------------------------------------------------------
create or replace function public.dettaglio_richiesta(p_item_id bigint)
returns table (
  prodotto text,
  chi text,
  chi_id uuid,
  commento text,
  quante bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    pr.name,
    coalesce(pf.display_name, 'qualcuno'),
    li.requested_by,
    li.comment,
    (select count(*) from public.list_items where status in ('pending', 'in_cart'))
  from public.list_items li
  join public.products pr on pr.id = li.product_id
  left join public.profiles pf on pf.id = li.requested_by
  where li.id = p_item_id;
$$;

revoke all on function public.dettaglio_richiesta(bigint) from public, anon;
grant execute on function public.dettaglio_richiesta(bigint) to service_role;

-- Dopo aver creato la funzione "notifica-lista" fra le Edge Functions,
-- collegare il webhook da Database → Webhooks:
--   Name: avvisa-la-famiglia
--   Table: list_items    Events: Insert
--   Type: Supabase Edge Functions    Function: notifica-lista
--   HTTP Headers: aggiungere  x-webhook-secret: <la parola d'ordine>
--   La stessa parola va nei segreti della funzione, alla voce WEBHOOK_SECRET:
--   senza, chiunque conosca l'indirizzo della funzione potrebbe far squillare
--   i telefoni di casa quando vuole.
