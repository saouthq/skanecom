-- =====================================================================
-- 268 · Une personne, un lieu (…_lieu_dune_personne) : ses commandes, ses
--       mouvements de stock ; le stock des autres se lit sans se toucher.
-- =====================================================================
begin;
\ir outils.psql

select plan(75);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.dans(p_nom text) returns integer language sql volatile security definer set search_path = '' as $$
  select coalesce((select s.quantite from public.stock_lieux s where s.lieu_id = tests.lieu(p_nom) and s.variante_id = tests.id('rouge')), 0) $$;
create function tests.somme() returns boolean language sql volatile security definer set search_path = '' as $$
  select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.boutique_id = tests.id('A') $$;
create function tests.passe(p_cle text, p_gouv text, p_q integer) returns text language sql volatile as $$
  select public.passer_commande(tests.id('A'), 'cle-268-' || p_cle, jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', p_q)),
    '{"nom": "Walid Hamdi", "telephone": "20123456", "accepte_conditions": true}', jsonb_build_object('ligne1', '12 rue de la Paix', 'ville', 'Ville', 'gouvernorat', p_gouv), p_q * 150000 + 6000) ->> 'numero' $$;
select tests.cree_utilisateur('tarek'), tests.cree_utilisateur('compta_a');
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 20);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'),
  (tests.id('A'), 'livraison.mode_frais', '"fixe"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'sav') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Une boutique à un seul stock : le champ n'existe pour personne
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur');
select throws_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'vendeur', true, gen_random_uuid()::text) $$, 'P0002', null, 'un seul stock : pas de lieu à donner');
select is((select e ->> 'lieu_id' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('tarek')::text), null, 'la liste n''en montre pas');
select tests.connecte('tarek');
select is((select a.plusieurs_lieux::text || coalesce(a.lieu, '-') from public.mes_acces() a), 'false-', 'son écran non plus');

-- ---------------------------------------------------------------------
-- Trois lieux ; Tarek ne travaille qu'à Gabès, Bilel (préparation) qu'à Sfax
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 8);
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Sfax'), true, '{"adresse": "Route de Tunis", "ville": "Sfax", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Gabès'), '{gabes}');
reset role;
insert into n select 'sfax', tests.passe('sfax-00001', 'tunis', 2);
insert into n select 'gabes', tests.passe('gabes-0001', 'gabes', 3);
insert into n select 'gabes2', tests.passe('gabes-0002', 'gabes', 1);
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'vendeur', true, tests.lieu('Gabès')::text) $$, 'Tarek ne travaille qu''à Gabès');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('prepa_a'), 'preparateur', true, tests.lieu('Sfax')::text) $$, 'Bilel, qu''à Sfax');
select throws_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'vendeur', true, 'n''importe quoi') $$, 'P0002', null, 'un lieu inconnu est refusé');
select is((select e ->> 'lieu_id' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('tarek')::text), tests.lieu('Gabès')::text, 'l''écran Équipe le dit');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'vendeur', true) $$, 'un geste qui ne parle pas du lieu');
select is((select e ->> 'lieu_id' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('tarek')::text), tests.lieu('Gabès')::text, 'n''y touche pas');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('compta_a'), 'comptable', tests.lieu('Gabès')::text);
select is((select e ->> 'lieu_id' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('compta_a')::text), null, 'la comptabilité suit toute la boutique : pas de lieu');
reset role;
select is((select count(*) from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'equipe.modifier' and j.apres ->> 'lieu' = 'Gabès'), 1::bigint, 'le journal garde le lieu donné, une fois');

-- Ses commandes, et elles seules.
select tests.connecte('tarek');
select is((select a.lieu from public.mes_acces() a), 'Gabès', 'son écran sait où il travaille');
select is((select string_agg(c ->> 'numero', ',' order by c ->> 'numero') from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'toutes') -> 'commandes') c),
  (select string_agg(numero, ',' order by numero) from n where qui like 'gabes%'), 'sa liste : les commandes de Gabès');
select is(public.gestion_liste_commandes(tests.id('A'), 'toutes', null, 50, 0, false, tests.lieu('Sfax')) -> 'total', '2'::jsonb, 'même en demandant Sfax');
select is(public.gestion_liste_commandes(tests.id('A'), 'toutes') #> '{compteurs,a_confirmer}', '2'::jsonb, 'les compteurs aussi');
select is(public.gestion_liste_commandes(tests.id('A'), 'toutes') -> 'lieux', 'null'::jsonb, 'sans choix d''un autre lieu');
select is(public.gestion_commande(tests.id('A'), tests.n('sfax')), null, 'la fiche d''une commande de Sfax ne s''ouvre pas');
select is(public.gestion_commande(tests.id('A'), tests.n('gabes')) ->> 'numero', tests.n('gabes'), 'celle de Gabès, oui');
select is(jsonb_array_length(public.gestion_commande(tests.id('A'), tests.n('gabes')) -> 'autres'), 1, 'les autres commandes du client : à Gabès seulement');
select is(public.gestion_commande(tests.id('A'), tests.n('gabes')) -> 'lieux', 'null'::jsonb, 'il ne l''envoie pas ailleurs');
select throws_ok(format($$ select public.gestion_changer_lieu_commande(%L, %L, %L) $$, tests.id('A'), tests.n('gabes'), tests.lieu('Sfax')), '42501', null, 'et la base le lui refuse');
select throws_like(format($$ select public.gestion_note(%L, %L, 'Essai') $$, tests.id('A'), tests.n('sfax')), '%part d''un autre lieu : vous travaillez à « Gabès »%', 'un geste sur celle de Sfax : refusé, en disant pourquoi');
select lives_ok(format($$ select public.gestion_note(%L, %L, 'Rappeler') $$, tests.id('A'), tests.n('gabes')), 'sur la sienne : fait');
select throws_ok(format($$ select public.gestion_prendre_commande(%L, %L, %L) $$, tests.id('A'), tests.n('sfax'), tests.id('tarek')), 'P0002', null, 'il ne la prend pas en charge');
select throws_ok(format($$ select public.gestion_facturation(%L, %L) $$, tests.id('A'), tests.n('sfax')), 'P0002', null, 'ni ne lit sa facture');
select throws_ok(format($$ select public.gestion_retours_commande(%L, %L) $$, tests.id('A'), tests.n('sfax')), 'P0002', null, 'ni ses retours');
select is(public.gestion_messages_commande(tests.id('A'), tests.n('sfax')), '[]'::jsonb, 'ni ses messages');
select is(public.gestion_aujourdhui(tests.id('A')) #> '{commandes,a_confirmer}', '2'::jsonb, 'Aujourd''hui compte les siennes');
select is(public.gestion_aujourdhui(tests.id('A')) #> '{journee,recues}', '2'::jsonb, 'la journée aussi');
select is(public.gestion_veille(tests.id('A')) -> 'a_confirmer', '2'::jsonb, 'et la pastille du menu');
select is((select count(*) from public.commandes), 2::bigint, 'lecture directe : ses commandes');
select is((select count(*) from public.commande_lignes l where l.boutique_id = tests.id('A') and l.sku = 'VAL-55-ROUGE'), 2::bigint, 'et leurs lignes');
select is((select count(*) from public.commande_evenements e where e.boutique_id = tests.id('A') and e.commande_id not in (select id from public.commandes)), 0::bigint, 'pas l''historique des autres');

reset role;
-- Toutes les fonctions qui reçoivent le numéro d'une commande, présentes et à venir : pour celle de Sfax,
-- elles refusent, ou répondent comme pour un numéro qui n'existe pas.
create function tests.bavardes(p_numero text) returns text language plpgsql as $$
declare
  f record; v_n text; v_r text; v_reponses text[]; v_liste text[] := '{}';
begin
  for f in
    select p.proname, format('select (%I.%I(%s))::text', n.nspname, p.proname, (
             select string_agg(case when p.proargnames[x.n] = 'p_numero' then '%1$L' when p.proargnames[x.n] = 'p_numeros' then 'array[%1$L]'
                                    else tests.valeur(p.proargnames[x.n], x.t) end, ', ' order by x.n)
               from unnest(p.proargtypes) with ordinality x(t, n))) as appel
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.proname like 'gestion\_%' and p.proargnames && '{p_numero,p_numeros}'
       and has_function_privilege('authenticated', p.oid, 'execute')
  loop
    v_reponses := '{}';
    foreach v_n in array array[p_numero, 'MAY-0000-00000'] loop
      v_r := null;
      begin
        execute format(f.appel, v_n) into v_r;
        raise exception 'rendu' using errcode = 'ZZ999';
      exception when sqlstate 'ZZ999' then null; when others then v_r := 'refus';
      end;
      v_reponses := v_reponses || replace(coalesce(v_r, 'rien'), v_n, 'N');
    end loop;
    if v_reponses[1] <> v_reponses[2] then v_liste := v_liste || (f.proname || ' : ' || left(v_reponses[1], 80)); end if;
  end loop;
  return (select string_agg(x, ' | ' order by x) from unnest(v_liste) x);
end;
$$;
grant execute on function tests.bavardes(text) to authenticated;
create temp table dites (qui text, liste text);
grant all on dites to authenticated;
select tests.connecte('tarek');
insert into dites select 'tarek', tests.bavardes(tests.n('sfax'));
insert into dites select 'chez lui', tests.bavardes(tests.n('gabes'));
select tests.connecte('proprio_a');
select public.gestion_modifier_membre(tests.id('A'), tests.id('confirm_a'), 'confirmateur', true, tests.lieu('Gabès')::text);
select tests.connecte('confirm_a');
insert into dites select 'rim', tests.bavardes(tests.n('sfax'));
select is((select liste from dites where qui = 'tarek'), null, 'magasin : aucune fonction ne dit rien d''une commande d''ailleurs');
select ok((select liste from dites where qui = 'chez lui') like '%gestion_commande : %', '(pour une commande de Gabès, elles parlent bien)');
select is((select liste from dites where qui = 'rim'), null, 'confirmation : aucune non plus');

-- Préparer et remettre : les siennes ; en lot, celles d'ailleurs restent de côté.
reset role;
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero in (select numero from n);
select tests.connecte('tarek');
select is((select string_agg(c ->> 'numero', ',') from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), array[tests.n('sfax'), tests.n('gabes')]) -> 'commandes') c), tests.n('gabes'), 'ses bordereaux : ceux de Gabès');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') -> 'lieux', 'null'::jsonb, 'sans choix d''un autre lieu');
select is(public.gestion_expedier_lot(tests.id('A'), array[tests.n('sfax'), tests.n('gabes')], 'Aramex') -> 'ignorees', jsonb_build_array(tests.n('sfax')), 'un lot : celle de Sfax reste de côté');
select throws_ok(format($$ select public.gestion_expedier(%L, %L, 'confirmee') $$, tests.id('A'), tests.n('sfax')), '42501', null, 'à l''unité aussi');
select is(public.gestion_livrer_lot(tests.id('A'), array[tests.n('sfax'), tests.n('gabes')]) -> 'faites', jsonb_build_array(tests.n('gabes')), 'livrer : la sienne');

-- ---------------------------------------------------------------------
-- Le stock : tout se lit, le sien se change
-- ---------------------------------------------------------------------
select is(public.gestion_stock_lieux_produit(tests.id('A'), tests.id('produit_a')) #>> array[tests.id('rouge')::text, tests.lieu('Sfax')::text], '10', '« on l''a à Sfax » : il lit le stock de Sfax');
select is(jsonb_array_length(public.gestion_lieux(tests.id('A')) -> 'lieux'), 2, 'et les deux lieux');
select is(tests.dans('Gabès'), 4, '(quatre pièces à Gabès)');
select lives_ok($$ select public.gestion_mouvement_stock(tests.id('A'), tests.id('rouge'), 'casse', 1, 'Tombée') $$, 'une casse sans dire où');
select is(tests.dans('Gabès') || '/' || tests.dans('Sfax'), '3/10', 'sort de Gabès');
select lives_ok($$ select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 5))) $$, 'une réception');
select is(tests.dans('Gabès') || '/' || tests.dans('Sfax'), '8/10', 'arrive à Gabès, pas au lieu des arrivages');
select throws_like(format($$ select public.gestion_mouvement_stock_lieu(%L, %L, %L, 'casse', 1) $$, tests.id('A'), tests.id('rouge'), tests.lieu('Sfax')), '%Vous travaillez à « Gabès »%', 'sortir une pièce de Sfax : refusé');
select throws_ok(format($$ select public.gestion_reception_lieu(%L, %L, %L) $$, tests.id('A'), tests.lieu('Sfax'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 5))), '42501', null, 'y recevoir : refusé');
select throws_ok(format($$ select public.gestion_inventaire_lieu(%L, %L, %L) $$, tests.id('A'), tests.lieu('Sfax'), jsonb_build_object(tests.id('rouge'), 1)), '42501', null, 'y compter : refusé');
select throws_ok(format($$ select public.gestion_transferer_stock(%L, %L, %L, %L, 1) $$, tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès')), '42501', null, 'prendre des pièces à Sfax : refusé');
select lives_ok(format($$ select public.gestion_transferer_stock(%L, %L, %L, %L, 2) $$, tests.id('A'), tests.id('rouge'), tests.lieu('Gabès'), tests.lieu('Sfax')), 'en envoyer à Sfax : fait');
select throws_ok(format($$ select public.mouvement_stock(%L, %L, -1, 'casse') $$, tests.id('A'), tests.id('rouge')) || ' where set_config(''skanecom.lieu'', ' || quote_literal(tests.lieu('Sfax')) || ', true) is not null', '42501', null, 'la garde est au journal du stock : aucune fonction ne la contourne');
select set_config('skanecom.lieu', '', true);
-- (Gabès : 6 à vendre, dont une promise à la commande encore à préparer)
select is(public.gestion_inventaire(tests.id('A'), jsonb_build_object(tests.id('rouge'), 6)) ->> 'ecarts', '1', 'son inventaire compte son lieu');
select is(tests.dans('Gabès') || '/' || tests.dans('Sfax'), '5/12', 'cinq à vendre et une promise : Sfax n''a pas bougé');
select is((select (e ->> 'stock')::integer from jsonb_array_elements(public.gestion_inventaire_liste(tests.id('A'))) e where e ->> 'variante_id' = tests.id('rouge')::text), 5, 'et sa feuille de comptage est la sienne');
select ok(tests.somme(), 'la somme des lieux est toujours le stock');

-- ---------------------------------------------------------------------
-- Ses ventes partent de chez lui
-- ---------------------------------------------------------------------
select is(jsonb_array_length(public.gestion_saisie(tests.id('A')) -> 'lieux'), 1, 'au comptoir, un seul lieu : le sien');
select is(public.gestion_saisie(tests.id('A')) #>> '{magasins,0,nom}', 'Gabès', 'un seul magasin de retrait : le sien');
insert into n select 'comptoir', public.gestion_saisir_commande(tests.id('A'), 'cle-268-comptoir-001', 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), '{"mode": "comptoir"}', '{}', true, null, 150000) ->> 'numero';
select is(tests.dans('Gabès') || '/' || tests.dans('Sfax'), '4/12', 'vendue sans dire où : la pièce sort de Gabès');
select throws_ok($$ select public.gestion_saisir_commande(tests.id('A'), 'cle-268-comptoir-002', 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Sfax')), '{}', true, null, 150000) $$, '42501', null, 'vendue à Sfax : refusé');
insert into n select 'livrer', public.gestion_saisir_commande(tests.id('A'), 'cle-268-telephone-01', 'telephone', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), '{"mode": "domicile", "ligne1": "3 rue de Carthage", "ville": "La Marsa", "gouvernorat": "tunis"}', '{}', true, null, 156000) ->> 'numero';
select is(public.gestion_commande(tests.id('A'), tests.n('livrer')) #>> '{lieu,nom}', 'Gabès', 'à livrer à Tunis : elle part de Gabès, et il la voit');

-- ---------------------------------------------------------------------
-- Le SAV suit la commande ; la direction voit tout ; le lieu se retire
-- ---------------------------------------------------------------------
reset role;
insert into public.sav_demandes (boutique_id, commande_id, ligne_id, client_id, numero, rang, produit_nom, description)
select c.boutique_id, c.id, (select l.id from public.commande_lignes l where l.commande_id = c.id limit 1), c.client_id, 'SAV-268', 1, 'Valise', 'La roue est cassée'
  from public.commandes c where c.boutique_id = tests.id('A') and c.numero = tests.n('gabes');
select tests.connecte('prepa_a');
select is(public.gestion_sav_etat(tests.id('A')) ->> 'nouvelles', '0', 'Bilel, à Sfax, n''a pas le SAV de Gabès');
select is(public.gestion_sav(tests.id('A'), 'SAV-268'), null, 'ni sa fiche');
select is((select count(*) from public.sav_demandes), 0::bigint, 'ni en lecture directe');
select is((select string_agg(numero, ',') from public.commandes where numero in (select numero from n)), tests.n('sfax'), 'il a ses commandes de Sfax');
select tests.connecte('compta_a');
select ok((select count(*) from public.commandes where numero in (select numero from n)) = 5, 'la comptabilité a celles de tous les lieux');
select tests.connecte('proprio_a');
select is(jsonb_array_length(public.gestion_liste_commandes(tests.id('A'), 'toutes') -> 'lieux'), 2, 'le propriétaire garde le choix des lieux');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'vendeur', true, '') $$, 'Tarek travaille de nouveau partout');
select tests.connecte('tarek');
select ok((select count(*) from public.commandes where numero in (select numero from n)) = 5, 'il revoit toutes les commandes');
reset role;
update public.commandes set statut = 'annulee' where boutique_id = tests.id('A') and statut in ('recue', 'a_arbitrer', 'confirmee');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'preparateur', true, tests.lieu('Dépôt')::text);
select throws_like(format($$ select public.gestion_retirer_lieu(%L, %L) $$, tests.id('A'), tests.lieu('Dépôt')), 'tarek@tests.skanecom.local ne travaille qu''à ce lieu%', 'retirer le dépôt : la base dit qui y travaille');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('tarek'), 'admin', true) $$, 'devenu administrateur');
select is((select e ->> 'lieu_id' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('tarek')::text), null, 'il n''a plus de lieu');
select lives_ok(format($$ select public.gestion_retirer_lieu(%L, %L) $$, tests.id('A'), tests.lieu('Dépôt')), 'et le dépôt se retire');

select * from finish();
rollback;
