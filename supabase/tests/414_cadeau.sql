-- =====================================================================
-- 414 · Un cadeau, et la note du client qu'on garde pour soi
--       (…_cadeau ; alpha, Nadia N106, clients N074)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return 'accepté';
exception when others then
  get stacked diagnostics v = pg_exception_hint;
  return coalesce(nullif(v, ''), sqlerrm);
end; $$;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('boucles'), tests.id('A'), 'boucles-414', 'Boucles d''oreilles', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('v_boucles'), tests.id('A'), tests.id('boucles'), 'BOU-414', '{}', 189000, 9);

-- Karim commande pour Rim, sans compte.
create function pg_temp.offre(p_cle text, p_plus jsonb, p_note text default null) returns jsonb language sql as $$
  select public.passer_commande(tests.id('A'), 'cle-414-' || rpad(p_cle, 12, '0'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_boucles'), 'quantite', 1)),
    -- (un numéro par commande : trois en attente sur le même, et la suivante est refusée)
    jsonb_build_object('nom', 'Karim Ayadi', 'telephone', '20' || lpad((abs(hashtext(p_cle)) % 1000000)::text, 6, '0'), 'accepte_conditions', true), '{"ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis", "recoit_nom": "Rim Ayadi", "recoit_telephone": "24555666"}'::jsonb || p_plus, 195000, p_note) $$;
create function pg_temp.ligne(p_numero text) returns text language sql security definer as $$
  select concat_ws(' | ', cadeau, coalesce(cadeau_mot, 'sans mot'), note_au_livreur) from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.article(p_numero text) returns uuid language sql security definer as $$
  select l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id and c.boutique_id = l.boutique_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function pg_temp.fiche(p_numero text) returns jsonb language sql as $$ select public.gestion_commande(tests.id('A'), p_numero) $$;
create function pg_temp.bordereau(p_numero text) returns jsonb language sql as $$ select public.gestion_bordereaux(tests.id('A'), array[p_numero]) #> '{commandes,0}' $$;

-- ---------------------------------------------------------------------
-- La case, à la commande
-- ---------------------------------------------------------------------
create temp table c414 (cle text, numero text);
grant all on c414 to anon, authenticated;
select is((select defaut::text || ' ' || public::text from plateforme.reglages_catalogue where cle = 'commande.cadeau'), 'false true', 'éteint d''office : aucune boutique ne change toute seule');

insert into c414 select 'eteint', pg_temp.offre('eteint', '{"cadeau": true, "cadeau_mot": "Joyeux anniversaire"}') ->> 'numero';
select is((select pg_temp.ligne(numero) from c414 where cle = 'eteint'), 'f | sans mot | t', 'réglage coupé (défaut) : la case n''existe pas, rien ne s''en écrit');

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.cadeau', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into c414 select 'offert', pg_temp.offre('offert', '{"cadeau": true, "cadeau_mot": "  Joyeux anniversaire Rim ! Karim  "}', 'C''est un cadeau, ne lui dites pas le prix') ->> 'numero';
select is((select pg_temp.ligne(numero) from c414 where cle = 'offert'), 't | Joyeux anniversaire Rim ! Karim | t', 'réglage allumé : la commande est un cadeau, avec son mot');
insert into c414 select 'sansmot', pg_temp.offre('sansmot', '{"cadeau": true, "cadeau_mot": "   "}') ->> 'numero';
select is((select pg_temp.ligne(numero) from c414 where cle = 'sansmot'), 't | sans mot | t', 'le mot est facultatif');
insert into c414 select 'normal', pg_temp.offre('normal', '{"cadeau_mot": "Un mot sans la case"}') ->> 'numero';
select is((select pg_temp.ligne(numero) from c414 where cle = 'normal'), 'f | sans mot | t', 'sans la case, le mot ne compte pas');
select is(tests.indice($$ select pg_temp.offre('long', jsonb_build_object('cadeau', true, 'cadeau_mot', repeat('a', 301))) $$), 'contact', 'un mot trop long est refusé, avant d''enregistrer');

-- ---------------------------------------------------------------------
-- L'équipe : la fiche, l'étiquette, la liste
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select is((select concat_ws(' | ', pg_temp.fiche(numero) ->> 'cadeau', pg_temp.fiche(numero) ->> 'cadeau_mot', pg_temp.fiche(numero) ->> 'note_au_livreur') from c414 where cle = 'offert'),
  'true | Joyeux anniversaire Rim ! Karim | true', 'la fiche le dit à qui prépare le colis');
select is((select concat_ws(' | ', pg_temp.bordereau(numero) ->> 'cadeau', pg_temp.bordereau(numero) ->> 'note_au_livreur', pg_temp.bordereau(numero) ->> 'nom', pg_temp.bordereau(numero) ->> 'total') from c414 where cle = 'offert'),
  'true | true | Rim Ayadi | 195000', 'le bordereau sait que c''est un cadeau ; la somme est là, pour la tournée du livreur');
select ok((select public.gestion_signes(tests.id('A'), array[numero]) -> numero ? 'cadeau' from c414 where cle = 'offert'), 'et la liste des commandes le signale');
select ok((select not coalesce(public.gestion_signes(tests.id('A'), array[numero]) -> numero ? 'cadeau', false) from c414 where cle = 'normal'), 'pas les autres');

-- Dit au téléphone, ou dans une note : l'équipe le coche elle-même.
select lives_ok($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true, 'Pour toi, Rim') $$, 'l''équipe marque une commande « cadeau »');
select is((select pg_temp.ligne(numero) from c414 where cle = 'normal'), 't | Pour toi, Rim | t', 'avec le mot');
select lives_ok($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true, '  ') $$, 'le mot s''ôte');
select is((select pg_temp.ligne(numero) from c414 where cle = 'normal'), 't | sans mot | t', 'le cadeau reste');
select lives_ok($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), false, 'Un mot perdu') $$, 'ce n''était pas un cadeau');
select is((select pg_temp.ligne(numero) from c414 where cle = 'normal'), 'f | sans mot | t', 'plus rien n''en reste');
select is(tests.indice($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true, repeat('a', 301)) $$), 'cadeau', 'un mot trop long est refusé');

-- La note écrite à la boutique, qu'on garde pour soi.
select lives_ok($$ select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), false) $$, 'la note est ôtée de l''étiquette');
select is((select pg_temp.bordereau(numero) ->> 'note_au_livreur' from c414 where cle = 'offert'), 'false', 'le bordereau et la tournée le savent');
select is((select pg_temp.fiche(numero) ->> 'note_client' from c414 where cle = 'offert'), 'C''est un cadeau, ne lui dites pas le prix', 'la boutique, elle, la lit toujours');
select lives_ok($$ select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), true) $$, 'et se remet');
select is(tests.indice($$ select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'normal'), false) $$), 'note', 'pas de note : rien à ôter');

-- « Ajouter à ce que lit le livreur » : son message part, la note gardée pour la boutique ne revient pas avec lui.
select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), false);
reset role;
create function pg_temp.ecrit(p_cle text, p_mot text) returns void language sql security definer as $$
  insert into public.commande_demandes (id, boutique_id, commande_id, genre, message)
  select tests.nouvel_id(p_cle), tests.id('A'), c.id, 'message', p_mot from c414 q join public.commandes c on c.boutique_id = tests.id('A') and c.numero = q.numero where q.cle = 'offert' $$;
create function pg_temp.consigne(p_numero text) returns text language sql security definer as $$ select consigne_livreur from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.sans_consigne(p_numero text) returns void language sql security definer as $$ update public.commandes set consigne_livreur = null where boutique_id = tests.id('A') and numero = p_numero $$;
select tests.connecte('proprio_a');
select pg_temp.ecrit('mot_1', 'Le portail est bleu.');
select public.gestion_demande_vue(tests.id('A'), tests.id('mot_1'), true);
select is((select pg_temp.consigne(numero) from c414 where cle = 'offert'), 'Le portail est bleu.', 'son message va au livreur, sans la note qu''on lui avait ôtée');
select pg_temp.sans_consigne((select numero from c414 where cle = 'offert'));
select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), true);
select pg_temp.ecrit('mot_2', 'Sonnez deux fois.');
select public.gestion_demande_vue(tests.id('A'), tests.id('mot_2'), true);
select is((select pg_temp.consigne(numero) from c414 where cle = 'offert'), 'C''est un cadeau, ne lui dites pas le prix · Sonnez deux fois.', 'une note qu''il lit déjà : le message la suit');
select pg_temp.sans_consigne((select numero from c414 where cle = 'offert'));

-- ---------------------------------------------------------------------
-- Un échange part chez la même personne : il reste un cadeau
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), false);
select public.gestion_appel(tests.id('A'), (select numero from c414 where cle = 'offert'), 'appel', 'confirmee', null);
select public.gestion_expedier(tests.id('A'), (select numero from c414 where cle = 'offert'), 'confirmee');
select public.gestion_livrer(tests.id('A'), (select numero from c414 where cle = 'offert'), 'expediee');
insert into c414 select 'echange', public.gestion_echanger(tests.id('A'), (select numero from c414 where cle = 'offert'), 'cle-414-echange-0001',
  (select jsonb_build_array(jsonb_build_object('ligne_id', pg_temp.article(numero), 'quantite', 1, 'remettre', true)) from c414 where cle = 'offert'),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_boucles'), 'quantite', 1)), 'defaut', null, '{"mode":"envoi","piece":"livreur"}', '{"mode": "especes"}', false, 0, 0) ->> 'numero';
select is((select pg_temp.ligne(numero) from c414 where cle = 'echange'), 't | sans mot | f', 'l''étiquette de l''échange se tait aussi, et la note gardée le reste');

-- ---------------------------------------------------------------------
-- Qui peut, et quand
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select is(tests.indice($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true) $$), 'role', 'la lecture seule regarde');
select is(tests.indice($$ select public.gestion_note_livreur(tests.id('A'), (select numero from c414 where cle = 'offert'), false) $$), 'role', 'ni la note');
select tests.connecte('compta_a');
select is(tests.indice($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true) $$), 'role', 'la comptable non plus');
select tests.connecte('proprio_b');
select isnt(tests.indice($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true) $$), 'accepté', 'une autre boutique n''y touche pas');
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'normal'), true, null) $$, 'au téléphone aussi, on le marque');
select tests.connecte('proprio_a');
select public.gestion_annuler(tests.id('A'), (select numero from c414 where cle = 'sansmot'), 'recue', 'Essai');
select is(tests.indice($$ select public.gestion_cadeau(tests.id('A'), (select numero from c414 where cle = 'sansmot'), false) $$), 'cadeau', 'annulée : rien ne part, rien à marquer');

select * from finish();
rollback;
