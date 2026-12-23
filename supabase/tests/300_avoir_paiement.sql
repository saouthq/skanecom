-- =====================================================================
-- 300 · Payer avec un avoir, c'est payer (…_avoir_est_un_paiement), et ce que
--       SkanFact en reçoit (…_skanfact_avoir_paiement). Montants à la main :
--       A, 100 TND, rendue en avoir ; B, 150 TND, payée 50 et 100 d'avoir.
-- =====================================================================
begin;
\ir outils.psql

select plan(44);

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
create function tests.refus(p_requete text) returns text language plpgsql as $$
begin execute p_requete; return null; exception when others then return sqlerrm; end $$;
create function tests.code(p_qui text) returns text language sql stable security definer as $$
  select p.code from public.codes_promo p join public.commande_remboursements r on r.boutique_id = p.boutique_id and r.code_promo_id = p.id where r.commande_id = (select id from n where qui = p_qui) and r.mode = 'avoir' $$;
create function tests.solde(p_qui text) returns bigint language sql stable security definer as $$
  select private.avoir_solde(p.boutique_id, p.id) from public.codes_promo p where p.boutique_id = tests.id('A') and p.code = tests.code(p_qui) $$;
create function tests.envoi(p_qui text, p_cle text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.skanfact_file(tests.id('A')) -> 'envois') x where x #>> '{commande,numero}' = tests.n(p_qui) and (x ->> 'cle' = p_cle or x ->> 'genre' = p_cle) limit 1 $$;
create function tests.fait(p_qui text, p_genre text, p_corps jsonb, p_reponse jsonb default '{}') returns void language sql security definer as $$
  update public.skanfact_envois set etat = 'fait', fait_le = now(), corps = p_corps, reponse = p_reponse
   where commande_id = (select id from n where qui = p_qui) and (genre = p_genre or cle = p_genre) $$;
create function tests.confirme(p_qui text) returns void language sql security definer as $$ update public.commandes set statut = 'confirmee' where id = (select id from n where qui = p_qui) $$;
create function tests.achete(p_qui text, p_articles jsonb, p_total bigint, p_code text) returns void language sql volatile as $$
  select tests.no(p_qui, public.passer_commande(p_boutique_id => tests.id('A'), p_cle_idempotence => 'cle-300-' || rpad(p_qui, 14, '0'), p_lignes => tests.panier(p_articles),
    p_contact => '{"nom": "Karim", "telephone": "20777666", "accepte_conditions": true}', p_livraison => '{"ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
    p_total_attendu_millimes => p_total, p_code => p_code)) $$;
select tests.cree_utilisateur('compta_a'), tests.cree_utilisateur('vendeur_a');

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'cabas-300', 'Cabas', true), (tests.nouvel_id('p2'), tests.id('A'), 'valise-300', 'Valise', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('cabas'), tests.id('A'), tests.id('p1'), 'CABAS', '{}', 100000, 50), (tests.nouvel_id('valise'), tests.id('A'), tests.id('p2'), 'VALISE', '{}', 150000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '0'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '0'),
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'retrait.adresse', '"1 rue"'), (tests.id('A'), 'retrait.ville', '"Sfax"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'skanfact') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('compta_a'), 'comptable');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('vendeur_a'), 'vendeur');
reset role; select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Bijoux Amel SARL', '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
update plateforme.skanfact_connexions set tva_produits = '19', tva_livraison = '19' where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- A : un cabas à 100, vendu au magasin, rendu en avoir ; B : une valise à 150, 50 en argent
-- ---------------------------------------------------------------------
create function tests.chiffres() returns bigint[] language sql volatile security definer as $$
  select array[(private.argent_livre(tests.id('A'), now() - interval '1 day', null, null) ->> 'livre_millimes')::bigint, private.livre_du_mois(tests.id('A'), (now() at time zone 'Africa/Tunis')::date)] $$;
create function tests.ecrans() returns bigint[] language sql volatile as $$
  select array[(public.gestion_tableau_de_bord(tests.id('A'), 30, null) #>> '{courante,encaisse_millimes}')::bigint,
               (public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1, null) ->> 'encaisse_millimes')::bigint] $$;
grant execute on function tests.chiffres(), tests.ecrans() to authenticated;
create temp table avant (chiffres bigint[], ecrans bigint[]);
grant all on avant to authenticated;
select tests.connecte('proprio_a');
insert into avant select tests.chiffres(), tests.ecrans();
select tests.no('a', public.gestion_saisir_commande(tests.id('A'), 'cle-300-a-000000001', 'magasin', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"cabas": 1}'), '{"mode": "comptoir"}', '{}', true, null, 100000));
select tests.rend('a', 100000, 'avoir');
select is(tests.solde('a'), 100000::bigint, 'A rendue : un avoir de 100');
reset role; select tests.anonyme();
select tests.achete('b', '{"valise": 1}', 50000, tests.code('a'));
reset role;
select is((select total_millimes || ' ' || remise_millimes from public.commandes where id = (select id from n where qui = 'b')), '50000 100000', 'B : 50 à payer, 100 pris sur l''avoir');
select is(tests.solde('a'), 0::bigint, 'l''avoir est dépensé');
select tests.connecte('proprio_a');
select tests.confirme('b');
select public.gestion_expedier(tests.id('A'), tests.n('b'), 'confirmee', 'First Delivery');
reset role; select tests.service();
select is(tests.envoi('b', 'avoir'), null, 'pas encore livrée : l''avoir ne part pas (un refus le rendrait au client)');
reset role; select tests.connecte('proprio_a');
select public.gestion_livrer(tests.id('A'), tests.n('b'), 'expediee');

-- ---------------------------------------------------------------------
-- Les chiffres : A est partie et revenue, B vaut 150
-- ---------------------------------------------------------------------
reset role;
select is((select (tests.chiffres())[i] - chiffres[i] from avant), 150000::bigint, x) from (values (1, 'livré : 100 − 100 + 150, pas 50'), (2, 'le livré du mois aussi')) v(i, x);
select is(private.part_payee(c), 1::numeric, 'B est payée en entier') from public.commandes c where c.id = (select id from n where qui = 'b');
select tests.connecte('proprio_a');
select is((select (tests.ecrans())[i] - ecrans[i] from avant), 150000::bigint, x) from (values (1, 'le tableau de bord dit la même chose'), (2, 'et les chiffres d''une période')) v(i, x);
select is((select concat_ws(' ', x ->> 'par_avoir', x ->> 'total') from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = tests.n('b')), '100000 50000', 'l''export dit la part réglée avec un avoir');
select is((select x ->> 'par_avoir' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = tests.n('a')), null, 'et rien pour une autre commande');

-- ---------------------------------------------------------------------
-- SkanFact : la facture entière, puis l'avoir du retour qui la règle
-- ---------------------------------------------------------------------
reset role; select tests.service();
select is((select concat_ws(' ', x #>> '{commande,total}', x #>> '{commande,remise}', x #>> '{commande,par_avoir}') from (select tests.envoi('b', 'facture') as x) t), '50000 100000 100000', 'la commande dit sa part réglée avec un avoir');
select is(tests.envoi('b', 'facture') ->> 'paiement_a_part', 'true', 'les 50 à la livraison partent à part');
select is(tests.envoi('a', 'facture') #>> '{commande,par_avoir}', '0', 'A : aucune');
select is(tests.envoi('b', 'avoir') ->> 'genre', 'paiement', 'livrée : l''avoir est dans la file, comme un règlement');
select is(tests.envoi('b', 'avoir') #>> '{avoir,code}', tests.code('a'), 'avec son code');
select is((select concat_ws(' ', jsonb_array_length(x), x #>> '{0,commande}' = tests.n('a'), x #>> '{0,montant}', x #>> '{0,etat}', x #>> '{0,servi}') from (select tests.envoi('b', 'avoir') #> '{avoir,retours}' as x) t),
  '1 t 100000 a_envoyer false', 'et le retour dont il vient, encore à partir');
select is(tests.envoi('b', 'facture') -> 'avoir', 'null'::jsonb, 'un autre envoi n''en porte pas');
reset role;
select tests.fait('a', 'facture', '{"lignes": []}'), tests.fait('a', 'retour', '{"id": "r-a"}');
select tests.service();
select is((select concat_ws(' ', x #>> '{0,etat}', x #>> '{0,corps,id}') from (select tests.envoi('b', 'avoir') #> '{avoir,retours}' as x) t), 'fait r-a', 'l''avoir du retour parti : l''argent peut en sortir');

-- Rejouer « Facturer » ne met pas un second envoi.
reset role;
select is((select count(*)::int from public.skanfact_envois where commande_id = (select id from n where qui = 'b') and cle = 'avoir'), 1, 'un seul envoi « avoir »');

-- ---------------------------------------------------------------------
-- Ce que SkanFact n'a pas pu reporter : à passer à la main
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_skanfact(tests.id('A')) -> 'a_noter', '[]'::jsonb, 'rien à passer à la main');
reset role;
select tests.fait('b', 'avoir', jsonb_build_object('rendre', jsonb_build_array(jsonb_build_object('commande', tests.n('a'), 'id', (select cle from public.skanfact_envois where commande_id = (select id from n where qui = 'a') and genre = 'retour')))),
  '{"avoir_regle": {"code": "AVOIR-X", "montant": "60.000", "reste": {"montant": "40.000", "raison": "servi", "commande": "CMD-1"}}}');
create temp table env on commit drop as select id from public.skanfact_envois where commande_id = (select id from n where qui = 'b') and cle = 'avoir';
grant select on env to authenticated;
select tests.connecte('compta_a');
select is(public.gestion_skanfact(tests.id('A')) #>> '{a_noter,0,regle,reste,montant}', '40.000', 'la comptabilité voit les 40 à passer à la main');
select is(public.gestion_skanfact(tests.id('A')) #>> '{a_noter,0,commande}', tests.n('b'), 'et de quelle commande');
reset role; select tests.connecte('vendeur_a');
select throws_ok($$ select public.gestion_skanfact_reste_note(tests.id('A'), (select id from env)) $$, '42501', null, 'le magasin ne le note pas');
reset role; select tests.connecte('lecture_a');
select throws_ok($$ select public.gestion_skanfact_reste_note(tests.id('A'), (select id from env)) $$, '42501', null, 'ni la lecture seule');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_skanfact_reste_note(tests.id('A'), (select id from env)) $$, '42501', null, 'ni une autre boutique');
select throws_ok($$ select public.gestion_skanfact_reste_note(tests.id('B'), (select id from env)) $$, '23514', null, 'même en passant par la sienne');
reset role; select tests.connecte('compta_a');
select lives_ok($$ select public.gestion_skanfact_reste_note(tests.id('A'), (select id from env)) $$, 'la comptabilité dit « c''est noté »');
select is(public.gestion_skanfact(tests.id('A')) -> 'a_noter', '[]'::jsonb, 'et la somme quitte la liste');
select throws_ok($$ select public.gestion_skanfact_reste_note(tests.id('A'), (select id from env)) $$, '23514', null, 'une seconde fois : déjà notée');

-- ---------------------------------------------------------------------
-- Rapporter B : ses 150, pas les 50 versés en argent
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select is((select concat_ws(' ', x ->> 'valeur_millimes', x ->> 'par_avoir_millimes') from (select public.gestion_retours_commande(tests.id('A'), tests.n('b')) as x) t), '150000 100000', 'la fiche propose les 150, dont 100 d''avoir');
select is(tests.refus($$ select tests.rend('b', 150001, 'avoir') $$), 'On ne rend pas plus que la commande : 150.000 TND au plus', 'pas un millime de plus');
select lives_ok($$ select tests.rend('b', 150000, 'avoir') $$, 'le client repart avec un avoir de 150');
select is(tests.solde('b'), 150000::bigint, 'rien n''est perdu');
reset role;
select is((select (tests.chiffres())[1] - chiffres[1] from avant), 0::bigint, 'tout est revenu : le livré retombe à zéro');

-- Le même avoir, repris pour une seconde commande : SkanFact en a déjà rendu l'argent, l'envoi le dit.
select tests.anonyme();
select tests.achete('c', '{"cabas": 1}', 0, tests.code('b'));
select tests.achete('d', '{"cabas": 1}', 50000, tests.code('b'));
reset role; select tests.connecte('proprio_a');
select tests.confirme('c'), tests.confirme('d');
select public.gestion_expedier(tests.id('A'), tests.n(q), 'confirmee') from unnest('{c,d}'::text[]) q;
select public.gestion_livrer(tests.id('A'), tests.n('c'), 'expediee');
reset role;
select tests.fait('b', 'facture', '{"lignes": []}'), tests.fait('b', 'retour', '{"id": "r-b"}');
select tests.service();
select is((select concat_ws(' ', tests.envoi('c', 'avoir') #>> '{commande,par_avoir}', x #>> '{0,montant}', x #>> '{0,servi}') from (select tests.envoi('c', 'avoir') #> '{avoir,retours}' as x) t), '100000 150000 false', 'C, payée en entier avec l''avoir de 150');
reset role;
update public.skanfact_envois set corps = jsonb_build_object('rendre', jsonb_build_array(jsonb_build_object('commande', tests.n('b'), 'id', (select cle from public.skanfact_envois where commande_id = (select id from n where qui = 'b') and genre = 'retour'))))
 where commande_id = (select id from n where qui = 'c') and cle = 'avoir';

-- ---------------------------------------------------------------------
-- Refusée à la porte : l'avoir revient au client
-- ---------------------------------------------------------------------
select is(tests.solde('b'), 0::bigint, 'D en route : l''avoir est dépensé');
select tests.connecte('proprio_a');
select public.gestion_refuser(tests.id('A'), tests.n('d'), 'expediee', 'client');
select is(tests.solde('b'), 50000::bigint, 'refusée : ses 50 d''avoir lui reviennent');
select is(public.gestion_geste_defaisable(tests.id('A'), tests.n('d')) ->> 'possible', 'true', 'noté par erreur : le refus se défait encore');
select public.gestion_defaire_geste(tests.id('A'), tests.n('d'), 'refusee');
select is(tests.solde('b'), 0::bigint, 'et l''avoir est de nouveau dépensé');
select public.gestion_livrer(tests.id('A'), tests.n('d'), 'expediee');
reset role; select tests.service();
select is(tests.envoi('d', 'avoir') #>> '{avoir,retours,0,servi}', 'true', 'D : SkanFact a déjà rendu cet argent pour C, l''envoi le dit');

-- Un autre refus, et l'avoir resservi ailleurs : on ne le défait plus, il compterait deux fois.
reset role; select tests.connecte('proprio_a');
select tests.no('e', public.gestion_saisir_commande(tests.id('A'), 'cle-300-e-000000001', 'magasin', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"cabas": 1}'), '{"mode": "comptoir"}', '{}', true, null, 100000));
select tests.rend('e', 100000, 'avoir');
reset role; select tests.anonyme();
select tests.achete('f', '{"valise": 1}', 50000, tests.code('e'));
reset role; select tests.connecte('proprio_a');
select tests.confirme('f');
select public.gestion_expedier(tests.id('A'), tests.n('f'), 'confirmee');
select public.gestion_refuser(tests.id('A'), tests.n('f'), 'expediee', 'client');
reset role; select tests.anonyme();
select tests.achete('g', '{"valise": 1}', 50000, tests.code('e'));
reset role; select tests.connecte('proprio_a');
select is(public.gestion_geste_defaisable(tests.id('A'), tests.n('f')) ->> 'raison', 'L''avoir qu''elle utilisait est revenu au client, et il a servi depuis.', 'l''avoir a resservi : le refus ne se défait plus');

-- G, payée en ligne : son argent est sur la facture, l'avoir part à part.
reset role;
update public.commandes set mode_paiement = 'konnect', statut_paiement = 'paye' where id = (select id from n where qui = 'g');
select tests.confirme('g');
select tests.connecte('proprio_a');
select public.gestion_expedier(tests.id('A'), tests.n('g'), 'confirmee');
select public.gestion_livrer(tests.id('A'), tests.n('g'), 'expediee');
reset role; select tests.service();
select is(tests.envoi('g', 'facture') ->> 'paiement_a_part' || ' ' || (tests.envoi('g', 'avoir') ->> 'genre'), 'false paiement', 'payée en ligne : l''avoir en file n''enlève pas l''encaissement de la facture');

-- ---------------------------------------------------------------------
-- Au magasin : rendre un avoir ne sort rien de la caisse
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, x) from unnest('{Sfax,Gabès}'::text[]) x;
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = 'true';
select tests.connecte('proprio_a');
select tests.no('h', public.gestion_saisir_commande(tests.id('A'), 'cle-300-h-000000001', 'magasin', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"cabas": 1}'), jsonb_build_object('mode', 'comptoir', 'lieu', (select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Sfax')), '{}', true, null, 100000));
select tests.rend('h', 100000, 'avoir');
select is((select x ->> 'jour_millimes' from jsonb_array_elements(public.gestion_encaissements(tests.id('A'), null) -> 'au_magasin') x where x ->> 'nom' = 'Sfax'), '100000', 'vendue 100, rendue en avoir : les 100 restent dans la caisse de Sfax');

select * from finish();
rollback;
