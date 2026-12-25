-- =====================================================================
-- 356 · Un colis perdu n'est pas revenu ; un taux de confirmation dit ce
--       qu'il compte (alpha, Nadia N095 et N102d ; …_chiffres_qui_se_disent)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);
create function tests.t() returns jsonb language sql stable as $$ select public.gestion_tableau_de_bord(tests.id('A'), 7) -> 'courante' $$;
create function tests.p() returns jsonb language sql stable as $$ select public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1) $$;
create function tests.b() returns jsonb language sql stable as $$ select public.gestion_bilan_mois(tests.id('A')) $$;
create function tests.commande(p_nom text, p_statut text, p_d_emblee boolean default false) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, created_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 156000, 156000, now() - interval '2 hours');
  if p_statut = 'recue' then return; end if;
  if p_statut = 'annulee' then update public.commandes set statut = 'annulee' where id = tests.id(p_nom); return; end if;
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  if p_d_emblee then update public.commandes set confirmee_at = created_at where id = tests.id(p_nom); end if;
  if p_statut = 'confirmee' then return; end if;
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  update public.commandes set statut = 'refusee', refus_origine = 'livreur' where id = tests.id(p_nom);
end; $$;
grant execute on all functions in schema tests to authenticated;

select tests.connecte('proprio_a');
create temp table avant as select tests.t() as t, tests.p() as p, tests.b() as b;
select is((select (t ->> 'colis_perdus') || ' ' || (p ->> 'colis_perdus') || ' ' || (b ->> 'colis_perdus') from avant), '0 0 0', 'aucun colis perdu, nulle part');

select tests.commande('revenu', 'refusee'), tests.commande('perdu', 'refusee');
select is((tests.t() ->> 'refusees')::int - (select (t ->> 'refusees')::int from avant), 2, 'deux colis refusés');
reset role;
update public.commandes set colis_perdu_le = now() where id = tests.id('perdu');
select tests.connecte('proprio_a');
select is((tests.t() ->> 'colis_perdus')::int, 1, 'le tableau de bord dit celui qui est perdu');
select is((tests.p() ->> 'colis_perdus')::int, 1, 'sur une période choisie aussi');
select is((tests.b() ->> 'colis_perdus')::int, 1, 'et le mois en argent');
select is((tests.t() ->> 'refusees')::int - (select (t ->> 'refusees')::int from avant), 2, 'il reste un refus : le taux ne bouge pas');
select is((tests.b() ->> 'refusees')::int - (select (b ->> 'refusees')::int from avant), 2, 'dans le mois aussi');

-- Le taux de confirmation : sans ce qui était déjà confirmé en arrivant.
select tests.commande('appelee', 'confirmee'), tests.commande('saisie1', 'confirmee', true), tests.commande('saisie2', 'confirmee', true), tests.commande('perdue', 'annulee'), tests.commande('attend', 'recue');
select is((tests.t() ->> 'confirmees_d_emblee')::int - (select (t ->> 'confirmees_d_emblee')::int from avant), 2, 'deux saisies déjà confirmées : dites à part');
select is((tests.t() ->> 'taux_confirmation')::numeric,
  round(((tests.t() ->> 'confirmees')::numeric - (tests.t() ->> 'confirmees_d_emblee')::int) / ((tests.t() ->> 'recues')::int - (tests.t() ->> 'a_confirmer')::int - (tests.t() ->> 'confirmees_d_emblee')::int), 3),
  'le taux se refait avec les nombres de l''écran');
select is((tests.t() ->> 'confirmees')::int - (select (t ->> 'confirmees')::int from avant), 5, 'cinq confirmées en tout');

reset role; select tests.connecte('proprio_b');
select throws_ok($$ select tests.t() $$, '42501', null, 'une autre boutique ne lit pas ces chiffres');
select throws_ok($$ select tests.b() $$, '42501', null, 'ni ce mois');
reset role;
select * from finish();
rollback;
