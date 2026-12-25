-- =====================================================================
-- 421 · Les frais du livreur : par colis, au jour de son versement (Nadia N105 N109, Mourad N096)
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text; v_message text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint, v_message = message_text;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice : ' || v_message) end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

-- Le mois d'avant (fini) et celui-ci : le 15 du mois dernier, et aujourd'hui.
create function tests.avant() returns date language sql stable as $$ select (date_trunc('month', (now() at time zone 'Africa/Tunis')) - interval '1 month')::date + 14 $$;
create function tests.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
grant execute on function tests.avant(), tests.auj() to authenticated;
create function pg_temp.colis(p_nom text, p_total bigint, p_le date, p_mode text default 'cod', p_statut text default 'livree', p_transporteur text default 'Slah') returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, reglement_moyen, reglement_delai,
                                mode_livraison, transporteur, total_millimes, created_at, expediee_at, livree_at, cloturee_at, refus_origine)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', p_statut::public.statut_commande, p_mode::public.mode_paiement,
          case when p_mode = 'echeance' then 'cheque' end, case when p_mode = 'echeance' then 30 end, 'domicile', p_transporteur, p_total,
          p_le::timestamp - interval '2 days', p_le::timestamp - interval '1 day', case when p_statut = 'livree' then p_le::timestamp end, p_le::timestamp, case when p_statut = 'refusee' then 'client' end::public.origine_refus)
$$;
-- « salma » : un échange, le livreur lui a rendu 24,900 (son montant est posé plus bas, sur le versement).
select pg_temp.colis('salma', 0, tests.avant());
select pg_temp.colis('n' || i, 100000, tests.avant()) from generate_series(1, 5) i;
select pg_temp.colis('f' || i, 100000, tests.auj()) from generate_series(1, 4) i;
create function tests.nums(p_noms text[]) returns text[] language sql stable security definer as $$ select array_agg(c.numero order by c.numero) from public.commandes c join tests.ids i on i.id = c.id where i.nom = any (p_noms) $$;
create function tests.parts(p_versement uuid) returns table (nom text, montant bigint, frais bigint, manque bigint) language sql stable security definer as $$
  select i.nom, p.montant, p.frais, p.manque from public.versements v cross join lateral private.parts_du_versement(v) p join tests.ids i on i.id = p.commande_id where v.id = p_versement $$;
grant execute on function tests.nums(text[]), tests.parts(uuid) to authenticated;
create function pg_temp.verse(p_noms text[], p_recu bigint, p_frais bigint, p_le date default tests.auj(), p_autres bigint default null, p_raison text default null) returns jsonb language sql as $$
  select public.gestion_enregistrer_versement(tests.id('A'), 'Slah', tests.nums(p_noms), p_recu, p_le, null, null, p_frais, p_autres, p_raison) $$;
create function pg_temp.mois(p_le date) returns jsonb language sql as $$ select public.gestion_bilan_mois(tests.id('A'), p_le) $$;
create function pg_temp.e() returns jsonb language sql as $$ select public.gestion_encaissements(tests.id('A')) $$;

-- ---------------------------------------------------------------------
-- N105 : un versement d'aujourd'hui ne change pas le mois d'avant
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table photo as select pg_temp.mois(tests.avant()) as m;
select is((select m #>> '{livreurs,a_verser}' from photo), '6', 'le mois dernier : six colis pas encore reversés');
select is((select (m ->> 'reste_millimes')::bigint from photo), 500000::bigint, '… rien n''en est déduit : ses frais ne sont pas là');
create temp table v as select (pg_temp.verse('{salma,n1,n2,n3,n4,n5,f1,f2,f3,f4}', 845000, 5500) ->> 'id')::uuid as id;
select is((select (pg_temp.mois(tests.avant()) -> 'reste_millimes') = m -> 'reste_millimes' and pg_temp.mois(tests.avant()) #> '{livreurs,garde_millimes}' = m #> '{livreurs,garde_millimes}' from photo), true,
  'le versement noté, le mois d''avant n''a pas bougé d''un millime');
select is((pg_temp.mois(tests.auj()) #>> '{livreurs,garde_millimes}')::bigint, 55000::bigint, 'les 55 de frais comptent ce mois-ci, celui du versement');
select is((pg_temp.mois(tests.auj()) ->> 'reste_millimes')::bigint, 345000::bigint, 'il reste : 400 livrés ce mois-ci, moins 55');
select results_eq($$ select count(*)::integer, min(frais), max(frais), sum(frais)::bigint, sum(manque)::bigint from tests.parts((select id from v)) $$,
  $$ values (10, 5500::bigint, 5500::bigint, 55000::bigint, 0::bigint) $$, 'dix colis portés, 5,500 chacun, quel que soit leur prix');

reset role;
update public.versement_commandes set montant_millimes = -24900 where commande_id = tests.id('salma');
update public.versements set attendu_millimes = attendu_millimes - 24900, recu_millimes = recu_millimes - 24900 where id = (select id from v);
select is((select frais from tests.parts((select id from v)) where nom = 'salma'), 5500::bigint, 'l''échange où il a rendu 24,900 : 5,500 comme les autres, jamais des frais négatifs');
select is((select sum(montant - frais - manque)::bigint from tests.parts((select id from v))), 820100::bigint, '… et les dix parts font ce qu''il a versé');
update public.versement_commandes set montant_millimes = 0 where commande_id = tests.id('salma');
update public.versements set attendu_millimes = attendu_millimes + 24900, recu_millimes = recu_millimes + 24900 where id = (select id from v);
select tests.connecte('proprio_a');
-- L'argent d'une période, au tableau de bord : la même part par colis (l'échange de Salma n'a pas de frais négatifs).
create temp view argent as select public.gestion_chiffres_periode(tests.id('A'), tests.avant(), tests.avant()) -> 'argent' as avant, public.gestion_chiffres_periode(tests.id('A'), tests.auj(), tests.auj()) -> 'argent' as auj;
select results_eq($$ select (avant ->> 'dont_frais_millimes')::bigint, (auj ->> 'dont_frais_millimes')::bigint from argent $$, $$ values (33000::bigint, 22000::bigint) $$, 'six colis d''avant, quatre d''aujourd''hui : 33 et 22');

-- Au millime : trois colis, dix dinars.
reset role;
select pg_temp.colis('t' || i, 10000 * i, tests.auj()) from generate_series(1, 3) i;
select tests.connecte('proprio_a');
create temp table w as select (pg_temp.verse('{t1,t2,t3}', 41000, null, tests.auj(), 10000, 'course à Bizerte') ->> 'id')::uuid as id;
select results_eq($$ select sum(frais)::bigint, max(frais) - min(frais), sum(manque)::bigint from tests.parts((select id from w)) $$, $$ values (10000::bigint, 1::bigint, 9000::bigint) $$, 'dix dinars en trois : la somme tombe juste');
select results_eq($$ select manque from tests.parts((select id from w)) order by montant $$, $$ values (1500::bigint), (3000), (4500) $$, 'ce qui manque en plus de ses frais, lui, suit ce que chaque colis a rapporté');

-- Cessé d'attendre : le mois où on l'a dit.
reset role;
select pg_temp.colis('m1', 50000, tests.avant());
select tests.connecte('proprio_a');
create temp table m as select (pg_temp.verse('{m1}', 30000, 5000, tests.avant() + 1) ->> 'id')::uuid as id;
select results_eq($$ select (b #>> '{livreurs,garde_millimes}')::bigint, (b #>> '{livreurs,manque_millimes}')::bigint, (b #>> '{livreurs,perdu_millimes}')::bigint from (select pg_temp.mois(tests.avant()) b) x $$,
  $$ values (5000::bigint, 15000::bigint, 0::bigint) $$, 'un versement du mois dernier : 5 de frais, 15 qui manquent');
select lives_ok($$ select public.gestion_solder_versement(tests.id('A'), (select id from m)) $$, 'on cesse d''attendre les 15');
select results_eq($$ select (a #>> '{livreurs,perdu_millimes}')::bigint, (b #>> '{livreurs,perdu_millimes}')::bigint from (select pg_temp.mois(tests.avant()) a, pg_temp.mois(tests.auj()) b) x $$,
  $$ values (0::bigint, 15000::bigint) $$, 'perdus ce mois-ci, celui où on l''a dit : le mois dernier ne bouge pas');

-- ---------------------------------------------------------------------
-- N109, N096 : ce qu'il a porté sans rien encaisser, et ses autres frais
-- ---------------------------------------------------------------------
reset role;
select pg_temp.colis('due', 60000, tests.auj()), pg_temp.colis('due2', 40000, tests.auj()), pg_temp.colis('payee', 80000, tests.auj(), 'konnect'), pg_temp.colis('pro', 90000, tests.auj(), 'echeance'),
       pg_temp.colis('refus', 70000, tests.auj(), 'cod', 'refusee'), pg_temp.colis('ailleurs', 70000, tests.auj(), 'cod', 'refusee', 'Aramex'), pg_temp.colis('vieux', 80000, tests.auj() - 61, 'konnect'), pg_temp.colis('perdu', 10000, tests.auj(), 'cod', 'refusee');
update public.commandes set colis_perdu_le = now() where id = tests.id('perdu');
select tests.connecte('proprio_a');
select results_eq($$ select x ->> 'numero', (x ->> 'total_millimes')::bigint, x ->> 'motif' from jsonb_array_elements(pg_temp.e() #> '{a_recevoir,0,sans_encaisser}') x order by 3 $$,
  $$ select (tests.nums(array[k.nom]))[1], 0::bigint, k.motif from (values ('pro', 'echeance'), ('payee', 'en_ligne'), ('refus', 'refuse')) k(nom, motif) order by 3 $$,
  'à cocher aussi, pour 0 : la commande du compte pro, celle payée en ligne, la refusée ; ni le colis perdu, ni celui d''un autre livreur, ni ceux de plus de deux mois');
select is((pg_temp.mois(tests.auj()) #>> '{livreurs,sans_encaisser}')::integer, 2, 'le mois dit les deux colis livrés sans rien à encaisser, dans aucun versement');
select is(tests.indice($$ select pg_temp.verse('{perdu}', 0, 0) $$), 'commande', 'un colis perdu : pas de course à payer');
select is(tests.indice($$ select pg_temp.verse('{due}', 0, 5000, tests.auj(), 8000) $$), 'raison', 'd''autres frais sans dire lesquels : non');
select is(tests.indice($$ select pg_temp.verse('{due}', 0, 5000, tests.auj(), -1, 'x') $$), 'autres_frais', 'ni négatifs');
select is(tests.indice($$ select pg_temp.verse('{pro}', 90000, 0) $$), 'rien', 'le chèque d''un compte pro ne se note pas ici');
select is(tests.indice($$ select pg_temp.verse('{pro,payee}', 0, 5000) $$), 'frais_trop', 'plus de frais que d''argent encaissé : c''est la boutique qui doit, avec ses prochains colis');
create temp table x as select pg_temp.verse('{due,due2,payee,pro,refus}', 67000, 5000, tests.auj(), 8000, ' retour  d''un colis refusé ') as r;
select results_eq($$ select (r ->> 'attendu_millimes')::bigint, (r ->> 'frais_millimes')::bigint, (r ->> 'ecart_millimes')::bigint from x $$, $$ values (100000::bigint, 33000::bigint, 0::bigint) $$,
  '100 encaissés, cinq courses à 5 et 8 de retour : il rend 67, le compte est bon sans tricher');
select results_eq($$ select (v ->> 'autres_frais_millimes')::bigint, v ->> 'autres_frais_raison', (v ->> 'manque_millimes')::bigint from jsonb_array_elements(pg_temp.e() -> 'versements') v where v ->> 'id' = (select r ->> 'id' from x) $$,
  $$ values (8000::bigint, 'retour d''un colis refusé', 0::bigint) $$, 'l''écran garde les autres frais et leur raison');
select is(jsonb_array_length(coalesce(pg_temp.e() #> '{a_recevoir,0,sans_encaisser}', '[]')), 0, 'cochés, ils quittent la liste');
select is((public.gestion_chiffres_periode(tests.id('A'), tests.auj(), tests.auj()) #>> '{argent,dont_frais_millimes}')::bigint, 22000 + 10000 + 33000::bigint, 'au tableau de bord, la course du colis refusé compte aussi');
select is((select (a ->> 'recu_millimes')::bigint from (select public.gestion_chiffres_periode(tests.id('A'), tests.auj(), tests.auj()) -> 'argent' a) q),
  (400000 - 22000) + 41000 + (60000 + 40000 + 80000 - 33000)::bigint, '… et le reçu est ce qui est entré : les versements, et ce que Konnect a payé');
select is(pg_temp.mois(tests.auj()) ->> 'refusees_comptees', '1', 'le mois ne la réclame plus');

-- Annulé : les colis sans argent reviennent aussi dans la liste.
select lives_ok($$ select public.gestion_annuler_versement(tests.id('A'), (select (r ->> 'id')::uuid from x)) $$, 'le versement annulé');
select is(jsonb_array_length(pg_temp.e() #> '{a_recevoir,0,sans_encaisser}'), 3, '… les trois sont de nouveau à cocher');

-- ---------------------------------------------------------------------
-- L'ancien écart qui n'était que des frais
-- ---------------------------------------------------------------------
create function pg_temp.dit(p_montant bigint, p_raison text default 'retour d''un colis refusé') returns jsonb language sql as $$ select public.gestion_ecart_en_frais(tests.id('A'), (select id from m), p_montant, p_raison) $$;
select is(tests.indice($$ select pg_temp.dit(15001) $$), 'ecart_frais', 'pas plus que l''écart');
select is(tests.indice($$ select pg_temp.dit(0) $$), 'ecart_frais', 'ni rien');
select is(tests.indice($$ select pg_temp.dit(8000, ' ') $$), 'raison', 'ni sans raison');
select is((pg_temp.dit(8000) ->> 'reste_millimes')::bigint, 7000::bigint, 'sur les 15 qu''on n''attendait plus, 8 étaient le retour d''un refus');
select results_eq($$ select (a #>> '{livreurs,garde_millimes}')::bigint, (b #>> '{livreurs,perdu_millimes}')::bigint from (select pg_temp.mois(tests.avant()) a, pg_temp.mois(tests.auj()) b) x $$,
  $$ values (13000::bigint, 7000::bigint) $$, 'ils passent des pertes aux frais, au mois du versement');
select is((pg_temp.dit(7000, 'son carburant') ->> 'reste_millimes')::bigint, 0::bigint, 'le reste aussi, avec sa raison');
select results_eq($$ select (v ->> 'ecart_millimes')::bigint, v ->> 'autres_frais_raison' from jsonb_array_elements(pg_temp.e() -> 'versements') v where v ->> 'id' = (select id::text from m) $$,
  $$ values (0::bigint, 'retour d''un colis refusé ; son carburant') $$, 'le compte est bon, et les deux raisons restent');
select is(tests.indice($$ select pg_temp.dit(1) $$), 'complet', 'plus rien à dire');
reset role;
select is((select count(*)::integer from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'versement.ecart_en_frais'), 2, 'le journal garde qui l''a dit');
-- Ses frais jamais notés : l'écart entier était ses frais, le mois du versement ne change pas.
select pg_temp.colis('ancien', 50000, tests.avant());
select tests.connecte('proprio_a');
create temp table a as select (pg_temp.verse('{ancien}', 41000, null, tests.avant() + 2) ->> 'id')::uuid as id, null::text as reste;
update a set reste = pg_temp.mois(tests.avant()) ->> 'reste_millimes';
select is((select public.gestion_ecart_en_frais(tests.id('A'), id, 9000, 'ses frais') ->> 'reste_millimes' from a), '0', 'un versement d''avant, sans frais notés : ses 9 dinars étaient ses frais');
select is((select pg_temp.mois(tests.avant()) ->> 'reste_millimes' = reste from a), true, '… le mois les comptait déjà : il ne bouge pas');
reset role; select tests.connecte('lecture_a');
select is(tests.indice($$ select public.gestion_ecart_en_frais(tests.id('A'), gen_random_uuid(), 1, 'x') $$), 'role', 'la lecture ne le dit pas');

select * from finish();
rollback;
