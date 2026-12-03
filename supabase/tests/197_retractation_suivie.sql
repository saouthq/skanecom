-- =====================================================================
-- 197 · La rétractation suivie : le client la dépose depuis son compte,
--       la boutique la voit et la marque traitée (migration
--       …_retractation_suivie, revue de Luna, document 2).
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

-- Le numéro, lu avant de prendre le rôle du client (il ne lit pas la table des commandes).
create temp table n as select numero from public.commandes where id = tests.id('commande_a');
grant select on n to authenticated;

-- Pas encore livrée : non.
select tests.connecte('client_a');
select is(public.demander_retractation(tests.id('A'), (select numero from n)) ->> 'raison',
  'pas_livree', 'une commande pas encore livrée : pas de rétractation');
reset role;

update public.commandes set statut = 'livree', transporteur = 'Aramex', livree_at = now() - interval '2 days' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is((public.demander_retractation(tests.id('A'), (select numero from n), 'La couleur ne me plaît pas') ->> 'ok')::boolean,
  true, 'livrée il y a deux jours : la demande part');
select ok((select (x ->> 'retractation_demandee_le') is not null from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x
            where x ->> 'numero' = (select numero from n)),
  'le client voit sa demande partie');
reset role;

-- Le client B ne peut rien sur la commande de A.
select tests.connecte('proprio_b');
select is(public.demander_retractation(tests.id('A'), (select numero from n)) ->> 'raison',
  'introuvable', 'un autre compte : introuvable');
reset role;

-- La boutique la traite.
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_retractation_traitee(%L, %L) $$, tests.id('A'), (select numero from n)),
  'la boutique la marque traitée');
reset role;
select ok((select retractation_traitee_le is not null and retractation_message = 'La couleur ne me plaît pas' from public.commandes where id = tests.id('commande_a')),
  'traitée, le mot du client gardé');

-- La préparation ne la traite pas.
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_retractation_traitee(%L, %L) $$, tests.id('A'), (select numero from n)),
  null, null, 'la préparation ne la traite pas');
reset role;

select * from finish();
rollback;
