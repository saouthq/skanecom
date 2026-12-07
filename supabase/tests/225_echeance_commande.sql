-- =====================================================================
-- 225 · L'échéance d'une commande jamais confirmée, sur sa fiche
--       (…_echeance_commande)
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

select numero as num_a from public.commandes where id = tests.id('commande_a') \gset
update public.commandes set created_at = now() - interval '10 hours' where id = tests.id('commande_a');

-- Réglage éteint : aucune échéance.
select tests.connecte('proprio_a');
select is(public.gestion_echeance_commande(tests.id('A'), :'num_a'), null, 'réglage éteint : la fiche n''annonce aucune annulation');
reset role;

-- Allumé à 48 heures : reçue il y a dix heures, elle tombe dans trente-huit.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.expiration_heures', '48');
select tests.connecte('prepa_a');
select is((public.gestion_echeance_commande(tests.id('A'), :'num_a') ->> 'heures')::int, 48, 'allumé : la fiche dit le délai de la boutique');
select ok((public.gestion_echeance_commande(tests.id('A'), :'num_a') ->> 'echeance')::timestamptz
            between now() + interval '37 hours 59 minutes' and now() + interval '38 hours 1 minute',
  'et l''heure exacte : la réception plus le délai');
reset role;
select is((select count(*)::int from private.commandes_a_expirer() where commande_id = tests.id('commande_a')), 0,
  'pas encore échue : la tâche de l''heure n''y touche pas');

-- Échue : la tâche et la fiche disent la même chose.
update public.commandes set created_at = now() - interval '50 hours' where id = tests.id('commande_a');
select ok((private.echeance_expiration(tests.id('commande_a')) ->> 'echeance')::timestamptz < now(), 'échue : l''échéance est passée');
select is((select count(*)::int from private.commandes_a_expirer() where commande_id = tests.id('commande_a')), 1,
  'et la tâche de l''heure l''annulera : la même règle, lue au même endroit');
select is((select count(*)::int from public.commandes c
            where (coalesce((private.echeance_expiration(c.id) ->> 'echeance')::timestamptz < now(), false))
              <> (c.id in (select commande_id from private.commandes_a_expirer()))), 0,
  'sur toutes les commandes : la fiche et la tâche ne se contredisent jamais');

-- Plus concernée une fois confirmée.
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_echeance_commande(tests.id('A'), :'num_a'), null, 'confirmée : plus d''échéance');
reset role;

-- Les droits.
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_echeance_commande(%L, %L) $$, tests.id('A'), :'num_a'), '42501', null,
  'une autre boutique ne lit rien');
reset role;
select ok(not has_function_privilege('anon', 'public.gestion_echeance_commande(uuid, text)', 'execute'), 'un visiteur non plus');

select * from finish();
rollback;
