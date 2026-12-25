-- =====================================================================
-- 244 · L'arrivée d'un commerçant (…_premiers_pas) : une boutique neuve
--       prévient d'office ; son propriétaire l'ouvre à son équipe seule
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice');
end;
$$;
create function tests.etat_a() returns text
language sql security definer set search_path = '' as $$ select statut::text from plateforme.boutiques where id = tests.id('A') $$;
create function tests.attente_a() returns text
language sql security definer set search_path = '' as $$ select message from plateforme.maintenances where boutique_id = tests.id('A') $$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- Une boutique créée par la console prévient d'office
-- ---------------------------------------------------------------------
insert into plateforme.administrateurs (user_id, role) values (tests.id('proprio_b'), 'super_admin') on conflict (user_id) do nothing;
select tests.service();
select ok(public.console_creer_boutique(tests.id('proprio_b'), 'neuve-244', 'Neuve', 'neuve-244.exemple.tn') is not null, 'la boutique se crée');
reset role;
select is((select jsonb_object_agg(r.cle, r.valeur) from public.reglages r join plateforme.boutiques b on b.id = r.boutique_id where b.slug = 'neuve-244'),
          '{"commande.courriel_equipe": true, "commande.courriels_client": true, "commande.annulation_client": true, "commande.prevenir_demande": true, "commande.rappel_equipe_jours": "2", "contact.adresse_visite": false}'::jsonb,
          'l''équipe est prévenue (et rappelée après deux jours ouvrés), la cliente aussi, elle peut annuler ; et l''adresse du siège n''est pas un magasin (…_promesses_de_la_boutique)');
select is((select count(*)::int from public.reglages r where r.boutique_id = tests.id('A') and r.cle = 'commande.courriel_equipe'), 0, 'celles qui existent gardent leurs réglages');
select is((select statut::text from plateforme.boutiques where slug = 'neuve-244'), 'en_preparation', 'elle naît en préparation');

-- ---------------------------------------------------------------------
-- Voir sa vitrine, avant l'ouverture au public
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'en_preparation' where id = tests.id('A');
select tests.connecte('lecture_a');
select is(tests.indice(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A'))), 'role', 'la lecture n''ouvre pas la vitrine');
reset role; select tests.connecte('proprio_b');
select is(tests.indice(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A'))), 'role', 'le propriétaire d''une autre boutique non plus');
reset role; select tests.anonyme();
select throws_ok(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A')), '42501', null, 'ni un visiteur');
select is(tests.etat_a(), 'en_preparation', 'rien n''a changé');

reset role; select tests.connecte('proprio_a');
select is(tests.indice(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A'))), null, 'son propriétaire l''ouvre');
select is(tests.etat_a(), 'active', 'elle est servie');
select is(tests.attente_a(), 'Ouverture prochaine : la boutique se prépare.', 'derrière la page « Ouverture prochaine »');
select ok(public.maintenance_etat() -> 'boutiques' ? 'essai-a', 'les visiteurs ont la page d''attente');
select is(tests.indice(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A'))), null, 'une seconde fois : rien à refaire');
reset role;
select is((select count(*)::int from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'boutique.ouverte_equipe'), 1, 'une ligne au journal, une seule');

-- Ouverte au public, elle ne se referme pas par ce geste.
delete from plateforme.maintenances where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select public.gestion_ouvrir_pour_equipe(tests.id('A'));
select is(tests.attente_a(), null, 'une boutique ouverte au public ne se referme pas');

-- Suspendue : seule l'équipe SkanEcom la rouvre.
reset role;
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.indice(format('select public.gestion_ouvrir_pour_equipe(%L)', tests.id('A'))), 'statut', 'une boutique suspendue ne se rouvre pas ainsi');
select is(tests.etat_a(), 'suspendue', 'elle reste suspendue');

select * from finish();
rollback;
