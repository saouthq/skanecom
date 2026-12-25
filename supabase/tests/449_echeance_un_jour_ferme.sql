-- =====================================================================
-- 449 · Une échéance qui tombe un jour sans livraison le dit (alpha,
--       mourad N106) : les deux lectures des échéances donnent les jours
--       sans livraison de la boutique, à la comptabilité aussi ;
--       l'échéance, elle, ne bouge pas.
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date + p_jours $$;
create function tests.num() returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id('abid') $$;
create function tests.reglage(p_cle text, p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
do $$ begin perform tests.cree_utilisateur('compta_a'); end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
select tests.reglage('paiement.echeance', 'true');
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 10, 'reception', 'Pour le jeu d''essai');
reset role;

-- Livrée il y a 21 jours, à trente jours : due dans 9 jours, comme celle d'Abid.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                              mode_paiement, reglement_moyen, reglement_delai, echeance_le, mode_livraison, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, confirmee_at, expediee_at, livree_at)
select tests.nouvel_id('abid'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'livree',
       'echeance', 'cheque', 30, tests.jour(9), 'domicile', 100000, 0, 100000, t, t, t, t from (select now() - interval '21 days' as t) x;
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.id('A'), tests.id('abid'), tests.id('variante_a'), 'Valise cabine', 100000, 1, 100000);
grant execute on all functions in schema tests to anon, authenticated, service_role;

create function tests.fiche() returns jsonb language sql stable as $$ select public.gestion_reglement_commande(tests.id('A'), tests.num()) $$;
create function tests.dus() returns jsonb language sql stable as $$ select public.gestion_reglements_dus(tests.id('A')) $$;
create function tests.due_le() returns date language sql stable security definer as $$ select echeance_le from public.commandes where id = tests.id('abid') $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Rien d'écrit : les fêtes à date fixe, comme la vitrine
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.fiche() -> 'jours_fermes', '{"feries":true,"fermes":""}'::jsonb, 'sans réglage : les fêtes fixes, aucun jour à elle');
select is(tests.dus() -> 'jours_fermes', tests.fiche() -> 'jours_fermes', 'la liste dit la même chose que la fiche');
select is(tests.fiche() ->> 'echeance_le', tests.jour(9)::text, 'l''échéance d''Abid, dans neuf jours');
reset role;

-- ---------------------------------------------------------------------
-- 2. L'Aïd coché, le jour de l'échéance compris
-- ---------------------------------------------------------------------
select tests.reglage('livraison.jours_fermes', to_jsonb(format('%s/%s Aïd el-Fitr', tests.jour(8), tests.jour(9))));
select tests.reglage('livraison.jours_feries', 'false');
select tests.connecte('proprio_a');
select is(tests.fiche() #>> '{jours_fermes,fermes}', format('%s/%s Aïd el-Fitr', tests.jour(8), tests.jour(9)), 'la fiche lit la période, avec son nom');
select is(tests.fiche() #>> '{jours_fermes,feries}', 'false', '… et que la boutique livre les jours fériés');
select is(tests.dus() -> 'jours_fermes', tests.fiche() -> 'jours_fermes', 'la liste de « Ce que doivent » aussi');
select ok(tests.dus()::text like '%' || tests.num() || '%', '… où la commande est encore due');
select is(tests.due_le(), tests.jour(9), 'l''échéance ne bouge pas seule : elle est convenue');
reset role;

-- ---------------------------------------------------------------------
-- 3. Qui les lit
-- ---------------------------------------------------------------------
select tests.connecte('compta_a');
select is(tests.dus() #>> '{jours_fermes,fermes}', format('%s/%s Aïd el-Fitr', tests.jour(8), tests.jour(9)), 'la comptabilité les lit, elle qui attend le règlement');
select is(tests.fiche() #>> '{jours_fermes,fermes}', format('%s/%s Aïd el-Fitr', tests.jour(8), tests.jour(9)), '… sur la fiche aussi');
reset role;
select tests.connecte('proprio_b');
select throws_ok($$ select tests.dus() $$, '42501', null, 'la boutique d''à côté, non');
reset role;
select ok(not has_function_privilege('authenticated', 'private.jours_sans_livraison(uuid)', 'execute') and not has_function_privilege('anon', 'private.jours_sans_livraison(uuid)', 'execute'), 'la lecture seule n''est ouverte à personne');
select is(private.jours_sans_livraison(tests.id('B')), '{"feries":true,"fermes":""}'::jsonb, 'et le réglage de l''une ne déteint pas sur l''autre');

select * from finish();
rollback;
