-- =====================================================================
-- 219 · La base sous la concurrence (…_concurrence) : ce qui se vérifie
--       dans une seule session
-- =====================================================================
-- Les courses elles-mêmes (de vraies sessions simultanées) sont jouées par
-- outils/concurrence.sh. Ici : chaque correction prend bien son verrou (le
-- point où deux sessions se rangent l'une derrière l'autre), et le refus ou
-- le résultat qu'une session reçoit quand elle passe après l'autre.
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

-- ---------------------------------------------------------------------
-- Outils du fichier
-- ---------------------------------------------------------------------
-- L'indice (HINT) d'un refus, ou NULL si la requête passe (ses effets sont toujours annulés).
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

-- Ce verrou consultatif (pg_advisory_xact_lock(hashtextextended(clé, 0))) est-il tenu par
-- cette session ? Une seconde session qui le demande attend la fin de la transaction.
create function tests.verrou_tenu(p_cle text) returns boolean
language sql as $$
  select exists (select 1 from pg_locks l
                  where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.granted and l.objsubid = 1
                    and l.classid::bigint = ((hashtextextended(p_cle, 0) >> 32) & 4294967295)
                    and l.objid::bigint = (hashtextextended(p_cle, 0) & 4294967295))
$$;

create function tests.panier(p_variante uuid, p_quantite integer default 1) returns jsonb
language sql as $$ select jsonb_build_array(jsonb_build_object('variante_id', p_variante, 'quantite', p_quantite)) $$;

-- Une commande dans A, passée par le serveur de base (sans passage : ce n'est pas un appel de l'API).
create function tests.commande(p_cle text, p_variante uuid, p_telephone text) returns jsonb
language sql as $$
  select public.passer_commande(tests.id('A'), p_cle, tests.panier(p_variante),
           jsonb_build_object('nom', 'Amel Ben Salah', 'telephone', p_telephone, 'accepte_conditions', true),
           jsonb_build_object('ligne1', '12 rue de Marseille', 'ville', 'Tunis', 'gouvernorat', 'tunis'),
           (public.devis_commande(tests.id('A'), tests.panier(p_variante), 'tunis') ->> 'total_millimes')::bigint)
$$;

-- Confirmer puis expédier une commande de A (la session est celle d'un membre).
create function tests.expedier(p_numero text) returns void
language plpgsql as $$
begin
  perform public.gestion_appel(tests.id('A'), p_numero, 'appel', 'confirmee');
  perform public.gestion_expedier(tests.id('A'), p_numero, 'confirmee');
end;
$$;

create function tests.client_de(p_numero text) returns uuid
language sql as $$ select client_id from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;

create function tests.lettre(p_email text, p_empreinte text) returns jsonb
language sql as $$
  select public.lettre_inscrire(tests.id('A'), p_email, 'J''accepte de recevoir la lettre de la boutique.', '/', p_empreinte)
$$;

create function tests.contact(p_empreinte text) returns jsonb
language sql as $$
  select public.contact_envoyer(tests.id('A'), 'Sami Trabelsi', '20 219 030', null, null,
                                'Bonjour, la valise cabine existe-t-elle en vert ?', null, '/contact', p_empreinte)
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- A prend les invités, sans limite de commandes en attente ; lettre, formulaire, fidelité
-- (un bon tous les 100 TND livrés) et devis allumés.
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'),
  (tests.id('A'), 'commande.max_en_attente', '0'),
  (tests.id('A'), 'vitrine.lettre', 'true'),
  (tests.id('A'), 'vitrine.formulaire_contact', 'true'),
  (tests.id('A'), 'fidelite.actif', 'true'),
  (tests.id('A'), 'fidelite.palier_millimes', '100000');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions'), (tests.id('A'), 'devis');
-- Deux valises : 67 TND et 107 TND livrées à Tunis (6 TND de frais de la zone).
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p219'), tests.id('A'), tests.id('cat_a'), 'valise-219', 'Valise 219', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('v_67'),  tests.id('A'), tests.id('p219'), 'V219-61',  '{"taille": "55"}', 61000,  20),
  (tests.nouvel_id('v_107'), tests.id('A'), tests.id('p219'), 'V219-101', '{"taille": "75"}', 101000, 20);


-- ---------------------------------------------------------------------
-- 1. passer_commande : la clé avant le numéro
-- ---------------------------------------------------------------------
select is(tests.commande('essai-219-cle-partagee', tests.id('v_67'), '20 219 001') ->> 'rejouee', 'false', 'une commande, sa clé');
select ok(tests.verrou_tenu('cle:' || tests.id('A') || ':essai-219-cle-partagee'),
  'la commande se range derrière sa clé, avant son numéro : deux envois de la même clé ne se croisent plus, quels que soient les numéros');
select ok(tests.verrou_tenu('commande:' || tests.id('A') || ':+21620219001'), 'puis derrière son numéro, comme avant');
select is(tests.indice($$ select tests.commande('essai-219-cle-partagee', tests.id('v_67'), '20 219 002') $$), 'cle',
  'la même clé avec un autre numéro, après la première : « Cette clé appartient à une autre commande » (jamais l''unicité brute)');
select is(tests.commande('essai-219-cle-partagee', tests.id('v_67'), '20 219 001') ->> 'rejouee', 'true',
  'la même clé, le même numéro : la même commande (le double clic)');
select is((select count(*)::int from public.commandes where boutique_id = tests.id('A') and cle_idempotence = 'essai-219-cle-partagee'), 1,
  'une seule commande pour la clé');


-- ---------------------------------------------------------------------
-- 2. La fidélité : un client à la fois
-- ---------------------------------------------------------------------
-- Deux commandes de 67 TND du même numéro : le palier de 100 n'est passé qu'avec les deux.
select tests.commande('essai-219-fidelite-67-a', tests.id('v_67'), '20 219 010') ->> 'numero' as f67a \gset
select tests.commande('essai-219-fidelite-67-b', tests.id('v_67'), '20 219 010') ->> 'numero' as f67b \gset
select tests.commande('essai-219-fidelite-107-a', tests.id('v_107'), '20 219 011') ->> 'numero' as f107a \gset
select tests.commande('essai-219-fidelite-107-b', tests.id('v_107'), '20 219 011') ->> 'numero' as f107b \gset
select is(tests.client_de(:'f67a'), tests.client_de(:'f67b'), 'les deux commandes du numéro ont la même fiche client');

select tests.connecte('proprio_a');
select tests.expedier(n) from unnest(array[:'f67a', :'f67b', :'f107a', :'f107b']) n;
select lives_ok(format($$ select public.gestion_livrer(%L, %L, 'expediee') $$, tests.id('A'), :'f67a'), 'première livraison : 67 TND');
reset role;
select ok(tests.verrou_tenu('fidelite:' || tests.id('A') || ':' || tests.client_de(:'f67a')),
  'la livraison calcule la fidélité sous le verrou du client : deux livraisons simultanées du même client passent l''une après l''autre');
select is((select count(*)::int from public.fidelite_bons where client_id = tests.client_de(:'f67a')), 0, '67 TND : sous le palier, pas de bon');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_livrer(%L, %L, 'expediee') $$, tests.id('A'), :'f67b'), 'seconde livraison : 67 TND');
reset role;
select is((select coalesce(max(palier), 0) from public.fidelite_bons where client_id = tests.client_de(:'f67a')), 1,
  '67 + 67 = 134 TND : le bon du palier 1 (livrées en même temps, chacune ne voyait que 67 : il se perdait)');

select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_livrer(%L, %L, 'expediee') $$, tests.id('A'), :'f107a'), 'livraison de 107 TND');
select lives_ok(format($$ select public.gestion_livrer(%L, %L, 'expediee') $$, tests.id('A'), :'f107b'),
  'puis la seconde de 107 TND (en même temps, elle tombait sur le palier 1 déjà pris : « duplicate key »)');
reset role;
select results_eq(format($$ select palier from public.fidelite_bons where client_id = %L order by palier $$, tests.client_de(:'f107a')),
  $$ values (1), (2) $$, '107 puis 214 TND : un bon par palier, le 1 puis le 2');


-- ---------------------------------------------------------------------
-- 3. La lettre : une inscription à la fois par boutique
-- ---------------------------------------------------------------------
select tests.service();
select is(tests.lettre('meme-219@exemple.tn', 'ip-219-1') ->> 'etat', 'a_confirmer', 'une demande d''inscription');
reset role;
select ok(tests.verrou_tenu('lettre:' || tests.id('A')),
  'l''inscription se range derrière celles de la boutique : la même adresse envoyée deux fois, la seconde trouve la première');
select tests.service();
select is(tests.lettre('meme-219@exemple.tn', 'ip-219-2') ->> 'etat', 'a_confirmer',
  'la même adresse, renvoyée : un nouveau lien (en même temps, c''était l''unicité brute)');
select is(tests.lettre('meme-219@exemple.tn', 'ip-219-3') ->> 'etat', 'a_confirmer', 'une troisième fois : un troisième lien');
reset role;
select is((select envois from public.lettre_abonnes where boutique_id = tests.id('A') and email = 'meme-219@exemple.tn'), 3,
  'une seule ligne pour l''adresse, trois e-mails comptés');
select tests.service();
select is(tests.indice($$ select tests.lettre('meme-219@exemple.tn', 'ip-219-4') $$), 'essais', 'le quatrième dans la journée : refusé');

-- Cent inscriptions par heure et par boutique : la centième atteinte, la suivante attend.
reset role;
insert into public.lettre_abonnes (boutique_id, email, consentement)
select tests.id('A'), 'deja-' || i || '-219@exemple.tn', 'J''accepte de recevoir la lettre de la boutique.' from generate_series(1, 99) i;
select tests.service();
select is(tests.indice($$ select tests.lettre('une-de-trop-219@exemple.tn', 'ip-219-5') $$), 'essais',
  'cent inscriptions dans l''heure : la suivante est refusée (une rafale de visiteurs ne passe plus au-delà)');


-- ---------------------------------------------------------------------
-- 4. Le formulaire de contact : le verrou avant les limites
-- ---------------------------------------------------------------------
reset role; select tests.service();
select matches(tests.contact('ip-219-c') ->> 'numero', '^DEM-[0-9]{5}$', 'une demande');
reset role;
select ok(tests.verrou_tenu('demandes_contact:' || tests.id('A')),
  'la demande se range derrière celles de la boutique (désormais avant de compter les cinq du visiteur et les soixante de la boutique)');
select tests.service();
select is(tests.contact('ip-219-c') ->> 'numero', 'DEM-00002', 'la deuxième du même visiteur');
do $$ begin perform tests.contact('ip-219-c') from generate_series(3, 5); end $$;
select is(tests.indice($$ select tests.contact('ip-219-c') $$), 'essais', 'la sixième du même visiteur dans l''heure : refusée');
reset role;
insert into public.demandes_contact (boutique_id, rang, numero, nom, telephone, message)
select tests.id('A'), i, 'DEM-' || lpad(i::text, 5, '0'), 'Client ' || i, '+21620219' || lpad(i::text, 3, '0'), 'Une demande déjà arrivée dans l''heure.'
  from generate_series(6, 60) i;
select tests.service();
select is(tests.indice($$ select tests.contact('ip-219-autre') $$), 'essais', 'soixante demandes dans l''heure : la suivante est refusée, d''où qu''elle vienne');


-- ---------------------------------------------------------------------
-- 5. Le premier devis d'un compte : sa fiche naît une fois
-- ---------------------------------------------------------------------
reset role;
do $$ begin perform tests.cree_utilisateur('client_219'); end $$;
update auth.users set phone = '21620219040' where id = tests.id('client_219');
select tests.connecte('client_219');
select matches(public.demander_devis(tests.id('A'), tests.panier(tests.id('v_67'), 2), 'Onglet 1') ->> 'numero', '^DEV-',
  'un compte neuf demande un devis : sa fiche naît');
select matches(public.demander_devis(tests.id('A'), tests.panier(tests.id('v_107'), 3), 'Onglet 2') ->> 'numero', '^DEV-',
  'une seconde demande reprend la même fiche');
reset role;
select is((select count(*)::int from public.clients where boutique_id = tests.id('A') and user_id = tests.id('client_219')), 1,
  'une seule fiche pour le compte (deux premières demandes simultanées : la seconde tombait sur l''unicité brute)');
select is((select count(*)::int from public.devis d join public.clients c on c.id = d.client_id
            where d.boutique_id = tests.id('A') and c.user_id = tests.id('client_219')), 2, 'ses deux devis');

select * from finish();
rollback;
