-- =====================================================================
-- 253 · Les comptes professionnels, de la demande à la réponse
--       (…_comptes_pro_reponse)
-- =====================================================================
begin;
\ir outils.psql

select plan(21);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
create function tests.demande(p_matricule text) returns text language plpgsql as $$
declare v_indice text;
begin
  return public.demander_compte_pro(tests.id('A'), 'Bâtiplus SARL', p_matricule) ->> 'matricule_fiscal';
exception when check_violation then
  get stacked diagnostics v_indice = pg_exception_hint;
  return 'refus:' || v_indice;
end $$;
create function tests.facture(p_matricule text) returns boolean language plpgsql as $$
begin
  perform public.facturation_lisible(jsonb_build_object('raison_sociale', 'Bâtiplus SARL', 'matricule_fiscal', p_matricule));
  return true;
exception when check_violation then return false;
end $$;
create function tests.reponse() returns jsonb language sql as $$ select public.compte_pro_reponse(tests.id('A'), tests.id('fiche_client_a')) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Le même contrôle à la demande et à la facture
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(tests.demande('7654321'), 'refus:matricule', '« 7654321 », sans sa lettre : refusé dès la demande');
select is(tests.demande('7654321/b/m/000'), '7654321/B/M/000', 'complet : pris, en majuscules');
select is(tests.demande('7654321 B M 000'), '7654321BM000', 'avec des espaces : pris');
select is(tests.demande(null), null, 'il reste facultatif');
select is(tests.demande('   '), null, 'vide : comme absent');
select is(tests.demande(x.m) not like 'refus:%', tests.facture(x.m), 'demande et facture d''accord sur « ' || x.m || ' »')
  from (values ('1234567A/M/000'), ('12345678A'), ('123456A'), ('ABCDEFGH'), ('1234567A/M/000/12345678901234567890'), ('1234567-A-P-M-000')) x(m);

-- ---------------------------------------------------------------------
-- 2. La réponse, et par où la dire
-- ---------------------------------------------------------------------
reset role;
select ok(not has_function_privilege('anon', 'public.compte_pro_reponse(uuid, uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.compte_pro_reponse(uuid, uuid)', 'execute'), 'par le serveur seul');
update auth.users set email = 'achats@batiplus.test' where id = tests.id('client_a');
select tests.service();
select is(tests.reponse(), null, 'une demande sans réponse : rien à dire');
reset role;
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_decider_compte_pro(%L, %L, 'valide') $$, tests.id('A'), tests.id('fiche_client_a')), 'la boutique valide');
reset role;
select tests.service();
select is(tests.reponse() - 'boutique', '{"statut": "valide", "origine": "client", "raison_sociale": "Bâtiplus SARL", "motif": null, "email": null, "telephone": null}'::jsonb,
          'aucun message réglé (commande.courriels_client éteint) : rien ne part');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true');
select tests.service();
select is(tests.reponse() ->> 'email', 'achats@batiplus.test', 'commande.courriels_client allumé : son e-mail');
select is(tests.reponse() -> 'boutique' ->> 'nom', 'Essai A', 'au nom de la boutique');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"');
select tests.service();
select is(tests.reponse() ->> 'telephone', '+21620000001', 'des SMS à ses clients : son numéro aussi');
reset role;
update public.comptes_pro set statut = 'demande' where client_id = tests.id('fiche_client_a');
select tests.connecte('proprio_a');
select public.gestion_decider_compte_pro(tests.id('A'), tests.id('fiche_client_a'), 'refuse', 'Réservé aux entreprises du bâtiment');
reset role;
select tests.service();
select is(tests.reponse() ->> 'statut', 'refuse', 'refusée : la réponse aussi');
select is(tests.reponse() ->> 'motif', 'Réservé aux entreprises du bâtiment', 'avec le motif que la boutique a écrit pour lui');
reset role;
update public.comptes_pro set statut = 'retire' where client_id = tests.id('fiche_client_a');
select tests.service();
select is(tests.reponse(), null, 'retiré : c''est à l''équipe de le dire');

select * from finish();
rollback;
