-- =====================================================================
-- 475 · « C'est moi qui paie », et rien n'est payé : l'équipe le sait avant
--       d'expédier, sur la fiche et en lot, et avant d'écrire au client
--       (…_cadeau_pas_encore_paye).
-- =====================================================================
begin;
\ir outils.psql

select plan(16);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.cadeau', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-475', '{"couleur": "Grise"}', 34000, 50, true);

create function pg_temp.offre(p_cle text, p_plus jsonb) returns text language sql as $$
  select public.passer_commande(tests.id('A'), 'cle-475-' || rpad(p_cle, 12, '0'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    jsonb_build_object('nom', 'Karim Ayadi', 'telephone', '20' || lpad((abs(hashtext(p_cle)) % 1000000)::text, 6, '0'), 'accepte_conditions', true),
    '{"ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb || p_plus, 40000) ->> 'numero' $$;
create temp table c475 (cle text, numero text);
grant all on c475 to anon, authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from c475 where cle = p $$;
create function pg_temp.attend(variadic p text[]) returns jsonb language sql as $$
  select public.gestion_cadeaux_a_payer(tests.id('A'), array(select numero from c475 where cle = any (p))) $$;
create function pg_temp.noms(p jsonb) returns text language sql as $$
  select coalesce(string_agg(c.cle, ' ' order by c.cle), '') from jsonb_array_elements(p) x join c475 c on c.numero = x ->> 'numero' $$;
create function pg_temp.liste(p text) returns text language sql as $$
  select l ->> 'je_paie' from unnest('{a_confirmer,a_preparer}'::text[]) e, jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), e) -> 'commandes') l where l ->> 'numero' = pg_temp.n(p) $$;

select tests.anonyme();
insert into c475 values
  ('rim', pg_temp.offre('rim', '{"cadeau": true, "je_paie": true, "recoit_nom": "Rim Ayadi", "recoit_telephone": "24555666"}')),
  ('chezlui', pg_temp.offre('chezlui', '{"cadeau": true, "je_paie": true}')),
  ('porte', pg_temp.offre('porte', '{"cadeau": true, "recoit_nom": "Rim Ayadi", "recoit_telephone": "24555666"}'));

select tests.connecte('proprio_a');
select is(pg_temp.noms(pg_temp.attend('rim', 'chezlui', 'porte')), '', 'pas encore confirmées : rien ne part, rien à dire');
select is(pg_temp.liste('rim'), 'true', 'la liste, elle, le sait déjà : le message prêt pour confirmer dit « avant l''envoi »');
select is(pg_temp.liste('porte'), 'false', 'un cadeau payé par la personne qui reçoit : non');
select public.gestion_appel(tests.id('A'), numero, 'appel', 'confirmee', null) from c475;
-- Qui prépare les colis les expédie : c'est son écran.
-- L'acheteur lit qui règle : lui avant l'envoi, ou la porte ; et la porte encore, s'il n'a pas payé quand le colis part.
reset role;
create function pg_temp.remise(p text) returns text language sql security definer as $$
  select concat_ws(' ', private.dit_a_l_acheteur(c) ->> 'je_paie', private.dit_a_l_acheteur(c) ->> 'a_la_remise') from public.commandes c where c.boutique_id = tests.id('A') and c.numero = pg_temp.n(p) $$;
select is(concat_ws(' / ', pg_temp.remise('rim'), pg_temp.remise('porte')), 'true false / false true', 'confirmées : lui avant l''envoi ; la personne qui reçoit');
select tests.connecte('prepa_a');
select is(pg_temp.noms(pg_temp.attend('rim', 'chezlui', 'porte')), 'chezlui rim', 'confirmées et pas payées : les deux que Karim voulait payer');
select is(pg_temp.noms(pg_temp.attend('chezlui')), 'chezlui', 'et seulement celles qu''on expédie');
select is((select concat_ws(' ', x ->> 'genre', x ->> 'nom', x ->> 'autre_recoit', x ->> 'montant_millimes') from jsonb_array_elements(pg_temp.attend('rim')) x), 'je_paie Karim Ayadi true 40000', 'qui, combien, et que quelqu''un d''autre ouvre la porte');
select is((select x ->> 'autre_recoit' from jsonb_array_elements(pg_temp.attend('chezlui')) x), 'false', 'livré chez lui : c''est lui que le livreur trouvera');

select is(public.gestion_deja_paye(tests.id('A'), pg_temp.n('rim'), 'virement', 40000) ->> 'montant_millimes', '40000', 'son virement est noté');
select is(pg_temp.noms(pg_temp.attend('rim', 'chezlui')), 'chezlui', 'payée : on n''en parle plus');
select is(pg_temp.liste('rim'), 'false', 'dans la liste non plus');
reset role;
select is(pg_temp.remise('rim'), 'false false', 'et le livreur ne demande plus rien');
select tests.connecte('prepa_a');
select public.gestion_expedier(tests.id('A'), pg_temp.n('chezlui'), 'confirmee', 'Aramex', null);
reset role;
select is(pg_temp.remise('chezlui'), 'false true', 'partie sans être payée : à la remise');

-- Qui peut le lire : l'équipe des commandes de CETTE boutique.
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_cadeaux_a_payer(tests.id('A'), '{X}') $$, '42501', null, 'une autre boutique : refusé');
select tests.anonyme();
select throws_ok($$ select public.gestion_cadeaux_a_payer(tests.id('A'), '{X}') $$, '42501', null, 'un visiteur : refusé');
reset role;
select is(has_function_privilege('service_role', 'public.gestion_cadeaux_a_payer(uuid, text[])', 'execute'), false, 'un écran d''équipe : pas la clé de service');

select * from finish();
rollback;
