-- ============================================================
-- Lista Spesa — setup completo del progetto Supabase
-- Da lanciare nel SQL Editor del progetto Supabase.
-- Rilanciabile senza danni: la sezione 6 porta avanti anche un
-- database creato con una versione precedente di questo file, e
-- gira PRIMA della vista e delle funzioni che leggono le colonne
-- nuove (altrimenti lo script morirebbe lì e, per il rollback
-- automatico del SQL Editor, non applicherebbe nulla).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Profili utente (uno per ogni utente creato in Authentication)
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

-- Alla creazione di un utente in auth.users nasce il profilo,
-- con nome ricavato dalla parte prima della @ dell'email.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(split_part(new.email, '@', 1), ''), 'utente'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profili per utenti eventualmente creati PRIMA di lanciare questo script
insert into public.profiles (id, display_name)
select u.id, coalesce(nullif(split_part(u.email, '@', 1), ''), 'utente')
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

-- ------------------------------------------------------------
-- 2. Categorie (obbligatorie per ogni prodotto)
-- ------------------------------------------------------------
create table if not exists public.categories (
  id bigint generated always as identity primary key,
  name text not null unique,
  emoji text not null default '🛒',
  color text not null default '#9E9E9E',
  sort_order int not null default 100
);

insert into public.categories (name, emoji, color, sort_order) values
  ('Frutta e verdura',  '🥦', '#4CAF50', 10),
  ('Carne e pesce',     '🥩', '#E53935', 20),
  ('Pane e colazione',  '🥖', '#C98A2D', 30),
  ('Latticini e uova',  '🧀', '#FDD835', 40),
  ('Pasta, riso e pane confezionato', '🍝', '#F9A825', 45),
  ('Dispensa',          '🥫', '#8D6E63', 50),
  ('Surgelati',         '🧊', '#42A5F5', 60),
  ('Bevande',           '🥤', '#26C6DA', 70),
  ('Dolci e snack',     '🍪', '#EC407A', 80),
  ('Igiene e bellezza', '🧴', '#AB47BC', 90),
  ('Casa e pulizia',    '🧽', '#607D8B', 100),
  ('Farmacia',          '💊', '#00897B', 110),
  ('Animali',           '🐾', '#FF7043', 120),
  ('Altro',             '📦', '#9E9E9E', 130)
on conflict (name) do nothing;

-- ------------------------------------------------------------
-- 3. Catalogo prodotti
--    created_by con ON DELETE SET NULL: cancellando un utente dal
--    dashboard il prodotto resta, sparisce solo l'attribuzione.
-- ------------------------------------------------------------
create table if not exists public.products (
  id bigint generated always as identity primary key,
  name text not null,
  description text,
  category_id bigint not null references public.categories (id),
  photo_path text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Prodotto messo da parte: sparisce dal catalogo e dalla ricerca, ma le
  -- sue spese restano nelle statistiche dei mesi in cui è stato comprato.
  archived_at timestamptz
);

-- Unicità del nome senza distinguere maiuscole/minuscole
create unique index if not exists products_name_unique_ci
  on public.products (lower(name));

-- ------------------------------------------------------------
-- 4. Spese (una per scontrino) e righe di acquisto
--    price = importo pagato per la riga, come sullo scontrino.
-- ------------------------------------------------------------
create table if not exists public.trips (
  id bigint generated always as identity primary key,
  shopped_at date not null default current_date,
  store text,
  receipt_total numeric(10,2) check (receipt_total is null or receipt_total >= 0),
  receipt_photo_path text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id bigint generated always as identity primary key,
  trip_id bigint not null references public.trips (id) on delete cascade,
  product_id bigint not null references public.products (id),
  price numeric(10,2) not null check (price >= 0),
  created_at timestamptz not null default now()
);

create index if not exists purchases_trip_idx on public.purchases (trip_id);
create index if not exists purchases_product_idx on public.purchases (product_id);
create index if not exists trips_shopped_at_idx on public.trips (shopped_at);

-- ------------------------------------------------------------
-- 5. Lista della spesa (le richieste della famiglia)
--    pending = da comprare · in_cart = spuntato al supermercato
--    done = spesa chiusa e registrata
--    trip_id con ON DELETE SET NULL: eliminando una spesa sbagliata
--    le righe di lista non bloccano la cancellazione.
-- ------------------------------------------------------------
create table if not exists public.list_items (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products (id),
  requested_by uuid references public.profiles (id) on delete set null,
  comment text,
  photo_path text,
  quantity text,
  status text not null default 'pending' check (status in ('pending', 'in_cart', 'done')),
  trip_id bigint references public.trips (id) on delete set null,
  requested_at timestamptz not null default now(),
  bought_at timestamptz
);

create index if not exists list_items_status_idx on public.list_items (status);

-- Lo stesso prodotto non può essere due volte in lista nello stesso momento
-- (la verifica lato app non basta: due telefoni possono inserirlo insieme).
create unique index if not exists list_items_one_active_per_product
  on public.list_items (product_id)
  where status in ('pending', 'in_cart');

-- ------------------------------------------------------------
-- 6. Allineamento di un database creato con una versione precedente.
--    Deve stare QUI: la vista e le funzioni che seguono leggono le
--    colonne nella forma definitiva. Su un progetto nuovo non fa nulla.
-- ------------------------------------------------------------
do $$
begin
  -- purchases: unit_price/quantity → price
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'purchases' and column_name = 'unit_price') then
    alter table public.purchases rename column unit_price to price;
    -- il rename non porta con sé il vincolo dichiarato nella create table
    if not exists (select 1 from pg_constraint where conname = 'purchases_price_check') then
      alter table public.purchases add constraint purchases_price_check check (price >= 0);
    end if;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'purchases' and column_name = 'quantity') then
    alter table public.purchases drop column quantity;
  end if;

  -- Colonne aggiunte dopo: create table if not exists non le avrebbe create
  alter table public.list_items add column if not exists quantity text;
  alter table public.list_items add column if not exists photo_path text;
  alter table public.list_items add column if not exists comment text;
  alter table public.list_items add column if not exists trip_id bigint;
  alter table public.list_items add column if not exists bought_at timestamptz;
  alter table public.trips add column if not exists store text;
  alter table public.trips add column if not exists receipt_total numeric(10,2);
  alter table public.trips add column if not exists receipt_photo_path text;
  alter table public.products add column if not exists description text;
  alter table public.products add column if not exists photo_path text;
  -- Prodotto messo da parte: sparisce dal catalogo e dalla ricerca, ma le
  -- sue spese restano nelle statistiche dei mesi in cui è stato comprato.
  alter table public.products add column if not exists archived_at timestamptz;

  -- FK verso profiles/trips senza ON DELETE: le rifacciamo con SET NULL,
  -- altrimenti non si può più cancellare un utente dal dashboard.
  if exists (select 1 from information_schema.referential_constraints rc
             join information_schema.table_constraints tc
               on  tc.constraint_catalog = rc.constraint_catalog
               and tc.constraint_schema  = rc.constraint_schema
               and tc.constraint_name    = rc.constraint_name
             where tc.table_schema = 'public' and tc.table_name = 'products'
               and rc.constraint_name = 'products_created_by_fkey'
               and rc.delete_rule = 'NO ACTION') then
    alter table public.products drop constraint products_created_by_fkey;
    alter table public.products add constraint products_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete set null;
  end if;

  if exists (select 1 from information_schema.referential_constraints rc
             join information_schema.table_constraints tc
               on  tc.constraint_catalog = rc.constraint_catalog
               and tc.constraint_schema  = rc.constraint_schema
               and tc.constraint_name    = rc.constraint_name
             where tc.table_schema = 'public' and tc.table_name = 'trips'
               and rc.constraint_name = 'trips_created_by_fkey'
               and rc.delete_rule = 'NO ACTION') then
    alter table public.trips drop constraint trips_created_by_fkey;
    alter table public.trips add constraint trips_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete set null;
  end if;

  if exists (select 1 from information_schema.referential_constraints rc
             join information_schema.table_constraints tc
               on  tc.constraint_catalog = rc.constraint_catalog
               and tc.constraint_schema  = rc.constraint_schema
               and tc.constraint_name    = rc.constraint_name
             where tc.table_schema = 'public' and tc.table_name = 'list_items'
               and rc.constraint_name = 'list_items_requested_by_fkey'
               and rc.delete_rule = 'NO ACTION') then
    alter table public.list_items drop constraint list_items_requested_by_fkey;
    alter table public.list_items add constraint list_items_requested_by_fkey
      foreign key (requested_by) references public.profiles (id) on delete set null;
  end if;

  if exists (select 1 from information_schema.referential_constraints rc
             join information_schema.table_constraints tc
               on  tc.constraint_catalog = rc.constraint_catalog
               and tc.constraint_schema  = rc.constraint_schema
               and tc.constraint_name    = rc.constraint_name
             where tc.table_schema = 'public' and tc.table_name = 'list_items'
               and rc.constraint_name = 'list_items_trip_id_fkey'
               and rc.delete_rule = 'NO ACTION') then
    alter table public.list_items drop constraint list_items_trip_id_fkey;
    alter table public.list_items add constraint list_items_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete set null;
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 7. Ultimo prezzo noto per prodotto (pre-compilato in cassa)
--    security_invoker: la vista rispetta le RLS di chi interroga
-- ------------------------------------------------------------
create or replace view public.last_prices
with (security_invoker = true) as
select distinct on (p.product_id)
  p.product_id,
  p.price,
  t.shopped_at
from public.purchases p
join public.trips t on t.id = p.trip_id
order by p.product_id, t.shopped_at desc, p.id desc;

-- ------------------------------------------------------------
-- 8. Row Level Security: tutto riservato agli utenti autenticati
--    (le iscrizioni pubbliche vanno DISATTIVATE dal dashboard:
--     Authentication → Sign In / Up → Allow new users to sign up = OFF)
-- ------------------------------------------------------------
alter table public.profiles   enable row level security;
alter table public.categories enable row level security;
alter table public.products   enable row level security;
alter table public.trips      enable row level security;
alter table public.purchases  enable row level security;
alter table public.list_items enable row level security;

drop policy if exists "famiglia tutto" on public.profiles;
create policy "famiglia tutto" on public.profiles
  for all to authenticated using (true) with check (true);

drop policy if exists "famiglia tutto" on public.categories;
create policy "famiglia tutto" on public.categories
  for all to authenticated using (true) with check (true);

drop policy if exists "famiglia tutto" on public.products;
create policy "famiglia tutto" on public.products
  for all to authenticated using (true) with check (true);

drop policy if exists "famiglia tutto" on public.trips;
create policy "famiglia tutto" on public.trips
  for all to authenticated using (true) with check (true);

drop policy if exists "famiglia tutto" on public.purchases;
create policy "famiglia tutto" on public.purchases
  for all to authenticated using (true) with check (true);

drop policy if exists "famiglia tutto" on public.list_items;
create policy "famiglia tutto" on public.list_items
  for all to authenticated using (true) with check (true);

-- ------------------------------------------------------------
-- 9. Chiusura spesa e statistiche: due funzioni lato server
-- ------------------------------------------------------------

-- close_trip: crea la spesa, scrive le righe di acquisto e marca gli
-- articoli come comprati, TUTTO IN UNA TRANSAZIONE. Se qualcosa non
-- torna (rete caduta a metà, due telefoni che salvano insieme, un
-- articolo rimesso in lista nel frattempo) non resta niente a metà.
-- p_items: [{"item_id": 12, "price": 3.20}, ...]
create or replace function public.close_trip(
  p_shopped_at date,
  p_store text,
  p_receipt_total numeric,
  p_receipt_photo_path text,
  p_items jsonb
)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_trip_id bigint;
  v_expected int;
  v_written int;
begin
  v_expected := coalesce(jsonb_array_length(p_items), 0);
  if v_expected = 0 then
    raise sqlstate 'PT400' using
      message = 'La spesa non contiene articoli.';
  end if;

  insert into public.trips (shopped_at, store, receipt_total, receipt_photo_path, created_by)
  values (coalesce(p_shopped_at, current_date), p_store, p_receipt_total, p_receipt_photo_path, auth.uid())
  returning id into v_trip_id;

  -- Passano solo gli articoli ANCORA nel carrello: se un altro telefono
  -- li ha rimessi in lista o ha già chiuso la spesa, qui non rientrano
  -- e il conteggio sotto fa fallire tutto.
  with richiesti as (
    select (e->>'item_id')::bigint as item_id,
           (e->>'price')::numeric  as price
    from jsonb_array_elements(p_items) e
  ),
  aggiornati as (
    update public.list_items li
       set status = 'done',
           trip_id = v_trip_id,
           bought_at = now()
      from richiesti r
     where li.id = r.item_id
       and li.status = 'in_cart'
    returning li.product_id, r.price
  ),
  inseriti as (
    insert into public.purchases (trip_id, product_id, price)
    select v_trip_id, a.product_id, a.price from aggiornati a
    returning 1
  )
  select count(*) into v_written from inseriti;

  if v_written <> v_expected then
    -- PT409 → PostgREST risponde HTTP 409 con code 'PT409',
    -- che l'app riconosce per distinguere il conflitto da un guasto.
    raise sqlstate 'PT409' using
      message = format('CONFLITTO: solo %s articoli su %s erano ancora nel carrello. La spesa potrebbe essere già stata registrata da un altro telefono.', v_written, v_expected);
  end if;

  return v_trip_id;
end;
$$;

revoke all on function public.close_trip(date, text, numeric, text, jsonb) from public, anon;
grant execute on function public.close_trip(date, text, numeric, text, jsonb) to authenticated;

-- stats_by_category: somma le spese per categoria nel periodo.
-- Aggregare qui evita il limite di 1000 righe delle query REST: la
-- funzione restituisce una riga per categoria, mai di più.
create or replace function public.stats_by_category(p_from date, p_to date)
returns table (
  category_id bigint,
  total numeric,
  item_count bigint,
  trip_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select pr.category_id,
         sum(pu.price)::numeric             as total,
         count(*)::bigint                   as item_count,
         count(distinct pu.trip_id)::bigint as trip_count
  from public.purchases pu
  join public.trips t     on t.id = pu.trip_id
  join public.products pr on pr.id = pu.product_id
  where t.shopped_at >= p_from
    and t.shopped_at <= p_to
  group by pr.category_id;
$$;

revoke all on function public.stats_by_category(date, date) from public, anon;
grant execute on function public.stats_by_category(date, date) to authenticated;

-- ------------------------------------------------------------
-- 10. Storage: bucket privato per le foto (prodotti, richieste, scontrini)
--     L'app carica foto compresse (~150 KB) e le mostra con URL firmati.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "famiglia foto select" on storage.objects;
create policy "famiglia foto select" on storage.objects
  for select to authenticated using (bucket_id = 'photos');

drop policy if exists "famiglia foto insert" on storage.objects;
create policy "famiglia foto insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos');

drop policy if exists "famiglia foto update" on storage.objects;
create policy "famiglia foto update" on storage.objects
  for update to authenticated using (bucket_id = 'photos') with check (bucket_id = 'photos');

drop policy if exists "famiglia foto delete" on storage.objects;
create policy "famiglia foto delete" on storage.objects
  for delete to authenticated using (bucket_id = 'photos');

-- ------------------------------------------------------------
-- 11. Realtime: la lista si aggiorna in tempo reale sui telefoni
--
--     ATTENZIONE — non impostare REPLICA IDENTITY FULL su list_items.
--     Gli eventi DELETE di Postgres Changes NON passano dalle RLS
--     (https://supabase.com/docs/guides/realtime/postgres-changes):
--     con REPLICA IDENTITY DEFAULT viene trasmessa la sola chiave
--     primaria (un numero, innocuo), con FULL verrebbe trasmessa
--     l'intera riga — commenti compresi — a chiunque conosca la chiave
--     publishable, che per sua natura è pubblica. Se un domani
--     servissero payload più ricchi, usare Broadcast su canale privato.
-- ------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime'
                       and schemaname = 'public'
                       and tablename = 'list_items') then
    alter publication supabase_realtime add table public.list_items;
  end if;
end;
$$;

-- Se subito dopo questo script l'app risponde "404 PGRST202" chiamando
-- close_trip, PostgREST non ha ancora ricaricato lo schema: basta questo.
notify pgrst, 'reload schema';
