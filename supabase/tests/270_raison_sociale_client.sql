-- =====================================================================
-- 270 · Le nom d'une société sur sa fiche (alpha, N039)
-- =====================================================================
begin;
\ir outils.psql

select plan(38);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'devis'), (tests.id('A'), 'avis');

-- Bâtiplus demande un compte avant toute commande : sa fiche n'a pas de nom.
insert into public.clients (id, boutique_id, telephone) values (tests.nouvel_id('batiplus'), tests.id('A'), '+21622333444');
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('batiplus'), 'Bâtiplus SARL', '1234567A/M/000');
insert into public.devis (boutique_id, rang, numero, client_id) values (tests.id('A'), 1, 'DEV-00001', tests.id('batiplus'));
insert into public.devis_lignes (boutique_id, devis_id, variante_id, quantite, produit_nom, prix_catalogue_millimes)
  select tests.id('A'), d.id, tests.id('variante_a'), 1, 'Valise cabine', 189000 from public.devis d where d.boutique_id = tests.id('A') and d.numero = 'DEV-00001';

select tests.connecte('proprio_a');
create function pg_temp.dans_la_liste(p_q text) returns jsonb language sql as $$
  select public.gestion_liste_clients(tests.id('A'), 'tous', p_q) -> 'clients' -> 0 $$;
select is(pg_temp.dans_la_liste('22333444') ->> 'nom', 'Bâtiplus SARL', 'la liste : la société, faute de nom');
select is(pg_temp.dans_la_liste('batiplus') ->> 'id', tests.id('batiplus')::text, 'la recherche la trouve par sa raison sociale, sans accent (la palette aussi, même fonction)');
select is(public.gestion_client(tests.id('A'), tests.id('batiplus')::text) ->> 'nom', 'Bâtiplus SARL', 'la fiche porte la raison sociale');
select is(public.gestion_client(tests.id('A'), tests.id('batiplus')::text) -> 'nom_saisi', 'null'::jsonb, '… et dit qu''aucun nom n''a été saisi');
select is(public.gestion_client(tests.id('A'), tests.id('batiplus')::text) ->> 'matricule_fiscal', '1234567A/M/000', '… avec son matricule');
select is(public.gestion_liste_devis(tests.id('A')) -> 'devis' -> 0 -> 'client' ->> 'nom', 'Bâtiplus SARL', 'la liste des devis aussi');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'client' ->> 'nom', 'Bâtiplus SARL', 'la fiche d''un devis aussi');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'client' ->> 'matricule_fiscal', '1234567A/M/000', '… et son matricule');
select is(public.gestion_saisie_client(tests.id('A'), '22 333 444') ->> 'nom', 'Bâtiplus SARL', 'la saisie d''une commande propose la société');
select results_eq($$ select x ->> 'nom', x ->> 'raison_sociale', x ->> 'matricule_fiscal' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'clients')) x where x ->> 'telephone' = '+21622333444' $$,
  $$ values ('Bâtiplus SARL'::text, 'Bâtiplus SARL'::text, '1234567A/M/000'::text) $$, 'l''export : jamais une ligne sans nom, et la société en colonnes');
select is((select c ->> 'nom' from jsonb_array_elements(public.gestion_liste_clients(tests.id('A'), 'tous', 'client a') -> 'clients') c
  where c ->> 'id' = tests.id('fiche_client_a')::text), 'Client A', 'un client qui a un nom le garde');
select is(pg_temp.dans_la_liste('client a') -> 'raison_sociale', 'null'::jsonb, '… et n''a pas de société');

-- Le nom de la personne passe devant, la société reste à côté.
select lives_ok($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('batiplus'), 'Walid Hamdi', '22 333 444', '') $$, 'on note le nom de la personne (un appel sans société, comme avant)');
select is(public.gestion_client(tests.id('A'), tests.id('batiplus')::text) ->> 'nom', 'Walid Hamdi', 'son nom passe devant');
select is(public.gestion_client(tests.id('A'), tests.id('batiplus')::text) ->> 'raison_sociale', 'Bâtiplus SARL', '… et sa société est intacte');

-- La société corrigée sur la fiche : le compte professionnel la garde.
select lives_ok($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('batiplus'), 'Walid Hamdi', '22 333 444', '', 'Bâtiplus et Cie', '7654321B') $$, 'on corrige la société');
reset role;
select results_eq($$ select raison_sociale, matricule_fiscal from public.comptes_pro where client_id = tests.id('batiplus') $$,
  $$ values ('Bâtiplus et Cie'::text, '7654321B'::text) $$, 'le compte professionnel suit');
select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('batiplus'), 'Walid Hamdi', '22 333 444', '', '', '') $$),
  'raison_sociale', 'un compte professionnel ne perd pas sa raison sociale');
select ok((public.gestion_enregistrer_client(tests.id('A'), tests.id('batiplus'), 'Walid Hamdi', '22 333 444', '', 'Bâtiplus et Cie', '7654321B') ->> 'inchange')::boolean, 'les mêmes valeurs : rien ne change');

-- Créer une société sans nom de personne.
select is(public.gestion_enregistrer_client(tests.id('A'), null, '', '23 111 222', '', 'Électro Sud', null) ->> 'nom', 'Électro Sud', 'une société se crée sans nom de personne');
select is(pg_temp.dans_la_liste('electro') ->> 'nom', 'Électro Sud', '… et se lit par sa raison sociale');
select is(tests.indice($$ select public.gestion_enregistrer_client(tests.id('A'), null, '', '23 111 333', '') $$), 'nom', 'ni nom ni société : non');
select is(tests.indice($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'X', '23 111 333', '') $$), 'nom', 'un nom d''une lettre : non');
select is(tests.indice($$ select public.gestion_enregistrer_client(tests.id('A'), null, '', '23 111 333', '', 'Électro Sud', 'ABC') $$), 'matricule', 'un matricule illisible : non');
select is(tests.indice($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Sami', '23 111 333', '', '', '1234567A') $$), 'raison_sociale', 'un matricule sans société : non');
select throws_like($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Sami', '23 111 222', '') $$, '%Électro Sud%', 'un numéro déjà pris dit de qui, même sans nom');
select lives_ok(format($$ select public.gestion_enregistrer_client(tests.id('A'), %L, '', '23 111 222', '', 'Électro Sud', '1111111C') $$, pg_temp.dans_la_liste('electro') ->> 'id'), 'son matricule arrive plus tard');
select is(pg_temp.dans_la_liste('electro') ->> 'raison_sociale', 'Électro Sud', '… la société reste');
select is(public.gestion_client(tests.id('A'), pg_temp.dans_la_liste('electro') ->> 'id') ->> 'matricule_fiscal', '1111111C', '… le matricule est là');
select lives_ok(format($$ select public.gestion_enregistrer_client(tests.id('A'), %L, 'Moez', '23 111 222', '', '', '') $$, pg_temp.dans_la_liste('electro') ->> 'id'), 'sans compte professionnel, la société se retire');
select is(public.gestion_client(tests.id('A'), '23111222') -> 'raison_sociale', 'null'::jsonb, '… retirée');

-- Connue par la facture de sa dernière commande seulement.
reset role;
update public.clients set nom = null where id = tests.id('fiche_invite_a');
insert into public.commandes (boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, facturation)
values (tests.id('A'), tests.id('fiche_invite_a'), 'Invité', '+21620000003', '1 rue', 'Tunis', 'tunis', '{"raison_sociale": "Plomberie du Lac", "matricule_fiscal": "2222222D"}');
select is(private.nom_du_client(c), 'Plomberie du Lac', 'ni compte pro ni fiche : la société de sa dernière facture') from public.clients c where c.id = tests.id('fiche_invite_a');
select is(private.matricule_du_client(c), '2222222D', '… et son matricule') from public.clients c where c.id = tests.id('fiche_invite_a');
insert into public.clients (id, boutique_id, telephone) values (tests.nouvel_id('inconnu_total'), tests.id('A'), '+21624000000');
select is(private.nom_du_client(c), null, 'rien de connu : rien d''inventé (l''écran montre le numéro)') from public.clients c where c.id = tests.id('inconnu_total');

-- Qui touche à quoi.
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('batiplus'), 'X Y', '22 333 444', '', 'Autre', '') $$, '42501', null, 'la préparation ne corrige pas une fiche');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_client(tests.id('A'), tests.id('batiplus')::text) $$, '42501', null, 'une autre boutique ne lit rien');
select tests.anonyme();
select throws_ok($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'X Y', '22 333 555', '') $$, '42501', null, 'un visiteur n''a pas la fonction');
reset role;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'gestion_enregistrer_client'), 1, 'une seule fonction de ce nom (l''API n''hésite pas)');

select * from finish();
rollback;
