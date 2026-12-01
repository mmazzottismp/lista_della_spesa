-- Permette di togliere un prodotto dal catalogo senza perderne le spese.
-- Da lanciare UNA volta nel SQL Editor di Supabase. Rilanciabile senza danni.
--
-- Nell'app c'è un comando solo, "Elimina dal catalogo", e il prodotto sparisce
-- sempre. Dietro però ci sono due strade: uno mai comprato viene cancellato
-- davvero, uno già comprato no — se ne andrebbero le sue spese e i totali dei
-- mesi passati cambierebbero. Quello resta qui, segnato con una data in
-- archived_at, e nessuno lo vede più.
--
-- Per rivedere quelli tolti dal catalogo:
--   select name, archived_at from public.products where archived_at is not null;
-- Per rimetterne uno in circolazione:
--   update public.products set archived_at = null where name = 'Nome del prodotto';

alter table public.products add column if not exists archived_at timestamptz;

-- Il catalogo chiede quasi sempre i soli prodotti attivi: con questo indice
-- non deve scorrere anche quelli messi da parte.
create index if not exists products_attivi_idx
  on public.products (name)
  where archived_at is null;

-- Quanti prodotti ci sono, e quanti sono già da parte
select
  count(*) filter (where archived_at is null) as attivi,
  count(*) filter (where archived_at is not null) as messi_da_parte
from public.products;
