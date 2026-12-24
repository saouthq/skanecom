-- =====================================================================
-- 302 · Un SAV « Remboursé » rend l'argent dans le même geste, une seule
--       fois, avec un seul avoir chez SkanFact (…_sav_rembourse).
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

create temp table n (qui text primary key, numero text, id uuid, ligne uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
-- Une commande livrée de client_a : p_q cabas à 50 TND, et 8 de livraison.
create function tests.vendue(p_qui text, p_q integer, p_mode text default 'cod') returns void language plpgsql security definer as $$
declare v_id uuid := gen_random_uuid(); v_l uuid := gen_random_uuid();
begin
  insert into public.commandes (id, boutique_id, client_id, numero, contact_nom, contact_telephone, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                                mode_paiement, sous_total_millimes, frais_livraison_millimes, total_millimes, statut, livree_at)
  select v_id, tests.id('A'), tests.id('fiche_client_a'), 'T-' || p_qui, 'Karim Sassi', '+21620000001', 'domicile', 'Rue de Rome', 'Tunis', 'tunis',
         p_mode::public.mode_paiement, p_q * 50000, 8000, p_q * 50000 + 8000, 'recue', null;
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, quantite, prix_unitaire_millimes, total_ligne_millimes)
  values (v_l, tests.id('A'), v_id, tests.id('cabas'), 'Cabas', p_q, 50000, p_q * 50000);
  update public.commandes set statut = 'livree', livree_at = now() - interval '5 days' where id = v_id;
  insert into n values (p_qui, 'T-' || p_qui, v_id, v_l);
end $$;
create function tests.sav(p_qui text, p_q integer default 1) returns text language sql security definer as $$
  insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id, produit_nom, description, statut, quantite)
  select tests.id('A'), 500 + (select count(*) from public.sav_demandes), 'SAV-' || p_qui, tests.id('fiche_client_a'), x.id, x.ligne, 'Cabas', 'La anse a lâché au premier jour', 'en_cours', p_q
    from n x where x.qui = p_qui returning numero $$;
create function tests.clos(p_qui text, p_r jsonb, p_note text default null) returns text language plpgsql as $$
declare v_indice text;
begin
  perform public.gestion_avancer_sav(tests.id('A'), 'SAV-' || p_qui, 'en_cours', 'resolue', 'remboursement', p_note, p_r);
  return 'clos';
exception when others then get stacked diagnostics v_indice = pg_exception_hint; return v_indice || ' : ' || sqlerrm; end $$;
create function tests.rendu(p_qui text) returns bigint language sql stable security definer as $$ select rembourse_millimes from public.commandes where id = (select id from n where qui = p_qui) $$;
create function tests.etat(p_qui text) returns text language sql stable security definer as $$ select statut::text || coalesce(' ' || issue, '') from public.sav_demandes where numero = 'SAV-' || p_qui and boutique_id = tests.id('A') $$;
create function tests.stock() returns integer language sql stable security definer as $$ select stock from public.variantes where id = tests.id('cabas') $$;
create function tests.avoirs(p_qui text) returns integer language sql stable security definer as $$ select count(*)::int from public.skanfact_envois where commande_id = (select id from n where qui = p_qui) and genre = 'retour' and etat <> 'annule' $$;
create function tests.retour(p_qui text) returns jsonb language sql stable as $$ select public.gestion_sav(tests.id('A'), 'SAV-' || p_qui) -> 'retour' $$;
create function tests.rend_sur_commande(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), (select jsonb_build_array(jsonb_build_object('ligne_id', ligne, 'quantite', 1, 'remettre', false)) from n where qui = p_qui), 'defaut', null, p_montant, p_mode) $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'cabas-302', 'Cabas', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('cabas'), tests.id('A'), tests.id('p1'), 'CABAS-302', '{}', 50000, 51);
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav'), (tests.id('A'), 'skanfact') on conflict (boutique_id, module) do update set actif = true;
select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Bijoux Amel SARL', '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
update plateforme.skanfact_connexions set tva_produits = '19', tva_livraison = '19' where boutique_id = tests.id('A');
select tests.vendue('un', 1), tests.vendue('trois', 3), tests.vendue('avant', 1), tests.vendue('avoir', 1), tests.vendue('echeance', 1, 'echeance'), tests.vendue('moitie', 1, 'echeance'), tests.vendue('ancien', 2), tests.vendue('note', 1);
select tests.sav('un'), tests.sav('trois', 2), tests.sav('avant'), tests.sav('avoir'), tests.sav('echeance'), tests.sav('moitie'), tests.sav('ancien'), tests.sav('note');
update public.commandes set regle_millimes = 30000 where id = (select id from n where qui = 'moitie');
-- Toutes facturées chez SkanFact.
select private.skanfact_mettre(tests.id('A'), id, 'facture', 'facture') from n;

-- ---------------------------------------------------------------------
-- Rien n'est clos « remboursé » sans dire ce qui est rendu
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select is(tests.clos('un', null), 'rembourse : Dites comment le client est remboursé, et de combien', 'sans montant : non');
select is(tests.clos('un', '{"mode": "echange"}'), 'rembourse : Dites comment le client est remboursé, et de combien', 'un échange n''est pas un remboursement');
select is(tests.clos('un', '{"mode": "deja"}'), 'rembourse : Aucun remboursement de cet article n''est noté sur la commande T-un : dites ce que vous rendez au client', '« Déjà remboursé », mais la commande n''en dit rien');
select is(tests.clos('un', '{"mode": "especes", "montant_millimes": 0}'), 'montant : Indiquez le montant rendu au client', 'espèces sans montant : non');
select is(tests.clos('un', '{"mode": "especes", "montant_millimes": 60000}'), 'montant : On ne rend pas plus que la commande : 58,000 TND au plus', 'plus que la commande : non');
select is(concat_ws(' ', tests.etat('un'), tests.rendu('un'), tests.avoirs('un')), 'en_cours 0 0', 'refusé : la demande reste ouverte, rien n''est écrit');
select is((select concat_ws(' ', x ->> 'reste', x ->> 'prix_millimes', x ->> 'max_millimes', coalesce(x ->> 'rendre', 'rien'), x ->> 'en_catalogue', x -> 'faits') from tests.retour('un') x), '1 50000 58000 rien true []', 'la fiche sait quoi proposer');

-- ---------------------------------------------------------------------
-- Clore et rendre : un seul geste, le retour de la commande
-- ---------------------------------------------------------------------
select is(tests.clos('un', '{"mode": "especes", "montant_millimes": 50000}', 'Anse arrachée'), 'clos', '50 rendus en espèces');
select is(concat_ws(' ', tests.etat('un'), tests.rendu('un'), tests.stock()), 'resolue remboursement 50000 40', 'close, l''argent sorti du livré ; la pièce cassée ne revient pas au stock (50, moins 10 vendues)');
reset role;
select results_eq($$ select rt.quantite, rt.raison, rt.note, rt.remis_en_stock, r.mode, r.montant_millimes, rt.auteur_id = tests.id('confirm_a')
                       from public.commande_retours rt join public.commande_remboursements r on r.id = rt.remboursement_id where rt.commande_id = (select id from n where qui = 'un') $$,
  $$ values (1, 'defaut', 'SAV-un : Anse arrachée', false, 'especes', 50000::bigint, true) $$, 'le retour est sur la commande, avec la demande et sa note');
select results_eq($$ select e.cle = 'retour-' || r.id, e.remboursement_id = r.id, e.sav_id is null from public.skanfact_envois e, public.commande_remboursements r
                      where e.genre = 'retour' and e.commande_id = (select id from n where qui = 'un') and r.commande_id = e.commande_id $$, 'values (true, true, true)', 'SkanFact : un avoir, celui du retour, et un seul');
select tests.connecte('confirm_a');
select is((select concat_ws(' ', x ->> 'reste', x #>> '{faits,0,mode}', x #>> '{faits,0,montant_millimes}', x #>> '{faits,0,autres}', jsonb_array_length(x -> 'faits')) from tests.retour('un') x), '0 especes 50000 false 1', 'la fiche montre ce qui a été rendu');

-- Rouverte puis reclose : l'argent ne sort pas deux fois.
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-un', 'resolue', 'en_cours') $$, 'rouverte');
select is(tests.clos('un', '{"mode": "especes", "montant_millimes": 8000}'), 'rembourse : Cet article est déjà revenu en entier sur la commande T-un : choisissez « Déjà remboursé »', 'la pièce est déjà revenue : on ne la rembourse pas encore');
select is(tests.clos('un', null), 'clos', 'elle se reclôt sans rien rendre');
select is(concat_ws(' ', tests.rendu('un'), tests.avoirs('un')), '50000 1', 'toujours 50 rendus, un seul avoir');

-- ---------------------------------------------------------------------
-- Deux pièces sur trois ; la troisième reste
-- ---------------------------------------------------------------------
select is(tests.clos('trois', '{"mode": "virement", "montant_millimes": 100000, "remettre": true}'), 'clos', 'les deux pièces touchées, d''office');
select is(concat_ws(' ', tests.rendu('trois'), tests.stock(), tests.retour('trois') ->> 'reste'), '100000 42 1', '100 rendus, les deux au stock, il en reste une');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-trois', 'resolue', 'en_cours') $$, 'la demande rouverte');
select is(tests.clos('trois', '{"mode": "especes", "montant_millimes": 50000, "quantite": 2}'), 'quantite : « Cabas » : 1 pièce(s) au plus peu(ven)t encore revenir', 'pas plus que ce qui reste');
select is(tests.clos('trois', '{"mode": "deja"}'), 'clos', '« Déjà remboursé » : la commande le dit');
select is(tests.rendu('trois'), 100000::bigint, 'rien de plus n''est sorti');

-- ---------------------------------------------------------------------
-- Rendu d'abord sur la commande, puis la demande close : avant, deux avoirs partaient
-- ---------------------------------------------------------------------
select tests.rend_sur_commande('avant', 50000, 'especes');
select is(tests.clos('avant', null), 'clos', 'déjà rendu sur la commande : la demande se clôt');
select is(concat_ws(' ', tests.rendu('avant'), tests.avoirs('avant')), '50000 1', '50 rendus une fois, un avoir chez SkanFact');

-- ---------------------------------------------------------------------
-- Un avoir : son code se lit sur la fiche ; à échéance : déduit, jamais rendu en espèces
-- ---------------------------------------------------------------------
select is(tests.clos('avoir', '{"mode": "avoir", "montant_millimes": 50000}'), 'clos', 'un avoir de 50');
select ok((select x #>> '{faits,0,avoir,code}' like 'AVOIR-%' and x #>> '{faits,0,avoir,solde_millimes}' = '50000' from tests.retour('avoir') x), 'la fiche donne son code et son solde');
select is((select concat_ws(' ', x #>> '{rendre,du_millimes}', x #>> '{rendre,recu_millimes}') from tests.retour('echeance') x), '58000 0', 'réglée plus tard : il doit encore 58');
select is(tests.clos('echeance', '{"mode": "especes", "montant_millimes": 50000}'), 'clos', 'rien reçu, rien à rendre : la base déduit tout');
select is(tests.retour('echeance') #> '{faits,0,mode}', '"deduit"'::jsonb, 'et le dit');
select is(tests.retour('echeance') #>> '{rendre,du_millimes}', '8000', 'il ne doit plus que la livraison');
-- 30 réglés sur 58 : 28 déduits, 22 rendus. SkanFact : un avoir de 50, dont 22 seulement sortent.
select is(tests.clos('moitie', '{"mode": "deduit", "montant_millimes": 50000}'), 'montant : C''est plus qu''il ne doit encore sur cette commande : 28,000 TND. Dites comment vous lui rendez le reste, 22,000 TND', 'plus que sa dette : dire comment rendre le reste');
select is(tests.clos('moitie', '{"mode": "avoir", "montant_millimes": 50000}'), 'clos', '28 déduits, 22 en avoir');
select is((select concat_ws(' ', f ->> 'mode', f ->> 'montant_millimes', f ->> 'deduit_millimes', f #>> '{avoir,solde_millimes}') from (select tests.retour('moitie') #> '{faits,0}' as f) x), 'avoir 50000 28000 22000', 'la fiche le dit, son code vaut 22');
reset role;
-- (vendue à échéance, elle a déjà sa facture : une seule)
update public.skanfact_envois set etat = 'annule' where cle = 'facture' and commande_id = (select id from n where qui = 'moitie');
select tests.service();
select is((select (e #> '{retour_client}') - 'lignes' - 'taux' from jsonb_array_elements(public.skanfact_file(tests.id('A'), 'T-moitie') -> 'envois') e where e ->> 'genre' = 'retour'),
  '{"montant": 50000, "mode": "avoir", "argent": 22000}'::jsonb, 'SkanFact : 50 repris, 22 rendus');
reset role;
select tests.connecte('confirm_a');

-- Une autre issue ne rend rien, même avec un montant laissé dans le formulaire.
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-note', 'en_cours', 'resolue', 'reparation', null, '{"mode": "especes", "montant_millimes": 50000}') $$, 'réparée');
select is(concat_ws(' ', tests.etat('note'), tests.rendu('note')), 'resolue reparation 0', 'rien n''est rendu');

-- ---------------------------------------------------------------------
-- Un avoir mis en file par un SAV d'avant : il couvre son article, pas la suite
-- ---------------------------------------------------------------------
reset role;
select private.skanfact_mettre(tests.id('A'), x.id, 'retour', 'sav-SAV-ancien', d.id, 'Article remboursé au service après-vente') from n x join public.sav_demandes d on d.commande_id = x.id where x.qui = 'ancien';
select tests.connecte('proprio_a');
select tests.rend_sur_commande('ancien', 50000, 'especes');
select is(tests.avoirs('ancien'), 1, 'son article noté ensuite sur la commande : pas de second avoir');
reset role;
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, quantite, prix_unitaire_millimes, total_ligne_millimes)
select tests.nouvel_id('autre'), tests.id('A'), id, tests.id('cabas'), 'Cabas bis', 1, 5000, 5000 from n where qui = 'ancien';
select tests.connecte('proprio_a');
select public.gestion_retour_client(tests.id('A'), tests.n('ancien'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('autre'), 'quantite', 1)), 'avis', null, 5000, 'especes');
select is(tests.avoirs('ancien'), 2, 'un autre article de la même commande : le sien part');

-- ---------------------------------------------------------------------
-- Les droits ne changent pas
-- ---------------------------------------------------------------------
reset role; select tests.connecte('lecture_a');
select throws_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-note', 'resolue', 'en_cours') $$, '42501', null, 'la lecture seule n''agit pas');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-note', 'resolue', 'en_cours') $$, '42501', null, 'ni une autre boutique');
select throws_ok($$ select private.sav_deja_rendu(tests.id('A'), gen_random_uuid()) $$, '42501', null, 'les aides internes sont fermées');

select * from finish();
rollback;
