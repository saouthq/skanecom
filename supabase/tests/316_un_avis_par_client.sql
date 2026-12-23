-- =====================================================================
-- 316 · Un client, un avis par article (…_un_avis_par_client ; bêta,
--       Hajer H017 et H020)
-- =====================================================================
begin;
\ir outils.psql

select plan(21);

create function tests.ligne(p_commande uuid) returns uuid language sql security definer set search_path = '' as $$
  select id from public.commande_lignes where commande_id = p_commande order by id limit 1 $$;
create function tests.numero(p_commande uuid) returns text language sql security definer set search_path = '' as $$
  select numero from public.commandes where id = p_commande $$;
create function tests.donne(p_commande uuid, p_note integer, p_texte text) returns jsonb language sql as $$
  select public.donner_avis(tests.id('A'), tests.numero(p_commande), tests.ligne(p_commande), p_note, p_texte) $$;
create function tests.vus() returns text language sql as $$
  select (x ->> 'total') || ' avis, ' || coalesce(x ->> 'moyenne', '-') from (select public.avis_produit(tests.id('A'), tests.id('produit_a')) x) q $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'avis');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'avis.moderation', '"automatique"');
update public.commandes set statut = 'livree', livree_at = now() - interval '9 days' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
-- Le même article, dans une deuxième commande du même client (l'échange de l'assiette cassée).
insert into public.commandes (id, boutique_id, client_id, numero, statut, cle_idempotence, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                              sous_total_millimes, total_millimes, livree_at)
select tests.nouvel_id('commande_a2'), c.boutique_id, c.client_id, 'TA-316', 'livree', gen_random_uuid(), c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat,
       c.sous_total_millimes, c.total_millimes, now() - interval '1 day'
  from public.commandes c where c.id = tests.id('commande_a');
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
select l.boutique_id, tests.id('commande_a2'), l.variante_id, l.produit_nom, 'La seconde', l.sku, l.prix_unitaire_millimes, l.quantite, l.total_ligne_millimes
  from public.commande_lignes l where l.commande_id = tests.id('commande_a') limit 1;

-- ---------------------------------------------------------------------
-- 1. Le second remplace le premier
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(tests.donne(tests.id('commande_a'), 4, 'Belle, un peu fragile.') ->> 'statut', 'publie', 'elle note l''assiette');
select is(jsonb_array_length(public.mes_avis(tests.id('A')) #> '{0,lignes}'), 2, 'cet avis vaut pour ses deux commandes');
reset role;
update public.avis set created_at = now() - interval '5 days', reponse = 'Merci !', repondu_le = now() - interval '4 days' where boutique_id = tests.id('A');
create table tests.un as select id from public.avis where boutique_id = tests.id('A');
grant select on tests.un to authenticated;
select tests.connecte('client_a');
select results_eq($$ select x ->> 'statut', x ->> 'change' from (select tests.donne(tests.id('commande_a2'), 5, 'Remplacée en trois jours.') x) q $$,
  $$ values ('publie', 'true') $$, 'elle note celle de l''échange : le même avis change');
select is(jsonb_array_length(public.mes_avis(tests.id('A'))), 1, 'elle n''en a qu''un');
reset role; select tests.anonyme();
select is(tests.vus(), '1 avis, 5.0', 'la fiche : un avis, sa note');
select is(public.avis_accueil(tests.id('A')) ->> 'total', '1', 'l''accueil aussi');
reset role;
select results_eq($$ select a.id, a.commande_id, a.variante_libelle, a.reponse, a.created_at > now() - interval '1 minute' from public.avis a where a.boutique_id = tests.id('A') $$,
  $$ select id, tests.id('commande_a2'), 'La seconde'::text, 'Merci !'::text, true from tests.un $$,
  'le même avis : sa commande, sa version et sa date suivent, la réponse reste');

-- ---------------------------------------------------------------------
-- 2. Rien de changé : rien ne bouge
-- ---------------------------------------------------------------------
update public.reglages set valeur = '"a_priori"' where boutique_id = tests.id('A') and cle = 'avis.moderation';
select tests.connecte('client_a');
select results_eq($$ select x ->> 'statut', x ->> 'change' from (select tests.donne(tests.id('commande_a'), 5, 'Remplacée en trois jours.') x) q $$,
  $$ values ('publie', 'false') $$, 'renvoyé tel quel : il reste publié');

-- ---------------------------------------------------------------------
-- 3. Changé : il suit le réglage de publication
-- ---------------------------------------------------------------------
select is(tests.donne(tests.id('commande_a'), 2, 'Elle s''est fendue.') ->> 'statut', 'en_attente', 'relu avant publication : il y retourne');
reset role; select tests.anonyme();
select is(tests.vus(), '0 avis, -', 'en attendant, l''ancien ne reste pas affiché à sa place');
reset role; select tests.connecte('proprio_a');
select is((public.gestion_avis_etat(tests.id('A')) ->> 'a_moderer')::int, 1, 'la boutique le voit à relire');
select is(public.gestion_moderer_avis(tests.id('A'), (select id from tests.un), 'ecarter', 'Hors sujet') ->> 'statut', 'ecarte', 'elle l''écarte');
reset role;
update public.reglages set valeur = '"automatique"' where boutique_id = tests.id('A') and cle = 'avis.moderation';
select tests.connecte('client_a');
select is(tests.donne(tests.id('commande_a'), 3, 'Fendue, puis remplacée.') ->> 'statut', 'en_attente', 'écarté puis réécrit : la boutique le relit, même en publication automatique');
reset role;
select results_eq($$ select statut, motif, modere_le from public.avis where boutique_id = tests.id('A') $$,
  $$ values ('en_attente'::text, null::text, null::timestamptz) $$, 'l''ancien motif ne lui colle plus');

-- ---------------------------------------------------------------------
-- 4. Les autres
-- ---------------------------------------------------------------------
select tests.connecte('client_ab');
select is(tests.donne(tests.id('commande_ab_a'), 5, null) ->> 'statut', 'publie', 'un autre client note le même article : son avis à lui');
select is(public.mes_avis(tests.id('A')) #>> '{0,note}', '5', 'il ne lit que le sien');
reset role;
select is((select count(*)::int from public.avis where boutique_id = tests.id('A')), 2, 'deux clients, deux avis');
-- Un doublon d'avant : l'avis de la ligne d'abord, les autres restent.
insert into public.avis (boutique_id, produit_id, commande_id, ligne_id, client_id, note, texte, auteur, statut)
select a.boutique_id, a.produit_id, tests.id('commande_a2'), tests.ligne(tests.id('commande_a2')), a.client_id, 1, 'Un doublon', a.auteur, 'publie'
  from public.avis a where a.id = (select id from tests.un);
select tests.connecte('client_a');
select is(tests.donne(tests.id('commande_a2'), 4, 'Corrigé') ->> 'change', 'true', 'un doublon d''avant se corrige');
reset role;
select is((select texte from public.avis where id = (select id from tests.un)), 'Fendue, puis remplacée.', 'l''autre n''est pas touché');
select is((select count(*)::int from public.avis where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a')), 2, 'rien n''est effacé');
select ok(not has_function_privilege('anon', 'public.donner_avis(uuid, text, uuid, integer, text)', 'execute'), 'un visiteur ne note toujours rien');

select * from finish();
rollback;
