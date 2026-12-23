-- =====================================================================
-- 318 · Ce que le livreur garde par colis, et ce qu'il doit encore (S013, S019, S025)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

create function pg_temp.colis(p_nom text, p_transporteur text, p_total bigint)
returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville,
                                livraison_gouvernorat, statut, mode_paiement, mode_livraison, transporteur, total_millimes, livree_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis',
          'tunis', 'livree', 'cod', 'domicile', p_transporteur, p_total, now() - interval '1 hour')
$$;
select pg_temp.colis('c1', 'Slah', 100001), pg_temp.colis('c2', 'Slah', 100001), pg_temp.colis('c3', 'Slah', 100001);
select pg_temp.colis('d1', ' slah ', 60000), pg_temp.colis('d2', 'Slah', 40000), pg_temp.colis('e1', 'Aramex', 5000);
create temp view n as select c.numero, x.nom from public.commandes c
  join (values ('c1'), ('c2'), ('c3'), ('d1'), ('d2'), ('e1')) x (nom) on c.id = tests.id(x.nom);
grant select on n to anon, authenticated;
create function pg_temp.e() returns jsonb language sql as $$ select public.gestion_encaissements(tests.id('A')) $$;
create function pg_temp.verse(p_transporteur text, p_noms text[], p_recu bigint, p_frais bigint)
returns jsonb language sql as $$
  select public.gestion_enregistrer_versement(tests.id('A'), p_transporteur, array(select numero from n where nom = any (p_noms)), p_recu,
                                              (now() at time zone 'Africa/Tunis')::date, null, null, p_frais) $$;
-- Le dernier versement, et ce que le tableau de bord dit de l'argent livré.
create function pg_temp.v() returns jsonb language sql as $$ select pg_temp.e() -> 'versements' -> 0 $$;
create function pg_temp.a() returns jsonb language sql as $$ select public.gestion_tableau_de_bord(tests.id('A'), 7) -> 'argent' $$;
create function pg_temp.complete(p_montant bigint, p_jour integer default 0) returns jsonb language sql as $$
  select public.gestion_completer_versement(tests.id('A'), (pg_temp.v() ->> 'id')::uuid, p_montant, (now() at time zone 'Africa/Tunis')::date + p_jour) $$;

reset role; select tests.connecte('proprio_a');
select is(pg_temp.e() -> 'a_recevoir' -> 0 -> 'frais_colis_millimes', 'null'::jsonb, 'au premier versement, ce qu''il garde n''est pas encore dit');
select is(pg_temp.e() -> 'a_recevoir' -> 0 -> 'cle', null, 'la clé du livreur ne sort pas');

-- S013 : trois colis, il garde 7 dinars chacun, il rend le reste.
select is(tests.indice($$ select pg_temp.verse('Slah', '{c1}', 1, -1) $$), 'frais', 'des frais négatifs : non');
select is(tests.indice($$ select pg_temp.verse('Slah', '{c1}', 1, 2000000) $$), 'frais', 'deux mille dinars par colis : non');
select results_eq($$ select (r ->> 'frais_millimes')::bigint, (r ->> 'ecart_millimes')::bigint from (select pg_temp.verse('Slah', '{c1,c2,c3}', 279003, 7000) r) x $$,
  $$ values (21000::bigint, 0::bigint) $$, 'il garde 3 × 7,000 : le compte est bon');
select results_eq($$ select (pg_temp.v() ->> 'manque_millimes')::bigint, (pg_temp.e() -> 'trente_jours' ->> 'frais_millimes')::bigint, (pg_temp.e() -> 'trente_jours' ->> 'ecart_millimes')::bigint $$,
  $$ values (0::bigint, 21000::bigint, 0::bigint) $$, 'rien ne manque ; ses frais ont leur ligne sur trente jours');
select is((select g ->> 'frais_colis_millimes' from jsonb_array_elements(pg_temp.e() -> 'a_recevoir') g where g ->> 'transporteur' ilike '%slah%'), '7000', 'le versement suivant le propose déjà, casse et espaces compris');
select is((select g -> 'frais_colis_millimes' from jsonb_array_elements(pg_temp.e() -> 'a_recevoir') g where g ->> 'transporteur' = 'Aramex'), 'null'::jsonb, 'pas pour un autre livreur');
-- S019 : trois parts arrondies, et la somme tombe juste.
select results_eq($$ select (pg_temp.a() ->> 'retenu_millimes')::bigint, (pg_temp.a() ->> 'dont_frais_millimes')::bigint $$,
  $$ values (21000::bigint, 21000::bigint) $$, 'le tableau de bord dit le même retenu, au millime près');
select is((pg_temp.a() ->> 'recu_millimes')::bigint, 279003::bigint, '… et le même reçu');

-- S025 : 100 attendus, il garde 14, il rend 56 : il en doit 30.
select is((pg_temp.verse('Slah', '{d1,d2}', 56000, 7000) ->> 'ecart_millimes')::bigint, -30000::bigint, 'il manque trente dinars, ses frais retirés');
select results_eq($$ select (pg_temp.v() ->> 'manque_millimes')::bigint, (pg_temp.e() -> 'manque' ->> 'nombre')::int, (pg_temp.e() -> 'manque' ->> 'millimes')::bigint $$,
  $$ values (30000::bigint, 1, 30000::bigint) $$, 'le versement le dit, l''écran aussi');
select is(tests.indice($$ select pg_temp.complete(30001) $$), 'complement', 'pas plus que ce qui manque');
select is(tests.indice($$ select pg_temp.complete(0) $$), 'complement', 'ni rien');
select is(tests.indice($$ select pg_temp.complete(1000, 1) $$), 'date_complement', 'ni daté de demain');
reset role; select tests.connecte('lecture_a');
select is(tests.indice($$ select pg_temp.complete(1000) $$), 'role', 'la lecture ne complète pas');
select is(tests.indice($$ select public.gestion_solder_versement(tests.id('A'), (pg_temp.v() ->> 'id')::uuid) $$), 'role', '… ni ne cesse d''attendre');
reset role; select tests.connecte('proprio_b');
select is(tests.indice($$ select public.gestion_completer_versement(tests.id('A'), gen_random_uuid(), 1, current_date) $$), 'role', 'une autre boutique non plus');
reset role; select tests.connecte('proprio_a');
select is((pg_temp.complete(10000) ->> 'reste_millimes')::bigint, 20000::bigint, 'dix dinars lundi : il en reste vingt');
select results_eq($$ select (pg_temp.v() ->> 'recu_millimes')::bigint, (pg_temp.v() ->> 'manque_millimes')::bigint, jsonb_array_length(pg_temp.v() -> 'complements'),
                            (pg_temp.v() -> 'complements' -> 0 ->> 'montant')::bigint, (pg_temp.v() -> 'complements' -> 0 ->> 'auteur') like '%@%' $$,
  $$ values (66000::bigint, 20000::bigint, 1, 10000::bigint, true) $$, 'le versement a grandi ; le complément garde son montant et son auteur');
select results_eq($$ select (pg_temp.a() ->> 'retenu_millimes')::bigint, (pg_temp.a() ->> 'dont_frais_millimes')::bigint $$,
  $$ values (55000::bigint, 35000::bigint) $$, 'au tableau de bord : 35 de frais, 20 qui manquent');
select lives_ok($$ select public.gestion_solder_versement(tests.id('A'), (pg_temp.v() ->> 'id')::uuid) $$, 'il ne viendra plus : on cesse d''attendre');
select results_eq($$ select (pg_temp.v() ->> 'manque_millimes')::bigint, (pg_temp.v() ->> 'ecart_millimes')::bigint, pg_temp.v() ->> 'solde_le' is not null, (pg_temp.e() -> 'manque' ->> 'nombre')::int $$,
  $$ values (0::bigint, -20000::bigint, true, 0) $$, 'plus rien d''attendu, et l''écart reste écrit');
select is(tests.indice($$ select pg_temp.complete(1000) $$), 'complet', 'un versement soldé ne se complète plus');

-- Sans dire ce qu'il garde : comme avant, un écart, rien d'attendu.
select is((pg_temp.verse('Aramex', '{e1}', 4000, null) ->> 'ecart_millimes')::bigint, -1000::bigint, 'frais non dits : l''écart tel quel');
select is((select (v ->> 'manque_millimes')::bigint from jsonb_array_elements(pg_temp.e() -> 'versements') v where v ->> 'transporteur' = 'Aramex'), 0::bigint, '… sans réclamer personne');
select results_eq($$ select (x ->> 'frais')::bigint, (x ->> 'ecart')::bigint from jsonb_array_elements(public.gestion_export(tests.id('A'), 'versements')) x where x ->> 'transporteur' = 'Slah' order by 1 $$,
  $$ values (14000::bigint, -20000::bigint), (21000, 0) $$, 'l''export porte les frais à part');

select * from finish();
rollback;
