-- =====================================================================
-- 314 · Un échange contre moins cher : le livreur remet l'écart, son
--       compte en est diminué, le client le lit (…_argent_a_rendre ; bêta,
--       Slim S023, Hajer H025)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

delete from public.commandes where boutique_id = tests.id('A');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('housse'), tests.id('A'), 'housse-314', 'Housse', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('h50'), tests.id('A'), tests.id('housse'), 'H50', '{"taille": "50"}', 49500, 10), (tests.nouvel_id('h40'), tests.id('A'), tests.id('housse'), 'H40', '{"taille": "40"}', 39500, 10);

create function pg_temp.vente(p_nom text) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes, transporteur)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Hajer', '+21620000001', 'hajer@exemple.tn', '1 rue de Rome', 'Tunis', 'tunis', 99000, 8000, 107000, 'Sami');
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), tests.id('h50'), 'Housse', '50', 'H50', 49500, 2, 99000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom);
end; $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.echange(p text, p_mode text, p_remise jsonb default '{"mode": "envoi", "piece": "livreur"}') returns text language sql as $$
  select public.gestion_echanger(tests.id('A'), pg_temp.num(p), 'cle-314-' || rpad(p, 12, '0'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p || '_l'), 'quantite', 2, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('h40'), 'quantite', 2)), 'taille', null, p_remise, jsonb_build_object('mode', p_mode), false, 0, 20000) ->> 'numero' $$;
create function pg_temp.pour_client(p_numero text) returns jsonb language sql security definer as $$
  select private.commande_pour_acheteur(c.boutique_id, c.id) from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function pg_temp.livreur() returns bigint language sql as $$ select (public.gestion_encaissements(tests.id('A')) -> 'a_recevoir' -> 0 ->> 'total_millimes')::bigint $$;
create function pg_temp.argent() returns text language sql security definer as $$
  select concat_ws('|', a ->> 'livre_millimes', a ->> 'recu_millimes', a ->> 'chez_livreurs_millimes', a ->> 'retenu_millimes') from private.argent_livre(tests.id('A'), now() - interval '60 days', null, null) a $$;
create function pg_temp.argent_json() returns jsonb language sql security definer as $$ select private.argent_livre(tests.id('A'), now() - interval '60 days', null, null) $$;
create temp table f (qui text primary key, numero text); grant all on f to authenticated;

select pg_temp.vente('v1');
select tests.connecte('proprio_a');
select is(pg_temp.livreur(), 107000::bigint, 'le livreur doit 107');
insert into f select 'e1', pg_temp.echange('v1', 'especes');
select is(public.gestion_echanges(tests.id('A'), array[(select numero from f where qui = 'e1')]) #>> array[(select numero from f where qui = 'e1'), 'rendu', 'montant_millimes'], '20000', 'le bordereau sait qu''il y a 20 à rendre');
select is(pg_temp.pour_client((select numero from f where qui = 'e1')) -> 'rendu', '{"mode": "especes", "code": null, "montant_millimes": 20000, "deduit_millimes": 0}'::jsonb, 'la cliente aussi');
select is(pg_temp.livreur(), 107000::bigint, 'pas encore livré : il doit toujours 107');
select is(pg_temp.argent(), '87000|-20000|107000|0', 'livré 87 ; rien reçu encore, et 20 déjà promis');
select public.gestion_expedier(tests.id('A'), (select numero from f where qui = 'e1'), 'confirmee', 'Sami');
reset role;
select is((select concat_ws('|', x #>> '{commande,rendu,montant_millimes}', x #>> '{commande,echange_credit_millimes}') from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x where x #>> '{commande,numero}' = (select numero from f where qui = 'e1') limit 1), '20000|79000', 'l''e-mail aussi, et ce que l''ancienne pièce couvre : toute la nouvelle');
select tests.connecte('proprio_a');
select public.gestion_livrer(tests.id('A'), (select numero from f where qui = 'e1'), 'expediee');
select is(pg_temp.livreur(), 87000::bigint, 'livré : il a pris 107 et rendu 20, il doit 87');
select is((select concat_ws('|', c ->> 'total_millimes', c ->> 'rendu_millimes') from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) #> '{a_recevoir,0,commandes}') c where c ->> 'numero' = (select numero from f where qui = 'e1')),
  '-20000|20000', 'l''échange est sur sa liste, en moins');
select is(pg_temp.argent(), '87000|0|87000|0', 'livré 87, tout chez le livreur');
select is(tests.indice(format($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Sami', array[%L], 0, current_date) $$, (select numero from f where qui = 'e1'))), 'negatif', 'l''échange seul ne fait pas un versement');
select is(public.gestion_enregistrer_versement(tests.id('A'), 'Sami', array[(select numero from f where qui = 'e1'), pg_temp.num('v1')], 87000, current_date) - 'id',
  '{"nombre": 2, "recu_millimes": 87000, "frais_millimes": 0, "ecart_millimes": 0, "attendu_millimes": 87000}'::jsonb, 'avec le premier colis : 87 attendus, 87 reçus');
select is(pg_temp.argent(), '87000|87000|0|0', 'reçu 87, plus rien chez lui');

-- Rendu par virement, ou au magasin : le livreur n'y est pour rien.
reset role;
select pg_temp.vente('v2');
select tests.connecte('proprio_a');
insert into f select 'e2', pg_temp.echange('v2', 'virement');
select public.gestion_expedier(tests.id('A'), (select numero from f where qui = 'e2'), 'confirmee', 'Sami');
select public.gestion_livrer(tests.id('A'), (select numero from f where qui = 'e2'), 'expediee');
select is(pg_temp.livreur(), 107000::bigint, 'par virement : il doit les 107 qu''il a pris');
select is(pg_temp.pour_client((select numero from f where qui = 'e2')) #>> '{rendu,mode}', 'virement', 'et la cliente sait que ce sera un virement');
reset role;
select pg_temp.vente('v3');
select tests.connecte('proprio_a');
insert into f select 'e3', pg_temp.echange('v3', 'especes', '{"mode": "place"}');
select is(pg_temp.livreur(), 214000::bigint, 'rendu au comptoir : le livreur doit ses deux colis en entier');

-- Refusé à la porte : l'échange se défait, l'argent n'a pas été rendu.
reset role;
select pg_temp.vente('v4');
select tests.connecte('proprio_a');
insert into f select 'e4', pg_temp.echange('v4', 'especes');
select public.gestion_expedier(tests.id('A'), (select numero from f where qui = 'e4'), 'confirmee', 'Sami');
select public.gestion_refuser(tests.id('A'), (select numero from f where qui = 'e4'), 'expediee', 'autre');
select is(pg_temp.livreur(), 321000::bigint, 'refusé : il n''a rien rendu, il doit ses trois colis');

-- Un client professionnel, sa vente déjà réglée par virement : l'échange suit ses conditions (« règle plus tard »), et le
-- livreur lui remet quand même les 20. Ils lui étaient avancés sans que personne ne les lui compte (…_le_livreur_remet).
reset role;
select pg_temp.vente('v5');
update public.commandes set mode_paiement = 'echeance', statut_paiement = 'en_attente' where id = tests.id('v5');
update public.commandes set regle_millimes = 107000 where id = tests.id('v5');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, reglement_moyen, reglement_delai) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', 'virement', 30);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
create temp table avant as select (a ->> 'recu_millimes')::bigint as recu, (a ->> 'chez_livreurs_millimes')::bigint as chez, (a ->> 'rembourse_millimes')::bigint as rendu, (a ->> 'remis_livreur_millimes')::bigint as remis from (select pg_temp.argent_json() as a) x;
insert into f select 'e5', pg_temp.echange('v5', 'especes');
select public.gestion_expedier(tests.id('A'), (select numero from f where qui = 'e5'), 'confirmee', 'Sami');
select is(pg_temp.livreur(), 321000::bigint, 'en route : rien n''est encore remis');
select public.gestion_livrer(tests.id('A'), (select numero from f where qui = 'e5'), 'expediee');
select is((select mode_paiement::text from public.commandes where numero = (select numero from f where qui = 'e5')), 'echeance', 'l''échange se règle plus tard');
select is(pg_temp.livreur(), 301000::bigint, 'livré : les 20 qu''il a remis lui sont comptés');
select is((select concat_ws('|', c ->> 'total_millimes', c ->> 'rendu_millimes') from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) #> '{a_recevoir,0,commandes}') c where c ->> 'numero' = (select numero from f where qui = 'e5')), '-20000|20000', 'l''échange est sur sa liste, en moins');
select is((select concat_ws('|', (a ->> 'recu_millimes')::bigint - avant.recu, (a ->> 'chez_livreurs_millimes')::bigint - avant.chez) from (select pg_temp.argent_json() as a) x, avant), '0|-20000', 'au tableau de bord : livré 20 de moins, chez le livreur 20 de moins, reçu pareil');
-- « Reçu 164,000 » pour 107 entrés : l'écart que le livreur a avancé se comptait deux fois, en « Rendu » et « Chez les livreurs ».
select is((select concat_ws('|', (a ->> 'rembourse_millimes')::bigint - avant.rendu, (a ->> 'remis_livreur_millimes')::bigint - avant.remis) from (select pg_temp.argent_json() as a) x, avant), '20000|20000', 'les 20 rendus sont ceux du livreur : ni « reçu », ni « rendu » en plus');
-- La vente livrée un autre mois : l'écart se compte dans le sien, et l'échange n'ajoute rien ici.
reset role;
update public.commandes set livree_at = now() - interval '70 days' where id = tests.id('v5');
select is((select concat_ws('|', (a ->> 'chez_livreurs_millimes')::bigint - avant.chez, (a ->> 'remis_livreur_millimes')::bigint - avant.remis) from (select pg_temp.argent_json() as a) x, avant), '0|0', 'livrée un autre mois : le livreur n''a rien avancé dans celui-ci');
select is((select concat_ws('|', a ->> 'livre_millimes', (a ->> 'recu_millimes')::bigint + (a ->> 'rembourse_millimes')::bigint, a ->> 'rembourse_millimes', a ->> 'remis_livreur_millimes') from private.argent_livre(tests.id('A'), now() - interval '80 days', now() - interval '61 days', null) a),
  '87000|107000|20000|0', 'et dans le sien : 107 reçus, 20 rendus');
update public.commandes set livree_at = now() where id = tests.id('v5');
select tests.connecte('proprio_a');
select is((public.gestion_enregistrer_versement(tests.id('A'), 'Sami', array[(select numero from f where qui = 'e5'), pg_temp.num('v2')], 87000, current_date) ->> 'attendu_millimes')::bigint, 87000::bigint, 'et son versement : 107 pris, 20 remis, 87 attendus');
select is((public.gestion_encaissements(tests.id('A')) #>> '{versements,0,attendu_millimes}')::bigint, 87000::bigint, 'l''écran des encaissements dit le même compte');
select is(tests.indice(format($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Sami', array[%L], 1000, current_date) $$, pg_temp.num('v5'))), 'rien', 'la vente réglée par virement, elle, n''est pas à lui');
select ok(not has_function_privilege('authenticated', 'private.a_remettre(public.commandes)', 'execute') and not has_function_privilege('authenticated', 'private.par_livreur(public.commandes)', 'execute')
       and not has_function_privilege('authenticated', 'private.du_livreur(public.commandes)', 'execute'), 'le calcul reste à la base');

select * from finish();
rollback;
