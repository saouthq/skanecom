-- =====================================================================
-- 150 · La démo jusqu'au bout : versements des livreurs, stock daté
-- =====================================================================
begin;
\ir outils.psql

select plan(3);

select throws_ok(format($$ select private.simuler_suites(%L) $$, tests.id('A')), '42501', null,
  'une vraie boutique : jamais de versements inventés');
select ok(not has_function_privilege('authenticated', 'private.simuler_suites(uuid)', 'execute'),
  'personne ne l''appelle par l''API');

-- Une boutique de démonstration : ses livraisons de la semaine passée sont reversées, une seule fois.
update plateforme.boutiques set demonstration = true where id = tests.id('A');
update public.commandes set statut = 'livree', mode_paiement = 'cod', mode_livraison = 'domicile', transporteur = 'Aramex',
       livree_at = date_trunc('week', now()) - interval '11 days'
 where boutique_id = tests.id('A') and id = (select id from public.commandes where boutique_id = tests.id('A') order by created_at limit 1);
select is((private.simuler_suites(tests.id('A')) ->> 'versements')::int >= 1 and (private.simuler_suites(tests.id('A')) ->> 'deja')::boolean, true,
  'les livraisons d''il y a deux semaines sont reversées ; un second appel ne refait rien');

select * from finish();
rollback;
