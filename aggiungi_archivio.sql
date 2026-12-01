-- Aggiunge al catalogo la possibilità di mettere da parte un prodotto.
-- Da lanciare UNA volta nel SQL Editor di Supabase. Rilanciabile senza danni.
--
-- Perché serve: un prodotto già comprato non si può cancellare senza portarsi
-- via le sue spese, e le statistiche dei mesi passati cambierebbero sotto i
-- piedi. Chi ha uno storico si mette da parte: sparisce dal catalogo e dalla
-- ricerca, ma resta nei conti.
-- Un prodotto mai comprato e non in lista, invece, l'app lo elimina davvero.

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
