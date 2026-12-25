-- =====================================================================
-- 353 · L'avoir d'une facture d'échange raconte l'échange, et la facture dit
--       ce qui est une pièce rendue et ce qui est une remise (alpha, Nadia
--       N101 ; …_avoir_d_un_echange).
--       Des bottes à 92,900, des ballerines à 68, un câble à 7 %.
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.retient(p_qui text, p_reponse jsonb) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_reponse ->> 'numero' returning numero $$;
create function tests.vend(p_qui text, p_pieces jsonb) returns text language sql volatile as $$
  select tests.retient(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-353-' || rpad(p_qui, 14, '0'), 'magasin', '{"nom": "Ines", "telephone": "20777666"}',
    p_pieces, '{"mode": "comptoir"}', '{}', true, null, (select sum((x ->> 'quantite')::int * v.prix_millimes)::bigint from jsonb_array_elements(p_pieces) x join public.variantes v on v.id = (x ->> 'variante_id')::uuid))) $$;
-- Une pièce rendue de chaque ligne, contre une autre : sur place, l'écart rendu en espèces.
create function tests.echange(p_qui text, p_de text, p_contre text, p_a_encaisser bigint, p_a_rendre bigint, p_ecart jsonb default '{"mode": "especes"}', p_remise jsonb default '{"mode": "place"}') returns text language sql volatile as $$
  select tests.retient(p_qui, public.gestion_echanger(tests.id('A'), tests.n(p_de), gen_random_uuid()::text,
    (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = p_de)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, p_remise, p_ecart, false, p_a_encaisser, p_a_rendre)) $$;
create function tests.facture(p_qui text) returns text language sql volatile as $$ select public.gestion_faire_facture(tests.id('A'), tests.n(p_qui), 'Ines Hammami') ->> 'numero' $$;
-- L'avoir qu'il reste à faire sur cette commande.
create function tests.avoir(p_qui text) returns text language sql volatile as $$
  select public.gestion_faire_avoir(tests.id('A'), tests.n(p_qui), (public.gestion_facture_commande(tests.id('A'), tests.n(p_qui)) #>> '{a_faire,0,remboursement_id}')::uuid) ->> 'numero' $$;
create function tests.f(p_numero text) returns public.factures language sql stable security definer as $$ select * from public.factures where boutique_id = tests.id('A') and numero = p_numero $$;
grant execute on all functions in schema tests to authenticated;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'),
  (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values (tests.nouvel_id('p1'), tests.id('A'), 'bottes-353', 'Bottes', true, null),
  (tests.nouvel_id('p2'), tests.id('A'), 'ballerines-353', 'Ballerines', true, null), (tests.nouvel_id('p3'), tests.id('A'), 'cable-353', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('bottes'), tests.id('A'), tests.id('p1'), 'BOT-353', '{}', 92900, 50), (tests.nouvel_id('ballerines'), tests.id('A'), tests.id('p2'), 'BAL-353', '{}', 68000, 50),
  (tests.nouvel_id('cable'), tests.id('A'), tests.id('p3'), 'CAB-353', '{}', 107000, 50);

-- ---------------------------------------------------------------------
-- 1. Le cas de Nadia : contre moins cher, 24,900 rendus
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.vend('bottes', jsonb_build_array(jsonb_build_object('variante_id', tests.id('bottes'), 'quantite', 1)));
select tests.facture('bottes');
select tests.echange('contre_ballerines', 'bottes', 'ballerines', 0, 24900);
create temp table av as select tests.avoir('bottes') as numero;
select is((select total_millimes from tests.f((select numero from av))), 24900::bigint, 'l''avoir vaut ce qui est rendu');
select is((select contenu #>> '{lignes,0,nom}' from tests.f((select numero from av))), 'Échange ' || tests.n('contre_ballerines') || ' : 1 × Bottes, contre 1 × Ballerines', 'sa ligne raconte l''échange');
select is((select jsonb_array_length(contenu -> 'lignes') from tests.f((select numero from av))), 1, 'une seule ligne : un seul taux');
select is((select motif from tests.f((select numero from av))), 'Échange', 'et son motif le dit');
select is((select (contenu #>> '{lignes,0,ht}') || ' ' || (contenu #>> '{lignes,0,taux}') from tests.f((select numero from av))), '20924 19', 'au même taux et au même hors taxe qu''avant');

-- ---------------------------------------------------------------------
-- 2. Tout ce que l'échange avait coûté est rendu : la facture entière, et l'histoire quand même
-- ---------------------------------------------------------------------
select tests.vend('ballerines', jsonb_build_array(jsonb_build_object('variante_id', tests.id('ballerines'), 'quantite', 1)));
select tests.echange('contre_bottes', 'ballerines', 'bottes', 24900, 0);
create temp table fa as select tests.facture('contre_bottes') as numero;
select is((select total_millimes from tests.f((select numero from fa))), 24900::bigint, 'la facture d''un échange : l''écart payé');
select is((select contenu #>> '{lignes,0,remise_millimes}' from tests.f((select numero from fa))), '68000', 'la ligne vaut 92,900, moins 68');
select is((select contenu #>> '{lignes,0,rendue_millimes}' from tests.f((select numero from fa))), '68000', 'et ces 68 sont la pièce rendue, pas une remise');
select tests.echange('retour_ballerines', 'contre_bottes', 'ballerines', 0, 24900);
create temp table av2 as select tests.avoir('contre_bottes') as numero;
select is((select contenu #>> '{lignes,0,nom}' from tests.f((select numero from av2))), 'Échange ' || tests.n('retour_ballerines') || ' : 1 × Bottes, contre 1 × Ballerines', 'l''avoir qui solde la facture raconte aussi l''échange');
select is((select annulee_par is not null from tests.f((select numero from fa))), true, 'et la facture est soldée');

-- ---------------------------------------------------------------------
-- 3. La direction fait cadeau d'une part : ce cadeau-là est une remise
-- ---------------------------------------------------------------------
select tests.vend('deux', jsonb_build_array(jsonb_build_object('variante_id', tests.id('ballerines'), 'quantite', 1)));
reset role;
update public.commandes set livraison_ligne1 = '1 rue de Rome', livraison_ville = 'Tunis', livraison_gouvernorat = 'tunis' where id = (select id from n where qui = 'deux');
create temp table frais as select public.frais_livraison_millimes(tests.id('A'), 'tunis', 0, 0) as f;
grant select on frais to authenticated;
select tests.connecte('proprio_a');
select tests.echange('offert', 'deux', 'bottes', (select f from frais), 0, '{"cadeau": true}', '{"mode": "envoi", "frais": true}');
create temp table fa2 as select tests.facture('offert') as numero;
select is((select total_millimes from tests.f((select numero from fa2))), (select f from frais), 'l''écart est offert, il ne paie que la livraison');
select is((select (contenu #>> '{lignes,0,remise_millimes}') || ' dont ' || (contenu #>> '{lignes,0,rendue_millimes}') from tests.f((select numero from fa2))), '92900 dont 68000', '68 de pièce rendue, et 24,900 de cadeau : une remise');
select is((select contenu #>> '{lignes,1,rendue_millimes}' from tests.f((select numero from fa2))), '0', 'la livraison, il la paie en entier');

-- ---------------------------------------------------------------------
-- 4. Deux taux : une ligne par taux, chacune dit l'échange
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.vend('mixte', jsonb_build_array(jsonb_build_object('variante_id', tests.id('bottes'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('cable'), 'quantite', 1)));
select tests.facture('mixte');
select tests.echange('contre_une', 'mixte', 'ballerines', 0, 131900);
create temp table av3 as select tests.avoir('mixte') as numero;
select is((select total_millimes from tests.f((select numero from av3))), 131900::bigint, 'deux pièces contre une : 131,900 rendus');
select ok((select bool_and(l ->> 'nom' like 'Échange ' || tests.n('contre_une') || ' : 1 × Bottes, 1 × Câble, contre 1 × Ballerines' or l ->> 'nom' like 'Échange ' || tests.n('contre_une') || ' : 1 × Câble, 1 × Bottes, contre 1 × Ballerines') from tests.f((select numero from av3)) f, jsonb_array_elements(f.contenu -> 'lignes') l), 'chaque ligne dit le même échange');
select is((select sum((l ->> 'ttc')::bigint) from tests.f((select numero from av3)) f, jsonb_array_elements(f.contenu -> 'lignes') l), 131900::numeric, 'et leur somme fait l''avoir');

-- ---------------------------------------------------------------------
-- 5. Un retour simple n'a pas changé
-- ---------------------------------------------------------------------
select tests.vend('simple', jsonb_build_array(jsonb_build_object('variante_id', tests.id('bottes'), 'quantite', 2)));
select tests.facture('simple');
select public.gestion_retour_client(tests.id('A'), tests.n('simple'), (select jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = 'simple')), 'taille', null, 92900, 'especes');
create temp table av4 as select tests.avoir('simple') as numero;
select is((select contenu #>> '{lignes,0,nom}' from tests.f((select numero from av4))), '1 × Bottes', 'une pièce rendue contre de l''argent : la pièce');
select is((select motif from tests.f((select numero from av4))), 'Retour du client', 'et son motif');
reset role;

select ok(not has_function_privilege('authenticated', 'private.echange_en_clair(uuid, uuid)', 'execute') and not has_function_privilege('service_role', 'private.echange_en_clair(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.echange_en_clair(uuid, uuid)', 'execute'), 'rien de neuf ne s''appelle de dehors');
select ok(not (select (tests.f((select f.numero from public.factures f where f.commande_id = (select id from n where qui = 'simple') and f.genre = 'facture'))).contenu -> 'lignes' -> 0 ? 'rendue_millimes'), 'une facture ordinaire ne parle pas de pièce rendue');
select * from finish();
rollback;
