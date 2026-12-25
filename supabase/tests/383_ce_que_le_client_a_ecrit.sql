-- =====================================================================
-- 383 · Ce que le client a écrit lui revient, et le SAV demande ce qu'il
--       souhaite (…135905)
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

create function tests.ligne(p_commande text) returns uuid language sql security definer set search_path = '' as $$
  select id from public.commande_lignes where commande_id = tests.id(p_commande)
$$;
create function tests.numero(p_commande text) returns text language sql security definer set search_path = '' as $$
  select numero from public.commandes where id = tests.id(p_commande)
$$;
create function tests.telephone(p_commande text) returns text language sql security definer set search_path = '' as $$
  select contact_telephone from public.commandes where id = tests.id(p_commande)
$$;
create function tests.ma_commande() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.mes_commandes(tests.id('A'), 20)) x where x ->> 'numero' = tests.numero('commande_a')
$$;
create function tests.demande(p_souhait text) returns jsonb language sql as $$
  select public.sav_demander(tests.id('A'), tests.numero('commande_a'), tests.ligne('commande_a'), null, 'La roue avant est cassée depuis hier', 1, p_souhait)
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- La précision écrite à la commande
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select ok(tests.ma_commande() ? 'note_client', 'la clé est là même sans mot');
select is(tests.ma_commande() ->> 'note_client', null, 'rien d''écrit : rien à montrer');

reset role;
update public.commandes set note_client = 'Code du portail 4512, sonnez chez Amira', note_interne = 'Client difficile' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(tests.ma_commande() ->> 'note_client', 'Code du portail 4512, sonnez chez Amira', 'le client retrouve dans son compte le mot qu''il a écrit');
select ok(tests.ma_commande()::text not like '%Client difficile%', 'jamais la note de l''équipe');

reset role; select tests.connecte('client_ab');
select ok(public.mes_commandes(tests.id('A'), 20)::text not like '%4512%', 'un autre client ne le lit pas');

reset role; select tests.service();
select ok(public.suivre_commande(tests.id('A'), tests.numero('commande_a'), tests.telephone('commande_a'))::text like '%' || tests.numero('commande_a') || '%',
  'le suivi par numéro et téléphone trouve la commande');
select ok(public.suivre_commande(tests.id('A'), tests.numero('commande_a'), tests.telephone('commande_a'))::text not like '%4512%',
  'mais ne montre pas ce mot : il peut dire un code de porte');

-- ---------------------------------------------------------------------
-- Ce que le client souhaite
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav');
update public.commandes set statut = 'livree', livree_at = now() - interval '2 days' where id = tests.id('commande_a');

select tests.anonyme();
select throws_ok($$ select tests.demande('echange') $$, '42501', null, 'un visiteur ne demande rien : la nouvelle version est fermée aussi');
reset role; select tests.connecte('client_a');
select throws_like($$ select tests.demande('un geste') $$, '%Choisissez une réparation, un échange ou un remboursement%', 'un souhait inconnu : dit en clair');
select is(tests.demande('echange') ->> 'numero', 'SAV-00001', 'la demande part avec son souhait');
select is(public.mes_sav(tests.id('A')) -> 0 ->> 'souhait', 'echange', 'le client retrouve ce qu''il a demandé');

reset role; select tests.connecte('proprio_a');
select is(public.gestion_sav(tests.id('A'), 'SAV-00001') ->> 'souhait', 'echange', 'la boutique le lit sur la fiche');
select is(public.gestion_liste_sav(tests.id('A'), 'nouvelles') -> 'demandes' -> 0 ->> 'souhait', 'echange', 'et dans la liste');
select is(public.gestion_export(tests.id('A'), 'sav') -> 0 ->> 'souhait', 'echange', 'et à l''export');
select lives_ok(format($$ select public.gestion_avancer_sav(%L, 'SAV-00001', 'nouvelle', 'en_cours') $$, tests.id('A')), 'elle prend la demande');
select lives_ok(format($$ select public.gestion_avancer_sav(%L, 'SAV-00001', 'en_cours', 'resolue', 'reparation', 'Roue changée') $$, tests.id('A')),
  'et la clôt autrement que souhaité : un souhait ne décide rien');

reset role; select tests.connecte('client_a');
select lives_ok(format($$ select public.sav_demander(%L, %L, %L, null, 'La roue a de nouveau lâché', 1) $$, tests.id('A'), tests.numero('commande_a'), tests.ligne('commande_a')),
  'sans souhait, comme avant : la vitrine d''avant la mise à jour marche encore');
select results_eq($$ select x ->> 'souhait' from jsonb_array_elements(public.mes_sav(tests.id('A'))) x where x ->> 'numero' = 'SAV-00002' $$,
  $$ values (null::text) $$, 'et rien n''est inventé');

reset role;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'sav_demander'), 1,
  'une seule fonction de ce nom : l''API sait laquelle appeler');

select * from finish();
rollback;
