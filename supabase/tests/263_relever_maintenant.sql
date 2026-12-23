-- =====================================================================
-- 263 · « Relever maintenant » : une boutique à la demande, avec sa garde
--       (…_relever_maintenant)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

delete from public.search_console_etats where boutique_id in (tests.id('A'), tests.id('B'));
select tests.connecte('proprio_a');
select throws_ok(format($$ select public.search_console_prendre_une(%L) $$, tests.id('A')), '42501', null, 'le navigateur n''y touche pas : seul le serveur prend un relevé');
reset role; select tests.service();
select is(public.search_console_prendre_une(tests.id('A')) ->> 'id', tests.id('A')::text, 'jamais relevée : prise tout de suite');
reset role;
select ok((select e ? 'hote' and e ? 'fiches' and e ? 'nom' from (select private.search_console_a_relever(array[tests.id('A')]) -> 0 as e) x), 'avec tout ce qu''il faut pour la relever');
select tests.service();
select throws_like(format($$ select public.search_console_prendre_une(%L) $$, tests.id('A')), '%est en cours%', 'pendant le relevé : pas un second');
select public.search_console_noter(tests.id('A'), '{"etat": "introuvable", "detail": "Aucune propriété ouverte"}');
select throws_like(format($$ select public.search_console_prendre_une(%L) $$, tests.id('A')), '%dans 2 min%', 'rien trouvé : deux minutes, le temps de corriger chez Google');
reset role; update public.search_console_etats set essai_le = now() - interval '3 minutes' where boutique_id = tests.id('A'); select tests.service();
select is(public.search_console_prendre_une(tests.id('A')) ->> 'id', tests.id('A')::text, 'puis on recommence');
reset role; update public.search_console_etats set etat = 'reliee', pris_le = null, essai_le = now() - interval '3 minutes' where boutique_id = tests.id('A'); select tests.service();
select throws_like(format($$ select public.search_console_prendre_une(%L) $$, tests.id('A')), '%dans 12 min%', 'reliée : un quart d''heure entre deux relevés');
reset role; update public.search_console_etats set essai_le = now() - interval '16 minutes' where boutique_id = tests.id('A'); select tests.service();
select is(public.search_console_prendre_une(tests.id('A')) ->> 'id', tests.id('A')::text, 'passé le quart d''heure, oui');
reset role; select ok(not exists (select 1 from private.search_console_dues() d where d.boutique_id = tests.id('A') and not d.pris), 'le tour de l''heure ne la prend pas en même temps');
update plateforme.boutiques set demonstration = true where id = tests.id('B'); select tests.service();
select throws_ok(format($$ select public.search_console_prendre_une(%L) $$, tests.id('B')), '23514', null, 'une démonstration n''est jamais référencée : rien à relever');
select throws_ok(format($$ select public.search_console_prendre_une(%L) $$, tests.id('C')), '23514', null, 'une boutique suspendue non plus');
select ok(not has_function_privilege('anon', 'public.search_console_prendre_une(uuid)', 'execute'), 'ni un visiteur');

select * from finish();
rollback;
