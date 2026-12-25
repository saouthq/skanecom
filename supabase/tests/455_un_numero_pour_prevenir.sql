-- =====================================================================
-- 455 · Un échange « à retirer » demande un numéro à qui n'en a pas laissé
--       (alpha, Mourad N104 ; …_un_numero_pour_prevenir)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

create temp table n (qui text primary key, numero text);
grant all on n to authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.ligne(p_numero text) returns uuid language sql stable security definer set search_path = '' as $$
  select l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.contact(p_numero text) returns text language sql volatile security definer set search_path = '' as $$
  select c.contact_nom || ' / ' || c.contact_telephone || ' / ' || c.statut || ' / ' || coalesce(c.client_id::text, 'sans fiche') from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.reste(p_numero text) returns boolean language sql volatile security definer set search_path = '' as $$
  select private.reste_a_prevenir(c, 'prete') from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.canal(p_numero text) returns text language sql volatile security definer set search_path = '' as $$
  select private.reponse_au_telephone(c) from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.dernier(p_numero text) returns text language sql volatile security definer set search_path = '' as $$
  select e.commentaire || ' | ' || coalesce(e.detail ->> 'quoi', 'rien à annoncer') from public.commande_evenements e join public.commandes c on c.id = e.commande_id
   where c.boutique_id = tests.id('A') and c.numero = p_numero order by e.created_at desc, e.id desc limit 1 $$;
create function tests.combien() returns bigint language sql volatile security definer set search_path = '' as $$
  select count(*) from public.commandes where boutique_id = tests.id('A') and echange_de is not null $$;
create function tests.vend(p_cle text, p_client jsonb) returns text language sql volatile as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-455-vente-' || p_cle, 'magasin', p_client,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), '{"mode": "comptoir"}', '{}', true, null, 100000) ->> 'numero' $$;
create function tests.echange(p_achat text, p_cle text, p_remise jsonb) returns jsonb language sql volatile as $$
  select public.gestion_echanger(tests.id('A'), tests.n(p_achat), 'cle-455-echange-' || p_cle, jsonb_build_array(jsonb_build_object('ligne_id', tests.ligne(tests.n(p_achat)), 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('verte'), 'quantite', 1)), 'erreur', null, p_remise, '{}', false, 0, 0) $$;
select tests.cree_utilisateur('tarek');
select tests.cree_utilisateur('bilel');

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 100000, 20),
  (tests.nouvel_id('verte'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERTE', '{"couleur": "Verte"}', 100000, 20);
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'retrait.adresse', '"Avenue Farhat Hached"'), (tests.id('A'), 'retrait.ville', '"Gabès"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('bilel'), 'preparateur');

-- Tarek vend à un client de passage, sans nom ni numéro.
select tests.connecte('tarek');
insert into n select 'passage', tests.vend('0001', '{}');
select is(tests.contact(tests.n('passage')), 'Client comptoir /  / livree / sans fiche', 'vendu à un client de passage');

-- Ce que Mourad attendait : on lui demande un nom et un numéro.
select throws_ok($$ select tests.echange('passage', '0001', '{"mode": "retrait", "telephone": "", "nom": "Sana"}') $$, '23514', 'Numéro de téléphone tunisien attendu (8 chiffres)', 'sans numéro : refusé');
select throws_ok($$ select tests.echange('passage', '0001', '{"mode": "retrait", "telephone": "1234", "nom": "Sana"}') $$, '23514', 'Numéro de téléphone tunisien attendu (8 chiffres)', 'un numéro faux : refusé');
select throws_ok($$ select tests.echange('passage', '0001', '{"mode": "retrait", "telephone": "22 333 444", "nom": " "}') $$, '23514', 'Dites à quel nom garder la pièce', 'sans nom : refusé');
select is(tests.combien(), 0::bigint, 'rien n''est enregistré');
insert into n select 'numero', tests.echange('passage', '0001', '{"mode": "retrait", "telephone": "22 333 444", "nom": "  Sana   Mrad "}') ->> 'numero';
select is(tests.contact(tests.n('numero')), 'Sana Mrad / +21622333444 / confirmee / sans fiche', 'la commande d''échange porte son nom et son numéro');
select is(tests.contact(tests.n('passage')), 'Client comptoir /  / livree / sans fiche', 'la vente, déjà faite, ne change pas');

-- Il n'en laisse pas : on le dit, et personne n'est chargé de l'appeler.
insert into n select 'vente2', tests.vend('0002', '{}');
insert into n select 'refuse', tests.echange('vente2', '0002', '{"mode": "retrait", "telephone": "", "nom": "Sana", "sans_numero": true}') ->> 'numero';
select is(tests.contact(tests.n('refuse')), 'Client comptoir /  / confirmee / sans fiche', 'il n''en donne pas : l''échange passe quand même');
-- L'application d'avant n'envoie pas « telephone » : elle marche comme avant.
insert into n select 'vente3', tests.vend('0003', '{}');
select is(tests.echange('vente3', '0003', '{"mode": "retrait"}') ->> 'enregistre', 'true', 'l''application d''avant enregistre toujours');
-- Sur place, il repart avec : rien à demander. Un client connu garde son numéro.
insert into n select 'vente4', tests.vend('0004', '{}');
select is(tests.echange('vente4', '0004', '{"mode": "place", "telephone": ""}') ->> 'enregistre', 'true', 'sur place, personne à prévenir');
insert into n select 'connu', tests.vend('0005', '{"nom": "Karim", "telephone": "20999888"}');
insert into n select 'connu2', tests.echange('connu', '0005', '{"mode": "retrait", "telephone": "22 333 444", "nom": "Un autre"}') ->> 'numero';
select is(split_part(tests.contact(tests.n('connu2')), ' / confirmee', 1), 'Karim / +21620999888', 'il a déjà un numéro : c''est le sien qui reste');

-- Prêtes au retrait : celle qui a un numéro est à prévenir, l'autre non.
select tests.connecte('bilel');
select public.gestion_expedier(tests.id('A'), tests.n(x), 'confirmee', null, null) from (values ('numero'), ('refuse')) v(x);
select is(split_part(tests.contact(tests.n('refuse')), ' / ', 3), 'expediee', 'prête au retrait');
select is(tests.reste(tests.n('numero')), true, 'Sana est à prévenir');
select is(tests.reste(tests.n('refuse')), false, 'sans numéro ni e-mail : personne à prévenir');
select is(public.gestion_suites(tests.id('A')) #>> '{a_prevenir,numero}' || ' ' || (public.gestion_suites(tests.id('A')) #>> '{a_prevenir,nombre}'), tests.n('numero') || ' 1', 'Aujourd''hui n''en compte qu''une');

-- Il repasse et laisse son numéro : Tarek l'ajoute, sans pouvoir corriger ensuite.
select throws_ok(format($$ select public.gestion_modifier_contact(tests.id('A'), %L, '{"nom": "Hedi", "telephone": "55 666 777"}') $$, tests.n('refuse')), '42501', null, 'la préparation n''ajoute pas de numéro');
select tests.connecte('tarek');
select throws_ok(format($$ select public.gestion_modifier_contact(tests.id('A'), %L, '{"nom": "Hedi", "telephone": "55 666 777"}') $$, tests.n('numero')), '42501', null, 'corriger un numéro donné reste à qui confirme');
select is(public.gestion_modifier_contact(tests.id('A'), tests.n('refuse'), '{"nom": "Client comptoir", "telephone": ""}') ->> 'raison', 'telephone', 'sans numéro, rien ne s''ajoute');
select is(public.gestion_modifier_contact(tests.id('A'), tests.n('refuse'), '{"nom": "Hedi", "telephone": "55 666 777"}') ->> 'ok', 'true', 'le magasin ajoute le numéro qui manque');
select is(split_part(tests.contact(tests.n('refuse')), ' / expediee', 1), 'Hedi / +21655666777', 'il est sur la commande');
select is(tests.dernier(tests.n('refuse')), 'Numéro ajouté : Client comptoir → Hedi, +216 55 666 777 | rien à annoncer', 'le journal le dit, et ce n''est pas une commande changée');
select is(tests.reste(tests.n('refuse')), true, 'et il est maintenant à prévenir');
select throws_ok(format($$ select public.gestion_modifier_contact(tests.id('A'), %L, '{"nom": "Hedi", "telephone": "55 666 778"}') $$, tests.n('refuse')), '42501', null, 'une fois donné, il se corrige à la confirmation');
select tests.connecte('proprio_a');
select is(public.gestion_modifier_contact(tests.id('A'), tests.n('refuse'), '{"nom": "Hedi", "telephone": "55 666 778"}') ->> 'ok', 'true', 'la direction corrige');
select is(tests.dernier(tests.n('refuse')), 'Contact corrigé : Hedi, +216 55 666 777 → Hedi, +216 55 666 778 | contact', 'dit comme avant');

-- La réponse par SMS ne part pas à un numéro qu'on n'a pas.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"'), (tests.id('A'), 'commande.messages_reponse', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into n select 'muet', numero from public.commandes where boutique_id = tests.id('A') and echange_de is not null and contact_telephone = '' and not sur_place limit 1;
select is(coalesce(tests.canal(tests.n('muet')), 'aucun') || ' ' || coalesce(tests.canal(tests.n('numero')), 'aucun'), 'aucun sms', 'un SMS seulement à qui a un numéro');
select is(tests.reste(tests.n('muet')), false, 'pas prête : rien à dire');

select * from finish();
rollback;
