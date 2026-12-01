-- Aggiungere o rinominare categorie senza toccare il resto del database.
-- Da lanciare nel SQL Editor di Supabase. Rilanciabile senza danni.
-- Le nuove categorie compaiono nell'app ricaricando la pagina: non serve
-- ripubblicare niente.
--
-- sort_order decide l'ordine in cui le categorie appaiono nella lista e nei
-- menu: tienilo vicino all'ordine in cui giri il supermercato. I valori
-- esistenti vanno di 10 in 10 apposta, così c'è sempre spazio in mezzo.

-- ------------------------------------------------------------
-- AGGIUNGERE categorie: una riga per categoria.
-- (nome, emoji, colore della fetta nella torta, ordine)
-- ------------------------------------------------------------
insert into public.categories (name, emoji, color, sort_order) values
  ('Pasta, riso e pane confezionato', '🍝', '#F9A825', 45)
  -- aggiungi qui le altre che ti servono, separate da virgola, per esempio:
  -- , ('Condimenti e conserve', '🫒', '#827717', 55)
  -- , ('Gastronomia e salumi',  '🥓', '#AD1457', 25)
on conflict (name) do nothing;

-- ------------------------------------------------------------
-- RINOMINARE una categoria (i prodotti già assegnati restano al loro posto)
-- ------------------------------------------------------------
-- update public.categories set name = 'Scatolame e conserve' where name = 'Dispensa';

-- ------------------------------------------------------------
-- CAMBIARE emoji, colore o posizione di una categoria esistente
-- ------------------------------------------------------------
-- update public.categories set emoji = '🥫', color = '#8D6E63', sort_order = 50
--  where name = 'Dispensa';

-- ------------------------------------------------------------
-- VEDERE l'elenco attuale, nell'ordine in cui lo vede l'app
-- ------------------------------------------------------------
select sort_order, emoji, name, color
from public.categories
order by sort_order;

-- Nota: una categoria si può eliminare solo se nessun prodotto la usa.
-- Per svuotarla prima, sposta i suoi prodotti altrove dalla pagina Catalogo
-- dell'app, oppure in blocco:
--   update public.products set category_id = (select id from public.categories where name = 'Altro')
--    where category_id = (select id from public.categories where name = 'Nome da eliminare');
--   delete from public.categories where name = 'Nome da eliminare';
