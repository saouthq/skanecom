-- =====================================================================
-- 334 · Un échange sur une vente pas encore réglée (…_echange_a_echeance) :
--       l'écart se déduit de ce que le client doit, rien ne sort de la
--       caisse pour de l'argent jamais reçu. Échanger, annuler l'échange,
--       rapporter la pièce reçue, rééchanger. Une seule règle : ce qu'il
--       doit se déduit d'abord, le reste seul lui est rendu, dans le même
--       geste ; on ne rend que de l'argent reçu, une fois.
-- =====================================================================
begin;
\ir outils.psql

select plan(144);

-- « mode : Il n'a encore rien réglé… », ou null quand le geste passe.
create function tests.refus(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then get stacked diagnostics v_indice = pg_exception_hint; return v_indice || ' : ' || sqlerrm; end; $$;
grant execute on function tests.refus(text) to authenticated;

insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p_cable'), tests.id('A'), 'cable-334', 'Câble', true, 7), (tests.nouvel_id('p_disj'), tests.id('A'), 'disj-334', 'Disjoncteur', true, 19);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('cable'), tests.id('A'), tests.id('p_cable'), 'CABLE-334', '{}', 107000, 100), (tests.nouvel_id('disj'), tests.id('A'), tests.id('p_disj'), 'DISJ-334', '{}', 50000, 100);

-- Un câble à 107, livré ; à régler plus tard, sauf p_mode = 'cod' (payé). p_regle : déjà réglé.
create function pg_temp.vendre(p_nom text, p_mode text default 'echeance', p_regle bigint default 0) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, mode_paiement, sous_total_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Karim Sassi', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', p_mode::public.mode_paiement, 107000, 107000);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), tests.id('cable'), 'Câble', 107000, 1, 107000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  update public.commandes set statut = 'livree', statut_paiement = case when p_mode = 'cod' then 'paye' else statut_paiement end where id = tests.id(p_nom);
  if p_regle > 0 then update public.commandes set regle_millimes = p_regle where id = tests.id(p_nom); end if;
end; $$;
create function pg_temp.c(p_nom text) returns public.commandes language sql stable security definer as $$ select * from public.commandes where id = tests.id(p_nom) $$;
-- Le câble contre un disjoncteur : 57 à rendre. L'échange s'appelle « <nom>_e », sa ligne « <nom>_e_l ».
create function pg_temp.retient(p_nom text, p_numero text) returns void language sql security definer as $$
  insert into tests.ids (nom, id) select p_nom || '_e', c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero;
  insert into tests.ids (nom, id) select p_nom || '_e_l', l.id from public.commande_lignes l where l.commande_id = tests.id(p_nom || '_e') $$;
create function pg_temp.echange(p_nom text, p_mode text, p_contre text default 'disj', p_ecart bigint default 57000) returns text language plpgsql as $$
declare v_numero text; begin
  v_numero := public.gestion_echanger(tests.id('A'), (pg_temp.c(p_nom)).numero, gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_nom || '_l'), 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, '{"mode": "place"}', jsonb_strip_nulls(jsonb_build_object('mode', p_mode)), false, 0, p_ecart) ->> 'numero';
  perform pg_temp.retient(p_nom, v_numero);
  return v_numero;
end; $$;
-- Ce qu'il doit encore, et ce qui a été rendu sur cette commande : « 50000 ; deduit 57000 », « 0 ; especes 107000 dont 27000 déduits ».
create function pg_temp.doit(p_nom text) returns text language sql stable security definer as $$
  select private.doit_encore(pg_temp.c(p_nom)) || coalesce(' ; ' || (select string_agg(r.mode || ' ' || r.montant_millimes || case when r.deduit_millimes > 0 and r.mode <> 'deduit' then ' dont ' || r.deduit_millimes || ' déduits' else '' end, ', ' order by r.montant_millimes, r.mode) from public.commande_remboursements r where r.commande_id = tests.id(p_nom) and r.montant_millimes > 0), '') $$;
create function pg_temp.dette(p_nom text) returns text language sql stable security definer as $$
  select private.doit_encore(c) || ' ' || c.statut_paiement || ' ; déduit ' || c.deduit_millimes || ' ; reçu ' || (private.peut_rendre(c) ->> 'recu_millimes') from public.commandes c where c.id = tests.id(p_nom) $$;
create function pg_temp.rapporte(p_nom text, p_montant bigint, p_mode text) returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), (pg_temp.c(p_nom)).numero, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_nom || '_l'), 'quantite', 1, 'remettre', true)), 'defaut', null, p_montant, p_mode) $$;

-- ---------------------------------------------------------------------
-- Échanger contre moins cher
-- ---------------------------------------------------------------------
select pg_temp.vendre('a'), pg_temp.vendre('s'), pg_temp.vendre('t'), pg_temp.vendre('b'), pg_temp.vendre('c'), pg_temp.vendre('d', 'echeance', 40000), pg_temp.vendre('f', 'cod'), pg_temp.vendre('g');
select tests.connecte('proprio_a');
-- Il doit 107 et rend une pièce qui en vaut 57 de moins : tout se déduit, quoi qu'on choisisse. Rien ne sort.
select is(tests.refus($$ select pg_temp.echange('a', 'especes') $$), null, 'rien reçu, 57 « en espèces » : l''échange se fait');
select is(pg_temp.doit('a'), '50000 ; deduit 57000', 'et tout est déduit : il doit le prix de la pièce qu''il a en main, rien n''est sorti');
select is(tests.refus($$ select pg_temp.echange('s', 'virement') $$) || tests.refus($$ select pg_temp.echange('t', 'avoir') $$), null, 'par virement, en avoir : de même');
select is(pg_temp.doit('s') || ' / ' || pg_temp.doit('t'), '50000 ; deduit 57000 / 50000 ; deduit 57000', 'déduits');
select is((select count(*)::int from public.codes_promo p where p.boutique_id = tests.id('A') and p.avoir), 0, 'et aucun code d''avoir donné');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('a_e')).numero) #> '{lui,doit}', jsonb_build_object('du_millimes', 50000, 'dettes', jsonb_build_array(jsonb_build_object('numero', (pg_temp.c('a')).numero, 'du_millimes', 50000)), 'recu_millimes', 0, 'argent_millimes', 0, 'plafond_millimes', 50000), 'l''écran de l''échange sait ce qu''il doit');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('a_e')).numero) #> '{lui,rendu,mode}', '"deduit"'::jsonb, 'et comment l''écart est rendu');
select is(tests.refus($$ select pg_temp.echange('g', 'aucun') $$), null, 'il laisse la différence : toujours possible');
select is(pg_temp.doit('g'), '107000', 'il doit alors toute la vente');

-- Réglé en partie : lui rendre 57 en laissant la vente « à régler » effaçait sa dette et sortait l'argent. Il doit 67 : on déduit.
select is(tests.refus($$ select pg_temp.echange('d', 'virement') $$), null, 'il a réglé 40 sur 107 : l''écart se déduit, il ne se rend pas');
select is(pg_temp.doit('d'), '10000 ; deduit 57000', '40 réglés pour une pièce à 50 : il en doit 10');

-- Payée à la livraison : rien à déduire, et tout se rend comme avant.
select is(tests.refus($$ select pg_temp.echange('f', 'deduit') $$), 'montant : C''est plus qu''il ne doit encore : 0,000 TND', 'vente payée : il ne doit rien, rien ne se déduit');
select is(tests.refus($$ select pg_temp.echange('f', 'especes') $$), null, 'ses 57 lui sont rendus en espèces');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('f_e')).numero) #> '{lui,doit}', 'null'::jsonb, 'l''écran ne parle pas de ce qu''il doit');

-- ---------------------------------------------------------------------
-- Rapporter la pièce reçue en échange
-- ---------------------------------------------------------------------
select is(tests.refus($$ select pg_temp.rapporte('a_e', 50000, 'especes') $$), null, 'la vente n''est pas réglée : la pièce rapportée s''y déduit, en un geste');
select is(pg_temp.doit('a_e') || ' / ' || pg_temp.doit('a'), '0 ; deduit 50000 / 0 ; deduit 57000', 'rien ne sort de la caisse, et il ne doit plus rien');
select public.gestion_annuler_retour(tests.id('A'), (pg_temp.c('a_e')).numero, (public.gestion_retour_annulable(tests.id('A'), (pg_temp.c('a_e')).numero) ->> 'id')::uuid);
select is(pg_temp.doit('a'), '50000 ; deduit 57000', 'ce retour annulé : il doit de nouveau ses 50');
select is(tests.refus($$ select public.gestion_noter_reglement(tests.id('A'), array[(pg_temp.c('a')).numero], 'virement', 50000, current_date) $$), null, 'il les règle');
select is(tests.refus($$ select pg_temp.rapporte('a_e', 50000, 'especes') $$), null, 'réglée : la pièce rapportée se rembourse');
select is(pg_temp.doit('a_e') || ' / ' || pg_temp.doit('a'), '0 ; especes 50000 / 0 ; deduit 57000', 'ses 50 lui sont rendus');
reset role;
select is((select string_agg(e.commentaire, ' | ' order by e.created_at, (e.commentaire like '%annulé')) from public.commande_evenements e where e.commande_id = tests.id('a') and (e.commentaire like 'Déduit de%' or e.commentaire like 'De nouveau%')),
  replace('Déduit de ce qu''il devait : 50,000 TND, qui lui revenaient sur la commande @ | De nouveau à régler : 50,000 TND, le remboursement de la commande @ est annulé', '@', (pg_temp.c('a_e')).numero), 'l''historique de la vente d''origine dit d''où ça vient');
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.rapporte('f_e', 50000, 'especes') $$), null, 'vente payée : la pièce de l''échange se rembourse comme avant');

-- ---------------------------------------------------------------------
-- Annuler l'échange en gardant la pièce
-- ---------------------------------------------------------------------
select is(tests.refus($$ select pg_temp.echange('b', 'deduit') $$), null, 'un autre échange, 57 déduits');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('b_e')).numero, 'rendre', 60000, 'deduit', null) $$), 'montant : On ne rend pas plus que la commande : 50,000 TND au plus', 'pas plus que ce qu''il reste');
select is((pg_temp.c('b_e')).statut::text, 'livree', 'refusé : l''échange tient toujours');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('b_e')).numero, 'rendre', 50000, 'especes', null) $$), null, 'annulé, la pièce gardée : 50 « en espèces » à qui doit 50');
select is(pg_temp.doit('b'), '0 ; deduit 50000, deduit 57000', 'il a tout rendu, il ne doit rien, rien n''est sorti');
reset role;
select matches((select string_agg(e.commentaire, ' ' order by e.created_at) from public.commande_evenements e where e.commande_id = tests.id('b')), ', 50,000 TND déduits de ce qu''il devait$', 'l''historique le dit');
-- Il reprend sa pièce : l'échange s'efface, il doit de nouveau tout.
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.echange('c', 'deduit') $$), null, 'un dernier échange');
select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('c_e')).numero, 'comme_avant');
select is(pg_temp.doit('c'), '107000', 'annulé, il garde son câble : il doit de nouveau 107');
reset role;

-- ---------------------------------------------------------------------
-- Plus que ce qu'il doit : sa dette se déduit, le reste lui est rendu, en un geste
-- ---------------------------------------------------------------------
create function pg_temp.regle(p_nom text, p_montant bigint) returns jsonb language sql as $$ select public.gestion_noter_reglement(tests.id('A'), array[(pg_temp.c(p_nom)).numero], 'virement', p_montant, current_date) $$;
create function pg_temp.rendre(p_nom text) returns jsonb language sql stable as $$ select public.gestion_retours_commande(tests.id('A'), (pg_temp.c(p_nom)).numero) -> 'rendre' $$;
-- Ce que l'historique et le journal ont écrit en dernier sur cette commande.
create function pg_temp.dernier(p_nom text) returns text language sql stable security definer as $$ select e.commentaire from public.commande_evenements e where e.commande_id = tests.id(p_nom) order by e.created_at desc, e.id desc limit 1 $$;
select pg_temp.vendre('h', 'echeance', 80000), pg_temp.vendre('i', 'echeance', 80000), pg_temp.vendre('j', 'echeance', 80000);
select tests.connecte('proprio_a');
select is(pg_temp.rendre('h'), jsonb_build_object('du_millimes', 27000, 'dettes', jsonb_build_array(jsonb_build_object('numero', (pg_temp.c('h')).numero, 'du_millimes', 27000)), 'recu_millimes', 80000, 'argent_millimes', 80000, 'plafond_millimes', 107000), 'l''écran du retour : 80 reçus, il en doit 27');
select is(tests.refus($$ select pg_temp.rapporte('h', 107000, 'deduit') $$), 'montant : C''est plus qu''il ne doit encore : 27,000 TND. Dites comment vous lui rendez le reste, 80,000 TND', 'déduire 107 de 27 : il manque comment rendre les 80');
select is(pg_temp.rapporte('h', 107000, 'especes') - 'remises_en_stock' - 'pieces', '{"mode": "especes", "rembourse_millimes": 107000, "deduit_millimes": 27000}'::jsonb, 'rapporté : 27 déduits, 80 rendus, ce qu''il avait donné');
select is(pg_temp.doit('h') || ' ; reçu ' || (pg_temp.rendre('h') ->> 'recu_millimes'), '0 ; especes 107000 dont 27000 déduits ; reçu 0', 'il ne doit plus rien, la boutique n''a plus rien à lui');
reset role;
select is(pg_temp.dernier('h'), 'Retour du client : 1 × Câble ; 27,000 TND déduits de ce qu''il devait, 80,000 TND rendus en espèces', 'l''historique dit les deux');
select is((pg_temp.c('h')).statut_paiement::text, 'paye', 'plus rien à attendre de lui : elle est réglée');
-- La caisse : 80 sortis, pas 107. Le tableau de bord aussi.
create temp table caisse_avant as select (private.caisse_du_jour(tests.id('A'), null, (now() at time zone 'Africa/Tunis')::date) ->> 'rendu')::bigint as rendu;
select tests.connecte('proprio_a');
select is(tests.refus($$ select public.gestion_sortie_caisse(tests.id('A'), (pg_temp.c('h')).numero, true, null) $$), null, 'les espèces sortent de la caisse');
reset role;
select is((private.caisse_du_jour(tests.id('A'), null, (now() at time zone 'Africa/Tunis')::date) ->> 'rendu')::bigint - (select rendu from caisse_avant), 80000::bigint, 'la caisse compte ce qui est sorti : 80');
select is((select jsonb_build_object('rendus', (a ->> 'rembourse_millimes')::bigint, 'déduits', (a ->> 'deduit_millimes')::bigint, 'en avoir', (a ->> 'rendu_avoir_millimes')::bigint)
             from private.argent_livre(tests.id('A'), now() - interval '1 hour', null, null) a),
          (select jsonb_build_object('rendus', sum(r.montant_millimes), 'déduits', sum(r.deduit_millimes), 'en avoir', 0) from public.commande_remboursements r where r.boutique_id = tests.id('A')), 'le tableau de bord sépare le déduit du rendu');
-- Le retour s'annule : il doit de nouveau 27, les 80 comptent de nouveau.
select tests.connecte('proprio_a');
select is((select (a ->> 'rendu_millimes') || ' dont ' || (a ->> 'deduit_millimes') from public.gestion_retour_annulable(tests.id('A'), (pg_temp.c('h')).numero) a), '107000 dont 27000', 'annuler dit les deux sommes');
select public.gestion_annuler_retour(tests.id('A'), (pg_temp.c('h')).numero, (public.gestion_retour_annulable(tests.id('A'), (pg_temp.c('h')).numero) ->> 'id')::uuid);
select is(pg_temp.doit('h') || ' ; reçu ' || (pg_temp.rendre('h') ->> 'recu_millimes'), '27000 ; reçu 80000', 'annulé : tout est revenu comme avant');
-- En avoir : le code vaut ce qui est rendu, 80, pas les 27 déduits.
select is(tests.refus($$ select pg_temp.rapporte('i', 107000, 'avoir') $$), null, '27 déduits, 80 en avoir');
reset role;
select is((select p.valeur::text || ' ; ' || r.deduit_millimes from public.commande_remboursements r join public.codes_promo p on p.id = r.code_promo_id where r.commande_id = tests.id('i')), '80000 ; 27000', 'le code vaut 80');
select tests.connecte('proprio_a');
-- L'échange de même : 57 d'écart, 27 déduits, 30 rendus ; puis la pièce rapportée, 50. Les 80 donnés sont ressortis, une fois.
select is(tests.refus($$ select pg_temp.echange('j', 'deduit') $$), 'montant : C''est plus qu''il ne doit encore : 27,000 TND. Dites comment vous lui rendez le reste, 30,000 TND', 'l''échange : 57 d''écart pour 27 dus, dire comment rendre 30');
select is(tests.refus($$ select pg_temp.echange('j', 'virement') $$), null, '27 déduits, 30 par virement');
select is(pg_temp.doit('j'), '0 ; virement 57000 dont 27000 déduits', 'il ne doit plus rien');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('j_e')).numero) #> '{lui,rendu}', '{"montant_millimes": 57000, "deduit_millimes": 27000, "mode": "virement", "code": null}'::jsonb, 'l''écran de l''échange le sait');
select is(pg_temp.rendre('j_e') -> 'recu_millimes', '50000'::jsonb, 'la pièce de l''échange : 50 seulement restent chez la boutique');
select is(tests.refus($$ select pg_temp.rapporte('j_e', 50000, 'especes') $$), null, 'rapportée : 50 rendus');
select is(pg_temp.rendre('j') -> 'recu_millimes', '0'::jsonb, 'et plus rien ne sort');
reset role;
select is(tests.refus($$ select private.controle_rendu(pg_temp.c('j'), 'especes', 1000) $$), 'montant : Tout ce qu''il avait payé lui a déjà été rendu', 'la règle le dit elle aussi');
select is(private.dit_rendu('virement', 30000, 0) || ' / ' || private.dit_rendu('deduit', 30000, 30000) || ' / ' || private.dit_rendu('avoir', 30000, 10000),
  '30,000 TND rendus par virement / 30,000 TND déduits de ce qu''il devait / 10,000 TND déduits de ce qu''il devait, 20,000 TND rendus en avoir', 'dire un rendu, sous ses trois formes');
-- Une ligne qui se contredirait n'entre pas.
select throws_ok($$ insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, deduit_millimes, mode) values (tests.id('A'), tests.id('i'), 5000, 6000, 'especes') $$, '23514', null, 'pas plus déduit que rendu');
select throws_ok($$ insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, deduit_millimes, mode) values (tests.id('A'), tests.id('i'), 5000, 4000, 'deduit') $$, '23514', null, '« déduit » : tout l''est');
-- La boutique a rendu l'écart que le client laissait, ou tout ce qu'il a donné : ce qui est ressorti ne ressort pas.
select pg_temp.vendre('k', 'echeance');
select tests.connecte('proprio_a');
select pg_temp.echange('k', 'deduit'); select pg_temp.regle('k', 50000); select pg_temp.rapporte('k_e', 50000, 'especes');
select is(pg_temp.rendre('k'), '{"du_millimes": 0, "dettes": [], "recu_millimes": 0, "argent_millimes": 0, "plafond_millimes": 50000}'::jsonb, 'ses 50 lui sont rendus : la vente d''origine n''a plus rien à rendre non plus');
reset role;

-- L'échange annulé, la pièce gardée, après son règlement : ses 50 lui reviennent en argent, une fois.
select pg_temp.vendre('r');
select tests.connecte('proprio_a');
select pg_temp.echange('r', 'deduit'); select pg_temp.regle('r', 50000);
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('r_e')).numero, 'rendre', 50000, 'especes', null) $$), null, 'annulé après son règlement : 50 en espèces');
select is(pg_temp.doit('r') || ' ; reçu ' || (pg_temp.rendre('r') ->> 'recu_millimes'), '0 ; especes 50000, deduit 57000 ; reçu 0', 'tout ce qu''il a donné est ressorti, rien de plus');
reset role;

-- ---------------------------------------------------------------------
-- Réglée en partie avec un avoir : cette part peut redevenir un avoir
-- ---------------------------------------------------------------------
create function pg_temp.par_avoir(p_nom text, p_avoir bigint) returns void language plpgsql security definer as $$
begin
  insert into public.codes_promo (id, boutique_id, code, type, valeur, avoir) values (tests.nouvel_id('avoir_' || p_nom), tests.id('A'), 'AVOIR-' || upper(p_nom) || '334', 'montant', p_avoir, true);
  update public.commandes set code_promo_id = tests.id('avoir_' || p_nom), code_promo = 'AVOIR-' || upper(p_nom) || '334', remise_millimes = p_avoir, total_millimes = 107000 - p_avoir where id = tests.id(p_nom);
end; $$;
select pg_temp.vendre('l'), pg_temp.vendre('m'), pg_temp.vendre('n');
select pg_temp.par_avoir('l', 60000), pg_temp.par_avoir('m', 60000), pg_temp.par_avoir('n', 107000);
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.rapporte('l', 107000, 'especes') $$), 'mode : Il a réglé avec un avoir : rendez-lui 60,000 TND en avoir', '47 déduits, et les 60 donnés en avoir ne deviennent pas des espèces');
select is(tests.refus($$ select pg_temp.rapporte('l', 107000, 'avoir') $$), null, 'mais un avoir, si');
select is(pg_temp.doit('l'), '0 ; avoir 107000 dont 47000 déduits', 'il ne doit plus rien, son avoir lui revient');
select is(tests.refus($$ select pg_temp.echange('m', 'avoir') $$), null, 'l''écart d''un échange, 57 : 47 déduits, 10 en avoir');
select is(pg_temp.doit('m'), '0 ; avoir 57000 dont 47000 déduits', 'pas de dette laissée derrière un avoir');
select is(tests.refus($$ select pg_temp.rapporte('n', 107000, 'especes') $$), 'mode : Il a réglé avec un avoir : rendez-lui 107,000 TND en avoir', 'tout réglé avec un avoir : il ne devient pas de l''argent');
select is(tests.refus($$ select pg_temp.rapporte('n', 107000, 'avoir') $$), null, 'il redevient un avoir');
reset role;

-- ---------------------------------------------------------------------
-- Annuler l'échange, la pièce gardée, quand il avait laissé la différence : elle vaut 107, pas 50
-- ---------------------------------------------------------------------
create function pg_temp.pieces(p_nom text) returns text language sql stable as $$ select public.gestion_echange(tests.id('A'), (pg_temp.c(p_nom)).numero) #>> '{lui,pieces_millimes}' $$;
select pg_temp.vendre('o');
select tests.connecte('proprio_a');
select pg_temp.echange('o', 'aucun');
select is(pg_temp.pieces('g_e') || ' ' || pg_temp.pieces('o_e'), '107000 107000', 'la différence laissée : l''écran propose toute la pièce');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('o_e')).numero, 'rendre', 107000, 'deduit', null) $$), null, '107 déduits');
select is(pg_temp.doit('o'), '0 ; deduit 107000', 'il a tout rendu, il ne doit rien');
select is(pg_temp.pieces('d_e'), '50000', 'l''écart déjà déduit : 50, le reste de la pièce');

-- ---------------------------------------------------------------------
-- Le livreur qui reprend la pièce, et ce que le client lit
-- ---------------------------------------------------------------------
create function pg_temp.reprise(p_nom text, p_rendre bigint) returns jsonb language sql as $$
  select public.gestion_envoyer_reprendre(tests.id('A'), (pg_temp.c(p_nom)).numero, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_nom || '_l'), 'quantite', 1)), 'defaut', p_rendre, null) $$;
reset role; select pg_temp.vendre('p', 'echeance', 80000); select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.reprise('p', 20000) $$), 'montant : Il vous doit encore 27,000 TND : le livreur ne lui remet rien, vous ferez le compte quand la pièce sera revenue', 'le livreur ne part pas avec de l''argent qu''il doit');
select matches(tests.refus($$ select pg_temp.reprise('p', 107000) $$), '^montant : Il vous doit encore 27,000 TND', 'ni avec plus : le compte se fait au retour de la pièce');
select is(tests.refus($$ select pg_temp.reprise('p', 0) $$), null, 'sans argent, il part');
reset role;
select is(private.reglement_convenu(pg_temp.c('d')) ->> 'reste_millimes', '10000', 'le client lit ce qu''il doit vraiment : 10, l''écart déduit');

-- ---------------------------------------------------------------------
-- Compte professionnel : l'échange se règle plus tard lui aussi
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, reglement_moyen, reglement_delai) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', 'virement', 30);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('tab'), tests.id('A'), tests.id('p_disj'), 'TAB-334', '{"taille": "Tableau"}', 150000, 100);
select pg_temp.vendre('q');
select tests.connecte('proprio_a');
-- Un câble à 107 contre un tableau à 150 : 43 de plus, à régler plus tard, comme les 107.
select pg_temp.retient('q', public.gestion_echanger(tests.id('A'), (pg_temp.c('q')).numero, gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('q_l'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('tab'), 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{"mode": "echeance"}', false, 43000, 0) ->> 'numero');
select is(pg_temp.rendre('q_e'), jsonb_build_object('du_millimes', 150000, 'dettes', jsonb_build_array(jsonb_build_object('numero', (pg_temp.c('q_e')).numero, 'du_millimes', 43000), jsonb_build_object('numero', (pg_temp.c('q')).numero, 'du_millimes', 107000)), 'recu_millimes', 0, 'argent_millimes', 0, 'plafond_millimes', 150000), 'il doit 43 sur l''échange, 107 sur la vente');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('q')).numero) -> 'reglement', '{"moyen": "virement", "delai": 30}'::jsonb, 'avant d''échanger, l''écran sait que l''écart suivra ses conditions');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('q_e')).numero) #>> '{lui,reglement,reste_millimes}', '43000', 'et sur l''échange : 43 à régler plus tard, pas « encaissés »');
select is(tests.refus($$ select pg_temp.rapporte('q_e', 150000, 'virement') $$), null, 'le tableau revient : rien n''a été reçu, rien ne sort');
select is(pg_temp.doit('q_e') || ' / ' || pg_temp.dette('q'), '0 ; deduit 150000 / 0 en_attente ; déduit 107000 ; reçu 0', '43 déduits sur l''échange, 107 sur la vente');
select public.gestion_annuler_retour(tests.id('A'), (pg_temp.c('q_e')).numero, (public.gestion_retour_annulable(tests.id('A'), (pg_temp.c('q_e')).numero) ->> 'id')::uuid);
select is(pg_temp.rendre('q_e') -> 'du_millimes', '150000'::jsonb, 'annulé : il doit de nouveau les deux');
select pg_temp.regle('q', 107000);
select is(tests.refus($$ select pg_temp.rapporte('q_e', 150000, 'virement') $$), null, 'la vente réglée : 43 déduits, 107 rendus');
select is(pg_temp.doit('q_e'), '0 ; virement 150000 dont 43000 déduits', 'il en sort 107, ce qu''il a donné');

-- Il a payé 60 des 107, et les 43 de plus : 103 reçus. Le tableau revient : 47 déduits sur la vente d'origine, 103 rendus.
reset role; select pg_temp.vendre('u'); select tests.connecte('proprio_a');
select pg_temp.regle('u', 60000);
create function pg_temp.contre(p_nom text, p_contre text, p_encaisser bigint) returns void language sql as $$
  select pg_temp.retient(p_nom, public.gestion_echanger(tests.id('A'), (pg_temp.c(p_nom)).numero, gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_nom || '_l'), 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{}', false, p_encaisser, 0) ->> 'numero') $$;
select pg_temp.contre('u', 'tab', 43000);
select pg_temp.regle('u_e', 43000);
select is(tests.refus($$ select pg_temp.rapporte('u_e', 150000, 'virement') $$), null, 'un seul geste');
select is(public.gestion_reglement_commande(tests.id('A'), (pg_temp.c('u_e')).numero) ->> 'rendu_millimes', '103000', 'sa fiche : 103 rendus au client, pas les 150 qui lui reviennent');
select is(pg_temp.doit('u_e') || ' / ' || pg_temp.dette('u'), '0 ; virement 150000 dont 47000 déduits / 0 paye ; déduit 47000 ; reçu 0', 'la somme nette, au millime : tout ce qu''il a donné');

-- Échangée au même prix, la vente réglée : l'échange n'a rien « réglé » lui-même, et le livreur peut rendre l'argent.
reset role; select pg_temp.vendre('v'); update public.commandes set livraison_ligne1 = '1 rue de Rome' where id = tests.id('v'); select tests.connecte('proprio_a');
select pg_temp.regle('v', 107000);
select pg_temp.contre('v', 'cable', 0);
select is((pg_temp.c('v_e')).mode_paiement::text || ' ' || (pg_temp.c('v_e')).total_millimes, 'echeance 0', 'un échange à échéance, de zéro dinar');
reset role; update public.commandes set livraison_ligne1 = '1 rue de Rome', livraison_ville = 'Tunis', livraison_gouvernorat = 'tunis' where id = tests.id('v_e'); select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.reprise('v_e', 107000) $$), null, 'le livreur part avec les 107 à rendre');

-- Annuler un échange d'échange : son argent repart avec lui, il ne se rend pas une seconde fois.
reset role; select pg_temp.vendre('w'); select tests.connecte('proprio_a');
select pg_temp.regle('w', 107000); select pg_temp.contre('w', 'cable', 0); select pg_temp.contre('w_e', 'tab', 43000); select pg_temp.regle('w_e_e', 43000);
select is(pg_temp.rendre('w_e') ->> 'recu_millimes', '150000', 'sur la commande : 150 reçus, l''échange compris');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('w_e_e')).numero) #>> '{lui,doit,recu_millimes}', '107000', 'annuler cet échange : 107, ses 43 partent avec lui');
-- ---------------------------------------------------------------------
-- Dernière relecture : l'argent ressorti ne baisse pas sa dette
-- ---------------------------------------------------------------------
-- Deux câbles à 107, 130 réglés. L'un s'échange (57 déduits), l'autre revient (27 déduits, 80 en espèces) : il ne doit rien.
-- L'échange s'efface ensuite : il a un câble à 107 et n'a laissé que 50. Il en doit 57 ; la base disait « réglée ».
reset role;
create function pg_temp.deux(p_nom text, p_regle bigint) returns void language plpgsql security definer as $$
begin
  perform pg_temp.vendre(p_nom);
  update public.commande_lignes set quantite = 2, total_ligne_millimes = 214000 where id = tests.id(p_nom || '_l');
  update public.commandes set sous_total_millimes = 214000, total_millimes = 214000 where id = tests.id(p_nom);
  update public.commandes set regle_millimes = p_regle where id = tests.id(p_nom);
end; $$;
select pg_temp.deux('x', 130000), pg_temp.deux('y', 80000);
select tests.connecte('proprio_a');
select pg_temp.echange('x', 'especes');
select is(pg_temp.dette('x'), '27000 en_attente ; déduit 57000 ; reçu 130000', 'un câble échangé contre moins cher : il doit 27');
select pg_temp.rapporte('x', 107000, 'especes');
select is(pg_temp.dette('x'), '0 paye ; déduit 84000 ; reçu 50000', 'l''autre revient : 27 déduits, 80 en espèces, il ne doit rien');
select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('x_e')).numero, 'comme_avant');
select is(pg_temp.dette('x'), '57000 en_attente ; déduit 27000 ; reçu 50000', 'l''échange annulé : un câble à 107 pour 50 laissés, il en doit 57');
select is(public.gestion_reglement_commande(tests.id('A'), (pg_temp.c('x')).numero) ->> 'reste_millimes', '57000', 'la fiche les réclame');
select is((select (k ->> 'reste_millimes') from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'clients') cl, jsonb_array_elements(cl -> 'commandes') k where k ->> 'numero' = (pg_temp.c('x')).numero), '57000', 'la liste de ce qui est dû aussi');
reset role;
select is(private.encaisse_de(c), 50000::bigint, 'et ce qui est rentré : 50, ce qu''il a laissé') from public.commandes c where c.id = tests.id('x');
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.regle('x', 57000) $$), null, 'il les règle');
select is(pg_temp.dette('x'), '0 paye ; déduit 27000 ; reçu 107000', 'et c''est fini : 107 pour un câble');

-- La même suite, l'échange envoyé puis refusé à la porte. 80 réglés : 77 déduits, 30 sortis.
select pg_temp.retient('y', public.gestion_echanger(tests.id('A'), (pg_temp.c('y')).numero, gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('y_l'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('disj'), 'quantite', 1)), 'taille', null, '{"mode": "envoi", "piece": "livreur"}', '{"mode": "especes"}', false, 0, 57000) ->> 'numero');
select pg_temp.rapporte('y', 107000, 'virement');
select is(pg_temp.dette('y'), '0 paye ; déduit 134000 ; reçu 50000', '77 puis 57 déduits, 30 par virement');
select public.gestion_expedier(tests.id('A'), (pg_temp.c('y_e')).numero, 'confirmee', 'Sami');
select public.gestion_refuser(tests.id('A'), (pg_temp.c('y_e')).numero, 'expediee', 'autre');
select is(pg_temp.dette('y'), '57000 en_attente ; déduit 77000 ; reçu 50000', 'refusé à la porte : il doit 57, pas 27');

-- Le chèque revient impayé après un retour rendu en espèces : il a reçu 50 qu'il n'avait pas donnés, il doit tout.
reset role; select pg_temp.vendre('z'); select tests.connecte('proprio_a');
select pg_temp.regle('z', 107000);
select pg_temp.rapporte('z', 50000, 'especes');
select is(pg_temp.dette('z'), '0 paye ; déduit 0 ; reçu 57000', 'réglé, rapporté, 50 rendus');
select public.gestion_annuler_reglement(tests.id('A'), (public.gestion_reglement_commande(tests.id('A'), (pg_temp.c('z')).numero) #>> '{reglements,0,id}')::uuid, 'impaye');
select is(pg_temp.dette('z'), '107000 en_attente ; déduit 0 ; reçu 0', 'le règlement annulé : les 50 ressortis sont dus aussi');

-- Le tableau revient pour 100 seulement ; il doit 47 sur la vente d'origine, 103 sont entrés : il en sort 53.
reset role; select pg_temp.vendre('k1'); select tests.connecte('proprio_a');
select pg_temp.regle('k1', 60000); select pg_temp.contre('k1', 'tab', 43000); select pg_temp.regle('k1_e', 43000);
select is(tests.refus($$ select pg_temp.rapporte('k1_e', 100000, 'virement') $$), null, 'on ne rend pas 100 à qui doit encore 47');
select is(pg_temp.doit('k1_e') || ' / ' || pg_temp.dette('k1'), '0 ; virement 100000 dont 47000 déduits / 0 paye ; déduit 47000 ; reçu 50000', 'on lui rend 53');

-- La vente d'origine doit plus que ce qui revient : deux câbles, rien de réglé, l'un contre un tableau, réglé (43). Le tableau
-- revient pour 150 : tout se déduit là-bas. « Notez-y d'abord 150 de règlement » se faisait refuser une seconde fois.
reset role; select pg_temp.deux('k3', 0); select tests.connecte('proprio_a');
select pg_temp.contre('k3', 'tab', 43000); select pg_temp.regle('k3_e', 43000);
select is(tests.refus($$ select pg_temp.rapporte('k3_e', 150000, 'especes') $$), null, 'accepté du premier coup');
select is(pg_temp.doit('k3_e') || ' / ' || pg_temp.dette('k3'), '0 ; deduit 150000 / 64000 en_attente ; déduit 150000 ; reçu 43000', 'un câble à 107 pour 43 donnés : il en doit 64');

-- Trois ventes de suite, rien de réglé : 107, puis 43 de plus, puis encore 40. La dernière pièce revient : tout se déduit, chacun le sien.
reset role; insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('arm'), tests.id('A'), tests.id('p_disj'), 'ARM-334', '{"taille": "Armoire"}', 190000, 100);
select pg_temp.vendre('k4'); select tests.connecte('proprio_a');
select pg_temp.contre('k4', 'tab', 43000); select pg_temp.contre('k4_e', 'arm', 40000);
select is((select string_agg((d ->> 'numero') || ' ' || (d ->> 'du_millimes'), ', ') from jsonb_array_elements(pg_temp.rendre('k4_e_e') -> 'dettes') d), (pg_temp.c('k4_e_e')).numero || ' 40000, ' || (pg_temp.c('k4_e')).numero || ' 43000, ' || (pg_temp.c('k4')).numero || ' 107000', 'trois dettes, la plus proche d''abord');
select pg_temp.rapporte('k4_e_e', 170000, 'especes');
select is(pg_temp.doit('k4_e_e') || ' / ' || pg_temp.doit('k4_e') || ' / ' || pg_temp.doit('k4'), '0 ; deduit 170000 / 0 / 20000', '40, puis 43, puis 87 : il doit encore 20');

-- Le reste d'un avoir ne sort pas en argent à travers un échange ; et pas d'avoir de quelques millimes, que rien ne porterait.
reset role; select pg_temp.vendre('k5'), pg_temp.vendre('k6', 'echeance', 500); select pg_temp.par_avoir('k5', 107000); select tests.connecte('proprio_a');
select pg_temp.contre('k5', 'cable', 0);
select is(tests.refus($$ select pg_temp.rapporte('k5_e', 107000, 'especes') $$), 'mode : Il a réglé avec un avoir : rendez-lui 107,000 TND en avoir', 'payé avec un avoir, échangé, rapporté : toujours un avoir');
select is(tests.refus($$ select pg_temp.rapporte('k5_e', 107000, 'avoir') $$), null, 'en avoir, oui');
select is(tests.refus($$ select pg_temp.rapporte('k6', 107000, 'avoir') $$), 'mode : Il ne reste que 0,500 TND à lui rendre : trop peu pour un avoir, rendez-les en espèces', '500 millimes en avoir : aucun code n''était fait');
select is(tests.refus($$ select pg_temp.rapporte('k6', 107000, 'especes') $$), null, 'en espèces, oui');
-- Seul un avoir est entré, et il en revient moins d'un dinar : ni code, ni refus sans issue ; la petite monnaie sort.
reset role; select pg_temp.vendre('k7'), pg_temp.vendre('k8', 'cod'), pg_temp.vendre('k10'); select pg_temp.par_avoir('k7', 1000); update public.commandes set mode_paiement = 'cod', statut_paiement = 'paye' where id = tests.id('k8'); select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.rapporte('k7', 106500, 'avoir') $$), 'mode : Il ne reste que 0,500 TND à lui rendre : trop peu pour un avoir, rendez-les en espèces', 'un reste d''avoir de 500 millimes : pas de code');
select is(tests.refus($$ select pg_temp.rapporte('k7', 106500, 'especes') $$), null, 'en espèces, oui');
select is(tests.refus($$ select pg_temp.rapporte('k10', 107001, 'avoir') $$), 'montant : On ne rend pas plus que la commande : 107,000 TND au plus', 'un millime de trop et rien de reçu : pas « rendez-les en espèces », qui se refusait aussi');
select is(tests.refus($$ select pg_temp.rapporte('k8', 500, 'avoir') $$), 'mode : 0,500 TND : trop peu pour un avoir, rendez-les en espèces', 'payée à la livraison : le client repartait avec un avoir sans code');
-- Payée à la livraison, une première pièce déjà rendue trop cher : l'échange de l'autre ne fait pas sortir plus que la vente.
reset role; select pg_temp.deux('k9', 0); update public.commandes set mode_paiement = 'cod', statut_paiement = 'paye' where id = tests.id('k9'); select tests.connecte('proprio_a');
select public.gestion_retour_client(tests.id('A'), (pg_temp.c('k9')).numero, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('k9_l'), 'quantite', 1, 'remettre', true)), 'defaut', null, 180000, 'especes');
select is(tests.refus($$ select pg_temp.echange('k9', 'especes') $$), 'mode : On ne rend pas plus que la commande : il n''en reste que 34,000 TND. Choisissez « Le client laisse la différence »', '180 rendus pour une pièce de 107 : l''écart de 57 ne sort plus');
select is(tests.refus($$ select pg_temp.echange('k9', 'aucun') $$), null, 'sans rien rendre, l''échange se fait');
select is((pg_temp.c('k9')).rembourse_millimes, 180000::bigint, 'et rien de plus n''est sorti');

-- Un échange avec sa livraison : 43 de pièces et 6 de port, à régler plus tard. Le tableau revient pour 150 : 49 déduits, 101 rendus.
reset role; select pg_temp.vendre('k2');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"'), (tests.id('A'), 'catalogue.tva_defaut', '"19"')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select pg_temp.regle('k2', 107000);
select pg_temp.retient('k2', public.gestion_echanger(tests.id('A'), (pg_temp.c('k2')).numero, gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('k2_l'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('tab'), 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{}', false, 43000, 0) ->> 'numero');
reset role; update public.commandes set frais_livraison_millimes = 6000, total_millimes = 49000 where id = tests.id('k2_e'); select tests.connecte('proprio_a');
create temp table fk as select public.gestion_faire_facture(tests.id('A'), (pg_temp.c('k2')).numero) ->> 'numero' as origine, public.gestion_faire_facture(tests.id('A'), (pg_temp.c('k2_e')).numero) ->> 'numero' as echange;
select pg_temp.rapporte('k2_e', 150000, 'virement');
select is(pg_temp.doit('k2_e'), '0 ; virement 150000 dont 49000 déduits', '49 déduits, 101 sortis');
create function pg_temp.a_faire(p_nom text) returns text language sql as $$
  select string_agg((a ->> 'montant_millimes') || ' dont ' || (a ->> 'deduit_millimes') || ' déduits, ' || (a ->> 'mode'), ' ; ') from jsonb_array_elements(public.gestion_facture_commande(tests.id('A'), (pg_temp.c(p_nom)).numero) -> 'a_faire') a $$;
select is(pg_temp.a_faire('k2_e') || ' / ' || pg_temp.a_faire('k2'), '43000 dont 43000 déduits, virement / 107000 dont 6000 déduits, virement', 'les 6 de port se déduisent sur l''avoir de la vente d''origine');
reset role;
create function pg_temp.dernier_rendu(p_nom text) returns uuid language sql stable security definer as $$ select r.id from public.commande_remboursements r where r.commande_id = tests.id(p_nom) order by r.created_at desc limit 1 $$;
grant execute on function pg_temp.dernier_rendu(text) to authenticated;
select tests.connecte('proprio_a');
create temp table av as select public.gestion_faire_avoir(tests.id('A'), (pg_temp.c('k2')).numero, pg_temp.dernier_rendu('k2_e'), null, null) ->> 'numero' as origine, public.gestion_faire_avoir(tests.id('A'), (pg_temp.c('k2_e')).numero, pg_temp.dernier_rendu('k2_e'), null, null) ->> 'numero' as echange;
reset role;
select is((select string_agg(f.total_millimes || ' ' || (f.contenu #>> '{rendu,mode}') || ' ' || (f.contenu #>> '{rendu,deduit_millimes}'), ' / ' order by f.total_millimes) from public.factures f, av where f.boutique_id = tests.id('A') and f.numero in (av.origine, av.echange)),
  '43000 deduit 43000 / 107000 virement 6000', 'les deux avoirs disent 43 déduits, puis 6 déduits et 101 par virement');
select is((select string_agg(c.deduit_millimes::text, ' ' order by c.numero) from public.commandes c
             where c.deduit_millimes is distinct from (select coalesce(sum(d.millimes), 0) from public.commande_remboursements r cross join lateral private.deductions_de(r) d where d.commande_id = c.id)), null, 'sur chaque commande, la somme déduite est celle des remboursements');
select throws_ok($$ update public.commande_remboursements set deduit_millimes = 0, mode = 'especes' where commande_id = tests.id('q_e') and deduit_millimes > 0 $$, '23514', null, 'ce qui est déduit ne se corrige pas après coup');
-- Ce que chaque avoir dit : 47 déduits sur la vente d'origine, où il les devait ; les 43 de l'échange, réglés, ressortent.
select is(private.deduit_de(tests.id('A'), pg_temp.dernier_rendu('u_e'), tests.id('u_e')) || ' / ' || private.deduit_de(tests.id('A'), pg_temp.dernier_rendu('u_e'), tests.id('u')), '0 / 47000', 'l''avoir de l''échange : 43 rendus ; celui de la vente : 47 déduits, 60 rendus');
select is(private.deduit_de(tests.id('A'), pg_temp.dernier_rendu('k3_e'), tests.id('k3_e')) || ' / ' || private.deduit_de(tests.id('A'), pg_temp.dernier_rendu('k3_e'), tests.id('k3')), '43000 / 107000', 'plus de déduit que la pièce ne vaut là-bas : le reste sur l''échange, 150 en tout');

-- ---------------------------------------------------------------------
-- Les chiffres de la boutique : ce qui se déduit n'est pas de l'argent qui sort
-- ---------------------------------------------------------------------
-- Vendu il y a quarante jours, rien de réglé ; échangé au même prix, et la pièce de l'échange revient aujourd'hui : tout se
-- déduit sur la vente. Aucun dinar n'a bougé, dans aucun des deux mois (« Aujourd'hui : -107,000 »).
select pg_temp.vendre('z1');
update public.commandes set livree_at = now() - interval '40 days', created_at = now() - interval '41 days' where id = tests.id('z1');
-- Les lignes du tableau de bord (lib/gestion/tableau.ts) : reçu, rendu, et ce qui s'est déduit d'une vente d'un autre mois.
create function pg_temp.mois(p_depuis interval, p_jusqua interval) returns text language sql stable security definer as $$
  select 'reçu ' || ((a ->> 'recu_millimes')::bigint + (a ->> 'rembourse_millimes')::bigint - (a ->> 'par_avoir_millimes')::bigint - (a ->> 'deduit_ici_millimes')::bigint - (a ->> 'remis_livreur_millimes')::bigint)
      || ' ; rendu ' || ((a ->> 'rembourse_millimes')::bigint - (a ->> 'rendu_avoir_millimes')::bigint - (a ->> 'deduit_millimes')::bigint - (a ->> 'remis_livreur_millimes')::bigint)
      || ' ; ailleurs ' || ((a ->> 'deduit_ici_millimes')::bigint - (a ->> 'deduit_millimes')::bigint) || ' ; livré ' || (a ->> 'livre_millimes')
    from private.argent_livre(tests.id('A'), now() - p_depuis, now() - p_jusqua, null) a $$;
create function pg_temp.recu(p_nom text) returns bigint language sql stable security definer as $$ select private.encaisse_de(pg_temp.c(p_nom)) $$;
create temp table avant as select pg_temp.mois('50 days', '30 days') as ancien, private.argent_livre(tests.id('A'), now() - interval '1 day', null, null) as jour,
  (private.au_magasin(tests.id('A'), null, (now() at time zone 'Africa/Tunis')::date - 29) #>> '{0,trente_millimes}')::bigint as magasin;
select tests.connecte('proprio_a');
create temp table client_avant as select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) -> 'chiffres' as x, (public.gestion_aujourdhui(tests.id('A')) #>> '{journee,livrees_millimes}')::bigint as jour;
select is(tests.refus($$ select pg_temp.echange('z1', null, 'cable', 0) $$), null, 'échangé au même prix, quarante jours après');
select is(tests.refus($$ select pg_temp.rapporte('z1_e', 107000, 'especes') $$), null, 'puis rapporté');
select is(pg_temp.dette('z1') || ' / ' || pg_temp.dette('z1_e'), '0 en_attente ; déduit 107000 ; reçu 0 / 0 en_attente ; déduit 0 ; reçu 0', 'tout est déduit sur la vente');
reset role;
select is(pg_temp.recu('z1') || ' ' || pg_temp.recu('z1_e'), '0 0', 'rien n''est entré, sur l''une ni sur l''autre');
select is((select ancien from avant), 'reçu 0 ; rendu 0 ; ailleurs 0 ; livré 107000', 'le mois de la vente, avant : 107 livrés, à régler');
select is(pg_temp.mois('50 days', '30 days'), 'reçu 0 ; rendu 0 ; ailleurs 107000 ; livré 107000', 'après : toujours rien de reçu, 107 déduits');
select is((select ((a ->> 'recu_millimes')::bigint + (a ->> 'rembourse_millimes')::bigint - (a ->> 'deduit_ici_millimes')::bigint) - ((jour ->> 'recu_millimes')::bigint + (jour ->> 'rembourse_millimes')::bigint - (jour ->> 'deduit_ici_millimes')::bigint)
                  || ' ' || ((a ->> 'rembourse_millimes')::bigint - (a ->> 'deduit_millimes')::bigint) - ((jour ->> 'rembourse_millimes')::bigint - (jour ->> 'deduit_millimes')::bigint)
             from avant, private.argent_livre(tests.id('A'), now() - interval '1 day', null, null) a), '0 0', 'ni aujourd''hui : rien reçu en moins, rien rendu');
select is((private.au_magasin(tests.id('A'), null, (now() at time zone 'Africa/Tunis')::date - 29) #>> '{0,trente_millimes}')::bigint, (select magasin from avant), 'la caisse du magasin non plus : « Sur 30 jours » ne baisse pas');
select tests.connecte('proprio_a');
select is((public.gestion_aujourdhui(tests.id('A')) #>> '{journee,livrees_millimes}')::bigint, (select jour from client_avant), '« Aujourd''hui » ne bouge pas');
select is((select concat_ws(' ', (c ->> 'encaisse')::bigint - (x ->> 'encaisse')::bigint, (c ->> 'rembourse')::bigint - (x ->> 'rembourse')::bigint, (c ->> 'deduit')::bigint - (x ->> 'deduit')::bigint)
             from client_avant, (select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) -> 'chiffres' as c) y), '0 0 107000', 'sa fiche : rien de gardé en moins, rien de rendu, 107 déduits');
select is((select jsonb_agg(jsonb_build_array(d ->> 'numero' = (pg_temp.c('z1_e')).numero, d -> 'montant_millimes')) from jsonb_array_elements(public.gestion_retours_commande(tests.id('A'), (pg_temp.c('z1')).numero) -> 'deduits_depuis') d),
  '[[true, 107000]]'::jsonb, 'le reçu de la vente dit d''où vient la déduction');
select is(public.gestion_retours_commande(tests.id('A'), (pg_temp.c('z1_e')).numero) -> 'deduits_depuis', '[]'::jsonb, 'l''échange, lui, n''en a pas');
-- Le fichier du comptable : « rendu » est de l'argent sorti, « déduit » se dit à part.
create temp table exporte as select l from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) l;
create function pg_temp.ligne(p_nom text) returns text language sql stable as $$
  select concat_ws(' ', coalesce(l ->> 'deduit', '-'), coalesce(l ->> 'rendu', '-'), case when l ->> 'rendu_le' is null then 'jamais' else 'daté' end) from exporte where l ->> 'numero' = (pg_temp.c(p_nom)).numero $$;
select is(pg_temp.ligne('z1') || ' / ' || pg_temp.ligne('z1_e') || ' / ' || pg_temp.ligne('a'), '107000 - jamais / - - jamais / 57000 - jamais', 'export : déduits, jamais rendus');
select is(pg_temp.ligne('l') || ' / ' || pg_temp.ligne('f'), '47000 60000 daté / - 57000 daté', 'une part déduite, l''autre rendue ; payée à la livraison, tout est rendu');
reset role;
select is((select string_agg(distinct j.mode, ' ' order by j.mode) from private.tva_journal(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 1, (now() at time zone 'Africa/Tunis')::date, null) j where j.commande_id = tests.id('l') and j.retour),
  'deduit_avoir', 'le journal de TVA ne dit pas « rendu en avoir » pour toute la somme');

-- Payée à la livraison, mais toute réglée avec un avoir : aucun dinar n'est entré, il redevient un avoir.
select pg_temp.vendre('z2', 'cod'), pg_temp.vendre('z3', 'cod');
select pg_temp.par_avoir('z2', 107000), pg_temp.par_avoir('z3', 40000);
update public.commandes set mode_paiement = 'cod', statut_paiement = 'paye' where id in (tests.id('z2'), tests.id('z3'));
select tests.connecte('proprio_a');
select is(pg_temp.rendre('z2'), '{"du_millimes": 0, "dettes": [], "recu_millimes": 107000, "argent_millimes": 0, "plafond_millimes": 107000}'::jsonb, 'l''écran le sait : rien en argent');
select is(tests.refus($$ select pg_temp.rapporte('z2', 107000, 'especes') $$), 'mode : Il a réglé avec un avoir : rendez-lui 107,000 TND en avoir', 'pas d''espèces pour un avoir');
select is(tests.refus($$ select pg_temp.rapporte('z2', 107000, 'avoir') $$), null, 'un avoir, oui');
select is(tests.refus($$ select pg_temp.rapporte('z3', 107001, 'especes') $$), 'montant : On ne rend pas plus que la commande : 107,000 TND au plus', 'la moitié en avoir : toute la vente au plus');
select is(tests.refus($$ select pg_temp.rapporte('z3', 107000, 'especes') $$), null, 'et comme avant, la boutique choisit');
reset role;
select ok(not has_function_privilege('authenticated', 'private.verrouille_famille(uuid, text)', 'execute') and not has_function_privilege('authenticated', 'private.deduit_des_rendus(public.commandes)', 'execute')
       and not has_function_privilege('authenticated', 'private.encaisse_de(public.commandes)', 'execute'), 'ces calculs restent à la base');

select * from finish();
rollback;
