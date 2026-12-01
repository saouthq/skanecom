-- =====================================================================
-- 160 · « Je m'en occupe », « À moi », et la fidélité
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

select c.id as cmd_id, c.numero as cmd_numero, c.client_id as cmd_client from public.commandes c
 where c.boutique_id = tests.id('A') and c.statut = 'recue' and c.client_id is not null limit 1 \gset

-- Le confirmateur prend la commande pour lui ; il ne la confie pas à un autre.
select tests.connecte('confirm_a');
select lives_ok(format('select public.gestion_prendre_commande(%L, %L, auth.uid())', tests.id('A'), :'cmd_numero'), 'je m''en occupe');
select is((public.gestion_liste_commandes(tests.id('A'), 'a_confirmer', null, 50, 0, true) ->> 'total')::int, 1, '« À moi » : la commande prise');
select is((public.gestion_liste_commandes(tests.id('A'), 'a_confirmer', null, 50, 0, true) -> 'compteurs' ->> 'a_moi')::int, 1, 'le compteur « À moi »');
select throws_ok(format('select public.gestion_prendre_commande(%L, %L, %L)', tests.id('A'), :'cmd_numero', tests.id('proprio_a')), '42501', null,
  'confier à un autre : propriétaire ou administrateur');
reset role;

select tests.connecte('proprio_a');
select is((public.gestion_liste_commandes(tests.id('A'), 'a_confirmer', null, 50, 0, true) ->> 'total')::int, 0, 'pour un autre : rien à lui');
reset role;

-- La fidélité : coupée, rien ; allumée, un palier franchi donne un bon.
update public.commandes set statut = 'livree' where id = :'cmd_id';
select is((select count(*)::int from public.fidelite_bons where client_id = :'cmd_client'), 0, 'coupée : pas de bon');

insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'fidelite.actif', 'true'), (tests.id('A'), 'fidelite.palier_millimes', '10000');
-- Les bons sont des codes promo : le module Promotions ouvert.
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'promotions', true)
  on conflict (boutique_id, module) do update set actif = true;
update public.commandes set total_millimes = 25000 where id = :'cmd_id';  -- deux paliers de 10 TND
update public.commandes set statut = 'expediee' where id = :'cmd_id';
update public.commandes set statut = 'livree' where id = :'cmd_id';
select is((select count(*)::int from public.fidelite_bons where client_id = :'cmd_client'), 1, '25 TND livrés, palier de 10 : un bon (au plus un par livraison)');
select ok((select p.code from public.fidelite_bons b join public.codes_promo p on p.id = b.code_promo_id
            where b.client_id = :'cmd_client' limit 1) like 'MERCI-%', 'un code MERCI-…');
select is((select limite_utilisations from public.fidelite_bons b join public.codes_promo p on p.id = b.code_promo_id
            where b.client_id = :'cmd_client' limit 1), 1, 'à usage unique');

select * from finish();
rollback;
