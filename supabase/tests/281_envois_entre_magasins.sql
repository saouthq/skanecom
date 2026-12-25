-- =====================================================================
-- 281 · Envoyer à l'autre magasin (…_envois_entre_magasins) : à envoyer, en
--       route, reçu ; « Prête » attend les pièces ; aucune pièce créée ni perdue
-- =====================================================================
begin;
\ir outils.psql

select plan(85);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.commande_de(p_numero text) returns public.commandes language sql volatile security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
-- LE COMPTE DES PIÈCES, comme on les compterait en faisant le tour : ce qui est sur l'étagère de chaque lieu (à vendre et
-- promis), ce qui roule, ce qui est chez les clients. Leur somme ne change jamais.
create function tests.compte(p_article text) returns text language sql volatile security definer set search_path = '' as $$
  with l as (select x.id, x.nom, x.position, x.created_at,
                    coalesce((select s.quantite from public.stock_lieux s where s.lieu_id = x.id and s.variante_id = tests.id(p_article)), 0) as a_vendre,
                    coalesce((select r.reserve from private.stock_reserve_lieux(tests.id('A')) r where r.lieu_id = x.id and r.variante_id = tests.id(p_article)), 0) as promis
               from public.lieux_stock x where x.boutique_id = tests.id('A')),
       r as (select coalesce(sum(e.quantite), 0)::int as n from public.commande_envois e join public.commandes c on c.id = e.commande_id
              where e.variante_id = tests.id(p_article) and e.recu_le is null and c.statut in ('a_arbitrer', 'recue', 'confirmee')),
       d as (select coalesce(sum(q.quantite), 0)::int as n from public.commandes c cross join lateral private.prises_de_commande(c.boutique_id, c.id) q
              where c.boutique_id = tests.id('A') and q.variante_id = tests.id(p_article) and c.statut in ('expediee', 'livree', 'refusee'))
  select string_agg(l.nom || ' ' || l.a_vendre || '+' || l.promis, ', ' order by l.position, l.created_at) || ', route ' || (select n from r) || ', dehors ' || (select n from d)
         || ' = ' || (sum(l.a_vendre + l.promis) + (select n from r) + (select n from d)) from l $$;
create function tests.somme() returns boolean language sql volatile security definer set search_path = '' as $$
  select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.boutique_id = tests.id('A') $$;
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
-- Une commande saisie, confirmée, à retirer à Gabès ou à livrer ; ses articles : {"gants": 2}.
create function tests.commande(p_qui text, p_mode text, p_articles jsonb, p_magasin text default 'Gabès') returns void language plpgsql volatile as $$
declare v_lignes jsonb; v_total bigint;
begin
  select jsonb_agg(jsonb_build_object('variante_id', tests.id(a.key), 'quantite', a.value::int)), sum(a.value::int * 10000) into v_lignes, v_total from jsonb_each_text(p_articles) a;
  insert into n select p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-281-' || rpad(p_qui, 12, '0'), 'telephone', '{"nom": "Walid Hamdi", "telephone": "20123456"}', v_lignes,
    case when p_mode = 'retrait' then jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu(p_magasin))
         else jsonb_build_object('mode', 'domicile', 'ligne1', '12 rue de la Paix', 'ville', 'Gabès', 'gouvernorat', 'gabes') end,
    '{}', true, null, v_total + case when p_mode = 'retrait' then 0 else 6000 end) ->> 'numero';
end $$;
create function tests.a_envoyer(p_lieu text default null) returns text language sql volatile as $$
  select string_agg((t #>> '{de,nom}') || '→' || (t #>> '{vers,nom}') || ' ' || (t ->> 'pieces'), ' | ') from jsonb_array_elements(public.gestion_envois(tests.id('A'), tests.lieu(p_lieu)) -> 'a_envoyer') t $$;
create function tests.en_route() returns text language sql volatile as $$
  select string_agg((t #>> '{de,nom}') || '→' || (t #>> '{vers,nom}') || ' ' || (t ->> 'pieces'), ' | ') from jsonb_array_elements(public.gestion_envois(tests.id('A')) -> 'en_route') t $$;
create function tests.envoi(p_qui text) returns uuid[] language sql volatile security definer set search_path = '' as $$
  select array_agg(e.id) from public.commande_envois e join public.commandes c on c.id = e.commande_id where c.boutique_id = tests.id('A') and c.numero = tests.n(p_qui) $$;
create function tests.pieces(p_qui text, variadic p_articles text[]) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('numero', tests.n(p_qui), 'variante_id', tests.id(a))) from unnest(p_articles) a $$;
select tests.cree_utilisateur('tarek'), tests.cree_utilisateur('bilel'), tests.cree_utilisateur('compta_a');

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('gants'), tests.id('A'), tests.id('produit_a'), 'GANTS', '{"couleur": "Gants"}', 10000, 20),
  (tests.nouvel_id('vis'), tests.id('A'), tests.id('produit_a'), 'VIS', '{"couleur": "Vis"}', 10000, 30);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Un seul stock : rien ne change
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_envois(tests.id('A')) ->> 'actif', 'false', 'un seul stock : pas d''envois');
select is(public.gestion_envois_etat(tests.id('A')), null, 'ni de compte');
select tests.commande('seul', 'domicile', '{"gants": 1}');
select is(public.gestion_commande(tests.id('A'), tests.n('seul')) -> 'attend', 'null'::jsonb, 'la commande n''attend rien');
select lives_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('seul'), 'confirmee') $$, 'elle part comme avant');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') -> 'a_retirer', 'null'::jsonb, 'la liste de préparation est celle d''avant');
reset role;

-- ---------------------------------------------------------------------
-- Sfax (tout le stock) et Gabès (dix vis, pas de gants)
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('vis'), tests.lieu('Sfax'), tests.lieu('Gabès'), 10);
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": 4, "delai_transfert_heures": 48}');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Sfax'), true, '{"adresse": "Route de Tunis", "ville": "Sfax", "delai_heures": 4, "delai_transfert_heures": 48}');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Gabès'), '{gabes}');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur', tests.lieu('Gabès')::text);
select public.gestion_ajouter_membre(tests.id('A'), tests.id('bilel'), 'preparateur', tests.lieu('Sfax')::text);
select public.gestion_ajouter_membre(tests.id('A'), tests.id('compta_a'), 'comptable');
reset role;
-- (une pièce partie avant les lieux : elle est dehors, sans lieu)
select is(tests.compte('gants') || ' / ' || tests.compte('vis'), 'Sfax 19+0, Gabès 0+0, route 0, dehors 0 = 19 / Sfax 20+0, Gabès 10+0, route 0, dehors 0 = 30', 'au départ : 19 gants et 30 vis');

-- KHE-00006 de Mourad : deux gants à retirer à Gabès, qui n'en a pas.
select tests.connecte('proprio_a');
select tests.commande('retrait', 'retrait', '{"gants": 2, "vis": 1}');
reset role;
select is(tests.compte('gants'), 'Sfax 17+2, Gabès 0+0, route 0, dehors 0 = 19', 'les gants sont promis, sur l''étagère de Sfax');
select tests.connecte('bilel');
select is(tests.a_envoyer(), 'Sfax→Gabès 2', 'Bilel, à Sfax, les a dans sa liste « À envoyer à Gabès »');
select is(public.gestion_envois(tests.id('A')) #>> '{a_envoyer,0,ici}', 'true', 'c''est à lui de les envoyer');
select is(public.gestion_envois(tests.id('A')) #> '{a_envoyer,0,lignes,0,visible}', 'false', 'la commande, elle, est celle de Gabès : il n''ouvre pas sa fiche');
select is(public.gestion_envois_etat(tests.id('A')), '{"a_envoyer": 2, "vers": ["Gabès"], "a_recevoir": 0, "attendues": 0}', 'son compte du jour');
select is((public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{a_envoyer,0,nom}') || ' ' || (public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{a_envoyer,0,quantite}'), 'Valise cabine 2', 'et sa liste de préparation les compte');
select throws_like(format($$ select public.gestion_transferer_stock(%L, %L, %L, %L, 18) $$, tests.id('A'), tests.id('gants'), tests.lieu('Sfax'), tests.lieu('Gabès')), '%n''a que 17 pièces à vendre%2 y sont promises%Entre magasins%', 'le transfert dit où partent les pièces promises');
select tests.connecte('tarek');
select is(public.gestion_envois_etat(tests.id('A')), '{"a_envoyer": 0, "vers": null, "a_recevoir": 0, "attendues": 2}', 'Tarek, à Gabès, les attend');
select is(public.gestion_commande(tests.id('A'), tests.n('retrait')) #>> '{attend,0,lieu}', 'Sfax', 'sa commande dit ce qu''elle attend, et d''où');
select is(jsonb_array_length(public.gestion_commande(tests.id('A'), tests.n('retrait')) -> 'attend'), 1, 'les vis, à Gabès, sont prêtes');
select is(public.gestion_liste_commandes(tests.id('A'), 'a_preparer') #>> '{commandes,0,attend}', '2 pièces à « Sfax »', 'la liste des commandes aussi');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{a_retirer,0,numero}', tests.n('retrait'), 'les retraits à préparer sont dans sa liste');

-- « Prête » : pas sans les gants.
select throws_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('retrait'), 'confirmee') $$, '23514', 'Elle n''est pas prête : il manque 2 pièces à « Sfax »', '« Prête au retrait » attend les pièces, et dit lesquelles');
select throws_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('retrait'), 'confirmee', null, null, true) $$, '23514', null, 'même en insistant : le client viendrait pour rien');
select throws_ok(format($$ select public.gestion_envoyer_pieces(%L, %L, %L) $$, tests.id('A'), tests.lieu('Sfax'), tests.pieces('retrait', 'gants')), '42501', null, 'Tarek n''envoie pas les pièces de Sfax');
select tests.connecte('lecture_a');
select throws_ok(format($$ select public.gestion_envoyer_pieces(%L, %L, %L) $$, tests.id('A'), tests.lieu('Sfax'), tests.pieces('retrait', 'gants')), '42501', null, 'la lecture seule non plus');
select tests.connecte('compta_a');
select throws_ok(format($$ select public.gestion_envois(%L) $$, tests.id('A')), '42501', null, 'la comptabilité n''ouvre pas cet écran');

-- L'envoi, deux clics.
select tests.connecte('bilel');
select is(public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('retrait', 'gants')) - 'de', '{"pieces": 2, "commandes": 1, "deja": 0, "vers": ["Gabès"]}', 'Bilel envoie les deux gants');
select is((public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('retrait', 'gants')) ->> 'pieces')::int, 0, 'deux clics : la seconde fois ne trouve plus rien à envoyer');
select is(tests.a_envoyer(), null, 'sa liste est vide');
select is(tests.en_route(), 'Sfax→Gabès 2', 'les gants sont en route');
reset role;
select is(tests.compte('gants'), 'Sfax 17+0, Gabès 0+0, route 2, dehors 0 = 19', 'sur aucune étagère : l''inventaire de Sfax ne les attend plus, celui de Gabès pas encore');
select is(tests.stock(tests.id('gants')), 17, 'le stock en ligne n''a pas bougé');
select is((select count(*)::int from public.stock_mouvements m where m.variante_id = tests.id('gants') and m.motif::text = 'transfert'), 0, 'ni le journal du stock : la pièce avait déjà quitté la vente');
select tests.connecte('tarek');
select throws_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('retrait'), 'confirmee') $$, '23514', 'Elle n''est pas prête : il manque 2 pièces en route depuis « Sfax »', 'en route : toujours pas prête');
select matches((select h ->> 'commentaire' from jsonb_array_elements(public.gestion_commande(tests.id('A'), tests.n('retrait')) -> 'historique') h where h ->> 'commentaire' like 'Envoyé%'), 'Envoyé : Sfax → Gabès, 2 × Valise cabine · Gants', 'l''historique de la commande le dit');
select tests.connecte('bilel');
select throws_ok(format($$ select public.gestion_recevoir_pieces(%L, %L) $$, tests.id('A'), tests.envoi('retrait')), '42501', null, 'Bilel, à Sfax, ne reçoit pas pour Gabès');

-- La réception, deux clics.
select tests.connecte('tarek');
select is(public.gestion_recevoir_pieces(tests.id('A'), tests.envoi('retrait')), jsonb_build_object('pieces', 2, 'vers', '["Gabès"]'::jsonb, 'completes', jsonb_build_array(tests.n('retrait'))), 'Tarek reçoit : la commande est complète, on la lui nomme');
select is((public.gestion_recevoir_pieces(tests.id('A'), tests.envoi('retrait')) ->> 'pieces')::int, 0, 'deux clics : rien de plus');
reset role;
select is(tests.compte('gants'), 'Sfax 17+0, Gabès 0+2, route 0, dehors 0 = 19', 'les deux gants sont sur l''étagère de Gabès, promis');
select tests.connecte('proprio_a');
select is((public.gestion_stock_tableau(tests.id('A'), tests.lieu('Gabès')) #>> '{chiffres,reserve}')::int, (public.gestion_etat_stock(tests.id('A'), null, null, 'tout', 200, 0, tests.lieu('Gabès')) ->> 'reserve')::int,
  'un article que Gabès n''a jamais tenu : ses pièces promises se comptent en haut comme dans la liste (alpha, Mourad N060)');
select tests.connecte('tarek');
select is(public.gestion_commande(tests.id('A'), tests.n('retrait')) -> 'attend', 'null'::jsonb, 'elle n''attend plus rien');
select is(public.gestion_commande(tests.id('A'), tests.n('retrait')) #>> '{lignes,0,prises,0,lieu}', 'Gabès', 'tout se prend à Gabès');
select is((public.gestion_commande(tests.id('A'), tests.n('retrait')) #>> '{retrait,delai_heures}')::int, 48, 'le client garde le délai qu''on lui a dit');

-- Coché par erreur : un pas en arrière, puis de nouveau reçu.
select is(public.gestion_defaire_envoi(tests.id('A'), (tests.envoi('retrait'))[1]) ->> 'recue', 'true', 'la réception se défait');
select is(tests.en_route(), 'Sfax→Gabès 2', 'les gants sont de nouveau en route');
select throws_ok(format($$ select public.gestion_defaire_envoi(%L, %L) $$, tests.id('A'), (tests.envoi('retrait'))[1]), '42501', null, 'défaire l''envoi revient à Sfax');
select tests.connecte('bilel');
select public.gestion_defaire_envoi(tests.id('A'), (tests.envoi('retrait'))[1]);
reset role;
select is(tests.compte('gants'), 'Sfax 17+2, Gabès 0+0, route 0, dehors 0 = 19', 'envoi défait : les gants sont à Sfax, promis');
select tests.connecte('tarek');
select is((public.gestion_pieces_arrivees(tests.id('A'), tests.n('retrait')) ->> 'pieces')::int, 2, '« Tout est arrivé » : reçus, même si Sfax n''a rien noté');
select is((public.gestion_pieces_arrivees(tests.id('A'), tests.n('retrait')) ->> 'pieces')::int, 0, 'deux clics : rien de plus');
select lives_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('retrait'), 'confirmee') $$, 'maintenant, elle est prête');
reset role;
select is(tests.compte('gants'), 'Sfax 17+0, Gabès 0+0, route 0, dehors 2 = 19', 'mise de côté pour le client');

-- Jamais retirée : les pièces rentrent à Gabès, où elles sont.
select tests.connecte('tarek');
select public.gestion_refuser(tests.id('A'), tests.n('retrait'), 'expediee', 'injoignable');
reset role;
select is(tests.compte('gants') || ' / ' || tests.compte('vis'), 'Sfax 17+0, Gabès 2+0, route 0, dehors 0 = 19 / Sfax 20+0, Gabès 10+0, route 0, dehors 0 = 30', 'non retirée : les gants restent à Gabès, à vendre, pas « à Sfax » d''où ils viennent');
select ok(tests.somme(), 'la somme des lieux est le stock en ligne');
select tests.connecte('tarek');
select public.gestion_defaire_geste(tests.id('A'), tests.n('retrait'), 'refusee');
select public.gestion_livrer(tests.id('A'), tests.n('retrait'), 'expediee');
reset role;
select is(tests.compte('gants'), 'Sfax 17+0, Gabès 0+0, route 0, dehors 2 = 19', 'refus défait, puis retirée : les gants de Gabès ressortent');
-- Le client rapporte une pièce à Gabès.
select tests.connecte('tarek');
select public.gestion_retour_client(tests.id('A'), tests.n('retrait'),
  (select jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l join public.commandes c on c.id = l.commande_id where c.numero = tests.n('retrait') and l.sku = 'GANTS'),
  'taille', null, 0, 'aucun');
reset role;
select is(tests.compte('gants'), 'Sfax 17+0, Gabès 1+0, route 0, dehors 1 = 19', 'le gant rapporté rentre à Gabès');

-- ---------------------------------------------------------------------
-- Annulée en route : la pièce est comptée là où elle arrive
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.commande('annulee', 'retrait', '{"gants": 4}');
reset role;
select is(tests.compte('gants'), 'Sfax 14+3, Gabès 0+1, route 0, dehors 1 = 19', 'quatre gants : celui de Gabès d''abord, trois de Sfax');
select tests.connecte('bilel');
select public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('annulee', 'gants'));
select tests.connecte('proprio_a');
select public.gestion_annuler(tests.id('A'), tests.n('annulee'), 'confirmee', 'Le client a changé d''avis');
reset role;
select is(tests.compte('gants'), 'Sfax 14+0, Gabès 4+0, route 0, dehors 1 = 19', 'annulée pendant le trajet : les trois sont comptés à Gabès, où ils arrivent');
select ok(tests.somme(), 'la somme tient');
select tests.connecte('tarek');
select is(public.gestion_envois(tests.id('A')) #> '{en_route,0,lignes,0,en_rayon}', 'true', 'à l''arrivée, l''écran dit de les ranger en rayon');
select throws_ok(format($$ select public.gestion_defaire_envoi(%L, %L) $$, tests.id('A'), (tests.envoi('annulee'))[1]), '42501', null, 'Tarek ne défait pas l''envoi de Sfax');
select tests.connecte('bilel');
select throws_ok(format($$ select public.gestion_defaire_envoi(%L, %L) $$, tests.id('A'), (tests.envoi('annulee'))[1]), '23514', null, 'et Sfax ne le défait plus : la pièce est comptée à Gabès');
select tests.connecte('tarek');
select public.gestion_recevoir_pieces(tests.id('A'), tests.envoi('annulee'));
reset role;
select is(tests.compte('gants'), 'Sfax 14+0, Gabès 4+0, route 0, dehors 1 = 19', 'reçues : rien de compté deux fois');
select ok(tests.somme(), 'la somme tient toujours');

-- ---------------------------------------------------------------------
-- Corrigée en route : trois pièces, puis une
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.commande('corrigee', 'retrait', '{"gants": 7}');
select public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('corrigee', 'gants'));
reset role;
select is(tests.compte('gants'), 'Sfax 11+0, Gabès 0+4, route 3, dehors 1 = 19', 'sept gants : quatre à Gabès, trois en route');
select tests.connecte('proprio_a');
select is(public.gestion_modifier_commande(tests.id('A'), tests.n('corrigee'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gants'), 'quantite', 1)), false, 10000) ->> 'enregistree', 'true', 'il n''en veut plus qu''un');
select public.gestion_recevoir_pieces(tests.id('A'), tests.envoi('corrigee'));
reset role;
select is(tests.compte('gants'), 'Sfax 11+0, Gabès 6+1, route 0, dehors 1 = 19', 'reçues : une promise, six à vendre à Gabès');
select ok(tests.somme(), 'la somme tient');
select is((select count(*)::int from tests.commande_de(tests.n('corrigee')) c cross join lateral private.pieces_attendues(c)), 0, 'elle n''attend plus rien');

-- ---------------------------------------------------------------------
-- Une livraison en deux colis ; un lot
-- ---------------------------------------------------------------------
-- KHE-00008 : des vis, une partie à Gabès, le reste à Sfax.
select tests.connecte('proprio_a');
select tests.commande('colis', 'domicile', '{"vis": 13}');
-- (Sfax a les treize : elle partirait de là, …_lieu_qui_a_tout. L'équipe la veut à Gabès.)
select public.gestion_changer_lieu_commande(tests.id('A'), tests.n('colis'), tests.lieu('Gabès'));
select tests.commande('complet', 'domicile', '{"gants": 1}');
reset role;
select is(tests.compte('vis'), 'Sfax 16+4, Gabès 0+9, route 0, dehors 1 = 30', 'neuf vis à Gabès, quatre à prendre à Sfax');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('colis'), 'confirmee') $$, '23514', 'Le colis n''est pas complet : il manque 4 pièces à « Sfax »', 'un colis incomplet ne part pas tout seul');
select is(public.gestion_expedier_lot(tests.id('A'), array[tests.n('colis'), tests.n('complet')], 'Aramex'), jsonb_build_object('faites', jsonb_build_array(tests.n('complet')), 'ignorees', '[]'::jsonb, 'attendent', jsonb_build_array(tests.n('colis'))), 'un lot : elle reste, et elle est nommée');
select is((select c.statut::text from tests.commande_de(tests.n('colis')) c), 'confirmee', 'elle est toujours à préparer');
select lives_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('colis'), 'confirmee', 'Aramex', null, true) $$, 'deux colis, un de chaque magasin : on peut le demander');
select is(tests.a_envoyer(), null, 'partie : plus rien à envoyer pour elle');
reset role;
select is(tests.compte('vis'), 'Sfax 16+0, Gabès 0+0, route 0, dehors 14 = 30', 'treize vis de plus dehors');
select tests.connecte('proprio_a');
select public.gestion_refuser(tests.id('A'), tests.n('colis'), 'expediee', 'client');
reset role;
select is(tests.compte('vis'), 'Sfax 20+0, Gabès 9+0, route 0, dehors 1 = 30', 'refusée : chaque colis rentre au magasin d''où il est parti');

-- ---------------------------------------------------------------------
-- La commande change de magasin
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.commande('change', 'retrait', '{"vis": 12}');
select public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('change', 'vis'));
reset role;
select is(tests.compte('vis'), 'Sfax 17+0, Gabès 0+9, route 3, dehors 1 = 30', 'trois vis en route vers Gabès');
select tests.connecte('proprio_a');
select public.gestion_changer_lieu_commande(tests.id('A'), tests.n('change'), tests.lieu('Sfax'), 'confirmee');
reset role;
select is(tests.compte('vis'), 'Sfax 8+9, Gabès 9+0, route 3, dehors 1 = 30', 'finalement à Sfax : neuf s''y prennent, celles de Gabès se revendent, trois roulent encore');
select tests.connecte('proprio_a');
select is(public.gestion_commande(tests.id('A'), tests.n('change')) #>> '{attend,0,quantite}', '3', 'elle attend les trois qui roulent');
select public.gestion_pieces_arrivees(tests.id('A'), tests.n('change'));
reset role;
select is(tests.compte('vis'), 'Sfax 8+12, Gabès 9+0, route 0, dehors 1 = 30', 'rentrées à Sfax : les douze y sont');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_expedier(tests.id('A'), tests.n('change'), 'confirmee') $$, 'et elle est prête');

-- L'inventaire de chaque lieu : on compte ce qui est sur l'étagère, rien ne s'invente.
select tests.commande('inventaire', 'retrait', '{"gants": 8}');
select public.gestion_envoyer_pieces(tests.id('A'), tests.lieu('Sfax'), tests.pieces('inventaire', 'gants'));
reset role;
select is(tests.compte('gants'), 'Sfax 8+0, Gabès 0+6, route 3, dehors 2 = 19', 'cinq à Gabès pour elle, un pour l''autre, trois en route');
select tests.connecte('proprio_a');
select is(public.gestion_inventaire_lieu(tests.id('A'), tests.lieu('Sfax'), jsonb_build_object(tests.id('gants'), 8)) ->> 'ecarts', '0', 'Sfax compte huit gants : juste');
select is(public.gestion_inventaire_lieu(tests.id('A'), tests.lieu('Gabès'), jsonb_build_object(tests.id('gants'), 6)) ->> 'ecarts', '0', 'Gabès en compte six : juste');
select throws_like(format($$ select public.gestion_retirer_lieu(%L, %L) $$, tests.id('A'), tests.lieu('Gabès')), '%', 'un lieu qui attend des pièces ne se retire pas');

-- Une autre boutique n'y touche pas.
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_envois(%L) $$, tests.id('A')), '42501', null, 'une autre boutique ne lit pas ces envois');
select is((select count(*)::int from public.commande_envois), 0, 'ni la table');
reset role;
select ok(tests.somme(), 'à la fin, la somme des lieux est le stock en ligne');

select * from finish();
rollback;
