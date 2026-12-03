-- =====================================================================
-- 186 · Dans une boutique de démonstration, l'adresse des autres membres
--       est masquée (équipe, historiques, assistance) ; ailleurs, rien ne change.
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

create function tests.masque(p text) returns text language sql as $f$ select left(split_part(p, '@', 1), 1) || '•••@' || split_part(p, '@', 2) $f$;
grant execute on function tests.masque(text) to authenticated;

create temp table adr on commit drop as
  select n as nom, (select lower(u.email::text) from auth.users u where u.id = tests.id(n)) as email
    from unnest(array['proprio_a', 'prepa_a', 'confirm_a']) n;
grant select on adr to authenticated;
delete from plateforme.tickets where boutique_id = tests.id('A');

-- Une boutique cliente : les adresses en clair, comme avant.
select tests.connecte('proprio_a');
select ok((select bool_and(m ->> 'email' not like '%•%') from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) m),
  'boutique cliente : l''équipe se lit par ses adresses');
select is(public.gestion_noms_equipe(tests.id('A')), '{}'::jsonb, 'et les historiques gardent les adresses (personne n''a dit son nom)');

reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select tests.connecte('prepa_a');
create temp table tk on commit drop as
  select (public.gestion_ouvrir_ticket(tests.id('A'), 'Une question sur le stock', 'question', 'Comment compter les paires du dépôt sans tout fermer ?') ->> 'numero')::int as n;
grant select on tk to authenticated;

-- En démonstration : l'adresse des autres est masquée, la sienne en clair.
select tests.connecte('proprio_a');
select is((select m ->> 'email' from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) m where (m ->> 'vous')::boolean),
  (select email from adr where nom = 'proprio_a'), 'démonstration : chacun lit sa propre adresse');
select ok((select bool_and(m ->> 'email' like '_•••@%') from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) m where not (m ->> 'vous')::boolean),
  'celle des autres membres est masquée');
select is(public.gestion_noms_equipe(tests.id('A')) ->> (select email from adr where nom = 'prepa_a'),
  tests.masque((select email from adr where nom = 'prepa_a')), 'les historiques la lisent masquée aussi');
select is(public.gestion_ticket(tests.id('A'), (select n from tk)) -> 'ticket' ->> 'ouvert_par',
  tests.masque((select email from adr where nom = 'prepa_a')), 'le ticket d''un collègue : son adresse masquée');
select tests.connecte('prepa_a');
select is(public.gestion_ticket(tests.id('A'), (select n from tk)) -> 'messages' -> 0 ->> 'auteur', (select email from adr where nom = 'prepa_a'),
  'celui qui l''a écrit se lit en clair');
select public.mon_profil_enregistrer('Karim Ben Salah');
select tests.connecte('proprio_a');
select is(public.gestion_ticket(tests.id('A'), (select n from tk)) -> 'ticket' ->> 'ouvert_par', 'Karim Ben Salah', 'un nom donné se lit, démonstration ou non');

-- Les accès support ouverts par SkanEcom : l'adresse de l'administrateur est masquée en démonstration, pas ailleurs.
reset role;
insert into plateforme.acces_support (boutique_id, user_id, role, motif, expire_le)
values (tests.id('A'), tests.id('admin_plateforme'), 'lecture', 'essai', now() + interval '1 hour'),
       (tests.id('B'), tests.id('admin_plateforme'), 'lecture', 'essai', now() + interval '1 hour');
select tests.connecte('proprio_a');
select ok((public.gestion_acces_support(tests.id('A')) -> 0 ->> 'qui') like '_•••@%', 'démonstration : l''adresse de qui a ouvert un accès support est masquée');
select tests.connecte('proprio_b');
select ok((public.gestion_acces_support(tests.id('B')) -> 0 ->> 'qui') not like '%•%', 'boutique cliente : elle lit qui est entré chez elle');

select * from finish();
rollback;
