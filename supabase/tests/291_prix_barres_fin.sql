-- =====================================================================
-- 291 · Les prix barrés ont un dernier jour : à minuit, les prix reviennent d'eux-mêmes
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

create function pg_temp.prix(p text) returns text language sql as $$
  select prix_millimes || '/' || coalesce(prix_barre_millimes::text, '-') from public.variantes where id = tests.id(p) $$;
create function pg_temp.indice(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql; return null;
exception when others then get stacked diagnostics v = pg_exception_hint; return coalesce(nullif(v, ''), sqlerrm);
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;
create function tests.solde(p_nom text) returns public.soldes language sql stable security definer set search_path = '' as $$
  select s from public.soldes s where s.boutique_id = tests.id('A') and s.nom = p_nom $$;
-- Minuit vient de passer : l'opération a commencé hier, son heure est dépassée.
create function tests.minuit(p_nom text) returns void language sql volatile security definer set search_path = '' as $$
  update public.soldes set lancees_le = now() - interval '1 day', fin = now() - interval '10 seconds' where boutique_id = tests.id('A') and nom = p_nom $$;
grant execute on function tests.solde(text), tests.minuit(text) to authenticated, service_role;
create temp table avant as select pg_temp.prix('variante_a') as a;
grant select on avant to authenticated, service_role, anon;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict do nothing;
select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- Le dernier jour, au lancement
-- ---------------------------------------------------------------------
select is(pg_temp.indice(format('select public.gestion_lancer_soldes(tests.id(''A''), ''Hier'', null, 30, %L)', (now() at time zone 'Africa/Tunis')::date - 1)), 'fin', 'hier : refusé');
select is(pg_temp.indice(format('select public.gestion_lancer_soldes(tests.id(''A''), ''Loin'', null, 30, %L)', (now() at time zone 'Africa/Tunis')::date + 400)), 'fin', 'dans plus d''un an : refusé, l''année est sans doute fausse');
select is(public.gestion_lancer_soldes(tests.id('A'), 'Réveillon', tests.id('cat_a'), 30, (now() at time zone 'Africa/Tunis')::date) ->> 'dernier_jour',
  ((now() at time zone 'Africa/Tunis')::date)::text, 'aujourd''hui est un dernier jour possible');
select is((tests.solde('Réveillon')).fin, (((now() at time zone 'Africa/Tunis')::date + 1)::timestamp) at time zone 'Africa/Tunis', 'il finit à minuit, heure de Tunis : le dernier jour est inclus');
select is((select x ->> 'dernier_jour' from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') x where x ->> 'nom' = 'Réveillon'),
  ((now() at time zone 'Africa/Tunis')::date)::text, 'l''écran le rend');
select is((select x ->> 'dernier_jour' from jsonb_array_elements(public.gestion_soldes_du_produit(tests.id('A'), tests.id('produit_a'))) x), ((now() at time zone 'Africa/Tunis')::date)::text, 'la fiche de l''article aussi');
select isnt(pg_temp.prix('variante_a'), (select a from avant), 'le prix a baissé');

-- Changer, retirer
select is(public.gestion_dater_soldes(tests.id('A'), (tests.solde('Réveillon')).id, (now() at time zone 'Africa/Tunis')::date + 3) ->> 'dernier_jour', ((now() at time zone 'Africa/Tunis')::date + 3)::text, 'le dernier jour se change');
select is(pg_temp.indice(format('select public.gestion_dater_soldes(tests.id(''A''), %L, %L)', (tests.solde('Réveillon')).id, (now() at time zone 'Africa/Tunis')::date - 1)), 'fin', 'jamais pour hier');
reset role; select tests.anonyme();
select is(public.promo_jusqu_au(tests.id('A'), tests.id('produit_a')), (now() at time zone 'Africa/Tunis')::date + 3, 'la vitrine dit ce dernier jour (nadia N092)');
select is(public.promo_jusqu_au(tests.id('B'), tests.id('produit_a')), null, 'pas pour une autre boutique');
reset role; select tests.connecte('proprio_a');
select public.gestion_dater_soldes(tests.id('A'), (tests.solde('Réveillon')).id, null);
select is((tests.solde('Réveillon')).fin, null, 'et se retire');
select is(public.promo_jusqu_au(tests.id('A'), tests.id('produit_a')), null, 'la vitrine ne promet plus de date');
reset role; select tests.connecte('prepa_a');
select is(pg_temp.indice(format('select public.gestion_dater_soldes(tests.id(''A''), %L, null)', (tests.solde('Réveillon')).id)), 'role', 'la préparation n''y touche pas');
reset role;
select is((select apres ->> 'dernier_jour' from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'soldes.dater' order by id limit 1), ((now() at time zone 'Africa/Tunis')::date + 3)::text, 'au journal');

-- ---------------------------------------------------------------------
-- Minuit : la tâche de l'heure
-- ---------------------------------------------------------------------
select tests.connecte('service_role');
reset role; set local role service_role;
select is(public.soldes_terminer_dues(), '{"faits": 0, "echecs": 0, "raison": null, "boutiques": []}'::jsonb, 'sans dernier jour, rien n''est dû');
select tests.minuit('Réveillon');
select is(public.soldes_terminer_dues() ->> 'faits', '1', 'minuit passé : l''opération se termine');
select is(pg_temp.prix('variante_a'), (select a from avant), 'le prix d''avant est revenu');
select is(public.soldes_terminer_dues() ->> 'faits', '0', 'une seule fois');
select is(public.soldes_terminer_dues() -> 'boutiques', (select jsonb_build_array(b.slug) from plateforme.boutiques b where b.id = tests.id('A')), 'la boutique est encore nommée : sa vitrine se renouvelle');
reset role;
select ok((tests.solde('Réveillon')).d_office and (tests.solde('Réveillon')).terminees_par is null, 'terminée d''elle-même, par personne');
select is((select apres ->> 'd_office' from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'soldes.terminer' order by id desc limit 1), 'true', 'et le journal le dit');

-- ---------------------------------------------------------------------
-- La tâche tarde : le panier et la commande rendent les prix d'eux-mêmes
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Panier', tests.id('cat_a'), 30, (now() at time zone 'Africa/Tunis')::date);
reset role; select tests.minuit('Panier');
set local role service_role;
select public.panier_stock(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)));
reset role;
select is(pg_temp.prix('variante_a'), (select a from avant), 'ouvrir le panier après minuit : le prix plein');
select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Commande', tests.id('cat_a'), 30, (now() at time zone 'Africa/Tunis')::date);
reset role; select tests.minuit('Commande');
set local role service_role;
select ok(public.commande_passage(tests.id('A'), 'visiteur') is not null, 'le passage remis avant la commande');
reset role;
select is(pg_temp.prix('variante_a'), (select a from avant), 'a rendu le prix : la commande se chiffre au prix plein');

-- ---------------------------------------------------------------------
-- La formule s'arrête pendant l'opération
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Essai fini', tests.id('cat_a'), 30, null);
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{modules,prix_barres}', null, 'formule ouverte : rien à rappeler');
reset role; delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'promotions';
select tests.connecte('proprio_a');
select isnt(pg_temp.prix('variante_a'), (select a from avant), 'la formule s''arrête : les prix promis tiennent');
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{modules,prix_barres}', '1', 'sans dernier jour, « Aujourd''hui » le rappelle');
select lives_ok(format('select public.gestion_dater_soldes(tests.id(''A''), %L, %L)', (tests.solde('Essai fini')).id, (now() at time zone 'Africa/Tunis')::date), 'on peut encore lui donner un dernier jour');
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{modules,prix_barres}', null, 'et le rappel s''en va');
reset role; select tests.minuit('Essai fini');
set local role service_role;
select public.soldes_terminer_dues();
reset role;
select is(pg_temp.prix('variante_a'), (select a from avant), 'à son heure, les prix reviennent, formule ouverte ou non');

select * from finish();
rollback;
