-- =====================================================================
-- 337 · Le timbre d'une facture est à la charge de la boutique (séance
--       finale : Mourad N076, Nadia N094, clients N064, console N094). Le
--       client qui paie sa facture au millime solde sa commande, même après
--       un avoir ; et la facture faite après la livraison vaut l'argent reçu.
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'facture.timbre_millimes', '1000'),
  (tests.id('A'), 'legal.raison_sociale', '"Khelil SARL"'), (tests.id('A'), 'legal.adresse', '"Sfax"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

create temp table n (nom text primary key, numero text);
grant all on n to authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function tests.cmd(p_nom text) returns public.commandes language sql security definer as $$
  select * from public.commandes where boutique_id = tests.id('A') and numero = pg_temp.n(p_nom) $$;
create function tests.doit(p_nom text) returns bigint language sql security definer as $$ select private.doit_encore(tests.cmd(p_nom)) $$;
create function tests.fac(p_nom text, p_genre text) returns public.factures language sql security definer as $$
  select f.* from public.factures f where f.commande_id = (tests.cmd(p_nom)).id and f.genre = p_genre $$;
create function pg_temp.saisit(p_nom text, p_q integer, p_reglement jsonb default null) returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), gen_random_uuid()::text, 'telephone', '{"nom": "Walid", "telephone": "20 000 001"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', p_q)),
    '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
    case when p_reglement is null then '{}'::jsonb else jsonb_build_object('reglement', p_reglement) end, true, null, 100000 * p_q + 6000) ->> 'numero' $$;
create function pg_temp.paie(p_nom text, p_montant bigint) returns jsonb language sql as $$
  select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n(p_nom)], 'virement', p_montant, current_date, 'VIR-1') $$;

-- ---------------------------------------------------------------------
-- 1. À crédit : trois gaines, une rendue et déduite, la facture payée au millime
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.saisit('credit', 3, '{"moyen": "virement", "delai": 30}');
select public.gestion_expedier(tests.id('A'), pg_temp.n('credit'), 'confirmee', 'Aramex', null);
select public.gestion_livrer(tests.id('A'), pg_temp.n('credit'), 'expediee');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('credit'));
select is((select row(f.total_millimes, f.timbre_millimes)::text from tests.fac('credit', 'facture') f), '(306000,1000)', 'la facture : 306,000, le timbre rangé à part');
select is(tests.doit('credit'), 306000::bigint, 'il doit le total de sa commande, sans dinar de plus');
create temp table ligne as select l.id from public.commande_lignes l where l.commande_id = (tests.cmd('credit')).id;
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), pg_temp.n('credit'), (select jsonb_build_array(jsonb_build_object('ligne_id', id, 'quantite', 1, 'remettre', true)) from ligne),
  'defaut', null, 100000, 'virement') $$, 'une gaine rendue, déduite de ce qu''il doit');
select lives_ok($$ select public.gestion_faire_avoir(tests.id('A'), pg_temp.n('credit'), (select id from public.commande_remboursements where commande_id = (tests.cmd('credit')).id), null) $$, 'son avoir');
select is((select row(f.total_millimes, f.timbre_millimes)::text from tests.fac('credit', 'avoir') f), '(100000,0)', 'l''avoir : 100,000, sans timbre');
select is(tests.doit('credit'), (tests.fac('credit', 'facture')).total_millimes - (tests.fac('credit', 'avoir')).total_millimes, 'reste dû = facture moins avoir : 206,000');
select is(tests.indice($$ select pg_temp.paie('credit', 207000) $$), 'trop', 'un dinar de plus, celui du timbre, n''est pas dû');
select lives_ok($$ select pg_temp.paie('credit', 206000) $$, 'le net de sa facture, au millime : accepté');
select is((select row(tests.doit('credit'), c.statut_paiement)::text from tests.cmd('credit') c), '(0,paye)', '… et la commande est soldée');

-- ---------------------------------------------------------------------
-- 2. À la livraison, facture demandée après coup : elle vaut l'argent reçu
-- ---------------------------------------------------------------------
select pg_temp.saisit('livree', 1);
select public.gestion_expedier(tests.id('A'), pg_temp.n('livree'), 'confirmee', 'Aramex', null);
select public.gestion_livrer(tests.id('A'), pg_temp.n('livree'), 'expediee');
select is((select row(c.total_millimes, c.statut_paiement)::text from tests.cmd('livree') c), '(106000,paye)', 'le livreur a encaissé 106,000');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('livree'));
select is((tests.fac('livree', 'facture')).total_millimes, (tests.cmd('livree')).total_millimes, 'la facture du lendemain : le même montant, au millime');
select is((tests.fac('livree', 'facture')).contenu #>> '{paiement,paye}', 'true', '… et elle se dit payée');

select * from finish();
rollback;
