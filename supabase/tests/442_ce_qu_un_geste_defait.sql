-- =====================================================================
-- 442 · Défaire une annulation : pas quand l'argent est reparti, et la demande du client revient ;
--       un retrait au magasin n'a coûté aucune course (…_ce_qu_un_geste_defait)
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text; v_message text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint, v_message = message_text;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice : ' || v_message) end;
end;
$$;
grant execute on function tests.indice(text) to authenticated;

create function pg_temp.partie(p_nom text, p_mode text default 'cod', p_livraison text default 'domicile') returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, statut_paiement, mode_livraison, transporteur,
                                total_millimes, created_at, confirmee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'confirmee', p_mode::public.mode_paiement,
          case when p_mode = 'konnect' then 'paye' else 'en_attente' end::public.statut_paiement, p_livraison, case when p_livraison = 'domicile' then 'Slah' end, 60000, now() - interval '2 days', now() - interval '1 day');
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
$$;
select pg_temp.partie('en_ligne', 'konnect'), pg_temp.partie('refus_en_ligne', 'konnect'), pg_temp.partie('gardee', 'konnect'), pg_temp.partie('plus_voulue'), pg_temp.partie('a_annuler'), pg_temp.partie('retrait', 'cod', 'retrait'), pg_temp.partie('jamais_venu', 'cod', 'retrait');
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.statut(p_nom text) returns text language sql stable security definer as $$ select statut || ' ' || statut_paiement from public.commandes where id = tests.id(p_nom) $$;
create function tests.raison(p_nom text) returns text language sql stable security definer as $$ select private.geste_a_defaire(boutique_id, c) ->> 'raison' from public.commandes c where id = tests.id(p_nom) $$;
create function tests.demande(p_nom text) returns text language sql stable security definer as $$
  select coalesce(issue, 'ouverte') || case when traitee_le is null then '' else ' traitée' end from public.commande_demandes where commande_id = tests.id(p_nom) $$;
grant execute on function tests.num(text), tests.statut(text), tests.raison(text), tests.demande(text) to authenticated;
insert into public.commande_demandes (boutique_id, commande_id, genre, voie) values (tests.id('A'), tests.id('plus_voulue'), 'plus_voulue', 'suivi'), (tests.id('A'), tests.id('a_annuler'), 'a_annuler', 'suivi');
create temp table avant as select public.gestion_bilan_mois(tests.id('A')) as b where false;
grant all on avant to authenticated;
select tests.connecte('proprio_a');
insert into avant select public.gestion_bilan_mois(tests.id('A'));

-- ---------------------------------------------------------------------
-- 1. Son paiement en ligne est rendu : la commande ne repart plus
-- ---------------------------------------------------------------------
select public.gestion_annuler_partie(tests.id('A'), tests.num('en_ligne'), 'expediee', 'client', 'revenu', null);
select public.gestion_refuser(tests.id('A'), tests.num('refus_en_ligne'), 'expediee', 'client', 'Plus d''argent');
select public.gestion_annuler_partie(tests.id('A'), tests.num('gardee'), 'expediee', 'client', 'revenu', null);
select public.gestion_paiement_rembourse(tests.id('A'), tests.num(n)) from unnest('{en_ligne,refus_en_ligne}'::text[]) n;
select is(tests.raison('en_ligne'), 'Son paiement en ligne a été rendu au client.', 'annulée en route, puis remboursée : la fiche dit pourquoi elle ne repart pas');
select is(tests.raison('refus_en_ligne'), 'Son paiement en ligne a été rendu au client.', 'refusée, puis remboursée : pareil');
select is(tests.indice($$ select public.gestion_defaire_geste(tests.id('A'), tests.num('en_ligne')) $$), 'defaire', '« Défaire » est refusé');
select is(tests.indice($$ select public.gestion_defaire_geste(tests.id('A'), tests.num('refus_en_ligne')) $$), 'defaire', 'sur un refus aussi');
select is(tests.statut('en_ligne'), 'annulee rembourse', 'elle reste annulée, son argent rendu');
select is(public.gestion_defaire_geste(tests.id('A'), tests.num('gardee')), 'expediee', 'payée et pas encore remboursée : une erreur se défait toujours');
select is(tests.statut('gardee'), 'expediee paye', 'et elle reste payée');

-- ---------------------------------------------------------------------
-- 2. La demande que l'annulation avait acceptée attend de nouveau
-- ---------------------------------------------------------------------
select public.gestion_annuler_partie(tests.id('A'), tests.num(n), 'expediee', 'client', 'revenu', null) from unnest('{plus_voulue,a_annuler}'::text[]) n;
select is(tests.demande('plus_voulue'), 'acceptee traitée', '« je n''en veux plus », puis annulée : acceptée');
select is(tests.demande('a_annuler'), 'acceptee traitée', '« annulez-la » aussi');
select public.gestion_defaire_geste(tests.id('A'), tests.num(n), 'annulee') from unnest('{plus_voulue,a_annuler}'::text[]) n;
select is(tests.demande('plus_voulue'), 'ouverte', 'l''annulation défaite, sa demande attend de nouveau');
select is(tests.demande('a_annuler'), 'ouverte', 'l''autre aussi : son suivi ne dit pas « c''est fait »');
select ok(public.gestion_suites(tests.id('A'))::text like '%' || tests.num('plus_voulue') || '%', '« Aujourd''hui » la montre de nouveau');

-- ---------------------------------------------------------------------
-- 3. Un retrait au magasin n'a coûté aucune course
-- ---------------------------------------------------------------------
select public.gestion_annuler_partie(tests.id('A'), tests.num('retrait'), 'expediee', 'autre', 'revenu', 'Erreur de prix');
select public.gestion_refuser(tests.id('A'), tests.num('jamais_venu'), 'expediee', 'client', 'Jamais venu');
create function pg_temp.plus(p_cle text) returns integer language sql as $$ select (public.gestion_bilan_mois(tests.id('A')) ->> p_cle)::int - (select (b ->> p_cle)::int from avant) $$;
select is(pg_temp.plus('annulees_parties'), 1, 'annulées en route : celle que le livreur portait, pas le retrait');
select is(pg_temp.plus('refusees'), 1, 'refusées : pas la commande jamais retirée au magasin');
select is(tests.statut('jamais_venu'), 'refusee en_attente', '… qui est pourtant bien notée');
select is(pg_temp.plus('annulees_perdues'), 0, 'aucune perdue');
reset role;
select ok(not has_function_privilege('authenticated', 'private.geste_a_defaire(uuid, public.commandes)', 'execute'), 'une fonction interne ne s''appelle pas');

select * from finish();
rollback;
