-- =====================================================================
-- 416 · « Appelez après 17 h » : passé jusqu'à cette heure, tous les jours
--       (…_appeler_a_l_heure_demandee ; alpha, Nadia N111)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

-- ---------------------------------------------------------------------
-- L'heure, dans ses mots
-- ---------------------------------------------------------------------
create function pg_temp.h(p_texte text, p_client boolean default true) returns text language sql as $$ select coalesce(to_char(private.pas_avant_heure(p_texte, p_client), 'HH24:MI'), '-') $$;
select is(pg_temp.h('Celui-ci est pour mon fils. Appelez après 17 h.'), '17:00', 'les mots d''Hichem');
select is(pg_temp.h('APPELEZ-MOI À PARTIR DE 18H30 SVP'), '18:30', 'en capitales, avec les minutes');
select is(pg_temp.h('Après 17h, appelez-moi'), '17:00', 'l''heure d''abord');
select is(pg_temp.h('Ne m’appelez pas avant 10 h'), '10:00', '« pas avant »');
select is(pg_temp.h('Vous deviez m''appeler après 5 h'), '17:00', '« après 5 h » : l''après-midi');
select is(pg_temp.h('Appelez après 17 h avant de livrer'), '17:00', 'l''heure tient à l''appel');
select is(pg_temp.h('Livrer après 17h'), '-', 'une heure de livraison ne retient pas l''appel');
select is(pg_temp.h('Livrez après 17 h, appelez avant'), '-', 'celle-là non plus');
select is(pg_temp.h('Appelez-moi avant, et livrez après 17 h'), '-', 'ni celle-ci');
select is(pg_temp.h('Ne m''appelez pas après 20 h'), '-', '« pas après » : le matin convient');
select is(pg_temp.h('Appelez avant 18h svp, je travaille à l''hôpital'), '-', '« avant 18 h » : tout de suite');
select is(pg_temp.h('Appelez au 21 655 212'), '-', 'un numéro n''est pas une heure');
select is(pg_temp.h('Appelez dès 7h, je pars tôt') || ' ' || pg_temp.h('Appelez à partir de 7 h 30') || ' ' || pg_temp.h('Appelez à partir de 5 h'), '07:00 07:30 17:00', '« dès 7 h » est le matin, « à partir de 5 h » l''après-midi');
select is(pg_temp.h('Appelez-moi à 17 h') || ' ' || pg_temp.h('Appelle-moi plutôt vers 18h30') || ' ' || pg_temp.h('Appelez-nous svp entre 17h et 19h') || ' ' || pg_temp.h('Un coup de fil à 12 h svp'), '17:00 18:30 17:00 12:00', 'une heure dite juste après « appelez »');
select is(pg_temp.h('Appelez-moi jusqu''à 17 h') || pg_temp.h('Appelez-moi avant 17h') || pg_temp.h('Appelez-moi, je finis à 17 h') || pg_temp.h('Ne m''appelez pas à 13 h') || pg_temp.h('Appelez, livraison à 17 h') || pg_temp.h('Appelez-moi à 2 minutes de chez moi'), '------', 'jamais une heure qui dit autre chose');
select is(pg_temp.h(null), '-', 'rien d''écrit');
select is(pg_temp.h('L''appeler ce soir après 17 h, comme il l''a demandé.', false) || pg_temp.h('Après 17 h', false) || pg_temp.h('Livrer après 17 h', false), '17:0017:00-', 'la note de l''équipe : le mot « appeler » n''y est pas toujours');

-- ---------------------------------------------------------------------
-- Jour après jour, à l'heure de Tunis
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, numero, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, statut, origine, note_client, created_at)
select tests.nouvel_id(x.qui), tests.id('A'), 'HEU-' || x.qui, x.qui, '+2169811100' || x.n, '1 rue du Test', 'Tunis', (select code from public.gouvernorats where actif order by position limit 1), 10000, 10000, 'recue', 'vitrine', x.note, x.le::timestamp at time zone 'Africa/Tunis'
  from (values ('hichem', 1, 'Celui-ci est pour mon fils. Appelez après 17 h.', '2026-01-04 09:21'), ('rien', 2, null, '2026-01-05 09:00')) x(qui, n, note, le);
create function pg_temp.des(p_qui text, p_maintenant text) returns text language sql as $$
  select coalesce(to_char(private.appeler_des(tests.id('A'), tests.id(p_qui), p_maintenant::timestamp at time zone 'Africa/Tunis') at time zone 'Africa/Tunis', 'DD HH24:MI'), 'tout de suite') $$;
create function pg_temp.essai(p_qui text, p_resultat text, p_note text, p_le text) returns void language sql as $$
  insert into public.confirmations (boutique_id, commande_id, canal, resultat, note, created_at)
  values (tests.id('A'), tests.id(p_qui), 'appel', p_resultat::public.resultat_confirmation, p_note, p_le::timestamp at time zone 'Africa/Tunis') $$;
select is(pg_temp.des('hichem', '2026-01-04 09:25'), '04 17:00', 'le matin même, jamais appelé : passé jusqu''à 17 h');
select is(pg_temp.des('hichem', '2026-01-04 17:05'), 'tout de suite', 'après 17 h : à appeler');
select is(pg_temp.des('hichem', '2026-01-18 09:00'), '18 17:00', 'deux semaines plus tard, le matin : toujours pas avant 17 h');
select is(pg_temp.des('rien', '2026-01-18 09:00'), 'tout de suite', 'qui n''a rien demandé : à sa place');
select pg_temp.essai('hichem', 'rappeler', 'L''appeler ce soir après 17 h, comme il l''a demandé.', '2026-01-18 09:14');
select is(pg_temp.des('hichem', '2026-02-08 09:20'), '08 17:00', 'mis à rappeler il y a trois semaines : le matin d''aujourd''hui, il est encore passé');
select pg_temp.essai('hichem', 'injoignable', null, '2026-02-08 17:30');
select is(pg_temp.des('hichem', '2026-02-08 17:40'), '08 19:30', 'injoignable à 17 h 30 : deux heures après, comme les autres');
select is(pg_temp.des('hichem', '2026-02-09 09:00'), '09 17:00', 'le lendemain matin : 17 h');
select pg_temp.essai('hichem', 'rappeler', 'Rendez-vous à 14 h', '2026-02-09 09:30');
select is(pg_temp.des('hichem', '2026-02-09 10:00'), '09 14:00', 'un rendez-vous pris pour aujourd''hui l''emporte');
insert into public.commande_demandes (boutique_id, commande_id, genre, message, cree_le) values (tests.id('A'), tests.id('hichem'), 'message', 'Appelez-moi plutôt à partir de 11 h', '2026-02-10 08:00+01');
select is(pg_temp.des('hichem', '2026-02-10 09:00'), '10 11:00', 'il change d''heure dans un message : la dernière compte');

-- ---------------------------------------------------------------------
-- La file : la suivante est quelqu'un qu'on peut appeler
-- ---------------------------------------------------------------------
delete from public.commande_demandes where commande_id = tests.id('hichem');
delete from public.confirmations where commande_id = tests.id('hichem');
update public.commandes set note_client = 'Appelez après 23 h 59' where id = tests.id('hichem');
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and statut in ('recue', 'a_arbitrer') and numero not like 'HEU-%';
select tests.connecte('confirm_a');
select is(public.gestion_prochain_appel(tests.id('A')) ->> 'numero', 'HEU-rien', 'Hichem, plus ancien, est passé');
select is(public.gestion_prochain_appel(tests.id('A')) -> 'pas_avant', 'null'::jsonb, 'la suivante s''appelle tout de suite');
select is(to_char((public.gestion_prochain_appel(tests.id('A'), 'HEU-rien') ->> 'pas_avant')::timestamptz at time zone 'Africa/Tunis', 'HH24:MI'), '23:59', 'plus que lui : son heure est dite');
reset role;
update public.commandes set note_client = 'Appelez après 0 h 00' where id = tests.id('hichem');
select tests.connecte('confirm_a');
select is(public.gestion_prochain_appel(tests.id('A')) ->> 'numero', 'HEU-hichem', 'son heure passée, il reprend sa place : le plus ancien');

select * from finish();
rollback;
