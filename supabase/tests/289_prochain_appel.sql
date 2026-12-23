-- =====================================================================
-- 289 · Qui appeler maintenant (…_prochain_appel) : celles qu'on vient
--       d'essayer attendent leur heure, les autres passent devant
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

-- L'heure écrite dans la note (Tunis, UTC+1) ; un lundi à 10 h.
create function pg_temp.des(p_resultat text, p_note text, p_le text default '2026-09-28 10:00') returns text language sql as $$
  select to_char(private.rappeler_a_partir(p_resultat, p_note, p_le::timestamp at time zone 'Africa/Tunis') at time zone 'Africa/Tunis', 'DD HH24:MI') $$;
select is(pg_temp.des('injoignable', null), '28 12:00', 'injoignable : deux heures après');
select is(pg_temp.des('rappeler', null), '28 13:00', 'à rappeler, sans heure : trois heures après');
select is(pg_temp.des('rappeler', 'rappeler ce soir vers 19h'), '28 19:00', '« vers 19h »');
select is(pg_temp.des('rappeler', 'après 17 h 30 svp'), '28 17:30', '« 17 h 30 »');
select is(pg_temp.des('rappeler', '18:15'), '28 18:15', '« 18:15 »');
select is(pg_temp.des('rappeler', 'demain 9h'), '29 09:00', '« demain 9h »');
select is(pg_temp.des('rappeler', 'demain matin'), '29 09:00', '« demain matin » : neuf heures');
select is(pg_temp.des('rappeler', 'vers 9h'), '29 09:00', 'neuf heures est passé : demain');
select is(pg_temp.des('rappeler', 'au 21 655 212, habite Gabès'), '28 13:00', 'un numéro de téléphone n''est pas une heure');
select is(pg_temp.des('confirmee', '19h'), '28 10:00', 'une confirmation ne fait rien attendre');

-- La file : A, la plus ancienne ; B ; C.
create temp table file as select n, 'FIL-' || n as numero from generate_series(1, 3) n;
insert into public.commandes (boutique_id, numero, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, statut, origine, note_client, created_at)
select tests.id('A'), f.numero, 'Cliente ' || f.n, '+2169800000' || f.n, '1 rue du Test', 'Tunis', (select code from public.gouvernorats where actif order by position limit 1), 10000, 10000, 'recue', 'vitrine',
       case f.n when 2 then 'Appelez avant 18h' end, now() - interval '40 days' - make_interval(hours => 10 - f.n)
  from file f;
create function pg_temp.essai(p_numero text, p_resultat text, p_note text, p_depuis interval) returns void language sql security definer as $$
  insert into public.confirmations (boutique_id, commande_id, canal, resultat, note, created_at)
  select tests.id('A'), id, 'appel', p_resultat::public.resultat_confirmation, p_note, now() - p_depuis from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.qui(p_sauf text default null) returns text language sql as $$ select public.gestion_prochain_appel(tests.id('A'), p_sauf) ->> 'numero' $$;
grant select on file to authenticated;

select tests.connecte('proprio_a');
select is(pg_temp.qui(), 'FIL-1', 'personne n''est encore appelé : la plus ancienne');
select is(pg_temp.qui('FIL-1'), 'FIL-2', '« la suivante » : pas celle qu''on a sous les yeux');
select is(public.gestion_prochain_appel(tests.id('A'), 'FIL-1') ->> 'note_client', 'Appelez avant 18h', 'avec ce que la cliente a écrit');
select pg_temp.essai('FIL-1', 'injoignable', null, interval '5 minutes');
select is(pg_temp.qui(), 'FIL-2', 'injoignable il y a cinq minutes : la suivante d''abord');
select is(public.gestion_prochain_appel(tests.id('A')) -> 'pas_avant', 'null'::jsonb, '… à appeler tout de suite');
select pg_temp.essai('FIL-1', 'injoignable', null, interval '-1 second');
reset role; update public.confirmations set created_at = now() - interval '3 hours' where commande_id = (select id from public.commandes where numero = 'FIL-1' and boutique_id = tests.id('A'));
select tests.connecte('proprio_a');
select is(pg_temp.qui(), 'FIL-1', 'trois heures après, elle revient à sa place');
-- Toutes essayées à l'instant : celle qui se rappelle le plus tôt, avec son heure.
select pg_temp.essai(c.numero, 'rappeler', null, interval '10 minutes') from public.commandes c where c.boutique_id = tests.id('A') and c.statut in ('recue', 'a_arbitrer') and c.numero <> 'FIL-3';
select pg_temp.essai('FIL-3', 'injoignable', null, interval '10 minutes');
select is(pg_temp.qui(), 'FIL-3', 'toutes viennent d''être essayées : l''injoignable d''abord (deux heures)');
select ok((public.gestion_prochain_appel(tests.id('A')) ->> 'pas_avant')::timestamptz between now() + interval '1 hour 49 minutes' and now() + interval '1 hour 51 minutes', '… et on dit quand');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_prochain_appel(tests.id('A')) $$, '42501', null, 'une autre boutique ne lit rien');
reset role;
select ok(not has_function_privilege('anon', 'public.gestion_prochain_appel(uuid, text)', 'execute'), 'ni un visiteur');

select * from finish();
rollback;
