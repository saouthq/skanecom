-- =====================================================================
-- 330 · Le livreur va reprendre une pièce, sans en porter une autre
--       (…_reprise) : ni stock ni argent avant le retour, qui la ferme ;
--       le bordereau la lit, le client aussi, « À faire » la compte.
-- =====================================================================
begin;
\ir outils.psql

select plan(33);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values (tests.nouvel_id('plaid'), tests.id('A'), tests.id('cat_a'), 'plaid-330', 'Plaid', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('v_plaid'), tests.id('A'), tests.id('plaid'), 'PLA-330', '{}', 95000, 10);

create function pg_temp.commande(p_nom text, p_adresse text) returns text language plpgsql security definer as $$
declare v_numero text;
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_nom, livraison_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                                mode_livraison, sous_total_millimes, frais_livraison_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Hajer', '+21620000001', 'Zohra', '+21620000002', p_adresse, case when p_adresse is not null then 'Tunis' end, case when p_adresse is not null then 'tunis' end,
          case when p_adresse is not null then 'domicile' else 'retrait' end, 190000, 7000, 197000);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id('l_' || p_nom), tests.id('A'), tests.id(p_nom), tests.id('v_plaid'), 'Plaid', 'PLA-330', 95000, 2, 190000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom) returning numero into v_numero;
  return v_numero;
end; $$;
create temp table faits (qui text primary key, n text); grant all on faits to authenticated, anon;
insert into faits values ('hajer', pg_temp.commande('hajer', '1 rue de Rome')), ('comptoir', pg_temp.commande('comptoir', null));
create function pg_temp.n(p text) returns text language sql as $$ select n from faits where qui = p $$;
create function pg_temp.stock() returns integer language sql security definer as $$ select stock from public.variantes where id = tests.id('v_plaid') $$;
create function pg_temp.envoyer(p_qui text, p_quantite integer, p_rendre bigint default 95000, p_raison text default 'avis', p_consigne text default null) returns jsonb language sql as $$
  select public.gestion_envoyer_reprendre(tests.id('A'), pg_temp.n(p_qui), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_' || p_qui), 'quantite', p_quantite)), p_raison, p_rendre, p_consigne) $$;
create function pg_temp.vue() returns jsonb language sql security definer as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id('hajer')) -> 'reprise' $$;
create function pg_temp.rembourse() returns bigint language sql security definer as $$ select rembourse_millimes from public.commandes where id = tests.id('hajer') $$;

-- ---------------------------------------------------------------------
-- Ce qui ne part pas
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.envoyer('comptoir', 1) $$), 'adresse', 'à retirer au magasin : personne à qui l''envoyer');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 0) $$), 'lignes', 'sans pièce : non');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 3) $$), 'quantite', 'plus que livré : non');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1, 198000) $$), 'montant', 'plus que la commande : non');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1, -1) $$), 'montant', 'un montant négatif : non');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1, 95000, null) $$), 'raison', 'sans motif : non');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1, 0, 'avis', repeat('a', 201)) $$), 'consigne', 'un mot trop long : non');
select is(tests.indice(format($$ select public.gestion_envoyer_reprendre(tests.id('A'), %L, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_comptoir'), 'quantite', 1)), 'avis', 0) $$, pg_temp.n('hajer'))), 'ligne', 'la pièce d''une autre commande : non');
select tests.connecte('prepa_a');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1) $$), 'role', 'la préparation ne l''envoie pas');
select tests.connecte('proprio_b');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1) $$), 'role', 'une autre boutique non plus');
select throws_ok($$ select public.gestion_reprises(tests.id('A')) $$, '42501', null, 'et ne les lit pas');

-- ---------------------------------------------------------------------
-- Envoyé : rien ne bouge, tout se lit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table avant as select pg_temp.stock() as stock; grant select on avant to authenticated;
select lives_ok($$ select pg_temp.envoyer('hajer', 1, 95000, 'avis', '  Sonner   chez la voisine ') $$, 'le livreur ira reprendre un plaid, et rendre 95 dinars');
select is(pg_temp.stock(), (select stock from avant), 'le stock ne bouge pas');
select is(pg_temp.rembourse(), 0::bigint, 'l''argent non plus');
select is(tests.indice($$ select pg_temp.envoyer('hajer', 1) $$), 'deja', 'deux reprises ouvertes chez le même client : non');
select is((select concat_ws('|', x ->> 'numero', x ->> 'nom', x ->> 'telephone', x ->> 'ligne1', x ->> 'a_rendre_millimes', x ->> 'consigne', x #>> '{commande_par,nom}', x #>> '{pieces,0,nom}', x #>> '{pieces,0,quantite}')
             from jsonb_array_elements(public.gestion_reprises(tests.id('A'), pg_temp.n('hajer'))) x),
          pg_temp.n('hajer') || '|Zohra|+21620000002|1 rue de Rome|95000|Sonner chez la voisine|Hajer|Plaid|1', 'le bordereau : chez qui, quoi, combien, et le mot du livreur');
select is(jsonb_array_length(public.gestion_reprises(tests.id('A'))), 1, 'toutes celles à faire : celle-là');
select is(jsonb_array_length(public.gestion_reprises(tests.id('A'), pg_temp.n('comptoir'))), 0, 'aucune sur l''autre commande');
select is(public.gestion_suites(tests.id('A')) #>> '{reprise,numero}', pg_temp.n('hajer'), '« À faire » y mène');
select is(pg_temp.vue(), '{"pieces": [{"nom": "Plaid", "libelle": null, "quantite": 1}], "a_rendre_millimes": 95000}'::jsonb, 'le client lit ce qu''on vient reprendre et ce qu''on lui rend, rien d''interne');
reset role;
select is((select commentaire from public.commande_evenements where commande_id = tests.id('hajer') and commentaire like 'Le livreur va%'), 'Le livreur va reprendre 1 × Plaid et rendre 95,000 TND au client', 'l''historique le dit');

-- ---------------------------------------------------------------------
-- Annulée, puis renvoyée ; la pièce arrive
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_annuler_reprise(tests.id('A'), pg_temp.n('hajer')) ->> 'deja', 'false', 'annulée');
select is(public.gestion_annuler_reprise(tests.id('A'), pg_temp.n('hajer')) ->> 'deja', 'true', 'deux clics : une fois');
select is(jsonb_array_length(public.gestion_reprises(tests.id('A'))), 0, 'plus rien à reprendre');
select is(pg_temp.vue(), 'null'::jsonb, 'le client ne le lit plus');
select lives_ok($$ select pg_temp.envoyer('hajer', 1, 0) $$, 'renvoyé, sans argent à remettre');
reset role;
select is((select count(*)::int from public.commande_evenements where commande_id = tests.id('hajer') and commentaire = 'Le livreur va reprendre 1 × Plaid'), 1, '« 0 dinar à rendre » ne se dit pas');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_retour_client(tests.id('A'), %L, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_hajer'), 'quantite', 1, 'remettre', true)), 'avis', null, 95000, 'especes') $$, pg_temp.n('hajer')), 'la pièce arrive : le retour ordinaire');
select is(pg_temp.stock(), (select stock + 1 from avant), 'là, le stock remonte');
select is(jsonb_array_length(public.gestion_reprises(tests.id('A'))), 0, 'et la reprise se ferme toute seule');
reset role;
select is((select string_agg(issue, ',' order by cree_le, issue) from public.commande_reprises where commande_id = tests.id('hajer')), 'annulee,revenue', 'une annulée, une faite');
select tests.connecte('proprio_a');
select is((select count(*)::int from public.commande_reprises), 0, 'la table ne se lit que par les fonctions');
select is(public.gestion_export_tables(tests.id('A'), 'commandes') #> '{tables}' ? 'commande_reprises', true, 'l''export du départ l''emporte');

select * from finish();
rollback;
