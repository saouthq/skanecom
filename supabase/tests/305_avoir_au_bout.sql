-- =====================================================================
-- 305 · L'avoir jusqu'au bout (…_avoir_au_bout) : ce qui n'est pas de l'argent
--       se compte à part, le client reçoit son code et le retrouve, et le
--       tape comme il veut. Montants à la main : A, 100 TND, rendue en
--       avoir ; B, 150 TND, payée 50 et 100 d'avoir ; C, 80 TND, rendue en espèces.
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_reponse jsonb) returns void language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_reponse ->> 'numero' $$;
create function tests.panier(p_articles jsonb) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('variante_id', tests.id(a.key), 'quantite', a.value::int)) from jsonb_each_text(p_articles) a $$;
create function tests.rend(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui),
    (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.boutique_id = tests.id('A') and l.commande_id = (select id from n where qui = p_qui)),
    'defaut', null, p_montant, p_mode) $$;
create function tests.code(p_qui text) returns text language sql stable security definer as $$
  select p.code from public.codes_promo p join public.commande_remboursements r on r.boutique_id = p.boutique_id and r.code_promo_id = p.id where r.commande_id = (select id from n where qui = p_qui) and r.mode = 'avoir' $$;
create function tests.vend(p_qui text, p_articles jsonb, p_total bigint, p_email text default null) returns void language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-305-' || rpad(p_qui, 14, '0'), 'magasin',
    jsonb_strip_nulls(jsonb_build_object('nom', 'Karim', 'telephone', '20777666', 'email', p_email)), tests.panier(p_articles), '{"mode": "comptoir"}', '{}', true, null, p_total)) $$;
create function tests.achete(p_qui text, p_articles jsonb, p_total bigint, p_code text) returns void language sql volatile as $$
  select tests.no(p_qui, public.passer_commande(p_boutique_id => tests.id('A'), p_cle_idempotence => 'cle-305-' || rpad(p_qui, 14, '0'), p_lignes => tests.panier(p_articles),
    p_contact => '{"nom": "Karim", "telephone": "20777666", "email": "karim@client.test", "accepte_conditions": true}', p_livraison => '{"ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
    p_total_attendu_millimes => p_total, p_code => p_code)) $$;
create function tests.argent(p_cle text) returns bigint language sql stable security definer as $$
  select (private.argent_livre(tests.id('A'), now() - interval '1 day', null, null) ->> (p_cle || '_millimes'))::bigint $$;
create function tests.courriel(p_qui text) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('n', count(*), 'detail', max(e.detail::text)) from public.courriels_commandes e where e.boutique_id = tests.id('A') and e.commande_id = (select id from n where qui = p_qui) and e.evenement = 'avoir' $$;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'cabas-305', 'Cabas', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('cabas'), tests.id('A'), tests.id('p1'), 'CABAS5', '{"t": "s"}', 100000, 50), (tests.nouvel_id('valise'), tests.id('A'), tests.id('p1'), 'VALISE5', '{"t": "m"}', 150000, 50),
  (tests.nouvel_id('trousse'), tests.id('A'), tests.id('p1'), 'TROUSSE5', '{"t": "l"}', 80000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '0'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '0'),
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'retrait.adresse', '"1 rue"'), (tests.id('A'), 'retrait.ville', '"Sfax"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Le code, comme on le tape
-- ---------------------------------------------------------------------
select is(private.code_saisi(s), 'AVOIR-9EEFF9B1BF', x) from (values
  ('AVOIR-9EEFF9B1BF', 'tel quel'), ('avoir 9eeff9b1bf', 'une espace à la place du tiret, en minuscules'), (' Avoir – 9eeff 9b1bf ', 'un tiret long, des espaces'), ('AVOIR9EEFF9B1BF', 'sans rien')) v(s, x);
select is(private.code_saisi('avoir été'), 'AVOIRÉTÉ', 'un code promo de la boutique reste le sien');
select is(private.code_saisi('  '), null, 'rien de tapé : pas de code');

-- ---------------------------------------------------------------------
-- L'argent livré : ce qui n'est pas de l'argent se compte à part
-- ---------------------------------------------------------------------
create temp table avant as select k, coalesce(tests.argent(k), 0) as v from unnest(array['livre', 'rembourse', 'par_avoir', 'rendu_avoir', 'deduit']) k;
grant select on avant to authenticated;
create function tests.ecart() returns text language sql stable security definer as $$
  select string_agg(k || ' ' || tests.argent(k) - v, ', ' order by array_position(array['livre', 'rembourse', 'par_avoir', 'rendu_avoir', 'deduit'], k)) from avant $$;
select tests.connecte('proprio_a');
select tests.vend('a', '{"cabas": 1}', 100000), tests.vend('c', '{"trousse": 1}', 80000);
select tests.rend('a', 100000, 'avoir'), tests.rend('c', 80000, 'especes');
reset role;
select is(tests.ecart(), 'livre 0, rembourse 180000, par_avoir 0, rendu_avoir 100000, deduit 0', 'deux pièces revenues : 180 rendus, dont 100 en avoir');
select tests.anonyme();
select tests.achete('b', '{"valise": 1}', 50000, lower(replace(tests.code('a'), '-', ' ')));
reset role;
select is((select total_millimes || ' ' || code_promo from public.commandes where id = (select id from n where qui = 'b')), '50000 ' || tests.code('a'), 'le code tapé avec une espace est pris, et gardé tel qu''il est');
update public.commandes set statut = 'confirmee' where id = (select id from n where qui = 'b');
select tests.connecte('proprio_a');
select public.gestion_expedier(tests.id('A'), tests.n('b'), 'confirmee', 'First Delivery');
select public.gestion_livrer(tests.id('A'), tests.n('b'), 'expediee');
reset role;
select is(tests.ecart(), 'livre 150000, rembourse 180000, par_avoir 100000, rendu_avoir 100000, deduit 0', 'livrée : 150 de ventes, dont 100 payés en avoir');

-- ---------------------------------------------------------------------
-- L'e-mail « Votre avoir »
-- ---------------------------------------------------------------------
select is(tests.courriel('a'), '{"n": 0, "detail": null}'::jsonb, 'les messages au client éteints : rien ne part');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select tests.vend('d', '{"cabas": 1}', 100000, 'karim@client.test'), tests.vend('e', '{"cabas": 1}', 100000, 'karim@client.test'), tests.vend('f', '{"cabas": 1}', 100000);
select tests.rend('d', 60000, 'avoir'), tests.rend('e', 100000, 'especes');
reset role;
select is(tests.courriel('d') -> 'n', '1'::jsonb, 'allumés : l''avoir part par e-mail');
select is((select concat_ws(' ', x ->> 'code' = tests.code('d'), x ->> 'montant_millimes', x ? 'fin') from (select (tests.courriel('d') ->> 'detail')::jsonb -> 0 as x) t), 't 60000 t', 'avec son code, sa somme, sa fin');
select is(tests.courriel('e') -> 'n', '0'::jsonb, 'rendu en espèces : pas d''avoir, pas d''e-mail');
select tests.service();
select is((select x -> 'a' ->> 0 from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'))) x where x ->> 'evenement' = 'avoir' and x #>> '{commande,numero}' = tests.n('d')), 'karim@client.test', 'il part à l''adresse du client');
reset role;
update public.courriels_commandes set etat = 'a_envoyer', detail = detail || '[{"code": "AVOIR-AUTRE"}]' where boutique_id = tests.id('A') and evenement = 'avoir';
delete from public.commande_remboursements where commande_id = (select id from n where qui = 'd') and mode = 'avoir';
select is(tests.courriel('d') ->> 'detail', '[{"code": "AVOIR-AUTRE"}]', 'le retour annulé avant l''envoi : l''e-mail ne donne plus son code, l''autre reste');
update public.courriels_commandes set detail = jsonb_build_array(jsonb_build_object('code', 'AVOIR-AUTRE')) where boutique_id = tests.id('A') and evenement = 'avoir';

-- ---------------------------------------------------------------------
-- La fiche du client, et « Mon compte »
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.rend('f', 40000, 'avoir');
reset role;
create temp table cl as select c.client_id as id from public.commandes c where c.id = (select id from n where qui = 'f');
grant select on cl to authenticated;
select tests.connecte('proprio_a');
select is((select jsonb_agg(concat_ws(' ', x ->> 'code' = tests.code('f'), x ->> 'solde_millimes', x ->> 'commande' = tests.n('f'))) from jsonb_array_elements(public.gestion_client(tests.id('A'), (select id::text from cl)) -> 'avoirs') x),
  '["t 40000 t"]'::jsonb, 'la fiche : l''avoir à dépenser, et sa commande ; celui de A, vide, n''y est plus');
select is((select (x ? 'genre') from jsonb_array_elements(public.gestion_client(tests.id('A'), (select id::text from cl)) -> 'avoirs') x limit 1), false, 'rien de trop dans la réponse');
reset role; select tests.connecte('client_a');
select is(public.mes_avoirs(tests.id('A')), '[]'::jsonb, 'un autre client n''en voit aucun');
reset role;
select tests.cree_utilisateur('karim');
update public.clients set user_id = null where boutique_id = tests.id('A') and user_id = tests.id('karim');
update public.clients set user_id = tests.id('karim') where id = (select id from cl);
select tests.connecte('karim');
select is((select jsonb_agg(concat_ws(' ', x ->> 'code' = tests.code('f'), x ->> 'solde_millimes', x ->> 'commande' = tests.n('f'))) from jsonb_array_elements(public.mes_avoirs(tests.id('A'))) x),
  '["t 40000 t"]'::jsonb, 'dans son compte, il le retrouve');
select is(public.mes_avoirs(tests.id('B')), '[]'::jsonb, 'pas dans une autre boutique');
reset role; select tests.anonyme();
select throws_ok($$ select public.mes_avoirs(tests.id('A')) $$, '42501', null, 'sans compte : refusé');
reset role;
update public.codes_promo set debut = now() - interval '9 days', fin = now() - interval '1 day' where boutique_id = tests.id('A') and code = tests.code('f');
select tests.connecte('karim');
select is(public.mes_avoirs(tests.id('A')), '[]'::jsonb, 'dépassé : il n''est plus proposé');
reset role;
update public.codes_promo set fin = null, actif = false where boutique_id = tests.id('A') and code = tests.code('f');
select tests.connecte('karim');
select is(public.mes_avoirs(tests.id('A')), '[]'::jsonb, 'retiré : non plus');
reset role;

-- ---------------------------------------------------------------------
-- Qui peut appeler quoi
-- ---------------------------------------------------------------------
select is(has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute'), false, f || ' : fermée')
  from unnest(array['private.avoirs_du_client(uuid, uuid, text)', 'private.avoir_previent()', 'private.avoir_retire_courriel()', 'private.argent_livre(uuid, timestamptz, timestamptz, uuid)']) f;
select is(has_function_privilege(r, 'public.mes_avoirs(uuid)', 'execute'), v, r || ' : mes avoirs') from (values ('authenticated', true), ('anon', false)) x(r, v);
select has_trigger('public', 'commande_remboursements', t, t) from unnest(array['commande_remboursements_avoir_previent', 'commande_remboursements_avoir_retire_courriel']) t;

select * from finish();
rollback;
