-- =====================================================================
-- 422 · Un message d'argent dit ce qui est dû, et quand (Mourad N089) : la
--       facture et « Le prochain appel » savent où en est le règlement.
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'),
  (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create function pg_temp.commande(p_nom text, p_statut text, p_mode text, p_regle bigint) returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, reglement_moyen, reglement_delai,
                                total_millimes, sous_total_millimes, regle_millimes, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Walid Ayari', '+21620000001', '1 rue de Rome', 'Sfax', 'sfax', p_statut::public.statut_commande, p_mode::public.mode_paiement,
          case when p_mode = 'echeance' then 'virement' end, case when p_mode = 'echeance' then 30 end, 972000, 972000, p_regle,
          case when p_statut = 'livree' then now() end, case when p_statut = 'livree' then now() end);
  insert into public.commande_lignes (boutique_id, commande_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes) values (tests.id('A'), tests.id(p_nom), 'Peinture', 972000, 1, 972000);
$$;
select pg_temp.commande('livree', 'livree', 'echeance', 0), pg_temp.commande('cod', 'livree', 'cod', 0),
       pg_temp.commande('acompte', 'recue', 'echeance', 500000), pg_temp.commande('recue', 'recue', 'cod', 0);
create function tests.n(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
grant execute on function tests.n(text) to authenticated;

select tests.connecte('proprio_a');
create temporary table fa as select nom, public.gestion_faire_facture(tests.id('A'), tests.n(nom), 'Walid Ayari', null) ->> 'numero' as numero from unnest(array['livree', 'cod']) nom;
create function pg_temp.r(p_nom text) returns jsonb language sql as $$ select public.gestion_facture(tests.id('A'), (select numero from fa where nom = p_nom)) -> 'reglement' $$;
select is(pg_temp.r('livree') ->> 'reste_millimes', '972000', 'la facture à échéance dit ce qui reste');
select is((pg_temp.r('livree') ->> 'echeance_le')::date, ((now() at time zone 'Africa/Tunis')::date + 30), '… et pour quand');
select is(pg_temp.r('cod'), 'null'::jsonb, 'payée à la livraison : rien à en dire');

reset role;
update public.commandes set regle_millimes = 972000 where id = tests.id('livree');
select tests.connecte('proprio_a');
select is(pg_temp.r('livree') ->> 'reste_millimes', '0', 'réglée depuis : la feuille ne change pas, le message si');

create temporary table l as select c ->> 'numero' as numero, c from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'a_confirmer') -> 'commandes') c;
select is((select c ->> 'reste_millimes' from l where numero = tests.n('acompte')), '472000', 'un acompte de 500 sur 972 : il reste 472, pas 972');
select is((select c ->> 'total_millimes' from l where numero = tests.n('acompte')), '972000', '… et le total ne change pas');
select is((select c ->> 'reste_millimes' from l where numero = tests.n('recue')), null, 'à la livraison : rien de tel');

select * from finish();
rollback;
