-- =====================================================================
-- 153 · Le colis refusé revient : le stock suit le colis (réglage)
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

create temp view n as select (select numero from public.commandes where id = tests.id('commande_a')) as a;
grant select on n to authenticated;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.retour_au_colis_revenu', 'true');
create temp table avant as select stock from public.variantes where id = tests.id('variante_a');
grant select on avant to authenticated;

select tests.connecte('confirm_a');
select public.gestion_appel(tests.id('A'), (select a from n), 'appel', 'confirmee', null);
reset role; select tests.connecte('prepa_a');
select public.gestion_expedier(tests.id('A'), (select a from n), 'confirmee', 'Aramex', null);
reset role; select tests.connecte('confirm_a');
select lives_ok(format('select public.gestion_refuser(%L, %L, ''expediee'', ''client'', null)', tests.id('A'), (select a from n)),
  'le refus s''enregistre');
reset role;
select ok((select not stock_reintegre and statut = 'refusee' from public.commandes where id = tests.id('commande_a'))
      and (select stock from public.variantes where id = tests.id('variante_a')) = (select stock from avant),
  'réglage allumé : le colis est chez le livreur, le stock n''est pas encore rendu');

select tests.connecte('proprio_a');
select is(jsonb_array_length(public.gestion_stock_tableau(tests.id('A')) -> 'retours'), 1, 'la page Stock liste le retour attendu');

reset role; select tests.connecte('lecture_a');
select throws_ok(format('select public.gestion_colis_revenu(%L, %L)', tests.id('A'), (select a from n)),
  '42501', null, 'un rôle en lecture ne remet pas en stock');

reset role; select tests.connecte('prepa_a');
select lives_ok(format('select public.gestion_colis_revenu(%L, %L)', tests.id('A'), (select a from n)), '« Colis revenu »');
reset role;
select ok((select stock_reintegre from public.commandes where id = tests.id('commande_a'))
      and (select stock from public.variantes where id = tests.id('variante_a')) > (select stock from avant)
      and exists (select 1 from public.stock_mouvements m where m.commande_id = tests.id('commande_a') and m.motif = 'retour_refus'),
  'les pièces reviennent, au journal (retour de refus)');

select tests.connecte('prepa_a');
select throws_ok(format('select public.gestion_colis_revenu(%L, %L)', tests.id('A'), (select a from n)),
  '23514', null, 'un colis ne revient pas deux fois');

select * from finish();
rollback;
