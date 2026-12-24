-- =====================================================================
-- 203 · Annuler un retour client enregistré par erreur (migration
--       …_annuler_retour) : le dernier, dans les 24 heures, tant que rien
--       n'est engagé après (avoir parti, pièces revendues).
-- =====================================================================
begin;
\ir outils.psql

select plan(28);

create function pg_temp.numero() returns text language sql as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
-- La commande A, livrée ; sa ligne vaut trois pièces.
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', mode_paiement = 'cod', mode_livraison = 'domicile',
       sous_total_millimes = 189000, frais_livraison_millimes = 7000, total_millimes = 196000, transporteur = 'Aramex' where id = tests.id('commande_a');
create temp table c on commit drop as
  select (select l.id from public.commande_lignes l where l.commande_id = k.id order by l.created_at limit 1) as ligne,
         tests.stock(tests.id('variante_a')) as stock
    from public.commandes k where k.id = tests.id('commande_a');
update public.commande_lignes set quantite = 3, total_ligne_millimes = prix_unitaire_millimes * 3 where id = (select ligne from c);
grant select on c to authenticated, service_role;
-- Les retours d'un même essai partagent l'heure de la transaction : ceux d'avant sont vieillis,
-- comme s'ils avaient été enregistrés plus tôt (dans la vraie vie, chacun a sa transaction).
create function pg_temp.vieillit() returns void language sql security definer as $$
  update public.commande_remboursements set created_at = created_at - interval '10 minutes' where commande_id = tests.id('commande_a');
  update public.stock_mouvements set created_at = created_at - interval '10 minutes' where commande_id = tests.id('commande_a') and motif = 'retour_client' $$;
create function pg_temp.retour(p_rendu bigint, p_mode text) returns jsonb language sql as $$
  select pg_temp.vieillit();
  select public.gestion_retour_client(tests.id('A'), pg_temp.numero(),
           jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from c), 'quantite', 1, 'remettre', true)), 'taille', null, p_rendu, p_mode) $$;
create function pg_temp.peut() returns jsonb language sql as $$ select public.gestion_retour_annulable(tests.id('A'), pg_temp.numero()) $$;
create function pg_temp.annule(p_id uuid default null) returns jsonb language sql as $$
  select public.gestion_annuler_retour(tests.id('A'), pg_temp.numero(), coalesce(p_id, (pg_temp.peut() ->> 'id')::uuid)) $$;
create function pg_temp.rendu() returns bigint language sql as $$ select rembourse_millimes from public.commandes where id = tests.id('commande_a') $$;
grant execute on function pg_temp.vieillit(), pg_temp.numero(), pg_temp.retour(bigint, text), pg_temp.peut(), pg_temp.annule(uuid), pg_temp.rendu() to authenticated;

-- ---------------------------------------------------------------------
-- Rien à annuler sans retour
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.peut(), '{"possible": false}'::jsonb, 'sans retour : rien à annuler');
select throws_like($$ select public.gestion_annuler_retour(tests.id('A'), pg_temp.numero()) $$, 'Rien à annuler%', 'et l''annulation est refusée');

-- ---------------------------------------------------------------------
-- Un retour enregistré par erreur : 1 pièce remise en vente, 20 TND rendus
-- ---------------------------------------------------------------------
select lives_ok($$ select pg_temp.retour(20000, 'especes') $$, 'un retour est enregistré');
reset role;
select is(tests.stock(tests.id('variante_a')), (select stock + 1 from c), 'la pièce est revenue au stock');
-- L'historique de la commande le dit, pièces et argent (alpha, Mourad N065) ; le client, lui, n'y lit rien de plus.
select matches((select e.commentaire from public.commande_evenements e where e.commande_id = tests.id('commande_a') and e.commentaire like 'Retour du client%'),
  '^Retour du client : 1 × .+ ; 20,000 TND rendus en espèces$', 'l''historique dit le retour, ce qui est revenu et l''argent rendu');
select tests.connecte('client_a');
select unalike(public.mes_commandes(tests.id('A'))::text, '%Retour du client :%', 'l''espace du client ne montre pas cette ligne de la boutique');
reset role;
select tests.connecte('proprio_a');
select is(pg_temp.peut() - 'id' - 'le' - 'jusqu_a',
  '{"possible": true, "raison": null, "pieces": 1, "remises": 1, "rendu_millimes": 20000, "deduit_millimes": 0, "mode": "especes"}'::jsonb, 'il s''annule encore');

-- Un préparateur qui ne l'a pas enregistré : non.
reset role; select tests.connecte('prepa_a');
select alike(pg_temp.peut() ->> 'raison', 'Le propriétaire%', 'un préparateur qui ne l''a pas enregistré ne voit pas « Annuler »');
select throws_ok($$ select pg_temp.annule() $$, '42501', null, 'ni ne peut le faire');

-- Un autre retour que celui que montrait la fiche : non.
reset role; select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.annule(gen_random_uuid()) $$, 'Rien à annuler%', 'un retour qui n''est plus le dernier n''est pas annulé à sa place');

select is(pg_temp.annule() ->> 'pieces', '1', 'la propriétaire l''annule');
reset role;
select is(tests.stock(tests.id('variante_a')), (select stock from c), 'la pièce ressort du stock');
select is((select commentaire from public.stock_mouvements where commande_id = tests.id('commande_a') and motif = 'retour_client' and delta < 0),
  'Commande ' || pg_temp.numero() || ' — retour annulé : enregistré par erreur', 'au journal du stock');
select is(pg_temp.rendu(), 0::bigint, 'l''argent rendu revient dans le livré');
select is((select count(*)::int from public.commande_retours where commande_id = tests.id('commande_a')), 0, 'les pièces du retour ne comptent plus');
select alike((select commentaire from public.commande_evenements where commande_id = tests.id('commande_a') and commentaire like 'Retour annulé%'),
  'Retour annulé (enregistré par erreur) : 1 × % ; 20,000 TND rendus en espèces', 'l''historique de la commande le garde');
select is((select count(*)::int from plateforme.journal_audit where action = 'commande.retour_annule'), 1, 'et le journal de la console');

-- ---------------------------------------------------------------------
-- Seul le dernier ; plus après une revente ou 24 heures
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.retour(0, 'echange');
select pg_temp.retour(5000, 'avoir');
select is(pg_temp.peut() ->> 'mode', 'avoir', 'deux retours : seul le dernier s''annule');

-- La pièce revenue est revendue : elle n'est plus là.
reset role;
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 0 where id = tests.id('variante_a');
select set_config('skanecom.ecriture_stock', '', true);
select tests.connecte('proprio_a');
select alike(pg_temp.peut() ->> 'raison', 'Les pièces remises en vente ne sont plus toutes en stock%', 'pièce revendue : la raison est dite');
select throws_like($$ select pg_temp.annule() $$, 'On ne peut plus annuler ce retour%', 'et l''annulation est refusée');

reset role;
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 10 where id = tests.id('variante_a');
select set_config('skanecom.ecriture_stock', '', true);
update public.commande_remboursements set created_at = now() - interval '25 hours' where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select alike(pg_temp.peut() ->> 'raison', 'Plus de 24 heures%', 'au-delà de 24 heures : plus d''« Annuler »');

-- ---------------------------------------------------------------------
-- L'avoir SkanFact : parti, on n'annule plus ; pas parti, il s'efface
-- ---------------------------------------------------------------------
reset role;
delete from public.commande_remboursements where commande_id = tests.id('commande_a');
update public.commandes set rembourse_millimes = 0 where id = tests.id('commande_a');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact');
select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Bijoux Amel SARL',
  '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
select private.skanfact_mettre(tests.id('A'), tests.id('commande_a'), 'facture', pg_temp.numero());
select tests.connecte('proprio_a');
select pg_temp.retour(20000, 'especes');
reset role;
update public.skanfact_envois set etat = 'fait', fait_le = now() where commande_id = tests.id('commande_a') and genre = 'retour';
select tests.connecte('proprio_a');
select alike(pg_temp.peut() ->> 'raison', 'Son avoir est déjà parti chez SkanFact%', 'l''avoir parti : on n''annule plus');
reset role;
update public.skanfact_envois set etat = 'a_envoyer', fait_le = null where commande_id = tests.id('commande_a') and genre = 'retour';
select tests.connecte('proprio_a');
select lives_ok($$ select pg_temp.annule() $$, 'l''avoir pas encore parti : le retour s''annule');
reset role;
select is((select count(*)::int from public.skanfact_envois where commande_id = tests.id('commande_a') and genre = 'retour'), 0, 'et l''avoir s''efface avec lui');

-- ---------------------------------------------------------------------
-- Plusieurs lieux de stock : la pièce ressort du lieu où elle était revenue
-- ---------------------------------------------------------------------
create function pg_temp.dans(p_nom text) returns integer language sql as $$
  select coalesce((select s.quantite from public.stock_lieux s join public.lieux_stock x on x.id = s.lieu_id
                    where x.boutique_id = tests.id('A') and x.nom = p_nom and s.variante_id = tests.id('variante_a')), 0) $$;
grant execute on function pg_temp.dans(text) to authenticated;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
create temp table l0 on commit drop as select pg_temp.dans('Magasin') as magasin;
grant select on l0 to authenticated;
select pg_temp.retour(0, 'echange');
select is(pg_temp.dans('Magasin'), (select magasin + 1 from l0), 'avec des lieux, la pièce revient au lieu qui sert les commandes');
select lives_ok($$ select pg_temp.annule() $$, 'le retour s''annule');
select is(pg_temp.dans('Magasin'), (select magasin from l0), 'la pièce ressort de ce lieu-là');
-- Revenue puis déplacée au dépôt : on n'annule plus.
select pg_temp.retour(0, 'echange');
select public.gestion_transferer_stock(tests.id('A'), tests.id('variante_a'),
  (select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Magasin'),
  (select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Dépôt'), pg_temp.dans('Magasin'));
select alike(pg_temp.peut() ->> 'raison', '%déplacées%', 'la pièce déplacée de son lieu : on n''annule plus');

select * from finish();
rollback;
