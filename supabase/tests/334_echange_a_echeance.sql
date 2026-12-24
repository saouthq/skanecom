-- =====================================================================
-- 334 · Un échange sur une vente pas encore réglée (…_echange_a_echeance) :
--       l'écart se déduit de ce que le client doit, rien ne sort de la
--       caisse pour de l'argent jamais reçu. Échanger, annuler l'échange,
--       rapporter la pièce reçue.
-- =====================================================================
begin;
\ir outils.psql

select plan(29);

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
-- Ce qu'il doit encore, et ce qui a été rendu sur cette commande : « 50000 ; deduit 57000 ».
create function pg_temp.doit(p_nom text) returns text language sql stable security definer as $$
  select private.doit_encore(pg_temp.c(p_nom)) || coalesce(' ; ' || (select string_agg(r.mode || ' ' || r.montant_millimes, ', ' order by r.montant_millimes, r.mode) from public.commande_remboursements r where r.commande_id = tests.id(p_nom) and r.montant_millimes > 0), '') $$;
create function pg_temp.rapporte(p_nom text, p_montant bigint, p_mode text) returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), (pg_temp.c(p_nom)).numero, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_nom || '_l'), 'quantite', 1, 'remettre', true)), 'defaut', null, p_montant, p_mode) $$;

-- ---------------------------------------------------------------------
-- Échanger contre moins cher
-- ---------------------------------------------------------------------
select pg_temp.vendre('a'), pg_temp.vendre('b'), pg_temp.vendre('c'), pg_temp.vendre('d', 'echeance', 40000), pg_temp.vendre('f', 'cod'), pg_temp.vendre('g');
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.echange('a', 'especes') $$), 'mode : Il n''a encore rien réglé : déduisez-le de ce qu''il doit', 'rien reçu : pas d''espèces à rendre');
select is(tests.refus($$ select pg_temp.echange('a', 'virement') $$), 'mode : Il n''a encore rien réglé : déduisez-le de ce qu''il doit', 'ni de virement');
select is(tests.refus($$ select pg_temp.echange('a', 'avoir') $$), 'mode : Il n''a encore rien réglé : déduisez-le de ce qu''il doit', 'ni d''avoir : ce serait de l''argent qu''il n''a pas donné');
select is(pg_temp.doit('a'), '107000', 'refusé : rien n''a bougé');
select is(tests.refus($$ select pg_temp.echange('a', 'deduit') $$), null, 'déduit de ce qu''il doit : l''échange se fait');
select is(pg_temp.doit('a'), '50000 ; deduit 57000', 'il doit le prix de la pièce qu''il a en main, rien n''est sorti');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('a_e')).numero) #> '{lui,doit}', '{"du_millimes": 50000, "regle_millimes": 0, "par_avoir_millimes": 0}'::jsonb, 'l''écran de l''échange sait ce qu''il doit');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('a_e')).numero) #> '{lui,rendu,mode}', '"deduit"'::jsonb, 'et comment l''écart est rendu');
select is(tests.refus($$ select pg_temp.echange('g', 'aucun') $$), null, 'il laisse la différence : toujours possible');
select is(pg_temp.doit('g'), '107000', 'il doit alors toute la vente');

-- Réglé en partie : les deux se peuvent, comme pour un retour.
select is(tests.refus($$ select pg_temp.echange('d', 'virement') $$), null, 'il a déjà réglé 40 : de l''argent peut lui être rendu');

-- Payée à la livraison : rien à déduire, et tout se rend comme avant.
select is(tests.refus($$ select pg_temp.echange('f', 'deduit') $$), 'montant : C''est plus qu''il ne doit encore sur cette commande : 0,000 TND', 'vente payée : il ne doit rien, rien ne se déduit');
select is(tests.refus($$ select pg_temp.echange('f', 'especes') $$), null, 'ses 57 lui sont rendus en espèces');
select is(public.gestion_echange(tests.id('A'), (pg_temp.c('f_e')).numero) #> '{lui,doit}', 'null'::jsonb, 'l''écran ne parle pas de ce qu''il doit');

-- ---------------------------------------------------------------------
-- Rapporter la pièce reçue en échange
-- ---------------------------------------------------------------------
select matches(tests.refus($$ select pg_temp.rapporte('a_e', 50000, 'especes') $$), '^mode : La commande d''origine, ' || (pg_temp.c('a')).numero || ', n''est pas encore réglée. Notez-y d''abord 50,000 TND de règlement', 'la vente n''est pas réglée : pas d''argent non plus sur l''échange');
select matches(tests.refus($$ select pg_temp.rapporte('a_e', 50000, 'avoir') $$), '^mode : La commande d''origine', 'ni en avoir');
select is(tests.refus($$ select public.gestion_noter_reglement(tests.id('A'), array[(pg_temp.c('a')).numero], 'virement', 50000, current_date) $$), null, 'il règle ses 50');
select is(tests.refus($$ select pg_temp.rapporte('a_e', 50000, 'especes') $$), null, 'réglée : la pièce rapportée se rembourse');
select is(pg_temp.doit('a'), '0 ; deduit 57000', 'et il ne doit plus rien');
select is(tests.refus($$ select pg_temp.rapporte('f_e', 50000, 'especes') $$), null, 'vente payée : la pièce de l''échange se rembourse comme avant');

-- ---------------------------------------------------------------------
-- Annuler l'échange en gardant la pièce
-- ---------------------------------------------------------------------
select is(tests.refus($$ select pg_temp.echange('b', 'deduit') $$), null, 'un autre échange, 57 déduits');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('b_e')).numero, 'rendre', 50000, 'especes', null) $$), 'mode : Il n''a encore rien réglé : déduisez-le de ce qu''il doit', 'annulé, la pièce gardée : pas d''espèces pour de l''argent jamais reçu');
select is((pg_temp.c('b_e')).statut::text, 'livree', 'refusé : l''échange tient toujours');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('b_e')).numero, 'rendre', 60000, 'deduit', null) $$), 'montant : On ne rend pas plus que la commande : 50,000 TND au plus', 'pas plus que ce qu''il reste');
select is(tests.refus($$ select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('b_e')).numero, 'rendre', 50000, 'deduit', null) $$), null, 'déduit : l''échange s''annule');
select is(pg_temp.doit('b'), '0 ; deduit 50000, deduit 57000', 'il a tout rendu, il ne doit rien, rien n''est sorti');
reset role;
select matches((select string_agg(e.commentaire, ' ' order by e.created_at) from public.commande_evenements e where e.commande_id = tests.id('b')), ', 50,000 TND déduits de ce qu''il doit$', 'l''historique le dit');
-- Il reprend sa pièce : l'échange s'efface, il doit de nouveau tout.
select tests.connecte('proprio_a');
select is(tests.refus($$ select pg_temp.echange('c', 'deduit') $$), null, 'un dernier échange');
select public.gestion_annuler_echange(tests.id('A'), (pg_temp.c('c_e')).numero, 'comme_avant');
select is(pg_temp.doit('c'), '107000', 'annulé, il garde son câble : il doit de nouveau 107');
reset role;

select * from finish();
rollback;
