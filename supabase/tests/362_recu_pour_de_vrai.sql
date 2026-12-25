-- =====================================================================
-- 362 · « Reçu » : ni une traite qui attend sa date, ni les frais d'un livreur
--       pris pour un manque (alpha, Mourad R5 et R6 ; …_recu_pour_de_vrai)
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

create function tests.vente(p_nom text, p_total bigint, p_mode text default 'cod', p_transporteur text default null) returns void language sql security definer set search_path = '' as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, mode_livraison,
                                transporteur, total_millimes, livree_at, reglement_moyen, reglement_delai, echeance_le)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Mongi', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'livree', p_mode::public.mode_paiement, 'domicile',
          p_transporteur, p_total, now() - interval '1 hour', case when p_mode = 'echeance' then 'traite' end, case when p_mode = 'echeance' then 30 end, case when p_mode = 'echeance' then current_date + 30 end) $$;
create function tests.n(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
-- « reçu ou à porter / à porter / à régler ».
create function tests.argent() returns text language sql stable as $$
  select (a ->> 'recu_millimes') || ' / ' || (a ->> 'a_porter_millimes') || ' / ' || (a ->> 'a_regler_millimes') from (select public.gestion_tableau_de_bord(tests.id('A'), 7) -> 'argent' as a) x $$;
create function tests.regle(p_moyen text, p_montant bigint, p_a_encaisser date default null) returns uuid language sql volatile as $$
  select (public.gestion_noter_reglement(tests.id('A'), array[tests.n('mongi')], p_moyen, p_montant, (now() at time zone 'Africa/Tunis')::date, 'T-' || p_montant, null, 'cle-362-' || p_moyen || '-' || p_montant, p_a_encaisser) ->> 'id')::uuid $$;
create function tests.verse(p_transporteur text, p_noms text[], p_recu bigint, p_frais bigint) returns void language sql volatile as $$
  select public.gestion_enregistrer_versement(tests.id('A'), p_transporteur, array(select tests.n(x) from unnest(p_noms) x), p_recu, (now() at time zone 'Africa/Tunis')::date, null, null, p_frais) $$;
create temp table r (qui text primary key, id uuid); grant all on r to authenticated;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- La traite de Mongi : 3 250,000 à encaisser dans deux semaines
-- ---------------------------------------------------------------------
select tests.vente('mongi', 3250000, 'echeance');
select tests.connecte('proprio_a');
select is(tests.argent(), '0 / 0 / 3250000', 'livrée, tout est à régler');
insert into r select 'traite', tests.regle('traite', 3000000, (now() at time zone 'Africa/Tunis')::date + 16);
select is(tests.argent(), '3000000 / 3000000 / 250000', 'la traite est notée, mais elle attend : rien n''est entré');
select tests.regle('virement', 150000);
select is(tests.argent(), '3150000 / 3000000 / 100000', 'un virement, lui, est entré');
select tests.regle('cheque', 100000);
select is(tests.argent(), '3250000 / 3100000 / 0', 'un chèque se porte à la banque aussi, même sans date');
select is((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 1, (now() at time zone 'Africa/Tunis')::date) #>> '{argent,a_porter_millimes}')::bigint, 3100000::bigint, 'la période choisie le dit aussi');
select public.gestion_porter_en_banque(tests.id('A'), (select id from r where qui = 'traite'));
select is(tests.argent(), '3250000 / 100000 / 0', 'portée à la banque : elle est reçue');
select public.gestion_porter_en_banque(tests.id('A'), (select id from r where qui = 'traite'), false);
select is(tests.argent(), '3250000 / 3100000 / 0', 'cochée par erreur, puis remise : elle attend de nouveau');
select public.gestion_annuler_reglement(tests.id('A'), (select id from r where qui = 'traite'), 'impaye');
select is(tests.argent(), '250000 / 100000 / 3000000', 'impayée : elle redevient à régler');

-- ---------------------------------------------------------------------
-- Les frais d'un livreur, jamais notés : ce n'est pas un manque
-- ---------------------------------------------------------------------
reset role;
select tests.vente('c1', 100000, 'cod', 'First'), tests.vente('c2', 80000, 'cod', 'First'), tests.vente('c3', 60000, 'cod', 'First');
select tests.connecte('proprio_a');
create function pg_temp.trente() returns text language sql as $$
  select concat_ws(' / ', t ->> 'nombre', t ->> 'ecart_millimes', t ->> 'sans_frais', t ->> 'ecart_sans_frais_millimes', t ->> 'frais_millimes') from (select public.gestion_encaissements(tests.id('A')) -> 'trente_jours' as t) x $$;
create function pg_temp.retenu() returns text language sql as $$
  select concat_ws(' / ', a ->> 'retenu_millimes', a ->> 'dont_frais_millimes', a ->> 'retenu_sans_detail_millimes') from (select public.gestion_tableau_de_bord(tests.id('A'), 7) -> 'argent' as a) x $$;
select tests.verse('First', '{c1}', 91000, null);
select is(pg_temp.trente(), '1 / -9000 / 1 / -9000 / 0', '9,000 retenus, personne n''a dit pourquoi');
select is(pg_temp.retenu(), '9000 / 0 / 9000', 'le tableau de bord dit la même chose');
select tests.verse('First', '{c2}', 72000, 8000);
select is(pg_temp.trente(), '2 / -9000 / 1 / -9000 / 8000', 'le suivant a ses frais, le compte est bon : l''écart vient tout entier du premier');
select is(pg_temp.retenu(), '17000 / 8000 / 9000', 'au tableau : 8,000 de frais, 9,000 qu''on ne sait pas');
select tests.verse('First', '{c3}', 47000, 8000);
select is(pg_temp.trente(), '3 / -14000 / 1 / -9000 / 16000', 'il manque 5,000 au troisième : -14,000 dont -9,000 sans frais notés');
select is(pg_temp.retenu(), '30000 / 16000 / 9000', 'au tableau : 16,000 de frais, 9,000 qu''on ne sait pas, 5,000 qui manquent');

select * from finish();
rollback;
