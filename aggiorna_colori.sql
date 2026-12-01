-- Porta le categorie esistenti alla scala di colori verificata.
-- Da lanciare UNA volta nel SQL Editor di Supabase, dopo aver aggiornato l'app.
-- Rilanciabile senza danni: tocca solo il colore, per nome.
--
-- Cosa garantisce questa scala, controllata da design/verifica-colori.js:
--  - il nome scritto sulla fascia ha sempre almeno 4,5:1 di contrasto;
--  - nessuna coppia di colori collassa per chi non distingue rosso e verde.

update public.categories set color = '#469535' where name = 'Frutta e verdura';
update public.categories set color = '#A95B12' where name in ('Pasta e riso', 'Pasta, riso e pane confezionato');
update public.categories set color = '#E7A400' where name = 'Latticini e uova';
update public.categories set color = '#B72A22' where name = 'Carne e pesce';
update public.categories set color = '#825423' where name in ('Pane e forno', 'Pane e colazione');
update public.categories set color = '#CB3E7A' where name in ('Colazione e dolci', 'Dolci e snack');
update public.categories set color = '#723C98' where name = 'Bevande';
update public.categories set color = '#1C5FA9' where name = 'Casa e pulizia';
update public.categories set color = '#009285' where name = 'Farmacia';
update public.categories set color = '#4BB4DB' where name = 'Surgelati';
update public.categories set color = '#A52B7E' where name in ('Igiene e bellezza', 'Cura persona');
update public.categories set color = '#2E5F75' where name = 'Ferramenta';
update public.categories set color = '#F28837' where name = 'Animali';
update public.categories set color = '#7F9779' where name in ('Altro', 'Dispensa');

-- Com'è rimasta la scala
select sort_order, emoji, name, color
from public.categories
order by sort_order;
