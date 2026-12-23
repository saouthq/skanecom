-- =====================================================================
-- 320 · Répondre à un client, et garder la réponse (migration
--       …_reponses_gardees ; bêta, Slim S028 et S031, Hajer H037)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

insert into public.demandes_contact (boutique_id, rang, numero, nom, telephone, email, message) values
  (tests.id('A'), 901, 'DEM-00901', 'Riadh Mansour', null, 'riadh@exemple.tn', 'Pouvez-vous me faire une facture à mon nom ?'),
  (tests.id('A'), 902, 'DEM-00902', 'Zohra Mbarek', '+21622334455', null, 'Je voudrais être livrée chez moi.');

create function pg_temp.dit(p_numero text, p_texte text, p_traitee boolean default false, p_cle uuid default null) returns jsonb language sql as
  $$ select public.gestion_ecrire_a_la_demande(tests.id('A'), p_numero, p_texte, p_traitee, p_cle) $$;
grant execute on function pg_temp.dit(text, text, boolean, uuid) to authenticated, anon;

-- ---------------------------------------------------------------------
-- La demande de contact
-- ---------------------------------------------------------------------
select tests.anonyme();
select throws_ok($$ select pg_temp.dit('DEM-00901', 'Bonjour') $$, '42501', null, 'un visiteur ne répond pas au nom de la boutique');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select pg_temp.dit('DEM-00901', 'Bonjour') $$, '42501', null, 'une autre boutique non plus');
reset role; select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.dit('DEM-00901', '  ') $$, '%riadh@exemple.tn%', 'une réponse vide : refusée, et on dit où elle partirait');
select throws_like($$ select pg_temp.dit('DEM-00901', repeat('x', 2001)) $$, '%2 000 caractères%', 'trop longue : refusée');
select throws_like($$ select pg_temp.dit('DEM-00902', 'Bonjour') $$, '%WhatsApp%', 'pas d''adresse : on dit comment la joindre');

select is(pg_temp.dit('DEM-00901', 'Oui, je vous la remets avec le colis.') - 'cle' - 'message',
  '{"numero": "DEM-00901", "statut": "en_cours", "nom": "Riadh Mansour", "email": "riadh@exemple.tn", "reponse": "Oui, je vous la remets avec le colis."}'::jsonb,
  'la réponse est prise, la demande passe en cours, et le serveur sait à qui l''envoyer');
select throws_like($$ select pg_temp.dit('DEM-00901', 'Oui, je vous la remets avec le colis.') $$, '%vient d''être envoyée%', 'deux clics : une seule réponse');

create temp table r on commit drop as
  select x.value -> 'reponses' -> 0 as rep from jsonb_array_elements(public.gestion_liste_demandes(tests.id('A'), 'en_cours') -> 'demandes') x where x.value ->> 'numero' = 'DEM-00901';
select is((select rep ->> 'texte' from r), 'Oui, je vous la remets avec le colis.', 'elle se relit sous le message');
select is((select rep ->> 'auteur' from r), 'proprio_a@tests.skanecom.local', 'avec son auteur');
select is((select rep ->> 'partie_le' from r), null, 'pas encore partie : l''écran le dira');
select throws_ok(format($$ select public.demande_reponse_partie(%L, 'DEM-00901', %L) $$, tests.id('A'), (select rep ->> 'cle' from r)), '42501', null,
  'dire « partie » n''appartient qu''au serveur');
select is(pg_temp.dit('DEM-00901', null, true, (select (rep ->> 'cle')::uuid from r)) ->> 'reponse', 'Oui, je vous la remets avec le colis.', 'renvoyer : le même texte, sans le recopier');
select is(jsonb_array_length((select x.value -> 'reponses' from jsonb_array_elements(public.gestion_liste_demandes(tests.id('A'), 'traitees') -> 'demandes') x where x.value ->> 'numero' = 'DEM-00901')),
  1, 'une seule réponse au journal ; et la demande est traitée, comme demandé');

grant select on r to service_role;
reset role; select tests.service();
select public.demande_reponse_partie(tests.id('A'), 'DEM-00901', (select (rep ->> 'cle')::uuid from r));
reset role;
select ok((select reponses -> 0 ->> 'partie_le' is not null from public.demandes_contact where boutique_id = tests.id('A') and numero = 'DEM-00901'), 'l''e-mail parti : c''est noté');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.dit('DEM-00901', null, false, (select (rep ->> 'cle')::uuid from r)) $$, '%déjà partie%', 'partie, elle ne se renvoie pas');

-- ---------------------------------------------------------------------
-- La rétractation : répondre sans clore, relire tout ce qu'on a dit
-- ---------------------------------------------------------------------
reset role;
update public.commandes set statut = 'livree', transporteur = 'Aramex', livree_at = now() - interval '2 days',
       retractation_demandee_le = now() - interval '1 day', retractation_message = 'Comment vous le renvoyer ?' where id = tests.id('commande_a');
create temp table n on commit drop as select numero from public.commandes where id = tests.id('commande_a');
grant select on n to authenticated;

select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_repondre_retractation(tests.id('A'), (select numero from n), ' ') $$, 'Écrivez votre réponse%', 'une réponse vide : refusée');
select is((public.gestion_repondre_retractation(tests.id('A'), (select numero from n), 'Le livreur passe vendredi.') ->> 'ok')::boolean, true, 'la réponse part');
select is((select retractation_traitee_le from public.commandes where numero = (select numero from n) and boutique_id = tests.id('A')), null, 'et la demande reste à traiter');
select public.gestion_retractation_traitee(tests.id('A'), (select numero from n), true, 'Bien reçu, merci.');
select public.gestion_retractation_traitee(tests.id('A'), (select numero from n), false);
reset role;
select is((select jsonb_path_query_array(retractation_reponses, '$[*].texte') from public.commandes where id = tests.id('commande_a')),
  '["Le livreur passe vendredi.", "Bien reçu, merci."]'::jsonb, 'traitée puis rouverte : les deux réponses restent');
select is((select retractation_reponse from public.commandes where id = tests.id('commande_a')), 'Bien reçu, merci.', 'la dernière reste celle qu''on montre en bref');
select tests.connecte('client_a');
select is((select jsonb_path_query_array(x, '$.retractation_reponses[*].texte') from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = (select numero from n)),
  '["Le livreur passe vendredi.", "Bien reçu, merci."]'::jsonb, 'le client lit les deux');
select ok((select not (x -> 'retractation_reponses' -> 0) ? 'par' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = (select numero from n)),
  'sans savoir qui, dans l''équipe, les a écrites');
reset role;
select is((select max(depuis) from public.commandes c, private.a_dire_au_client(c) d where c.id = tests.id('commande_a') and d.sujet = 'reponse'),
  (select (retractation_reponses -> -1 ->> 'le')::timestamptz from public.commandes where id = tests.id('commande_a')), 'à prévenir depuis la dernière réponse');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_repondre_retractation(tests.id('A'), (select numero from n), 'Non') $$, '42501', null, 'la préparation ne répond pas');
reset role;

select * from finish();
rollback;
