-- =====================================================================
-- 301 · Un avoir et un code promo, à la saisie d'une commande par l'équipe
--       (…_avoir_au_comptoir). Un cabas à 100 TND, une valise à 150.
-- =====================================================================
begin;
\ir outils.psql

select plan(38);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_reponse jsonb) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_reponse ->> 'numero' returning numero $$;
create function tests.panier(p_articles jsonb) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('variante_id', tests.id(a.key), 'quantite', a.value::int)) from jsonb_each_text(p_articles) a $$;
-- Le chiffrage en direct : le total, la remise, et ce que dit le code.
create function tests.chiffre(p_tel text, p_articles jsonb, p_ajust jsonb, p_mode text default 'comptoir') returns jsonb language sql volatile as $$
  select public.gestion_chiffrer_saisie(tests.id('A'), p_tel, tests.panier(p_articles),
    jsonb_build_object('mode', p_mode, 'gouvernorat', case when p_mode = 'domicile' then 'tunis' end), p_ajust) $$;
create function tests.vu(p_chiffre jsonb) returns text language sql immutable as $$
  select concat_ws(' ', p_chiffre ->> 'total_millimes', p_chiffre ->> 'remise_millimes', p_chiffre #>> '{code,applique}', p_chiffre #>> '{code,raison}') $$;
create function tests.vend(p_qui text, p_tel text, p_articles jsonb, p_ajust jsonb, p_total bigint, p_mode text default 'comptoir') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-301-' || rpad(p_qui, 14, '0'), 'magasin',
    jsonb_build_object('nom', case when p_tel is null then null else 'Karim Sassi' end, 'telephone', p_tel), tests.panier(p_articles),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else jsonb_build_object('mode', p_mode) end,
    p_ajust, true, null, p_total)) $$;
create function tests.rend(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui),
    (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.boutique_id = tests.id('A') and l.commande_id = (select id from n where qui = p_qui)),
    'defaut', null, p_montant, p_mode) $$;
create function tests.refus(p_requete text) returns text language plpgsql as $$
declare v_indice text;
begin execute p_requete; return null; exception when others then get stacked diagnostics v_indice = pg_exception_hint; return v_indice || ' : ' || sqlerrm; end $$;
create function tests.code(p_qui text) returns text language sql stable security definer as $$
  select p.code from public.codes_promo p join public.commande_remboursements r on r.boutique_id = p.boutique_id and r.code_promo_id = p.id where r.commande_id = (select id from n where qui = p_qui) and r.mode = 'avoir' $$;
create function tests.solde(p_qui text) returns bigint language sql stable security definer as $$
  select private.avoir_solde(p.boutique_id, p.id) from public.codes_promo p where p.boutique_id = tests.id('A') and p.code = tests.code(p_qui) $$;
create function tests.pris(p_code text) returns jsonb language sql stable as $$ select jsonb_build_object('code', p_code) $$;
create function tests.commande(p_qui text) returns public.commandes language sql stable security definer as $$ select c from public.commandes c where c.id = (select id from n where qui = p_qui) $$;
select tests.cree_utilisateur('vendeur_a');

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'cabas-301', 'Cabas', true), (tests.nouvel_id('p2'), tests.id('A'), 'valise-301', 'Valise', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('cabas'), tests.id('A'), tests.id('p1'), 'CABAS', '{}', 100000, 50), (tests.nouvel_id('valise'), tests.id('A'), tests.id('p2'), 'VALISE', '{}', 150000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '7000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '140000')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('vendeur_a'), 'vendeur');
reset role;
delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'promotions';

-- ---------------------------------------------------------------------
-- Rien à prendre, puis un premier avoir : le champ paraît
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_saisie(tests.id('A')) -> 'codes', '{"promo": false, "avoir": false}'::jsonb, 'ni avoir donné, ni module Promotions : pas de champ');
select tests.vend('a', '20777666', '{"cabas": 1}', '{}', 100000);
select tests.rend('a', 100000, 'avoir');
select is(public.gestion_saisie(tests.id('A')) #>> '{codes,avoir}', 'true', 'un avoir rendu : le champ paraît');

-- ---------------------------------------------------------------------
-- Le vendeur reconnaît le client à son numéro, et prend son avoir
-- ---------------------------------------------------------------------
reset role; select tests.connecte('vendeur_a');
select is((select concat_ws(' ', jsonb_array_length(x), x #>> '{0,genre}', x #>> '{0,solde_millimes}', x #>> '{0,code}' = tests.code('a'), x #>> '{0,commande}' = tests.n('a'))
             from (select public.gestion_saisie_client(tests.id('A'), '20 777 666') -> 'codes' as x) t), '1 avoir 100000 t t', 'son numéro : l''avoir de 100 et d''où il vient');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', tests.pris(tests.code('a')))), '50000 100000 true', 'une valise à 150 : il reste 50 à payer');
select is(tests.chiffre('20777666', '{"valise": 1}', tests.pris(tests.code('a'))) ->> 'mode', 'comptoir', 'toujours au comptoir');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', tests.pris(' ' || lower(tests.code('a')) || ' '))), '50000 100000 true', 'minuscules, espaces : lu quand même');
select is(tests.chiffre('20777666', '{"valise": 1}', tests.pris(tests.code('a'))) #>> '{code,solde_millimes}', '100000', 'le solde avant cette vente');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', '{"code": "NIMPORTEQUOI"}')), '150000 0 false inconnu', 'un code inconnu : rien de retiré, la raison dite');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', '{"code": "  "}')), '150000 0', 'un champ vide : comme avant');
select is(tests.refus(format($q$select tests.vend('x1', '20777666', '{"valise": 1}', '{"code": "NIMPORTEQUOI"}', 150000)$q$)), 'code : Ce code n''est pas valable', 'enregistrer avec un mauvais code : refusé, même au bon total');
select ok(tests.vend('b', '20777666', '{"valise": 1}', tests.pris(tests.code('a')), 50000) is not null, 'la vente est enregistrée par le vendeur');
select is((select concat_ws(' ', c.statut, c.total_millimes, c.remise_millimes, c.code_promo = tests.code('a'), c.sur_place) from (select (tests.commande('b')).*) c), 'livree 50000 100000 t t', 'remise, payée 50, l''avoir gardé sur la commande');
select is(tests.solde('a'), 0::bigint, 'l''avoir est dépensé');
select is(public.gestion_saisie_client(tests.id('A'), '20777666') -> 'codes', '[]'::jsonb, 'il ne lui est plus proposé');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', tests.pris(tests.code('a')))), '150000 0 false epuise', 'ni pris une seconde fois');
reset role;
select is(private.regle_par_avoir(tests.commande('b')), 100000::bigint, 'les chiffres et la facture le comptent comme un paiement');

-- La même vente envoyée deux fois : une commande, un seul avoir dépensé.
select tests.connecte('vendeur_a');
select is(public.gestion_saisir_commande(tests.id('A'), 'cle-301-' || rpad('b', 14, '0'), 'magasin', '{"nom": "Karim Sassi", "telephone": "20777666"}', tests.panier('{"valise": 1}'),
            '{"mode": "comptoir"}', tests.pris(tests.code('a')), true, null, 50000) ->> 'numero', tests.n('b'), 'renvoyée : la même commande');

-- ---------------------------------------------------------------------
-- Un avoir plus grand que l'achat, un client de passage
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select tests.rend('b', 150000, 'avoir');
select is(tests.solde('b'), 150000::bigint, 'B rapportée : un avoir de 150, sa part d''avoir comprise');
reset role; select tests.connecte('vendeur_a');
select is(tests.vu(tests.chiffre(null, '{"cabas": 1}', tests.pris(tests.code('b')))), '0 100000 true', 'sans numéro : l''avoir vaut pour qui le présente, rien à payer');
select ok(tests.vend('c', null, '{"cabas": 1}', tests.pris(tests.code('b')), 0) is not null, 'un client de passage règle tout avec son avoir');
reset role;
select is((select concat_ws(' ', c.statut, c.statut_paiement, c.total_millimes, c.client_id is null) from (select (tests.commande('c')).*) c), 'livree paye 0 t', 'remise, soldée, sans fiche client');
select is(tests.solde('b'), 50000::bigint, 'il lui reste 50');

-- ---------------------------------------------------------------------
-- Une seule remise par commande ; la remise au jugé reste à la direction
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.refus(format($q$select tests.chiffre('20777666', '{"valise": 1}', '{"code": "%s", "remise_millimes": "5000"}')$q$, tests.code('b'))),
  'code_remise : Un avoir ou un code promo ne s''ajoute pas à une remise : gardez l''un des deux', 'un avoir et une remise : l''un des deux');
reset role; select tests.connecte('vendeur_a');
select is(split_part(tests.refus($q$select tests.chiffre('20777666', '{"valise": 1}', '{"remise_millimes": "5000"}')$q$), ' : ', 1), 'ajustement', 'le vendeur ne fait toujours pas de remise');

-- Le numéro vient du champ, jamais des ajustements.
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.codes_promo (boutique_id, code, type, valeur, une_fois_par_client) values (tests.id('A'), 'BIENVENUE', 'pourcentage', 10, true), (tests.id('A'), 'SOLDES', 'pourcentage', 20, false);
insert into public.codes_promo (boutique_id, code, type, une_fois_par_client) values (tests.id('A'), 'PORTOFFERT', 'livraison', false);
insert into public.codes_promo (boutique_id, code, type, valeur, une_fois_par_client) values (tests.id('B'), 'CHEZB', 'pourcentage', 50, false);
select tests.connecte('vendeur_a');
select is(public.gestion_saisie(tests.id('A')) #>> '{codes,promo}', 'true', 'le module Promotions allumé : le champ prend aussi les codes');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', '{"code": "bienvenue"}')), '135000 15000 true', 'un code promo de 10 %');
select is(tests.vu(tests.chiffre('', '{"valise": 1}', '{"code": "BIENVENUE", "telephone": "+21620777666"}')), '150000 0 false numero', 'une fois par client, sans numéro : on le demande');
select is(split_part(tests.refus($q$select tests.vend('x2', null, '{"valise": 1}', '{"code": "BIENVENUE"}', 135000)$q$), ' : ', 2), 'Ce code vaut une fois par client', 'et la vente ne passe pas sans lui');
select ok(tests.vend('d', '20777666', '{"valise": 1}', '{"code": "BIENVENUE"}', 135000) is not null, 'avec son numéro, elle passe');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', '{"code": "BIENVENUE"}')), '150000 0 false deja', 'une fois, pas deux');
select is(tests.vu(tests.chiffre('', '{"valise": 1}', '{"code": "SOLDES"}')), '120000 30000 true', 'un code pour tous vaut pour un client de passage');
select is(tests.vu(tests.chiffre('', '{"valise": 1}', '{"code": "CHEZB"}')), '150000 0 false inconnu', 'le code d''une autre boutique : inconnu');
select is(tests.vu(tests.chiffre('', '{"cabas": 1}', '{"code": "PORTOFFERT"}')), '100000 0 false retrait', 'la livraison offerte ne sert à rien au comptoir');

-- ---------------------------------------------------------------------
-- À livrer : les frais, le seuil, la livraison offerte par la direction
-- ---------------------------------------------------------------------
select is(tests.vu(tests.chiffre('20777666', '{"cabas": 1}', '{"code": "PORTOFFERT"}', 'domicile')), '100000 7000 true', 'livrée : le code retire les frais');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.seuil_apres_remise', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select is(tests.vu(tests.chiffre('20777666', '{"valise": 1}', '{"code": "SOLDES"}', 'domicile')), '127000 30000 true', 'la remise repasse sous le seuil : les frais reviennent');
select is((select concat_ws(' ', x ->> 'total_millimes', x ->> 'frais_livraison_millimes') from (select tests.chiffre('20777666', '{"valise": 1}', '{"code": "SOLDES", "livraison_offerte": true}', 'domicile') as x) t),
  '120000 0', 'offerte par la direction, elle le reste');
select ok(tests.vend('e', '20777666', '{"valise": 1}', '{"code": "SOLDES", "livraison_offerte": true}', 120000, 'domicile') is not null, 'et la commande s''enregistre à ce total');
reset role;
select is((select concat_ws(' ', c.total_millimes, c.frais_livraison_millimes, c.remise_millimes, c.code_promo) from (select (tests.commande('e')).*) c), '120000 0 30000 SOLDES', 'frais, remise et code au clair');

select * from finish();
rollback;
