-- =====================================================================
-- 343 · L'argent rendu et l'étape d'une demande de SAV se disent au client,
--       avec un mot s'il le faut (alpha, clients N068d et N050 ;
--       …_rendu_et_sav_dits)
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

create temp table n (qui text primary key, numero text, id uuid, ligne uuid);
grant all on n to authenticated, anon, service_role;
create function tests.vendue(p_qui text, p_mode text default 'cod') returns void language plpgsql security definer as $$
declare v_id uuid := gen_random_uuid(); v_l uuid := gen_random_uuid();
begin
  insert into public.commandes (id, boutique_id, client_id, numero, contact_nom, contact_telephone, contact_email, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                                mode_paiement, sous_total_millimes, frais_livraison_millimes, total_millimes, statut)
  values (v_id, tests.id('A'), tests.id('fiche_client_a'), 'T-' || p_qui, 'Walid', '+21620000001', 'walid@exemple.tn', 'domicile', 'Rue de Rome', 'Tunis', 'tunis', p_mode::public.mode_paiement, 50000, 8000, 58000, 'recue');
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, quantite, prix_unitaire_millimes, total_ligne_millimes)
  values (v_l, tests.id('A'), v_id, tests.id('disjoncteur'), 'Disjoncteur 16 A', 2, 25000, 50000);
  update public.commandes set statut = 'livree', livree_at = now() - interval '5 days' where id = v_id;
  insert into n values (p_qui, 'T-' || p_qui, v_id, v_l);
  delete from public.courriels_commandes where commande_id = v_id;
end $$;
create function tests.rend(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), (select numero from n where qui = p_qui), (select jsonb_build_array(jsonb_build_object('ligne_id', ligne, 'quantite', 1, 'remettre', false)) from n where qui = p_qui), 'defaut', null, p_montant, p_mode) $$;
create function tests.lit(p_qui text, p_evenement text) returns jsonb language sql stable security definer as $$
  select e.detail from public.courriels_commandes e where e.commande_id = (select id from n where qui = p_qui) and e.evenement = p_evenement and e.etat = 'a_envoyer' $$;
create function tests.quels(p_qui text) returns text language sql stable security definer as $$
  select string_agg(e.evenement, ',' order by e.evenement) from public.courriels_commandes e where e.commande_id = (select id from n where qui = p_qui) and e.etat = 'a_envoyer' $$;
create function tests.parti(p_qui text) returns void language sql security definer as $$ delete from public.courriels_commandes where commande_id = (select id from n where qui = p_qui) $$;
create function tests.sav(p_qui text) returns text language sql security definer as $$
  insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id, produit_nom, description)
  select tests.id('A'), 500 + (select count(*) from public.sav_demandes), 'SAV-' || p_qui, tests.id('fiche_client_a'), x.id, x.ligne, 'Disjoncteur 16 A', 'Il saute dès qu''on le branche' from n x where x.qui = p_qui returning numero $$;
create function tests.regle(p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
grant execute on all functions in schema tests to anon, authenticated;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p343'), tests.id('A'), 'disjoncteur-343', 'Disjoncteur 16 A', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('disjoncteur'), tests.id('A'), tests.id('p343'), 'DISJ-343', '{}', 25000, 99);
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav') on conflict (boutique_id, module) do update set actif = true;
select tests.regle('true');
select tests.vendue('especes'), tests.vendue('virement'), tests.vendue('avoir'), tests.vendue('echeance', 'echeance'), tests.vendue('eteint'), tests.vendue('sav'), tests.vendue('savrendu'), tests.vendue('savavoir');

-- ---------------------------------------------------------------------
-- 1. L'argent rendu
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select tests.rend('especes', 15000, 'especes') $$, 'quinze dinars rendus en espèces');
select is(tests.lit('especes', 'rendu') #>> '{0,montant_millimes}', '15000', 'le client le reçoit le jour même : combien');
select is(tests.lit('especes', 'rendu') #>> '{0,mode}', 'especes', 'comment');
select isnt(tests.lit('especes', 'rendu') #>> '{0,le}', null, 'et quel jour');
select is(tests.quels('especes'), 'rendu', 'un seul e-mail');
select lives_ok($$ select public.gestion_annuler_retour(tests.id('A'), 'T-especes') $$, 'noté par erreur, le retour s''annule');
select is(tests.quels('especes'), null, 'l''e-mail pas encore parti s''en va avec lui');
select tests.rend('virement', 25000, 'virement');
select is(tests.lit('virement', 'rendu') #>> '{0,mode}', 'virement', 'par virement aussi');
select tests.rend('avoir', 25000, 'avoir');
select is(tests.quels('avoir'), 'avoir', 'un avoir garde le sien, avec son code');
-- Il devait encore 28 dinars : 10 sont déduits, 15 sortent… et seul ce qui sort est dit rendu.
reset role;
update public.commandes set regle_millimes = 48000 where id = (select id from n where qui = 'echeance');
select tests.connecte('proprio_a');
select tests.rend('echeance', 25000, 'especes');
select is((tests.lit('echeance', 'rendu') -> 0) - 'rendu' - 'le', '{"mode": "especes", "montant_millimes": 15000, "deduit_millimes": 10000}'::jsonb, 'réglée plus tard : ce qui est sorti, et ce qui est déduit de sa dette');
reset role;
select tests.regle('false');
select tests.connecte('proprio_a');
select tests.rend('eteint', 25000, 'especes');
select is(tests.quels('eteint'), null, 'e-mails au client éteints : rien ne part');
reset role;
select tests.regle('true');

-- ---------------------------------------------------------------------
-- 2. Une demande de SAV qui avance
-- ---------------------------------------------------------------------
select tests.sav('sav'), tests.sav('savrendu'), tests.sav('savavoir');
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'nouvelle', 'en_cours', null, '2 disjoncteurs neufs à Gabès', null, 'Deux disjoncteurs neufs vous attendent au magasin de Gabès.') $$, 'prise en charge, avec un mot');
select is(tests.lit('sav', 'sav') -> 0, '{"sav": "SAV-sav", "piece": "Disjoncteur 16 A", "statut": "en_cours", "avant": "nouvelle", "issue": null, "mot": "Deux disjoncteurs neufs vous attendent au magasin de Gabès."}'::jsonb, 'l''e-mail dit l''article, l''étape et le mot');
select ok(tests.lit('sav', 'sav')::text !~ '2 disjoncteurs neufs', 'jamais la note de l''équipe');
select tests.parti('sav');
reset role;
update public.sav_evenements set created_at = now() - interval '1 hour' where mot is not null;
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'en_cours', 'en_cours', null, 'Rappelé, il passe demain') $$, 'une note de l''équipe');
select is(tests.quels('sav'), null, 'ne prévient personne');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'en_cours', 'en_cours', null, null, null, 'Le magasin est fermé samedi.') $$, 'un mot seul, sans changer d''étape');
select is(tests.lit('sav', 'sav') #>> '{0,mot}', 'Le magasin est fermé samedi.', 'il part');
select tests.parti('sav');
select throws_like($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'en_cours', 'en_cours', null, '  ', null, ' ') $$, '%Écrivez la note%', 'ni note ni mot : rien à enregistrer');
select throws_like($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'en_cours', 'en_cours', null, null, null, repeat('x', 1001)) $$, '%Mot au client trop long%', 'mille signes au plus');
select is((select h ->> 'mot' from jsonb_array_elements(public.gestion_sav(tests.id('A'), 'SAV-sav') -> 'historique') h where h ->> 'note' = '2 disjoncteurs neufs à Gabès'), 'Deux disjoncteurs neufs vous attendent au magasin de Gabès.', 'l''équipe relit la note et le mot, séparés');
select is(public.gestion_sav(tests.id('A'), 'SAV-sav') #>> '{client,courriel}', 'part', 'et sait que l''e-mail part');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'en_cours', 'resolue', 'reparation') $$, 'résolue');
select is(tests.lit('sav', 'sav') #>> '{0,issue}', 'reparation', 'l''e-mail dit comment');
select tests.parti('sav');

-- Ce qu'il en lit dans son compte : l'étape, son jour, les mots.
select tests.connecte('client_a');
select is((select jsonb_agg(m ->> 'mot') from jsonb_array_elements(public.mes_sav(tests.id('A'))) s, jsonb_array_elements(s -> 'mots') m where s ->> 'numero' = 'SAV-sav'),
  '["Deux disjoncteurs neufs vous attendent au magasin de Gabès.", "Le magasin est fermé samedi."]'::jsonb, 'les mots de la boutique, dans l''ordre');
select isnt((select s ->> 'change_le' from jsonb_array_elements(public.mes_sav(tests.id('A'))) s where s ->> 'numero' = 'SAV-sav'), null, 'et le jour de la dernière étape');
select ok(public.mes_sav(tests.id('A'))::text !~ 'il passe demain', 'jamais une note');
select tests.connecte('client_ab');
select is(public.mes_sav(tests.id('A')), '[]'::jsonb, 'un autre client n''y lit rien');
set local role anon;
select throws_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-sav', 'resolue', 'en_cours', null, null, null, 'x') $$, '42501', null, 'sans compte, on n''avance rien');
reset role;

-- ---------------------------------------------------------------------
-- 3. Résolue en remboursant : un e-mail, pas deux
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-savrendu', 'nouvelle', 'resolue', 'remboursement', null, '{"mode": "especes", "montant_millimes": 25000, "quantite": 1}', 'Désolés pour la gêne.') $$, 'remboursée en espèces');
select is(tests.quels('savrendu'), 'rendu', 'un seul e-mail : la somme');
select is(tests.lit('savrendu', 'rendu') #>> '{0,sav}', 'SAV-savrendu', 'il dit aussi la demande');
select is(tests.lit('savrendu', 'rendu') #>> '{0,mot}', 'Désolés pour la gêne.', 'et le mot');
select is(tests.lit('savrendu', 'rendu') #>> '{0,montant_millimes}', '25000', 'sans perdre la somme');
select public.gestion_avancer_sav(tests.id('A'), 'SAV-savavoir', 'nouvelle', 'resolue', 'remboursement', null, '{"mode": "avoir", "montant_millimes": 25000, "quantite": 1}');
select is(tests.quels('savavoir'), 'avoir', 'en avoir : celui de l''avoir');
select isnt(tests.lit('savavoir', 'avoir') #>> '{0,code}', null, 'avec son code');
reset role;
select tests.parti('savrendu');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-savrendu', 'resolue', 'en_cours') $$, 'rouverte');
select is(tests.lit('savrendu', 'sav') #>> '{0,avant}', 'resolue', 'le client le sait');
select tests.parti('savrendu');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-savrendu', 'en_cours', 'resolue', 'remboursement', null, '{"mode": "deja"}') $$, 'reclose, sans rien rendre de plus');
select is(tests.quels('savrendu'), 'sav', 'rien de rendu cette fois : l''e-mail de la demande');
reset role;
select tests.regle('false');
select tests.connecte('proprio_a');
select is(public.gestion_sav(tests.id('A'), 'SAV-sav') #>> '{client,courriel}', 'eteint', 'e-mails éteints : la fiche le dit');
reset role;

select * from finish();
rollback;
