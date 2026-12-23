-- =====================================================================
-- 288 · La facture demandée se dit (…_factures_dites) ; les jours fériés
--       (…_jours_feries) ; l'adresse sur le colis (…_expediteur_colis)
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.regle(p_cle text, p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.lue() returns jsonb language sql as $$ select c -> 'facture' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;

-- ---------------------------------------------------------------------
-- La facture au nom d'une société
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.lue(), 'null'::jsonb, 'pas demandée : rien à en dire');
reset role; select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_facture_remise(tests.id('A'), pg_temp.num()) $$), 'facturation', 'rien à remettre');
select public.gestion_regler_facturation(tests.id('A'), pg_temp.num(), '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "7654321B/M/000"}');
select tests.connecte('client_a');
select is(pg_temp.lue(), '{"societe": "Bâtiplus SARL", "remise_le": null, "numero": null}'::jsonb, 'demandée : au nom de qui, et pas encore remise');
reset role; select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) -> 'facture', null, 'pas encore livrée : elle ne se réclame pas');
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a'); update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{facture,numero}', pg_temp.num(), 'livrée : elle est à remettre');
select is(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) -> pg_temp.num(), '["facture"]'::jsonb, 'et se voit dans la liste');
-- SkanFact l'a faite : son numéro.
reset role;
insert into public.skanfact_envois (boutique_id, commande_id, entreprise, genre, cle, etat, reponse, fait_le)
values (tests.id('A'), tests.id('commande_a'), gen_random_uuid(), 'facture', 'essai', 'fait', '{"facture": {"numero": "F-2026-0012"}}', now());
select tests.connecte('client_a');
select is(pg_temp.lue() ->> 'numero', 'F-2026-0012', 'faite par SkanFact : son numéro');
reset role; select tests.connecte('lecture_a');
select is(tests.indice($$ select public.gestion_facture_remise(tests.id('A'), pg_temp.num()) $$), 'role', 'la lecture seule ne la note pas');
reset role; select tests.connecte('prepa_a');
select lives_ok($$ select public.gestion_facture_remise(tests.id('A'), pg_temp.num()) $$, 'la préparation l''a mise dans le colis');
select public.gestion_facture_remise(tests.id('A'), pg_temp.num());
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'commande.facture_remise'), 1, 'deux clics : une ligne au journal');
select tests.connecte('client_a');
select isnt(pg_temp.lue() ->> 'remise_le', null, 'le client lit qu''elle lui a été remise');
reset role; select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) -> 'facture', null, 'elle n''attend plus');
select public.gestion_facture_remise(tests.id('A'), pg_temp.num(), false);
select is(public.gestion_suites(tests.id('A')) #>> '{facture,nombre}', '1', 'notée par erreur : elle attend de nouveau');
reset role;
update public.commandes set livree_at = now() - interval '61 days' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) -> 'facture', null, 'livrée il y a plus de deux mois : la boutique l''a réglée à sa façon');
-- L'e-mail de commande la porte aussi.
reset role;
insert into public.courriels_commandes (boutique_id, commande_id, evenement) values (tests.id('A'), tests.id('commande_a'), 'livree');
update public.commandes set note_client = 'C''est pour le réveillon' where id = tests.id('commande_a');
select tests.service();
select is((select f #>> '{commande,facture,societe}' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 10)) f where f ->> 'evenement' = 'livree'), 'Bâtiplus SARL', 'l''e-mail « livrée » dit la facture');
reset role;
insert into public.courriels_commandes (boutique_id, commande_id, evenement) values (tests.id('A'), tests.id('commande_a'), 'equipe');
select tests.service();
select is((select f #>> '{commande,note_client}' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 10)) f where f ->> 'evenement' = 'equipe'), 'C''est pour le réveillon', 'et celui de l''équipe, la note de la cliente');

-- ---------------------------------------------------------------------
-- Les jours sans livraison
-- ---------------------------------------------------------------------
reset role;
select is((select string_agg(cle || '=' || (defaut #>> '{}'), ' ' order by cle) from plateforme.reglages_catalogue where cle in ('livraison.jours_feries', 'livraison.jours_fermes', 'commande.echange_client_jours', 'livraison.adresse_expediteur')),
  'commande.echange_client_jours=0 livraison.adresse_expediteur= livraison.jours_feries=true livraison.jours_fermes=', 'les fériés sautés d''origine, le reste vide ou éteint');
select lives_ok($$ select pg_temp.regle('livraison.jours_fermes', to_jsonb(E'2027-03-10/2027-03-11 Aïd el-Fitr\n2027-08-01/2027-08-15'::text)) $$, 'une fête, une fermeture');
select is(tests.indice($$ select pg_temp.regle('livraison.jours_fermes', '"le 10 mars"') $$), 'jours', 'illisible : refusé');
select is(tests.indice($$ select pg_temp.regle('livraison.jours_fermes', '"2027-02-30/2027-02-30"') $$), 'jours', 'un jour qui n''existe pas : refusé');
select is(tests.indice($$ select pg_temp.regle('livraison.jours_fermes', '"2027-03-11/2027-03-10"') $$), 'jours', 'à l''envers : refusé');
select is(tests.indice($$ select pg_temp.regle('livraison.jours_fermes', '"2027-01-01/2027-12-31"') $$), 'jours', 'toute l''année : refusé');
select lives_ok($$ select pg_temp.regle('livraison.jours_fermes', '""') $$, 'et se vide');

-- ---------------------------------------------------------------------
-- L'adresse sur le bordereau
-- ---------------------------------------------------------------------
select pg_temp.regle('legal.adresse', '"14 rue de l''Olivier, 4011 Hammam Sousse"');
create function pg_temp.adresse() returns text language sql as $$ select public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{expediteur,adresse}' $$;
select tests.connecte('proprio_a');
select is(pg_temp.adresse(), '14 rue de l''Olivier, 4011 Hammam Sousse', 'une boutique qui n''a rien éteint garde l''adresse du siège');
reset role; select pg_temp.regle('contact.adresse_visite', 'false'); select tests.connecte('proprio_a');
select is(pg_temp.adresse(), null, '« On peut venir me voir » éteint : pas d''adresse sur le colis');
select isnt(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{expediteur,nom}', null, 'le nom de la boutique, oui');
reset role; select pg_temp.regle('livraison.adresse_expediteur', '"Dépôt Aramex, Sousse"'); select tests.connecte('proprio_a');
select is(pg_temp.adresse(), 'Dépôt Aramex, Sousse', 'une adresse de retour réglée l''emporte');
reset role; select pg_temp.regle('contact.adresse_visite', 'true'); select tests.connecte('proprio_a');
select is(pg_temp.adresse(), 'Dépôt Aramex, Sousse', 'dans les deux cas');

-- Rien de tout cela ne change le délai légal.
reset role;
select is(private.fin_retractation(tests.id('A'), '2026-12-28 12:00+01'), (select private.fin_retractation(tests.id('B'), '2026-12-28 12:00+01')), 'la rétractation ne dépend pas des fermetures de la boutique');
select ok(not has_function_privilege('anon', 'public.gestion_suites(uuid)', 'execute') and not has_function_privilege('anon', 'public.gestion_signes(uuid, text[])', 'execute')
      and not has_function_privilege('anon', 'public.gestion_facture_remise(uuid, text, boolean)', 'execute'), 'rien n''est ouvert au visiteur');

select * from finish();
rollback;
