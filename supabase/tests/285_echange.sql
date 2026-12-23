-- =====================================================================
-- 285 · Un échange dit contre quoi (…_echange_contre) : la nouvelle pièce
--       est réservée, l'écart de prix compté une fois, et l'annulation
--       remet tout. On compte avant et après, à chaque pas.
-- =====================================================================
begin;
\ir outils.psql

select plan(102);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

update public.variantes set actif = false where id = tests.id('variante_a_brouillon');
-- Les chiffres de la boutique partent de zéro : seule la vente de Yosra compte.
delete from public.commandes where boutique_id = tests.id('A');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('blazer'), tests.id('A'), tests.id('cat_a'), 'blazer', 'Blazer', true),
  (tests.nouvel_id('pull'),   tests.id('A'), tests.id('cat_a'), 'pull',   'Pull',   true),
  (tests.nouvel_id('manteau'), tests.id('A'), tests.id('cat_a'), 'manteau', 'Manteau', true);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values (tests.id('A'), tests.id('blazer'), 'taille', 'Taille');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('b36'), tests.id('A'), tests.id('blazer'), 'BLA-36', '{"taille": "36"}', 189000, 1),
  (tests.nouvel_id('b38'), tests.id('A'), tests.id('blazer'), 'BLA-38', '{"taille": "38"}', 189000, 1),
  (tests.nouvel_id('b46'), tests.id('A'), tests.id('blazer'), 'BLA-46', '{"taille": "46"}', 199000, 2),
  (tests.nouvel_id('pul'), tests.id('A'), tests.id('pull'), 'PUL', '{}', 119000, 5),
  (tests.nouvel_id('man'), tests.id('A'), tests.id('manteau'), 'MAN', '{}', 289000, 3);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values
  (tests.id('A'), tests.id('b36'), 100000), (tests.id('A'), tests.id('b38'), 100000), (tests.id('A'), tests.id('b46'), 100000),
  (tests.id('A'), tests.id('pul'), 60000), (tests.id('A'), tests.id('man'), 150000)
  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes;

-- Yosra : un blazer 36 à 189, livraison 7, livré ce matin.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                              sous_total_millimes, frais_livraison_millimes, total_millimes, transporteur)
values (tests.nouvel_id('yosra'), tests.id('A'), tests.id('fiche_client_a'), 'Yosra', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 189000, 7000, 196000, 'Sami');
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.nouvel_id('l36'), tests.id('A'), tests.id('yosra'), tests.id('b36'), 'Blazer', '36', 'BLA-36', 189000, 1, 189000);
update public.commandes set statut = 'confirmee' where id = tests.id('yosra');
update public.commandes set statut = 'expediee' where id = tests.id('yosra');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('yosra');

create function pg_temp.numero(p_nom text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.livre() returns bigint language sql security definer as $$
  select (private.argent_livre(tests.id('A'), now() - interval '60 days', null, null) ->> 'livre_millimes')::bigint $$;
create function pg_temp.pieces() returns text language sql security definer as $$
  select string_agg(sku || '=' || stock, ' ' order by sku) from public.variantes where boutique_id = tests.id('A') and produit_id in (tests.id('blazer'), tests.id('pull'), tests.id('manteau')) $$;
-- Le journal du stock raconte le stock : la somme des mouvements d'une commande et de ses échanges.
create function pg_temp.sorties() returns text language sql security definer as $$
  select string_agg(v.sku || '=' || m.d, ' ' order by v.sku) from (select variante_id, sum(delta) as d from public.stock_mouvements where boutique_id = tests.id('A') and commande_id is not null group by 1 having sum(delta) <> 0) m
    join public.variantes v on v.id = m.variante_id where v.produit_id in (tests.id('blazer'), tests.id('pull'), tests.id('manteau')) $$;
create function pg_temp.marge() returns jsonb language sql as $$
  select (public.gestion_marges(tests.id('A')) -> 'mois' -> 11) - 'mois' - 'base' - 'sans_tva' $$;
create function pg_temp.echange(p_cle text, p_contre text, p_q integer default 1, p_remise jsonb default '{"mode": "place"}', p_ecart jsonb default '{}', p_simuler boolean default false,
                                p_encaisser bigint default 0, p_rendre bigint default 0, p_de text default 'yosra', p_ligne text default 'l36')
returns jsonb language sql as $$
  select public.gestion_echanger(tests.id('A'), pg_temp.numero(p_de), p_cle, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', 1, 'remettre', true)),
           jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', p_q)), 'taille', 'Trop petit', p_remise, p_ecart, p_simuler, p_encaisser, p_rendre) $$;
create temp table faits (qui text primary key, r jsonb); grant all on faits to authenticated;
create function pg_temp.num(p text) returns text language sql as $$ select r ->> 'numero' from faits where qui = p $$;
create function pg_temp.tableau() returns jsonb language sql as $$ select public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'courante' $$;
create function pg_temp.id_ligne(p_numero text, p_nom text) returns void language sql security definer as $$
  insert into tests.ids (nom, id) select p_nom, l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id where c.boutique_id = tests.id('A') and c.numero = p_numero limit 1
  on conflict (nom) do update set id = excluded.id $$;
create function pg_temp.id_commande(p_numero text, p_nom text) returns void language sql security definer as $$
  insert into tests.ids (nom, id) select p_nom, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero on conflict (nom) do update set id = excluded.id $$;

select tests.connecte('proprio_a');
create temp table depart on commit drop as select pg_temp.tableau() as t, pg_temp.marge() as m,
  (public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text)) as cl;
select is(pg_temp.livre(), 196000::bigint, 'au départ : 196 livrés');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'au départ : le stock');
select is((select m from depart), '{"commandes": 1, "cout": 100000, "ventes": 189000, "ventes_couvertes": 189000}'::jsonb, 'au départ : la marge du mois');

-- ---------------------------------------------------------------------
-- Les refus
-- ---------------------------------------------------------------------
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0001', 'pul', 6, p_ecart => '{"mode": "especes"}', p_encaisser => 525000) $$), 'stock', 'plus que le stock : refusé');
select is(tests.indice($$ select public.gestion_echanger(tests.id('A'), pg_temp.numero('yosra'), 'cle-285-refus-0002', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l36'), 'quantite', 1)), '[]', 'taille') $$), 'contre', 'sans dire contre quoi : refusé');
select is(tests.indice($$ select public.gestion_echanger(tests.id('A'), pg_temp.numero('yosra'), 'cle-285-refus-0003', '[]', jsonb_build_array(jsonb_build_object('variante_id', tests.id('b38'), 'quantite', 1)), 'taille') $$), 'lignes', 'sans pièce rendue : refusé');
select is(tests.indice($$ select public.gestion_echanger(tests.id('A'), pg_temp.numero('yosra'), 'cle-285-refus-0004', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l36'), 'quantite', 2)), jsonb_build_array(jsonb_build_object('variante_id', tests.id('b38'), 'quantite', 1)), 'taille') $$), 'quantite', 'deux rendues pour une livrée : refusé');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0005', 'variante_b') $$), 'article', 'une pièce d''une autre boutique : refusée');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0006', 'variante_a_brouillon') $$), 'article', 'une pièce pas en vente : refusée');
select is(tests.indice($$ select public.gestion_echanger(tests.id('A'), pg_temp.numero('yosra'), 'cle-285-refus-0007', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l36'), 'quantite', 1)), jsonb_build_array(jsonb_build_object('variante_id', tests.id('b38'), 'quantite', 1)), null, null, '{}', '{}', false, 0, 0) $$), 'raison', 'sans motif : refusé');
reset role; select tests.connecte('prepa_a');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0008', 'b38') $$), 'role', 'la préparation n''échange pas : elle ne saisit pas de commande');
reset role; select tests.connecte('lecture_a');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0009', 'b38') $$), 'role', 'la lecture non plus');
reset role; select tests.connecte('proprio_b');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0010', 'b38') $$), 'role', 'ni l''équipe d''une autre boutique');
reset role; select tests.connecte('confirm_a');
select is(tests.indice($$ select pg_temp.echange('cle-285-refus-0011', 'man', p_ecart => '{"cadeau": true}') $$), 'ajustement', 'faire cadeau de l''écart revient à la direction');
reset role;
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'aucun refus n''a touché au stock');
select is((select count(*)::int from public.commande_retours where boutique_id = tests.id('A')), 0, 'ni noté de retour');
select is((select count(*)::int from public.commandes where boutique_id = tests.id('A')), 1, 'ni créé de commande');

-- ---------------------------------------------------------------------
-- 36 contre 38, sur place : même prix
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.echange('x', 'b38', p_simuler => true) - 'rendues' - 'nouvelles',
  '{"ok": true, "enregistre": false, "complet": true, "credit_millimes": 189000, "sous_total_millimes": 189000, "offert_millimes": 0, "livraison_millimes": 0, "frais_livraison_millimes": 0, "remise_millimes": 189000, "a_encaisser_millimes": 0, "a_rendre_millimes": 0}'::jsonb,
  'chiffré : rien à encaisser, rien à rendre');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'chiffrer n''écrit rien');
select is(pg_temp.echange('cle-285-taille-0001', 'b38', p_encaisser => 5000) ->> 'change', 'true', 'l''écart vu n''est plus le bon : on le redit, rien n''est écrit');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', '(rien)');
insert into faits select 'taille', pg_temp.echange('cle-285-taille-0001', 'b38');
select is(pg_temp.pieces(), 'BLA-36=1 BLA-38=0 BLA-46=2 MAN=3 PUL=5', 'le 36 revient, le 38 sort');
select is(pg_temp.echange('cle-285-taille-0001', 'b38') ->> 'numero', pg_temp.num('taille'), 'double clic : le même échange');
select is(pg_temp.echange('cle-285-taille-0001', 'b38') ->> 'rejoue', 'true', 'rejoué, il le dit');
select is(pg_temp.pieces(), 'BLA-36=1 BLA-38=0 BLA-46=2 MAN=3 PUL=5', 'et le stock n''a bougé qu''une fois');
select is(tests.indice($$ select pg_temp.echange('cle-285-taille-0002', 'b46', p_encaisser => 10000) $$), 'quantite', 'la même pièce ne revient pas deux fois');
select is(pg_temp.livre(), 196000::bigint, 'le livré n''a pas bougé : 196');
select is(pg_temp.tableau() - 'confirmation_minutes', (select t - 'confirmation_minutes' from depart), 'le tableau de bord non plus : ni une vente de plus, ni un panier moyen plus bas');
select is(pg_temp.marge(), (select m from depart), 'ni la marge du mois');
select is(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir' -> 0 ->> 'total_millimes', '196000', 'le livreur doit toujours 196');
select is(public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) ->> 'nb_commandes', (select cl ->> 'nb_commandes' from depart), 'sa fiche ne compte pas une commande de plus');
select is(public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) -> 'chiffres', (select cl -> 'chiffres' from depart), 'ni un dinar de plus');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('taille')) ->> 'statut', 'livree', 'remis sur place : c''est fait');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('taille')) ->> 'total_millimes', '0', 'rien à encaisser');
select is(public.gestion_echange(tests.id('A'), pg_temp.numero('yosra')) #>> '{echanges,0,nouvelles,0,libelle}', '38', 'la commande d''origine dit contre quoi');
select is(public.gestion_echange(tests.id('A'), pg_temp.num('taille')) #>> '{lui,origine}', pg_temp.numero('yosra'), 'et l''échange d''où il vient');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.numero('yosra')) #>> '{retours,0,echange}', pg_temp.num('taille'), 'le retour s''y rattache');
reset role;
select alike((select commentaire from public.commande_evenements where commande_id = tests.id('yosra') and commentaire like 'Échange :%'), 'Échange : 1 × Blazer · 36 contre 1 × Blazer · 38 (commande %', 'l''historique le raconte');
select is((select count(*)::int from plateforme.journal_audit where action = 'commande.echange' and boutique_id = tests.id('A')), 1, 'le journal, une fois');

-- Annulé dans la foulée : tout revient, et deux clics n'annulent qu'une fois.
select tests.connecte('proprio_a');
select is(public.gestion_retour_annulable(tests.id('A'), pg_temp.numero('yosra')) ->> 'possible', 'false', 'il ne s''annule pas comme un simple retour');
select is(public.gestion_annuler_echange(tests.id('A'), pg_temp.num('taille'), 'comme_avant') ->> 'deja', 'false', 'annulé');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'le stock est celui du départ');
select is(public.gestion_annuler_echange(tests.id('A'), pg_temp.num('taille'), 'comme_avant') ->> 'deja', 'true', 'deux clics : une fois');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', '(le stock n''a pas rebougé)');
select is(pg_temp.sorties(), 'BLA-36=-1', 'le journal du stock aussi : seul le 36 est dehors');
select is(pg_temp.livre(), 196000::bigint, 'et 196 livrés');
select is(pg_temp.tableau() - 'confirmation_minutes', (select t - 'confirmation_minutes' from depart), 'le tableau n''en garde rien');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.numero('yosra')) #>> '{lignes,0,retournees}', '0', 'la pièce peut de nouveau s''échanger');

-- ---------------------------------------------------------------------
-- Contre plus cher, envoyé par le livreur : l'écart s'encaisse
-- ---------------------------------------------------------------------
select is(pg_temp.echange('x', 'man', p_remise => '{"mode": "envoi", "piece": "livreur", "frais": true}', p_simuler => true) ->> 'a_encaisser_millimes', '106000', '289 − 189 + 6 de livraison = 106');
select is(pg_temp.echange('x', 'man', p_ecart => '{"cadeau": true}', p_simuler => true) ->> 'a_encaisser_millimes', '0', 'en faire cadeau : rien à encaisser');
insert into faits select 'plus', pg_temp.echange('cle-285-pluscher-01', 'man', p_remise => '{"mode": "envoi", "piece": "livreur", "frais": true}', p_encaisser => 106000);
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=2 PUL=5', 'le manteau est réservé ; le 36 n''est pas revenu : il est encore chez elle');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('plus')) ->> 'statut', 'confirmee', 'un colis à préparer');
select is((select count(*)::int from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') -> 'commandes') c where c ->> 'numero' = pg_temp.num('plus') and c ->> 'total' = '106000'), 1, 'avec son bordereau, 106 à encaisser');
select is(public.gestion_echanges(tests.id('A'), array[pg_temp.num('plus'), pg_temp.numero('yosra')]) #>> array[pg_temp.num('plus'), 'rendues', '0', 'attendue'], 'true', 'et la pièce à reprendre');
select is(public.gestion_geste_defaisable(tests.id('A'), pg_temp.num('plus')) ->> 'possible', 'false', 'il n''a pas d''étape « à confirmer » où revenir');
select is(public.gestion_commande_modifiable(tests.id('A'), pg_temp.num('plus')) ->> 'raison', 'echange', 'ses articles ne se changent pas comme une vente');
select is(pg_temp.livre(), 196000::bigint, 'pas encore livré : 196');
select public.gestion_expedier(tests.id('A'), pg_temp.num('plus'), 'confirmee', 'Sami');
select is(tests.indice($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('plus'), 'comme_avant') $$), 'partie', 'en route : il ne s''annule plus');

-- Refusé à la porte : elle garde son 36, l'échange se défait tout seul.
select public.gestion_refuser(tests.id('A'), pg_temp.num('plus'), 'expediee', 'autre');
select is(pg_temp.pieces(), 'BLA-36=0 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'refusé : le manteau revient, le 36 reste chez elle');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.numero('yosra')) #>> '{lignes,0,retournees}', '0', 'le retour s''est effacé');
select alike(public.gestion_geste_defaisable(tests.id('A'), pg_temp.num('plus')) ->> 'raison', 'L''échange s''est défait%', 'le refus ne se défait plus : l''échange n''existe plus');
select is(pg_temp.livre(), 196000::bigint, '196, toujours');
select is(pg_temp.tableau() - 'confirmation_minutes' - 'perdu_millimes', (select t - 'confirmation_minutes' - 'perdu_millimes' from depart), 'et le taux de refus de la boutique n''en souffre pas');

-- Recommencé, livré, la pièce rapportée par le livreur.
insert into faits select 'plus2', pg_temp.echange('cle-285-pluscher-02', 'man', p_remise => '{"mode": "envoi", "piece": "livreur", "frais": true}', p_encaisser => 106000);
select public.gestion_expedier(tests.id('A'), pg_temp.num('plus2'), 'confirmee', 'Sami');
select public.gestion_livrer(tests.id('A'), pg_temp.num('plus2'), 'expediee');
select is(pg_temp.livre(), 302000::bigint, '196 + 106 = 302 : le manteau (289), et deux livraisons');
select is(pg_temp.marge() ->> 'ventes', '289000', 'la marge ne compte qu''une vente : le manteau');
select is(pg_temp.marge() ->> 'cout', '250000', 'et le coût des deux, tant que le 36 n''est pas revenu');
select is(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir' -> 0 ->> 'total_millimes', '302000', 'le livreur doit 302');
select is(pg_temp.tableau() ->> 'panier_moyen_millimes', '196000', 'le panier moyen reste celui des ventes');
select is(pg_temp.tableau() ->> 'encaisse_millimes', '302000', 'l''argent, lui, compte l''écart');
select is(public.gestion_piece_echange(tests.id('A'), (public.gestion_echange(tests.id('A'), pg_temp.num('plus2')) #>> '{lui,rendues,0,id}')::uuid, 'remettre') ->> 'deja', 'false', 'le livreur rapporte le 36');
select is(public.gestion_piece_echange(tests.id('A'), (public.gestion_echange(tests.id('A'), pg_temp.num('plus2')) #>> '{lui,rendues,0,id}')::uuid, 'remettre') ->> 'deja', 'true', 'deux clics : une fois');
select is(pg_temp.pieces(), 'BLA-36=1 BLA-38=1 BLA-46=2 MAN=2 PUL=5', 'il est en stock, une seule fois');
select is(pg_temp.marge() ->> 'cout', '150000', 'et ne coûte plus rien');
select is(tests.indice($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('plus2'), 'comme_avant') $$), 'livree', 'livré : il ne s''annule plus, la pièce se rapporte');

-- La pièce reçue en échange revient à son tour, contre son prix : elle vaut 289, pas 106.
select pg_temp.id_ligne(pg_temp.num('plus2'), 'lman'); select pg_temp.id_commande(pg_temp.num('plus2'), 'plus2');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num('plus2')) #>> '{lignes,0,prix_unitaire_millimes}', '289000', 'le manteau échangé vaut 289 : ce qu''elle a rendu compte comme payé');
select throws_like($$ select public.gestion_retour_client(tests.id('A'), pg_temp.num('plus2'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('lman'), 'quantite', 1, 'remettre', true)), 'avis', null, 300000, 'especes') $$, 'On ne rend pas plus que la commande : 295,000%', 'pas plus que 289 + 6');
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), pg_temp.num('plus2'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('lman'), 'quantite', 1, 'remettre', true)), 'avis', null, 289000, 'especes') $$, 'elle rend le manteau, on lui rend 289');
select is(pg_temp.livre(), 13000::bigint, 'il ne reste que les deux livraisons : 7 + 6');
select is(pg_temp.pieces(), 'BLA-36=1 BLA-38=1 BLA-46=2 MAN=3 PUL=5', 'et toutes les pièces sont là');
select is((pg_temp.marge() ->> 'ventes')::bigint - (pg_temp.marge() ->> 'cout')::bigint, 0::bigint, 'marge nulle : rien n''est vendu');
select is(pg_temp.sorties(), null, 'le journal du stock tombe à zéro');

-- ---------------------------------------------------------------------
-- Contre moins cher : la différence est rendue, puis l'annulation la reprend
-- ---------------------------------------------------------------------
reset role;
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
values (tests.nouvel_id('leila'), tests.id('A'), tests.id('fiche_client_a'), 'Leïla', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 189000, 7000, 196000);
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.nouvel_id('lb38'), tests.id('A'), tests.id('leila'), tests.id('b38'), 'Blazer', '38', 'BLA-38', 189000, 1, 189000);
update public.commandes set statut = 'confirmee' where id = tests.id('leila'); update public.commandes set statut = 'expediee' where id = tests.id('leila');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('leila');
select tests.connecte('proprio_a');
create temp table avant2 on commit drop as select pg_temp.livre() as livre, pg_temp.pieces() as pieces, pg_temp.marge() as marge;
select is(tests.indice($$ select pg_temp.echange('cle-285-moinscher-1', 'pul', p_rendre => 70000, p_de => 'leila', p_ligne => 'lb38') $$), 'mode', '119 contre 189 : dire comment les 70 sont rendus');
insert into faits select 'moins', pg_temp.echange('cle-285-moinscher-1', 'pul', p_ecart => '{"mode": "avoir"}', p_rendre => 70000, p_de => 'leila', p_ligne => 'lb38');
select is(pg_temp.livre(), (select livre - 70000 from avant2), '70 rendus : le livré baisse de 70, pas plus');
select is((pg_temp.marge() ->> 'ventes')::bigint, ((select marge ->> 'ventes' from avant2)::bigint - 70000), 'les ventes aussi : 189 deviennent 119');
select is((public.gestion_echange(tests.id('A'), pg_temp.numero('leila')) #>> '{echanges,0,rendu,montant_millimes}'), '70000', 'un avoir de 70');
select ok((public.gestion_echange(tests.id('A'), pg_temp.numero('leila')) #>> '{echanges,0,rendu,code}') like 'AVOIR-%', 'avec son code');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('moins'), 'comme_avant');
select is(pg_temp.livre() || ' ' || pg_temp.pieces(), (select livre || ' ' || pieces from avant2), 'annulé : l''argent et les pièces reviennent');
select is(pg_temp.marge(), (select marge from avant2), 'la marge aussi');
reset role;
select is((select count(*)::int from public.codes_promo where boutique_id = tests.id('A') and avoir), 0, 'et l''avoir ne vaut plus rien');

-- ---------------------------------------------------------------------
-- La pièce rendue est revendue avant l'annulation : on garde le retour, on rend l'argent
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
insert into faits select 'garde', pg_temp.echange('cle-285-garde-00001', 'b46', p_remise => '{"mode": "envoi", "piece": "la"}', p_encaisser => 10000, p_de => 'leila', p_ligne => 'lb38');
select is((pg_temp.echange('cle-285-garde-00001', 'b46', p_de => 'leila', p_ligne => 'lb38') ->> 'a_encaisser_millimes'), '10000', 'un 46 coûte 10 de plus que le 38 : 10 à encaisser');
reset role; select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 0 where id = tests.id('b38'); select set_config('skanecom.ecriture_stock', '', true);
select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('garde'), 'comme_avant') $$), 'efface', 'le 38 est déjà revendu : on ne peut plus le lui rendre');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('garde')) ->> 'statut', 'confirmee', '(et rien n''a été annulé à moitié)');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('garde'), 'rendre', 189000, 'especes');
select is(pg_temp.livre(), (select livre - 189000 from avant2), 'l''échange devient un retour : 189 rendus');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.numero('leila')) #>> '{remboursements,0,mode}', 'especes', 'en espèces');
select is(tests.stock(tests.id('b46')), 2, 'le 46 est revenu en vente');
reset role;
select ok(not has_function_privilege('anon', 'public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)', 'execute')
      and not has_function_privilege('anon', 'public.gestion_annuler_echange(uuid, text, text, bigint, text, text)', 'execute')
      and not has_function_privilege('anon', 'public.gestion_piece_echange(uuid, uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'private.echange_efface(public.commandes)', 'execute'), 'rien de tout cela n''est ouvert au visiteur');

-- ---------------------------------------------------------------------
-- L'écart offert, puis l'échange échangé à son tour
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, remise_millimes, total_millimes)
values (tests.nouvel_id('hela'), tests.id('A'), tests.id('fiche_client_a'), 'Hela', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 119000, 19000, 100000);
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.nouvel_id('lh'), tests.id('A'), tests.id('hela'), tests.id('pul'), 'Pull', 'PUL', 119000, 1, 119000);
update public.commandes set statut = 'confirmee' where id = tests.id('hela'); update public.commandes set statut = 'expediee' where id = tests.id('hela');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('hela');
select tests.connecte('proprio_a');
create temp table avant3 on commit drop as select pg_temp.livre() as livre;
select is(pg_temp.echange('x', 'b46', p_simuler => true, p_de => 'hela', p_ligne => 'lh') ->> 'a_encaisser_millimes', '99000', 'le pull avait coûté 100, remise déduite : 199 − 100');
insert into faits select 'cadeau', pg_temp.echange('cle-285-cadeau-0001', 'b46', p_ecart => '{"cadeau": true}', p_de => 'hela', p_ligne => 'lh');
select is(pg_temp.livre(), (select livre from avant3), 'offert : le livré ne bouge pas');
select pg_temp.id_ligne(pg_temp.num('cadeau'), 'lb46'); select pg_temp.id_commande(pg_temp.num('cadeau'), 'ecad');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num('cadeau')) #>> '{lignes,0,prix_unitaire_millimes}', '100000', 'le blazer offert ne vaut que ce qu''elle a payé');
insert into faits select 'encore', pg_temp.echange('cle-285-encore-0001', 'pul', p_de => 'ecad', p_ligne => 'lb46', p_encaisser => 19000);
select is(pg_temp.livre(), (select livre + 19000 from avant3), 'échangé à son tour contre le pull à 119 : 19 de plus, pas un de trop');
select is(tests.indice($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.num('cadeau'), 'comme_avant') $$), 'livree', 'le premier échange ne s''annule plus sous le second');
reset role;

-- ---------------------------------------------------------------------
-- SkanFact : l'écart seul se facture, l'avoir va sur la bonne facture
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact') on conflict do nothing;
select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Nadia SARL', '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
update plateforme.skanfact_connexions set tva_produits = '19', tva_livraison = '7', moment = 'livraison' where boutique_id = tests.id('A');
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes)
values (tests.nouvel_id('ines'), tests.id('A'), tests.id('fiche_client_a'), 'Ines', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 119000, 119000);
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.nouvel_id('lpul'), tests.id('A'), tests.id('ines'), tests.id('pul'), 'Pull', 'PUL', 119000, 1, 119000);
update public.commandes set statut = 'confirmee' where id = tests.id('ines'); update public.commandes set statut = 'expediee' where id = tests.id('ines');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('ines');
select tests.connecte('proprio_a');
insert into faits select 'facture', pg_temp.echange('cle-285-facture-0001', 'man', p_encaisser => 170000, p_de => 'ines', p_ligne => 'lpul');
select pg_temp.id_ligne(pg_temp.num('facture'), 'lman2'); select pg_temp.id_commande(pg_temp.num('facture'), 'efac');
select public.gestion_retour_client(tests.id('A'), pg_temp.num('facture'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('lman2'), 'quantite', 1, 'remettre', true)), 'avis', null, 289000, 'virement');
reset role;
select is((select string_agg(c.contact_nom || ' ' || e.genre || ' ' || coalesce(e.montant_millimes, 0), ', ' order by c.created_at, c.numero, e.genre) from public.skanfact_envois e join public.commandes c on c.id = e.commande_id
            where e.commande_id in (tests.id('ines'), tests.id('efac'))),
  'Ines facture 0, Ines retour 119000, Ines facture 0, Ines retour 170000', '289 rendus : 170 en avoir sur l''écart, 119 sur la facture d''origine');

select * from finish();
rollback;
