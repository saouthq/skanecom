-- =====================================================================
-- 222 · Les commandes jamais confirmées rendent leur stock (…_expiration_commandes)
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

-- Deux commandes de A (vitrine, paiement à la livraison) : l'une reçue il y a cent heures, l'autre il y a une heure.
update public.commandes set created_at = now() - interval '100 hours' where id = tests.id('commande_a');
update public.commandes set created_at = now() - interval '1 hour'    where id = tests.id('commande_ab_a');
-- Celle de B, vieille aussi : B garde le réglage éteint.
update public.commandes set created_at = now() - interval '100 hours' where id = tests.id('commande_ab_b');
select stock as stock_avant from public.variantes where id = tests.id('variante_a') \gset

-- ---------------------------------------------------------------------
-- Éteint (le défaut, 0 = jamais) : rien ne bouge
-- ---------------------------------------------------------------------
select is((select defaut from plateforme.reglages_catalogue where cle = 'commande.expiration_heures'), '0'::jsonb,
  'le réglage est éteint par défaut (0 = jamais)');
select is(public.commandes_expirer(), 0, 'éteint : aucune commande annulée, même reçue il y a cent heures');
select is((select statut::text from public.commandes where id = tests.id('commande_a')), 'recue', 'la commande attend toujours');

-- ---------------------------------------------------------------------
-- Allumé à 48 heures, dans A
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.expiration_heures', '48');
select is((select count(*)::int from private.commandes_a_expirer()), 1, 'une commande de A a passé le délai');
select is(public.commandes_expirer(), 1, 'la tâche de l''heure l''annule');
select is((select statut::text from public.commandes where id = tests.id('commande_a')), 'annulee', 'annulée d''office');
select matches((select motif_annulation from public.commandes where id = tests.id('commande_a')),
  '^Commande non confirmée dans les 48 heures : annulée d''office\.$', 'le motif dit pourquoi et le délai, lisible par le client (l''e-mail d''annulation le cite)');
select ok(exists (select 1 from public.commande_evenements e where e.commande_id = tests.id('commande_a')
                   and e.statut_apres = 'annulee' and e.auteur_id is null and e.commentaire like 'Commande non confirmée%'),
  'le journal la garde, comme un geste du système (sans auteur)');
select is((select stock from public.variantes where id = tests.id('variante_a')), :stock_avant + 1, 'sa pièce revient en stock');
select is((select statut::text from public.commandes where id = tests.id('commande_ab_a')), 'recue', 'la commande d''il y a une heure attend encore');
select is((select statut::text from public.commandes where id = tests.id('commande_ab_b')), 'recue', 'B, réglage éteint : rien');
select is(public.commandes_expirer(), 0, 'rejouée : plus rien à faire');

-- ---------------------------------------------------------------------
-- Jamais concernées
-- ---------------------------------------------------------------------
update public.commandes set created_at = now() - interval '100 hours', mode_paiement = 'konnect' where id = tests.id('commande_ab_a');
select is((select count(*)::int from private.commandes_a_expirer()), 0, 'payée en ligne (ou en cours de paiement) : jamais');
update public.commandes set mode_paiement = 'cod', en_attente_arrivage = true where id = tests.id('commande_ab_a');
select is((select count(*)::int from private.commandes_a_expirer()), 0, 'une précommande qui attend son arrivage : jamais');
update public.commandes set en_attente_arrivage = false, origine = 'manuelle', canal = 'telephone' where id = tests.id('commande_ab_a');
select is((select count(*)::int from private.commandes_a_expirer()), 0, 'une commande saisie par l''équipe : jamais');
update public.commandes set origine = 'vitrine', canal = null, statut = 'confirmee' where id = tests.id('commande_ab_a');
select is((select count(*)::int from private.commandes_a_expirer()), 0, 'une commande confirmée : jamais');

-- ---------------------------------------------------------------------
-- Les droits, la borne, la console
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.commandes_expirer(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.commandes_expirer(integer)', 'execute')
          and has_function_privilege('service_role', 'public.commandes_expirer(integer)', 'execute'),
  'seule la tâche du serveur annule d''office');
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.expiration_heures": 721}') $$, tests.id('A')),
  'Valeur hors limites%', 'trente jours au plus (720 heures)');
reset role;
select ok(exists (select 1 from jsonb_array_elements(public.console_taches(tests.id('admin_plateforme')) -> 'taches') x
                   where x ->> 'tache' = 'expirations'),
  'la console suit la tâche avec les autres');

select * from finish();
rollback;
