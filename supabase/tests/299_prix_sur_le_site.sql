-- =====================================================================
-- 299 · Les prix des formules sur le site public (…_prix_sur_le_site) :
--       cachés au départ, montrés sur le choix d'un super-administrateur
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

reset role;
delete from plateforme.reglages_plateforme where cle = 'site.prix';
update plateforme.formules set prix_mensuel_millimes = 49000 where code = (select code from plateforme.formules order by position, code limit 1);
create function pg_temp.prix() returns integer language sql as $$
  select count(*)::int from jsonb_array_elements(public.site_contenu() -> 'formules') f where jsonb_typeof(f -> 'prix_mensuel_millimes') = 'number' $$;

select tests.service();
select is(public.console_site_prix(), false, 'au départ, les prix ne se montrent pas');
select is(pg_temp.prix(), 0, 'un prix fixé dans la console ne sort pas de la base');
select is(position('49000' in (public.site_contenu() -> 'formules')::text), 0, '… pas même dans ce que le serveur du site reçoit');
select throws_ok(format($$ select public.console_regler_site_prix(%L, true) $$, tests.id('proprio_a')), null, null, 'un commerçant n''y touche pas');
reset role; select tests.connecte('admin_plateforme');
select throws_ok(format($$ select public.console_regler_site_prix(%L, true) $$, tests.id('admin_plateforme')), '42501', null, 'ni personne par l''API directe');
select throws_ok($$ select public.console_site_prix() $$, '42501', null, '… ni pour le lire');
reset role; select tests.service();
select is(public.console_regler_site_prix(tests.id('admin_plateforme'), true), true, 'un super-administrateur les montre');
select is(pg_temp.prix(), 1, 'la formule qui a un prix le montre, les autres non');
select is(public.console_regler_site_prix(tests.id('admin_plateforme'), true), false, 'déjà montrés : rien ne change');
select is(public.console_regler_site_prix(tests.id('admin_plateforme'), null), true, 'les cacher de nouveau');
select is(pg_temp.prix(), 0, '… et le site ne les a plus');
reset role;
select is((select array_agg((apres ->> 'oui') order by id) from plateforme.journal_audit where action = 'plateforme.site_prix'), array['true', 'false'], 'chaque choix est au journal, une fois');

select * from finish();
rollback;
