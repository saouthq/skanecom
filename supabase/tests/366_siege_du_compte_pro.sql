-- =====================================================================
-- 366 · Le siège d'un compte professionnel : donné une fois, il est sur ses
--       factures avant l'adresse de livraison (alpha, Mourad R1 ;
--       …_siege_du_compte_pro)
-- =====================================================================
begin;
\ir outils.psql

select plan(31);
create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Khelil SARL"'), (tests.id('A'), 'legal.adresse', '"Route de Tunis, Sfax"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE', '{"couleur": "Grise"}', 119000, 50, true);
-- Une commande de Bâtiplus, livrée au chantier.
create function tests.chantier(p_nom text, p_facturation jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, livraison_code_postal,
                                sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes, facturation)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Karim Bâtiplus', '+21620000001', 'École primaire, chantier Bâtiplus', 'Mareth', 'gabes', '6080', 119000, 0, 0, 119000, p_facturation);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), tests.id('gaine'), 'Gaine', 'G', 119000, 1, 119000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
end $$;
create function tests.n(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.carte(p_nom text) returns jsonb language sql stable as $$ select public.gestion_facture_commande(tests.id('A'), tests.n(p_nom)) $$;
create function tests.imprimee(p_nom text) returns text language sql stable security definer set search_path = '' as $$
  select f.contenu #>> '{client,adresse}' from public.factures f where f.commande_id = tests.id(p_nom) and f.genre = 'facture' and f.annulee_par is null $$;
create function tests.bati() returns jsonb language sql immutable as $$ select '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000"}'::jsonb $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.chantier('avant', tests.bati()), tests.chantier('c1', tests.bati()), tests.chantier('c2', null), tests.chantier('autre', '{"raison_sociale": "Sud Travaux", "matricule_fiscal": "7777777C/A/M/000"}'),
       tests.chantier('ecrite', tests.bati() || '{"adresse": {"ligne1": "Dépôt 3", "ville": "Sfax", "code_postal": "3000"}}');

-- ---------------------------------------------------------------------
-- 1. Avant : la livraison, et la boîte le dit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.carte('avant') #>> '{client,adresse}', 'École primaire, chantier Bâtiplus, 6080 Mareth, Gabès', 'sans siège connu : l''adresse du chantier');
select is((tests.carte('avant') ->> 'siege_inconnu')::boolean, true, 'la boîte sait que ce n''est pas forcément la sienne');
select is((tests.carte('c2') ->> 'siege_inconnu')::boolean, false, 'au nom d''une personne, rien à demander');

-- ---------------------------------------------------------------------
-- 2. Le client le donne en demandant son compte
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(tests.indice($$ select public.demander_compte_pro(tests.id('A'), 'Bâtiplus SARL', '1234567A/M/000', null, null, '{"ligne1": "Zone industrielle, lot 14", "ville": "", "code_postal": ""}') $$), 'adresse', 'une rue sans ville ne fait pas une adresse');
select is(tests.indice($$ select public.demander_compte_pro(tests.id('A'), 'Bâtiplus SARL', '1234567A/M/000', null, null, '{"ligne1": "Zone industrielle", "ville": "Gabès", "code_postal": "60"}') $$), 'adresse', 'ni un code postal de deux chiffres');
select is(public.demander_compte_pro(tests.id('A'), 'Bâtiplus SARL', '1234567A/M/000', 'Bâtiment', null, '{"ligne1": " Zone industrielle,  lot 14 ", "ville": "Gabès Sud", "code_postal": "6000"}') -> 'adresse',
  '{"ligne1": "Zone industrielle, lot 14", "ville": "Gabès Sud", "code_postal": "6000"}'::jsonb, 'sa demande le porte');
select is(public.demander_compte_pro(tests.id('A'), 'Bâtiplus SARL', '1234567A/M/000', 'Bâtiment') #>> '{adresse,ville}', 'Gabès Sud', 'un écran d''avant, qui n''en parle pas, ne l''efface pas');
select tests.connecte('proprio_a');
select is(public.gestion_compte_pro(tests.id('A'), tests.id('fiche_client_a')) #>> '{compte,adresse,ligne1}', 'Zone industrielle, lot 14', 'la boutique le lit sur sa fiche');
select is(tests.carte('c1') #>> '{client,adresse}', 'École primaire, chantier Bâtiplus, 6080 Mareth, Gabès', 'pas encore validé : rien ne change');
select public.gestion_decider_compte_pro(tests.id('A'), tests.id('fiche_client_a'), 'valide');

-- ---------------------------------------------------------------------
-- 3. Ses factures portent son siège
-- ---------------------------------------------------------------------
select is(tests.carte('c1') #>> '{client,adresse}', 'Zone industrielle, lot 14, 6000 Gabès Sud', 'validé : le siège, plus le chantier');
select is((tests.carte('c1') ->> 'siege_inconnu') || ' ' || (tests.carte('c1') ->> 'siege'), 'false Zone industrielle, lot 14, 6000 Gabès Sud', 'et la carte le montre');
select lives_ok($$ select public.gestion_faire_facture(tests.id('A'), tests.n('c1')) $$, 'la facture se fait');
select is(tests.imprimee('c1'), 'Zone industrielle, lot 14, 6000 Gabès Sud', 'au siège');
select is(tests.carte('c2') -> 'societe_connue' -> 'adresse', '{"ligne1": "Zone industrielle, lot 14", "ville": "Gabès Sud", "code_postal": "6000"}'::jsonb, 'une commande sans société : la proposition a le siège');
select is(tests.carte('c2') #>> '{client,adresse}', 'École primaire, chantier Bâtiplus, 6080 Mareth, Gabès', 'au nom de Karim, c''est toujours chez lui');
select public.gestion_faire_facture(tests.id('A'), tests.n('c2'), p_societe => true);
select is(tests.imprimee('c2'), 'Zone industrielle, lot 14, 6000 Gabès Sud', 'faite au nom de la société : au siège');
select is(tests.carte('autre') #>> '{client,adresse}', 'École primaire, chantier Bâtiplus, 6080 Mareth, Gabès', 'une autre société n''a pas le siège de Bâtiplus');
select is(tests.carte('ecrite') #>> '{client,adresse}', 'Dépôt 3, 3000 Sfax', 'l''adresse écrite sur la commande passe devant');
select is(public.gestion_facturation(tests.id('A'), tests.n('c1')) #>> '{compte_pro,adresse,ville}', 'Gabès Sud', 'et la saisie de la société part de lui');
reset role;
select is((select private.siege_connu(c) from public.commandes c where c.id = tests.id('c2')), 'Zone industrielle, lot 14, 6000 Gabès Sud', 'SkanFact le reçoit aussi');

-- ---------------------------------------------------------------------
-- 4. La boutique le corrige, ou le donne à l'ouverture
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_client_a'), '{"ligne1": "Rue 8"}') $$), 'adresse', 'la ville manque');
select is(public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_client_a'), '{"ligne1": "Avenue Farhat Hached", "ville": "Gabès", "code_postal": ""}') ->> 'ville', 'Gabès', 'elle le change sur sa fiche');
select is(tests.carte('avant') #>> '{client,adresse}', 'Avenue Farhat Hached, Gabès', 'les prochaines factures suivent');
select is(tests.imprimee('c1'), 'Zone industrielle, lot 14, 6000 Gabès Sud', 'celle qui est faite ne bouge pas');
select is(tests.indice($$ select public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_invite_a'), '{"ligne1": "Rue 8", "ville": "Sfax"}') $$), 'pro', 'un client sans compte professionnel n''en a pas');
select is(public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_client_a'), '{}'), null, 'vidée : retirée');
select public.gestion_ouvrir_compte_pro(tests.id('A'), '{"telephone": "22 333 444", "raison_sociale": "Électro Sud", "adresse": {"ligne1": "Rue des Orangers", "ville": "Sfax", "code_postal": "3000"}}');
reset role;
select is((select adresse ->> 'ville' from public.comptes_pro where boutique_id = tests.id('A') and raison_sociale = 'Électro Sud'), 'Sfax', 'ouvert par la boutique, avec son siège');
select is((select count(*)::integer from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'clients.siege'), 2, 'chaque changement est au journal');

-- Qui.
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_client_a'), '{"ligne1": "Rue 8", "ville": "Sfax"}') $$, '42501', null, 'la préparation ne change pas un siège');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_adresse_pro(tests.id('A'), tests.id('fiche_client_a'), '{"ligne1": "Rue 8", "ville": "Sfax"}') $$, '42501', null, 'une autre boutique non plus');
reset role;
select ok(not has_function_privilege('anon', 'public.demander_compte_pro(uuid, text, text, text, text, jsonb)', 'execute') and has_function_privilege('authenticated', 'public.demander_compte_pro(uuid, text, text, text, text, jsonb)', 'execute'), 'il faut un compte pour demander');

select * from finish();
rollback;
