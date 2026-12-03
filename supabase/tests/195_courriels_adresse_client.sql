-- =====================================================================
-- 195 · Les e-mails de suivi d'un client connecté par SMS (sans adresse
--       de connexion) partent à l'adresse qu'il a donnée (migration
--       …_courriels_adresse_client, revue de Luna, document 2, V2).
-- =====================================================================
begin;
\ir outils.psql

select plan(4);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true');
-- Le compte du client A devient un compte créé par son numéro : pas d'adresse de connexion.
update auth.users set email = null where id = (select user_id from public.clients where id = tests.id('fiche_client_a'));

create function pg_temp.commande(p_cle text, p_contact_email text) returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, origine)
  values (tests.nouvel_id(p_cle), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', p_contact_email, '1 rue de Rome', 'Tunis', 'tunis', 'vitrine');
$$;
create function pg_temp.adresse(p_cle text) returns text language sql as $$
  select e -> 'a' ->> 0 from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) e
   where e -> 'commande' ->> 'numero' = (select numero from public.commandes where id = tests.id(p_cle))
$$;

-- Sans aucune adresse : « sans adresse », comme avant.
select pg_temp.commande('c_rien', null);
select is(pg_temp.adresse('c_rien'), null, 'ni compte, ni fiche, ni commande : rien ne part');
select is((select etat from public.courriels_commandes where commande_id = tests.id('c_rien')), 'sans_adresse', 'et la file le note');

-- L'adresse donnée dans « Mes informations » (la fiche du client).
update public.clients set email = 'cliente.sms@exemple.tn' where id = tests.id('fiche_client_a');
select pg_temp.commande('c_fiche', null);
select is(pg_temp.adresse('c_fiche'), 'cliente.sms@exemple.tn', 'connecté par SMS : l''adresse de sa fiche reçoit le suivi');

-- Sans fiche renseignée, celle donnée à la commande.
update public.clients set email = null where id = tests.id('fiche_client_a');
select pg_temp.commande('c_tunnel', 'au.tunnel@exemple.tn');
select is(pg_temp.adresse('c_tunnel'), 'au.tunnel@exemple.tn', 'à défaut, l''adresse donnée à la commande');

select * from finish();
rollback;
