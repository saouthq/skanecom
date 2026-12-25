-- =====================================================================
-- 345 · Une commande saisie déjà confirmée n'écrit qu'une fois au client
--       (alpha, clients N068 ; …_un_geste_un_message)
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

create function pg_temp.regle(p_cle text, p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.saisir(p_cle text, p_confirmee boolean) returns text language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), p_cle, 'telephone',
           '{"nom": "Nadia Ben Salah", "telephone": "98 123 456"}',
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('piece'), 'quantite', 1)),
           '{"mode": "domicile", "ligne1": "12 rue de Marseille", "ville": "Tunis", "gouvernorat": "tunis"}',
           '{}', p_confirmee, null, 31000) ->> 'numero' $$;
create function pg_temp.courriels(p_numero text) returns text language sql security definer as $$
  select string_agg(q.evenement, ', ' order by q.id) from public.courriels_commandes q join public.commandes c on c.id = q.commande_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function pg_temp.sms(p_numero text) returns text language sql security definer as $$
  select string_agg(q.evenement, ', ' order by q.id) from public.messages_commandes q join public.commandes c on c.id = q.commande_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function pg_temp.hier(p_numero text) returns void language sql security definer as $$
  update public.courriels_commandes set cree_le = now() - interval '1 day' where commande_id = (select id from public.commandes where boutique_id = tests.id('A') and numero = p_numero);
  update public.messages_commandes set cree_le = now() - interval '1 day', etat = 'fait' where commande_id = (select id from public.commandes where boutique_id = tests.id('A') and numero = p_numero); $$;

select pg_temp.regle('commande.courriels_client', 'true');
select pg_temp.regle('commande.messages_client', '"sms"');

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p345'), tests.id('A'), 'disjoncteur-345', 'Disjoncteur 16 A', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('piece'), tests.id('A'), tests.id('p345'), 'DISJ-345', '{}', 25000, 99);

select tests.connecte('confirm_a');
create temporary table n as select pg_temp.saisir('n068-confirmee-0001', true) as confirmee, pg_temp.saisir('n068-recue-0000001', false) as recue;

select is(pg_temp.courriels(confirmee), 'confirmee', 'saisie confirmée : un seul e-mail, « confirmée »') from n;
select is(pg_temp.sms(confirmee), 'confirmee', 'et un seul SMS') from n;
select is(pg_temp.courriels(recue), 'recue', 'à rappeler d''abord : « reçue », comme avant') from n;
select is(pg_temp.sms(recue), 'recue', 'par SMS aussi') from n;

-- Confirmée plus tard : « reçue » reste, partie ou pas.
select pg_temp.hier(recue) from n;
select public.gestion_appel(tests.id('A'), recue, 'appel', 'confirmee') from n;
select is((select statut::text from public.commandes where boutique_id = tests.id('A') and numero = n.recue), 'confirmee', 'confirmée au téléphone') from n;
select is(pg_temp.courriels(recue), 'recue, confirmee', 'confirmée le lendemain : ses deux e-mails') from n;
select is(pg_temp.sms(recue), 'recue, confirmee', 'et ses deux SMS') from n;

select * from finish();
rollback;
