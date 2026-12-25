-- =====================================================================
-- 440 · Un colis annulé en route : sa course chez le livreur, et ce que le client en lit (Nadia N108, N109 ; clients N066)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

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
grant execute on function tests.indice(text) to anon, authenticated, service_role;

create function tests.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
grant execute on function tests.auj() to authenticated;
create function pg_temp.colis(p_nom text, p_total bigint, p_statut text, p_client text default 'fiche_client_a') returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, mode_livraison, transporteur,
                                total_millimes, created_at, confirmee_at, expediee_at, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id(p_client), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', p_statut::public.statut_commande, 'cod', 'domicile', 'Slah', p_total,
          now() - interval '20 days', now() - interval '19 days', now() - interval '18 days', case when p_statut = 'livree' then now() end, case when p_statut = 'livree' then now() end)
$$;
select pg_temp.colis('livree', 100000, 'livree'), pg_temp.colis('livree2', 50000, 'livree'), pg_temp.colis('revenue', 60000, 'expediee'), pg_temp.colis('perdue', 60000, 'expediee'), pg_temp.colis('voulue', 60000, 'expediee'), pg_temp.colis('mots', 60000, 'expediee');
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.dite(p_nom text) returns jsonb language sql stable security definer as $$ select private.annulation_dite(c) from public.commandes c where c.id = tests.id(p_nom) $$;
grant execute on function tests.num(text), tests.dite(text) to authenticated;
create function pg_temp.annule(p_nom text, p_cause text, p_colis text, p_motif text default null) returns void language sql as $$
  select public.gestion_annuler_partie(tests.id('A'), tests.num(p_nom), 'expediee', p_cause, p_colis, p_motif) $$;
create function pg_temp.e() returns jsonb language sql as $$ select public.gestion_encaissements(tests.id('A')) $$;
create function pg_temp.sans_encaisser() returns text[] language sql as $$
  select array_agg(distinct (x ->> 'numero') || ' ' || (x ->> 'motif')) from jsonb_path_query(pg_temp.e(), '$.**.sans_encaisser[*]') x $$;

-- ---------------------------------------------------------------------
-- 1. Ce qu'il lit
-- ---------------------------------------------------------------------
insert into public.commande_demandes (boutique_id, commande_id, genre) values (tests.id('A'), tests.id('voulue'), 'plus_voulue');
select tests.connecte('proprio_a');
select lives_ok($$ select pg_temp.annule('revenue', 'autre', 'revient', 'Adresse introuvable') $$, 'annulée en route, le colis revient');
select is(tests.dite('revenue'), '{"par": "boutique", "partie": true, "cause": null, "motif": "Adresse introuvable", "revenu": false, "au_suivi": false}'::jsonb, 'il peut encore arriver chez lui : la page dira de le refuser');
select lives_ok($$ select public.gestion_colis_revenu(tests.id('A'), tests.num('revenue')) $$, 'puis « Colis revenu »');
select is(tests.dite('revenue') ->> 'revenu', 'true', '… et elle ne le dit plus');
select lives_ok($$ select pg_temp.annule('perdue', 'perdue', 'revient') $$, 'abîmée en route, et en chemin vers la boutique');
select is(tests.dite('perdue') ->> 'cause', 'perdue', '« perdu ou abîmé en route » : la raison choisie, même si le colis revient');
select lives_ok($$ select pg_temp.annule('voulue', 'client', 'revenu') $$, 'il n''en voulait plus');
select is(tests.dite('voulue') - 'motif', '{"par": "demande", "partie": true, "cause": "plus_voulue", "revenu": true, "au_suivi": false}'::jsonb, 'à sa demande, et pas « la boutique l''a annulée »');
reset role;
select is((select issue from public.commande_demandes where commande_id = tests.id('voulue') and genre = 'plus_voulue'), 'acceptee', '« je n''en veux plus » est accepté, pas « classé »');

-- ---------------------------------------------------------------------
-- 2. Sa course
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_colis_perdu(tests.id('A'), tests.num('perdue')) $$, 'finalement elle ne reviendra pas');
select is(pg_temp.sans_encaisser(), (select array_agg(tests.num(n) || ' annule' order by tests.num(n)) from unnest('{revenue,voulue}'::text[]) n), 'les deux colis annulés en route se cochent dans son versement ; pas celui qu''il a perdu');
create temp table avant as select public.gestion_bilan_mois(tests.id('A'), tests.auj()) as b;
select is((select b ->> 'annulees_parties' || ' ' || (b ->> 'annulees_comptees') from avant), '3 0', 'trois annulées en route, aucune course comptée');
create temp table v as select (public.gestion_enregistrer_versement(tests.id('A'), 'Slah', array[tests.num('livree'), tests.num('revenue')], 86000, tests.auj(), null, null, 7000) ->> 'id')::uuid as id;
select is(pg_temp.sans_encaisser(), array[tests.num('voulue') || ' annule'], 'comptée, elle ne se propose plus');
reset role;
select results_eq($$ select i.nom, p.montant, p.frais, p.manque from public.versements x cross join lateral private.parts_du_versement(x) p join tests.ids i on i.id = p.commande_id where x.id = (select id from v) order by 1 $$,
  $$ values ('livree'::text, 100000::bigint, 7000::bigint, 0::bigint), ('revenue', 0, 7000, 0) $$, 'sept dinars chacun ; rien encaissé sur la commande annulée');
select tests.connecte('proprio_a');
select is((public.gestion_bilan_mois(tests.id('A'), tests.auj()) ->> 'annulees_comptees')::int, 1, 'le mois en argent ne la réclame plus');
select is((public.gestion_bilan_mois(tests.id('A'), tests.auj()) #>> '{livreurs,garde_millimes}')::bigint, 14000::bigint, 'et compte ses deux courses');
select is((public.gestion_chiffres_periode(tests.id('A'), tests.auj(), tests.auj()) #>> '{argent,dont_frais_millimes}')::bigint, 14000::bigint, 'le tableau de bord aussi');

-- ---------------------------------------------------------------------
-- 3. Un mot de la boutique, à qui n'a ni compte ni e-mail
-- ---------------------------------------------------------------------
reset role;
update public.commandes set client_id = tests.id('fiche_invite_a'), contact_email = null where id = tests.id('mots');
update public.clients set email = null where id = tests.id('fiche_invite_a');
create function pg_temp.regle(p_cle text, p_valeur jsonb) returns void language sql as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
select pg_temp.regle('commande.messages_client', '"sms"');
select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_ecrire_au_client(tests.id('A'), tests.num('mots'), 'Bonjour') $$), 'adresse', 'réglage éteint : appelez-le');
reset role;
select pg_temp.regle('commande.messages_reponse', 'true');
select tests.connecte('proprio_a');
select is(public.gestion_prevenir(tests.id('A'), tests.num('mots')) ->> 'reponse_par', 'sms', 'allumé : la fiche propose de lui écrire');
select is(public.gestion_ecrire_au_client(tests.id('A'), tests.num('mots'), 'Êtes-vous là demain ?') ->> 'telephone', 'sms', 'son message part par SMS');
reset role;
select is((select canal || ' ' || (detail ->> 'reponse') from public.messages_commandes where commande_id = tests.id('mots') and evenement = 'reponse'), 'sms Êtes-vous là demain ?', 'avec ses mots');
select is(private.vue_du_suivi(tests.id('A'), tests.id('mots')) ->> 'reponse_ou', 'telephone', 'et le suivi dit où les lire');
update public.commandes set contact_email = 'invite@exemple.test' where id = tests.id('mots');
select tests.connecte('proprio_a');
select is(public.gestion_prevenir(tests.id('A'), tests.num('mots')) ->> 'reponse_par', null, 'une adresse e-mail : rien par SMS');
reset role;
select ok(not has_function_privilege('authenticated', 'private.reponse_au_telephone(public.commandes)', 'execute'), 'une fonction interne ne s''appelle pas');

select * from finish();
rollback;
