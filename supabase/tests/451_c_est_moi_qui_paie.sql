-- =====================================================================
-- 451 · Un cadeau, et « c'est moi qui paie » (…_c_est_moi_qui_paie ; alpha,
--       clients N074, Nadia N113) : une phrase, pas un paiement. Elle se lit
--       sur la page de fin et sur la fiche, tant que rien n'est reçu.
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.cadeau', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-451', '{"couleur": "Grise"}', 34000, 50, true);

create function pg_temp.offre(p_cle text, p_plus jsonb) returns jsonb language sql as $$
  select public.passer_commande(tests.id('A'), 'cle-451-' || rpad(p_cle, 12, '0'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    -- (un numéro par commande : trois en attente sur le même, et la suivante est refusée)
    jsonb_build_object('nom', 'Karim Ayadi', 'telephone', '20' || lpad((abs(hashtext(p_cle)) % 1000000)::text, 6, '0'), 'accepte_conditions', true),
    '{"ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis", "recoit_nom": "Rim Ayadi", "recoit_telephone": "24555666"}'::jsonb || p_plus, 40000) $$;
create function pg_temp.coche(p_numero text) returns boolean language sql security definer as $$
  select cadeau_je_paie from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.fiche(p_numero text) returns text language sql as $$ select public.gestion_commande(tests.id('A'), p_numero) ->> 'cadeau_je_paie' $$;
create temp table c451 (cle text, j jsonb);
grant all on c451 to anon, authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select j ->> 'numero' from c451 where cle = p $$;
create function pg_temp.page(p text) returns jsonb language sql as $$ select public.commande_suivie(tests.id('A'), j ->> 'numero', j ->> 'jeton') from c451 where cle = p $$;

insert into c451 select 'karim', pg_temp.offre('karim', '{"cadeau": true, "je_paie": true}');
select ok(pg_temp.coche(pg_temp.n('karim')), 'Karim coche « C''est moi qui paie »');
select is(pg_temp.page('karim') ->> 'cadeau_je_paie', 'true', 'la page de fin le sait');
select is(pg_temp.page('karim') ->> 'mode_paiement', 'cod', 'et rien n''est payé pour autant');
insert into c451 select 'sans', pg_temp.offre('sans', '{"cadeau": true}');
select ok(not pg_temp.coche(pg_temp.n('sans')), 'sans la case : non');
insert into c451 select 'pascadeau', pg_temp.offre('pascadeau', '{"je_paie": true}');
select ok(not pg_temp.coche(pg_temp.n('pascadeau')), 'pas un cadeau : la case n''existe pas');
insert into c451 select 'faux', pg_temp.offre('faux', '{"cadeau": true, "je_paie": "peut-être"}');
select ok(not pg_temp.coche(pg_temp.n('faux')), 'une valeur inattendue ne vaut pas oui');
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'commande.cadeau';
insert into c451 select 'eteint', pg_temp.offre('eteint', '{"cadeau": true, "je_paie": true}');
select ok(not pg_temp.coche(pg_temp.n('eteint')), 'cadeaux éteints (défaut) : rien ne s''en écrit');
update public.reglages set valeur = 'true' where boutique_id = tests.id('A') and cle = 'commande.cadeau';

-- La boutique le lit, tant que rien n'est reçu.
select tests.connecte('prepa_a');
select is(pg_temp.fiche(pg_temp.n('karim')), 'true', 'la fiche le dit à la boutique');
select is(pg_temp.fiche(pg_temp.n('sans')), 'false', 'pas pour les autres cadeaux');
select is(public.gestion_deja_paye(tests.id('A'), pg_temp.n('karim'), 'virement', 40000) ->> 'montant_millimes', '40000', 'il a fait un virement : c''est noté');
select is(pg_temp.fiche(pg_temp.n('karim')), 'false', 'payée : la fiche ne le demande plus');
select tests.anonyme();
select is(pg_temp.page('karim') ->> 'cadeau_je_paie', 'false', 'sa page non plus');

-- Ce n'est plus un cadeau : la promesse s'en va, et ne revient pas toute seule.
insert into c451 select 'retire', pg_temp.offre('retire', '{"cadeau": true, "je_paie": true}');
select tests.connecte('prepa_a');
select public.gestion_cadeau(tests.id('A'), pg_temp.n('retire'), false, null);
select ok(not pg_temp.coche(pg_temp.n('retire')), 'plus un cadeau : plus de promesse de payer');
select public.gestion_cadeau(tests.id('A'), pg_temp.n('retire'), true, null);
select ok(not pg_temp.coche(pg_temp.n('retire')), 'redevenue un cadeau : la boutique ne l''invente pas');
reset role;

-- Ses e-mails disent la même chose que sa page (…_je_paie_dans_les_courriels).
create function pg_temp.lu(p text) returns text language sql as $$
  select private.dit_a_l_acheteur(c) ->> 'je_paie' from public.commandes c where c.boutique_id = tests.id('A') and c.numero = pg_temp.n(p) $$;
select tests.anonyme();
insert into c451 select 'courriel', pg_temp.offre('courriel', '{"cadeau": true, "je_paie": true}');
reset role;
select is(concat_ws(' ', pg_temp.lu('courriel'), pg_temp.lu('sans'), pg_temp.lu('karim')), 'true false false', 'il paie avant l''envoi : oui ; pas coché, ou déjà payé : non');
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero = pg_temp.n('courriel');
select is(pg_temp.lu('courriel'), 'true', 'confirmée, il n''a pas encore payé : toujours lui');
select tests.connecte('prepa_a');
select public.gestion_expedier(tests.id('A'), pg_temp.n('courriel'), 'confirmee', 'Aramex', null);
reset role;
select is(pg_temp.lu('courriel'), 'false', 'partie sans être payée : c''est la porte qui paie, et on le dit');

select * from finish();
rollback;
