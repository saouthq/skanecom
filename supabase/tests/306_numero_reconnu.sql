-- =====================================================================
-- 306 · Le numéro qu'on reconnaît (…_numero_reconnu) : un compte ouvert par
--       e-mail, retrouvé au comptoir une fois reconnu par l'équipe ; jamais
--       pris d'office sur un numéro déclaré, même pour un pro validé.
-- =====================================================================
begin;
\ir outils.psql

select plan(33);

create function tests.lu(p_tel text) returns jsonb language sql stable as $$ select public.gestion_saisie_client(tests.id('A'), p_tel) $$;
create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return 'passée';
exception when others then
  get stacked diagnostics v = pg_exception_hint;
  return coalesce(nullif(v, ''), sqlstate);
end $$;
grant execute on function tests.lu(text), tests.indice(text) to authenticated, anon;

-- Walid : un compte par e-mail, son numéro déclaré ; Amel : un compte ordinaire, le même numéro déclaré ; et une fiche sans compte.
select tests.cree_utilisateur('walid'), tests.cree_utilisateur('amel');
insert into public.clients (id, boutique_id, user_id, nom, telephone, nb_commandes) values
  (tests.nouvel_id('f_walid'), tests.id('A'), tests.id('walid'), 'Walid Ben Salah', '+21671555120', 3),
  (tests.nouvel_id('f_amel'), tests.id('A'), tests.id('amel'), 'Amel', '+21671555120', 0);
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;

-- ---------------------------------------------------------------------
-- Déclaré, pas prouvé : proposé, jamais pris
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select is(tests.lu('71 555 120') ->> 'connu', 'false', 'deux comptes déclarent ce numéro : aucun n''est pris d''office');
select is((select jsonb_agg(x ->> 'nom') from jsonb_array_elements(tests.lu('71555120') -> 'peut_etre') x), '["Walid Ben Salah", "Amel"]'::jsonb, 'l''écran les propose, le plus fidèle d''abord');
select is(tests.lu('71555120') #>> '{peut_etre,0,email}', 'walid@tests.skanecom.local', 'avec l''e-mail du compte : de quoi lui demander');
select is(tests.lu('98123456') -> 'peut_etre', '[]'::jsonb, 'un numéro que personne ne déclare : rien à proposer');
reset role;
select is(private.fiche_du_numero(tests.id('A'), '+21671555120'), null, 'et la commande ouvrirait une fiche neuve');

-- ---------------------------------------------------------------------
-- « C'est lui »
-- ---------------------------------------------------------------------
create function tests.reconnait(p_qui text, p_tel text, p_oui boolean default true) returns text language sql volatile as $$
  select tests.indice(format('select public.gestion_reconnaitre_client(%L, %L, %L, %L)', tests.id('A'), tests.id(p_qui), p_tel, p_oui)) $$;
grant execute on function tests.reconnait(text, text, boolean) to authenticated, anon;
-- Un pro validé : proposé comme tel, pas pris d'office (l'attaque : 216).
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, matricule_fiscal, statut) values (tests.id('A'), tests.id('f_walid'), 'Bâtiplus SARL', '1234567A', 'valide');
select tests.connecte('confirm_a');
select is((select concat_ws(' ', x ->> 'connu', x #>> '{peut_etre,0,pro}', x #>> '{peut_etre,1,pro}') from (select tests.lu('71555120') as x) t), 'false true false', 'validé par la boutique : l''écran le dit, sans le prendre');
select is(tests.reconnait('f_walid', '71 555 120'), 'passée', '« C''est lui »');
select is((select concat_ws(' ', x ->> 'connu', x ->> 'pro', x ->> 'compte') from (select tests.lu('71555120') as x) t), 'true Bâtiplus SARL true', 'au comptoir, il est « Pro » : ses prix');
select is(tests.lu('71555120') -> 'peut_etre', '[]'::jsonb, 'un compte trouvé : l''autre n''est plus proposé');
reset role;
select is(private.fiche_du_numero(tests.id('A'), '+21671555120'), tests.id('f_walid'), 'la commande va à son compte');
update public.clients set nom = 'Walid B.' where id = tests.id('f_walid');
select isnt((select numero_reconnu_le from public.clients where id = tests.id('f_walid')), null, 'corriger son nom ne défait rien');
update public.clients set telephone = '+21671555121' where id = tests.id('f_walid');
select is((select numero_reconnu_le from public.clients where id = tests.id('f_walid')), null, 'il change de numéro : plus rien n''est reconnu');
select is(private.fiche_du_numero(tests.id('A'), '+21671555121'), null, 'donner le numéro d''un autre ne prend pas ses commandes');
select tests.connecte('confirm_a');
select is(tests.reconnait('f_amel', '71 555 999'), 'change', 'le numéro tapé n''est pas celui du compte : refusé');
select is(tests.reconnait('f_amel', '71 555 120'), 'passée', 'l''équipe reconnaît Amel');
select is(tests.lu('71555120') ->> 'nom', 'Amel', 'elle est retrouvée à son numéro');
reset role;
select is((select concat_ws(' ', cible, apres ->> 'reconnu') from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'client.numero_reconnu' order by id desc limit 1), 'Amel true', 'le journal le dit');
select tests.connecte('confirm_a');
select is(tests.reconnait('f_amel', '71555120', false), 'passée', '« Ce n''est pas lui » : on revient dessus');
select is(tests.lu('71555120') ->> 'connu', 'false', 'le compte n''est plus pris');
select is(tests.reconnait('f_amel', '71555120'), 'passée', '(reconnue de nouveau)');
reset role;

-- Une fiche sans compte au même numéro : le compte reconnu passe devant ; pas encore reconnu, il est proposé à côté.
insert into public.clients (id, boutique_id, nom, telephone, created_at) values (tests.nouvel_id('f_libre'), tests.id('A'), 'Amel (téléphone)', '+21671555120', now() - interval '1 year');
select is(private.fiche_du_numero(tests.id('A'), '+21671555120'), tests.id('f_amel'), 'le compte reconnu, avant une fiche sans compte');
update public.clients set numero_reconnu_le = null where id = tests.id('f_amel');
select tests.connecte('confirm_a');
select is((select concat_ws(' ', x ->> 'nom', x #>> '{peut_etre,0,nom}') from (select tests.lu('71555120') as x) t), 'Amel (téléphone) Amel', 'sinon la fiche sans compte, et le compte proposé');
reset role;
-- Le code SMS reste le plus fort.
update public.clients set numero_reconnu_le = now() where id = tests.id('f_amel');
select tests.cree_utilisateur('sms');
update auth.users set phone = '21671555120', phone_confirmed_at = now() where id = tests.id('sms');
insert into public.clients (id, boutique_id, user_id, nom, telephone) values (tests.nouvel_id('f_sms'), tests.id('A'), tests.id('sms'), 'Le vrai', '+21671555120');
select is(private.fiche_du_numero(tests.id('A'), '+21671555120'), tests.id('f_sms'), 'qui a tapé le code SMS passe devant tous');
-- Le compte supprimé : sa fiche redevient une fiche sans compte.
update public.clients set user_id = null where id = tests.id('f_amel');
select is((select numero_reconnu_le from public.clients where id = tests.id('f_amel')), null, 'le compte parti : rien n''est gardé');

-- ---------------------------------------------------------------------
-- Qui peut
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select is(tests.reconnait('f_walid', '71555121'), 'role', 'la lecture seule : non');
reset role; select tests.connecte('proprio_b');
select is(tests.reconnait('f_walid', '71555121'), 'role', 'une autre boutique : non');
select is(tests.indice(format('select public.gestion_reconnaitre_client(%L, %L, %L)', tests.id('B'), tests.id('f_walid'), '71555121')), 'client', 'ni depuis la sienne');
reset role; select tests.connecte('client_a');
select is(tests.reconnait('f_walid', '71555121'), 'role', 'un client : non');
reset role;
select is(has_function_privilege(r, 'public.gestion_reconnaitre_client(uuid, uuid, text, boolean)', 'execute'), v, r || ' : reconnaître') from (values ('authenticated', true), ('anon', false)) x(r, v);
select is(has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute'), false, f || ' : fermée')
  from unnest(array['private.comptes_du_numero(uuid, text)', 'private.fiche_du_numero(uuid, text)', 'private.numero_a_reconnaitre()']) f;

select * from finish();
rollback;
