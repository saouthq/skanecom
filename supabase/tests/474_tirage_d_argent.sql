-- =====================================================================
-- 474 · Un tirage de gestes d'argent : ventes au téléphone, au magasin et à
--       un professionnel, « Il a déjà payé », avoirs, remises, retours,
--       échanges, prix changé en route, jours corrigés, refus et annulations
--       datés, règlements, versements, factures, gestes défaits. Mélangés
--       toujours dans le même ordre ; et, au fur et à mesure, les mêmes sommes
--       sont refaites à la main, au millime : la caisse (contre un journal tenu
--       ici, geste par geste), le livré, la TVA, le bilan du mois, le
--       tableur, Encaissements, les livreurs, le stock, la fiche du client,
--       les factures déjà faites.
--
--       Un refus de la base est une réponse comme une autre : on tire des
--       gestes sans regarder s'ils sont permis. Une erreur qui n'est pas
--       dite en français, jamais.
-- =====================================================================
begin;
\ir outils.psql

select plan(15);

-- Ce que la caisse doit dire : un lieu, un jour, une somme. `reg` ou `remb` : le geste dont elle vient, s'il se défait.
create temp table journal (numero text, jour date, lieu uuid, quoi text, montant bigint, reg uuid, remb uuid);
create temp table cde (rang serial, numero text primary key);
create temp table faits (k int, geste text);
create temp table refus (geste text, erreur text, etat text);
create temp table ecarts (k int, geste text, quoi text, vu text);
create temp table feuilles (id uuid primary key, empreinte text);

create function tests.lieu(p_nom text) returns uuid language sql stable as $$ select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.cmd(p_numero text) returns public.commandes language sql stable as $$ select c.* from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.un(variadic p text[]) returns text language sql volatile as $$ select p[1 + floor(random() * array_length(p, 1))::int] $$;
create function tests.oui(p_chance numeric) returns boolean language sql volatile as $$ select random() < p_chance $$;
create function tests.jour_tire() returns date language sql volatile as $$ select private.jour_tunis() - floor(random() * 45)::int $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('fiche_pro'), tests.id('A'), 'Bâtiplus', '+21620777001');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal, reglement_moyen, reglement_delai) values (tests.id('A'), tests.id('fiche_pro'), 'valide', 'Bâtiplus SARL', '1234567A/M/000', 'cheque', 30);
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values (tests.nouvel_id('p7'), tests.id('A'), 'cable-tire', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-1', '{"couleur": "Grise"}', 34000, 0, true), (tests.nouvel_id('broche'), tests.id('A'), tests.id('produit_a'), 'BRO-1', '{"couleur": "Dorée"}', 15350, 0, true),
  (tests.nouvel_id('manteau'), tests.id('A'), tests.id('produit_a'), 'MAN-1', '{"couleur": "Bleue"}', 64000, 0, true), (tests.nouvel_id('cable'), tests.id('A'), tests.id('p7'), 'CAB-1', '{}', 7777, 0, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"'),
  (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'stock.lieux', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.connecte('proprio_a');
reset role;
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax'), public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
update public.lieux_stock set retrait = true, adresse = '1 rue du Port', ville = nom where boutique_id = tests.id('A');
do $$
declare l text; v text;
begin
  foreach l in array array['Sfax', 'Gabès'] loop
    perform set_config('skanecom.lieu', tests.lieu(l)::text, true);
    foreach v in array array['foulard', 'broche', 'manteau', 'cable'] loop perform public.mouvement_stock(tests.id('A'), tests.id(v), 5000, 'reception', 'Pour le tirage'); end loop;
  end loop;
  perform set_config('skanecom.lieu', '', true);
end $$;

-- ---------------------------------------------------------------------
-- Les gestes : par les fonctions que la console appelle, sur une commande tirée parmi celles à qui il peut arriver
-- ---------------------------------------------------------------------
create function tests.vendre() returns text language plpgsql as $$
declare
  b uuid := tests.id('A'); sorte text := tests.un('domicile', 'domicile', 'domicile', 'retrait', 'comptoir', 'pro', 'pro'); moyen text := tests.un('especes', 'carte', 'cheque', 'virement');
  tel text := tests.un('20999881', '20999882', '20999883'); code text; remise jsonb; articles jsonb; livraison jsonb; c public.commandes; n text;
begin
  if sorte = 'pro' then tel := '20777001'; end if;
  -- Un avoir déjà donné, une remise, la livraison offerte.
  if sorte <> 'comptoir' and tests.oui(0.4) then 
    select p.code into code from public.codes_promo p join public.commande_remboursements r on r.code_promo_id = p.id join public.commandes o on o.id = r.commande_id join cde d on d.numero = o.numero
     where p.boutique_id = b and p.avoir and p.actif and private.avoir_solde(b, p.id) > 0 order by d.rang desc, p.valeur limit 1;
  end if;
  remise := case when code is not null then jsonb_build_object('code', code) when tests.oui(0.3) then '{"remise_millimes": "3333"}' when tests.oui(0.1) then '{"livraison_offerte": true}' else '{}' end;
  if sorte = 'comptoir' then remise := remise || jsonb_build_object('paye_par', moyen); elsif sorte = 'pro' then remise := remise || '{"reglement": {"moyen": "cheque", "delai": 30}}'; end if;
  articles := case when tests.oui(0.5) then jsonb_build_array(jsonb_build_object('variante_id', tests.id(tests.un('foulard', 'manteau')), 'quantite', 1 + floor(random() * 2)::int), jsonb_build_object('variante_id', tests.id(tests.un('broche', 'cable')), 'quantite', 1))
                   else jsonb_build_array(jsonb_build_object('variante_id', tests.id(tests.un('foulard', 'broche', 'manteau', 'cable')), 'quantite', 1 + floor(random() * 2)::int)) end;
  livraison := case when sorte in ('domicile', 'pro') then '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb
                    else jsonb_build_object('mode', sorte, case when sorte = 'comptoir' then 'lieu' else 'magasin' end, tests.lieu(tests.un('Sfax', 'Gabès'))) end;
  n := public.gestion_saisir_commande(b, gen_random_uuid()::text, case when sorte = 'comptoir' then 'magasin' else 'telephone' end, jsonb_build_object('nom', case when sorte = 'pro' then 'Bâtiplus' else 'Ridha' end, 'telephone', tel),
         articles, livraison, remise, true, null, (public.gestion_chiffrer_saisie(b, tel, articles, livraison, remise) ->> 'total_millimes')::bigint) ->> 'numero';
  insert into cde (numero) values (n);
  c := tests.cmd(n);
  if sorte <> 'comptoir' then update public.commandes set created_at = now() - interval '50 days', confirmee_at = now() - interval '50 days' where id = c.id;
  elsif c.total_millimes > 0 then insert into journal values (n, private.jour_tunis(), c.lieu_id, moyen, c.total_millimes); end if;
  return n;
end $$;

create function tests.geste(k int, g text) returns text language plpgsql as $$
declare
  b uuid := tests.id('A'); auj date := private.jour_tunis(); c public.commandes; o public.commandes; r jsonb; x record; l record; m bigint; frais bigint; j date; moyen text; ou text; suite text; n text; vieux uuid[];
  caisse uuid := case when tests.oui(0.5) then tests.lieu(tests.un('Sfax', 'Gabès')) end;  -- celle qu'on choisit à l'écran, sinon celle de la commande
begin
  if g = 'vendre' then return tests.vendre(); end if;

  -- Ce qui se fait sur plusieurs commandes, un règlement ou un versement.
  if g = 'versement' then
    select array_agg(y.numero order by y.rang) as numeros, sum(y.du)::bigint as du into x
      from (select k0.numero, d.rang, private.rapporte_par_livreur(k0) as du from public.commandes k0 join cde d on d.numero = k0.numero
             where k0.boutique_id = b and private.porte_par_livreur(k0) and not exists (select 1 from public.versement_commandes v where v.commande_id = k0.id) order by md5(d.rang || '-' || k) limit 3) y;
    if x.numeros is null then return null; end if;
    frais := (array[0, 7000, 5500])[1 + k % 3];
    m := x.du - frais * cardinality(x.numeros) - case when k % 2 = 0 then 1234 else 0 end;
    perform public.gestion_enregistrer_versement(b, 'Aramex', x.numeros, greatest(m, 0), tests.jour_tire(), null, null, frais);
    return array_to_string(x.numeros, ' ');
  elsif g in ('defaire_versement', 'completer_versement') then
    select v.* into l from public.versements v where v.boutique_id = b and v.annule_le is null and (g = 'defaire_versement' or private.manque_versement(v) > 0) order by md5(v.numeros[1] || k) limit 1;
    if not found then return null; end if;
    m := private.manque_versement((select v from public.versements v where v.id = l.id));
    if g = 'defaire_versement' then perform public.gestion_annuler_versement(b, l.id);
    elsif tests.oui(0.5) then perform public.gestion_completer_versement(b, l.id, m, auj);
    else perform public.gestion_solder_versement(b, l.id); end if;
    return array_to_string(l.numeros, ' ');
  elsif g = 'regler_deux' then  -- un paiement pour deux commandes du professionnel, parfois incomplet
    select array_agg(y.numero order by y.rang) as numeros, sum(y.du)::bigint as du into x
      from (select k0.numero, d.rang, private.doit_encore(k0) as du from public.commandes k0 join cde d on d.numero = k0.numero
             where k0.boutique_id = b and k0.mode_paiement = 'echeance' and not k0.payee_avance and k0.statut not in ('annulee', 'refusee') and private.doit_encore(k0) > 0 order by md5(d.rang || '-' || k) limit 2) y;
    if coalesce(cardinality(x.numeros), 0) < 2 then return null; end if;
    m := x.du - case when tests.oui(0.5) then 777 else 0 end; j := tests.jour_tire(); moyen := tests.un('especes', 'cheque', 'virement');
    r := public.gestion_noter_reglement(b, x.numeros, moyen, m, j);
    if moyen = 'especes' then insert into journal values (x.numeros[1], j, (tests.cmd(x.numeros[1])).lieu_id, 'reglement', m, (r ->> 'id')::uuid); end if;
    return moyen || ' ' || array_to_string(x.numeros, ' ');
  elsif g in ('erreur_de_saisie', 'rendre_un_paiement') then
    select z.* into l from public.reglements z where z.boutique_id = b and z.annule_le is null order by md5((select d.rang from cde d where d.numero = z.numeros[1]) || '-' || k), z.moyen, z.montant_millimes limit 1;
    if not found then return null; end if;
    if g = 'erreur_de_saisie' then
      perform public.gestion_annuler_reglement(b, l.id, case when l.moyen = 'cheque' then 'impaye' else 'erreur' end, null, null);
      -- (il n'est jamais entré : il quitte la caisse du jour où on l'avait noté ; la part déjà rendue au client, elle, y reste)
      update journal set montant = montant - l.montant_millimes where reg = l.id;
      delete from journal where montant = 0;
    else
      moyen := tests.un('especes', 'carte', 'cheque', 'virement');
      perform public.gestion_annuler_reglement(b, l.id, 'rendu', moyen, caisse::text);
      -- (il était bien entré : il y reste, et l'argent rendu sort aujourd'hui)
      if moyen in ('especes', 'carte') then insert into journal values (l.numeros[1], auj, coalesce(caisse, l.lieu_id, (tests.cmd(l.numeros[1])).lieu_id), case moyen when 'carte' then 'carte_rendue' else 'rendu' end, l.montant_millimes); end if;
    end if;
    return l.moyen || ' ' || array_to_string(l.numeros, ' ');
  end if;

  -- Ce qui se fait sur une commande.
  select k0.* into c from public.commandes k0 join cde d on d.numero = k0.numero
   where k0.boutique_id = b and case g
           when 'deja_paye' then k0.statut in ('confirmee', 'expediee') and k0.total_millimes - k0.deduit_millimes - k0.regle_millimes > 0 and (k0.mode_paiement = 'cod' or k0.payee_avance)
           when 'annuler' then k0.statut = 'confirmee' when 'modifier' then k0.statut = 'confirmee' when 'part' then k0.statut = 'confirmee'
           when 'livre' then k0.statut = 'expediee' when 'refuse' then k0.statut = 'expediee' when 'prix_en_route' then k0.statut = 'expediee' when 'annuler_partie' then k0.statut = 'expediee' and k0.mode_livraison = 'domicile'
           when 'corriger_le_jour' then k0.statut = 'livree' and not k0.sur_place when 'retour' then k0.statut = 'livree' when 'echange' then k0.statut = 'livree'
           when 'paye_autrement' then k0.statut = 'livree' and k0.mode_livraison = 'retrait' and k0.mode_paiement = 'cod' and k0.total_millimes > 0
           when 'defaire' then k0.statut in ('livree', 'refusee', 'annulee', 'expediee') when 'annuler_retour' then exists (select 1 from public.commande_remboursements z where z.commande_id = k0.id and z.echange_id is null) when 'annuler_echange' then k0.echange_de is not null
           when 'rendre_l_avance' then private.a_rendre(k0) > 0 and k0.payee_avance when 'regler' then k0.mode_paiement = 'echeance' and k0.statut not in ('annulee', 'refusee') and private.doit_encore(k0) > 0
           when 'facturer' then k0.statut not in ('annulee', 'refusee') when 'avoir' then exists (select 1 from public.factures f where f.commande_id = k0.id)
           when 'sort_du_colis' then private.colis_dehors(k0) and not k0.stock_reintegre end
   order by md5(d.rang || '-' || k) limit 1;
  if c.id is null then return null; end if;
  n := c.numero;
  case g
    when 'deja_paye' then
      moyen := tests.un('especes', 'especes', 'carte', 'cheque', 'virement'); j := tests.jour_tire(); m := c.total_millimes - c.deduit_millimes - c.regle_millimes;
      r := public.gestion_deja_paye(b, n, moyen, m, j, null, caisse::text, null);
      if moyen in ('especes', 'carte') then insert into journal values (n, j, coalesce(caisse, c.lieu_id), case moyen when 'carte' then 'carte' else 'reglement' end, m, (r ->> 'id')::uuid); end if;
      n := moyen || ' ' || n;
    when 'part' then perform public.gestion_expedier(b, n, 'confirmee', case when c.mode_livraison = 'domicile' then 'Aramex' end, null, true);
    when 'livre' then
      -- (retirée et payée sur place : l'argent est de ce jour-là)
      perform public.gestion_livrer(b, n, 'expediee', case when c.mode_livraison = 'retrait' and c.mode_paiement = 'cod' then auj else tests.jour_tire() end);
      c := tests.cmd(n);
      if c.mode_livraison = 'retrait' and c.mode_paiement = 'cod' and c.total_millimes > 0 then insert into journal values (n, auj, c.lieu_id, coalesce(c.paye_par, 'especes'), c.total_millimes); end if;
    when 'refuse' then perform public.gestion_refuser(b, n, 'expediee', tests.un('client', 'livreur', 'injoignable'), null, tests.jour_tire());
    when 'annuler' then perform public.gestion_annuler(b, n, 'confirmee', 'Il a changé d''avis');
    when 'annuler_partie' then perform public.gestion_annuler_partie(b, n, 'expediee', tests.un('jamais_arrivee', 'client', 'autre'), tests.un('revenu', 'revient', 'perdu'), 'Essai', case when tests.oui(0.7) then tests.jour_tire() end);
    when 'sort_du_colis' then if tests.oui(0.7) then perform public.gestion_colis_revenu(b, n); else perform public.gestion_colis_perdu(b, n); end if;
    when 'defaire' then
      perform public.gestion_defaire_geste(b, n, c.statut::text);
      if c.statut = 'livree' then delete from journal where numero = n and reg is null and remb is null and quoi in ('especes', 'carte', 'cheque', 'virement'); end if;
      n := c.statut || ' ' || n;
    when 'prix_en_route' then
      r := public.gestion_changer_prix_en_route(b, n, (array[0, 2000, 5000])[1 + k % 3], tests.oui(0.4), c.total_millimes);
      if not (r ->> 'ok')::boolean then return null; end if;
    when 'modifier' then
      r := (select jsonb_agg(jsonb_build_object('variante_id', z.variante_id, 'quantite', 1 + (z.quantite + k) % 3) order by z.sku) from public.commande_lignes z where z.commande_id = c.id);
      if not (public.gestion_modifier_commande(b, n, r, true) ->> 'ok')::boolean then return null; end if;
      perform public.gestion_modifier_commande(b, n, r, false, (public.gestion_modifier_commande(b, n, r, true) ->> 'total_millimes')::bigint);
    when 'corriger_le_jour' then
      perform public.gestion_corriger_livraison(b, n, tests.jour_tire());
      if c.mode_livraison = 'retrait' and c.mode_paiement = 'cod' then update journal set jour = private.jour_tunis((tests.cmd(n)).livree_at) where numero = n and reg is null and remb is null and quoi in ('especes', 'carte', 'cheque', 'virement'); end if;
    when 'paye_autrement' then
      moyen := tests.un('especes', 'carte', 'cheque', 'virement');
      perform public.gestion_paye_par(b, n, moyen, null);
      update journal set quoi = moyen where numero = n and reg is null and remb is null and quoi in ('especes', 'carte', 'cheque', 'virement');
    when 'retour' then
      select z.* into l from public.commande_lignes z where z.commande_id = c.id order by md5(z.sku || k) limit 1;
      -- Son prix, une somme rondelette, ou tout ce que valait la commande.
      m := case when tests.oui(0.7) then l.prix_unitaire_millimes when tests.oui(0.5) then 5001 else c.total_millimes end;
      moyen := tests.un('especes', 'especes', 'carte', 'virement', 'avoir', 'avoir', 'aucun', 'deduit');
      vieux := array(select z.id from public.commande_remboursements z where z.commande_id = c.id);
      r := public.gestion_retour_client(b, n, jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)), 'avis', null, case when moyen = 'aucun' then 0 else m end, moyen);
      m := (r ->> 'rembourse_millimes')::bigint - (r ->> 'deduit_millimes')::bigint;
      -- (des espèces rendues sur une livraison ne sortent d'aucune caisse sans qu'on le dise)
      if m > 0 and (moyen = 'carte' or moyen = 'especes' and c.mode_livraison = 'retrait') then
        insert into journal select n, auj, c.lieu_id, case moyen when 'carte' then 'carte_rendue' else 'rendu' end, m, null, z.id from public.commande_remboursements z where z.commande_id = c.id and z.id <> all (vieux);
      end if;
      n := moyen || ' ' || n;
    when 'annuler_retour' then
      perform public.gestion_annuler_retour(b, n);
      delete from journal where remb is not null and not exists (select 1 from public.commande_remboursements z where z.id = journal.remb);
    when 'echange' then
      select z.* into l from public.commande_lignes z where z.commande_id = c.id order by md5(z.sku || k) limit 1;
      ou := tests.un('place', 'envoi', 'retrait'); suite := tests.un('especes', 'especes', 'carte', 'avoir', 'virement', 'deduit', 'aucun'); moyen := tests.un('especes', 'carte', 'cheque', 'virement');
      r := jsonb_build_object('cle', gen_random_uuid(), 'rendues', jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)),
             'nouvelles', jsonb_build_array(jsonb_build_object('variante_id', tests.id(tests.un('foulard', 'broche', 'manteau', 'cable')), 'quantite', 1)),
             'remise', jsonb_build_object('mode', ou, 'piece', 'la', 'lieu', tests.lieu(tests.un('Sfax', 'Gabès'))), 'argent', jsonb_build_object('mode', suite, 'paye_par', moyen));
      -- L'écran compte d'abord (à blanc), puis enregistre les deux sommes qu'il a montrées.
      r := r || jsonb_build_object('compte', public.gestion_echanger(b, n, r ->> 'cle', r -> 'rendues', r -> 'nouvelles', 'taille', null, r -> 'remise', r -> 'argent', true, null, null));
      r := public.gestion_echanger(b, n, r ->> 'cle', r -> 'rendues', r -> 'nouvelles', 'taille', null, r -> 'remise', r -> 'argent', false, (r #>> '{compte,a_encaisser_millimes}')::bigint, (r #>> '{compte,a_rendre_millimes}')::bigint);
      o := c; c := tests.cmd(r ->> 'numero');
      insert into cde (numero) values (c.numero);
      if ou <> 'place' then update public.commandes set created_at = now() - interval '50 days', confirmee_at = now() - interval '50 days' where id = c.id;
      elsif c.mode_paiement = 'cod' and c.total_millimes > 0 then insert into journal values (c.numero, auj, c.lieu_id, moyen, c.total_millimes); end if;
      -- L'écart rendu : au magasin où se fait l'échange ; envoyée, à celui de la vente.
      insert into journal
      select n, auj, case when ou <> 'envoi' then c.lieu_id else o.lieu_id end, case suite when 'carte' then 'carte_rendue' else 'rendu' end, z.montant_millimes - z.deduit_millimes, null, z.id
        from public.commande_remboursements z where z.echange_id = c.id and z.mode <> 'echange' and z.montant_millimes > z.deduit_millimes and (suite = 'carte' or suite = 'especes' and (ou <> 'envoi' or o.mode_livraison = 'retrait'));
      n := ou || ' ' || suite || ' ' || n || ' ' || c.numero;
    when 'annuler_echange' then
      suite := tests.un('comme_avant', 'rendre'); moyen := tests.un('especes', 'avoir', 'carte', 'virement');
      select k0.* into o from public.commandes k0 where k0.id = c.echange_de;
      vieux := array(select z.id from public.commande_remboursements z where z.commande_id = o.id);
      perform public.gestion_annuler_echange(b, n, suite, 5000, moyen);
      if c.statut = 'livree' then delete from journal where numero = n and reg is null and remb is null; end if;
      delete from journal where remb is not null and not exists (select 1 from public.commande_remboursements z where z.id = journal.remb);
      insert into journal
      select o.numero, auj, o.lieu_id, case z.mode when 'carte' then 'carte_rendue' else 'rendu' end, z.montant_millimes - z.deduit_millimes, null, z.id
        from public.commande_remboursements z where z.commande_id = o.id and z.id <> all (vieux) and z.montant_millimes > z.deduit_millimes and (z.mode = 'carte' or z.mode = 'especes' and o.mode_livraison = 'retrait');
      n := suite || ' ' || n;
    when 'rendre_l_avance' then
      moyen := tests.un('especes', 'especes', 'carte', 'cheque', 'virement');
      r := public.gestion_rendre_avance(b, n, private.a_rendre(c), moyen, caisse::text);
      if moyen in ('especes', 'carte') then insert into journal values (n, auj, coalesce(caisse, c.lieu_id), case moyen when 'carte' then 'carte_rendue' else 'rendu' end, (r ->> 'montant_millimes')::bigint); end if;
      n := moyen || ' ' || n;
    when 'regler' then
      moyen := tests.un('especes', 'cheque', 'virement', 'traite'); j := tests.jour_tire(); m := private.doit_encore(c); if tests.oui(0.4) then m := greatest(m / 2, 1); end if;
      r := public.gestion_noter_reglement(b, array[n], moyen, m, j, null, null, null, case when moyen = 'traite' then j + 60 end);
      if moyen = 'especes' then insert into journal values (n, j, c.lieu_id, 'reglement', m, (r ->> 'id')::uuid); end if;
      n := moyen || ' ' || n;
    when 'facturer' then perform public.gestion_faire_facture(b, n);
    when 'avoir' then
      r := public.gestion_facture_commande(b, n);
      perform public.gestion_faire_avoir(b, n, (r #>> '{a_faire,0,remboursement_id}')::uuid, 'Essai');
  end case;
  insert into feuilles select f.id, md5(f.contenu::text) from public.factures f where f.boutique_id = b on conflict do nothing;
  return n;
end $$;
-- Tout le tirage tient dans une transaction, où tout a la même heure : « le dernier retour » s'y tirerait au sort. Un millionième de seconde entre deux gestes.
create function tests.apres(k int) returns void language plpgsql as $$
declare quand timestamptz := now() - (5000 - k) * interval '1 microsecond';
begin
  update public.commande_remboursements set created_at = quand where boutique_id = tests.id('A') and created_at = now();
  update public.commande_retours set created_at = quand where boutique_id = tests.id('A') and created_at = now();
  update public.reglements set created_at = quand where boutique_id = tests.id('A') and created_at = now();
  update public.reglements set annule_le = quand where boutique_id = tests.id('A') and annule_le = now();
  update public.commande_evenements set created_at = quand where boutique_id = tests.id('A') and created_at = now();
end $$;

-- ---------------------------------------------------------------------
-- Les mêmes sommes, refaites à la main
-- ---------------------------------------------------------------------
create function tests.verifie(k int, g text) returns void language plpgsql as $$
declare b uuid := tests.id('A'); auj date := private.jour_tunis(); du date := private.jour_tunis() - 60; r jsonb; x record; f record; mois date; fin date;
begin
  -- La caisse, jour par jour et magasin par magasin.
  insert into ecarts
  select k, g, 'caisse', coalesce(v.jour, w.jour) || ' ' || coalesce(v.somme, '-') || ' ; attendu ' || coalesce(w.somme, '-')
    from (select jour, lieu_id, concat_ws(' ', especes, carte, cheque, virement, coalesce(reglements, 0), coalesce(rendu, 0), coalesce(carte_rendue, 0)) as somme from private.caisse_jours(b, du, auj)) v
    full join (select jour, lieu, concat_ws(' ', coalesce(sum(montant) filter (where quoi = 'especes'), 0), coalesce(sum(montant) filter (where quoi = 'carte'), 0), coalesce(sum(montant) filter (where quoi = 'cheque'), 0), coalesce(sum(montant) filter (where quoi = 'virement'), 0),
                      coalesce(sum(montant) filter (where quoi = 'reglement'), 0), coalesce(sum(montant) filter (where quoi = 'rendu'), 0), coalesce(sum(montant) filter (where quoi = 'carte_rendue'), 0)) as somme from journal group by 1, 2) w on w.jour = v.jour and w.lieu is not distinct from v.lieu_id
   where coalesce(v.somme, '0 0 0 0 0 0 0') <> coalesce(w.somme, '0 0 0 0 0 0 0');
  -- La caisse du mois et le tableur de la caisse : la somme de ces jours, espèces nettes et carte nette.
  select coalesce(sum(case when quoi in ('especes', 'reglement') then montant when quoi = 'rendu' then -montant end), 0) as especes, coalesce(sum(case quoi when 'carte' then montant when 'carte_rendue' then -montant end), 0) as carte into f from journal;
  select coalesce(sum((z ->> 'especes')::bigint + coalesce((z ->> 'reglements')::bigint, 0) - coalesce((z ->> 'rendu')::bigint, 0)), 0) as especes, coalesce(sum((z ->> 'carte')::bigint - coalesce((z ->> 'carte_rendue')::bigint, 0)), 0) as carte
    into x from jsonb_array_elements(public.gestion_caisse_periode(b, du, auj) -> 'jours') z;
  if x is distinct from f then insert into ecarts values (k, g, 'caisse du mois', concat_ws(' ', x, f)); end if;
  select coalesce(sum((z ->> 'especes')::bigint + coalesce((z ->> 'reglements')::bigint, 0) - coalesce((z ->> 'rendu')::bigint, 0)), 0) as especes into x from jsonb_array_elements(public.gestion_export_caisse(b, du, auj)) z;
  if x.especes <> f.especes then insert into ecarts values (k, g, 'caisse du mois', 'tableur ' || x.especes || ' ' || f.especes); end if;

  -- Chaque commande : ce qu'elle a reçu, ce qui est rendu, où en est son règlement, l'ordre de ses étapes.
  insert into ecarts
  select k, g, 'commande', z.numero || ' ' || z.pourquoi
    from (select c.numero, concat_ws(', ',
                   case when c.regle_millimes <> coalesce((select sum(rc.montant_millimes) from public.reglement_commandes rc join public.reglements q on q.id = rc.reglement_id where rc.commande_id = c.id and q.annule_le is null), 0) then 'réglé ' || c.regle_millimes end,
                   case when c.rembourse_millimes <> coalesce((select sum(q.montant_millimes) from public.commande_remboursements q where q.commande_id = c.id), 0) then 'rendu ' || c.rembourse_millimes end,
                   case when c.rembourse_millimes > c.total_millimes + c.echange_credit_millimes + private.regle_par_avoir(c) then 'plus rendu que vendu' end,
                   case when c.mode_paiement = 'cod' and (c.regle_millimes <> 0 or c.payee_avance) then 'payée à la livraison, et réglée' end,
                   case when c.payee_avance and c.regle_millimes = 0 and c.statut <> 'livree' then 'payée d''avance, sans paiement' end,
                   case when c.payee_avance and c.echeance_le is not null then 'une échéance sur une avance' end,
                   case when least(c.total_millimes, c.regle_millimes, c.total_millimes - c.deduit_millimes) < 0 then 'négatif' end,
                   case when c.statut = 'livree' and (c.statut_paiement = 'paye') <> (c.mode_paiement = 'cod' or c.regle_millimes >= c.total_millimes - c.deduit_millimes) and (c.mode_paiement = 'cod' or c.total_millimes > c.deduit_millimes) then 'dite ' || c.statut_paiement end,
                   case when c.expediee_at is not null and (c.expediee_at > coalesce(c.livree_at, c.cloturee_at) or c.confirmee_at > c.expediee_at) then 'étapes dans le désordre' end) as pourquoi
            from public.commandes c join cde d on d.numero = c.numero where c.boutique_id = b) z where z.pourquoi <> '';

  -- Le livré, la TVA et le bilan, mois par mois.
  for mois in select m::date from generate_series(date_trunc('month', du), date_trunc('month', auj), interval '1 month') m loop
    fin := (mois + interval '1 month')::date - 1;
    r := public.gestion_tva_periode(b, mois, fin);
    if private.livre_du_mois(b, mois) <> (r #>> '{total,ttc}')::bigint + coalesce((r ->> 'sans_taux_millimes')::bigint, 0) then insert into ecarts values (k, g, 'TVA', concat_ws(' ', mois, private.livre_du_mois(b, mois), r)); end if;
    r := public.gestion_bilan_mois(b, mois);
    select coalesce(sum(v.frais_millimes) filter (where v.recu_le between mois and fin), 0) as garde, coalesce(sum(greatest(v.attendu_millimes - v.frais_millimes - v.recu_millimes, 0)) filter (where private.jour_tunis(v.solde_le) between mois and fin), 0) as perdu
      into x from public.versements v where v.boutique_id = b and v.annule_le is null;
    select count(*) filter (where c.statut = 'refusee' and c.mode_livraison = 'domicile') as refusees, count(*) filter (where c.statut = 'annulee' and c.expediee_at is not null and c.mode_livraison = 'domicile') as parties
      into f from public.commandes c where c.boutique_id = b and private.jour_tunis(c.cloturee_at) between mois and fin;
    if (private.livre_du_mois(b, mois), private.livre_du_mois(b, mois), x.garde::bigint, x.perdu::bigint, private.livre_du_mois(b, mois) - (r ->> 'tva_millimes')::bigint - x.garde::bigint - x.perdu::bigint, f.refusees, f.parties)
       is distinct from ((r ->> 'livre_millimes')::bigint, (r ->> 'ventes_millimes')::bigint + (r ->> 'livraison_millimes')::bigint, (r #>> '{livreurs,garde_millimes}')::bigint, (r #>> '{livreurs,perdu_millimes}')::bigint, (r ->> 'reste_millimes')::bigint, (r ->> 'refusees')::bigint, (r ->> 'annulees_parties')::bigint)
       then insert into ecarts values (k, g, 'bilan', concat_ws(' ', mois, r, x, f)); end if;
  end loop;

  -- Le tableur : hors taxe + TVA = le total payé ; les colonnes des taux aussi ; ce qui est vraiment sorti.
  insert into ecarts
  select k, g, 'tableur', concat_ws(' ', z ->> 'numero', z)
    from jsonb_array_elements(public.gestion_export(b, 'commandes')) z join cde d on d.numero = z ->> 'numero' join public.commandes c on c.boutique_id = b and c.numero = d.numero
    cross join lateral (select coalesce((z ->> 'ht')::bigint, 0) + coalesce((z ->> 'tva')::bigint, 0) as ttc, coalesce((select sum(q.montant_millimes - q.deduit_millimes) from public.commande_remboursements q where q.commande_id = c.id), 0) as sorti,
                               (select coalesce(sum((z ->> t.cle)::bigint), 0) from unnest(array['base_19', 'tva_19', 'base_13', 'tva_13', 'base_7', 'tva_7', 'base_0']) t(cle)) as colonnes) v
   where v.ttc + coalesce((z ->> 'sans_taux')::bigint, 0) <> c.total_millimes + private.regle_par_avoir(c) or v.colonnes <> v.ttc or coalesce((z ->> 'rendu')::bigint, 0) <> v.sorti;

  -- Ce qui reste dehors : chez les clients (Encaissements, Revenus) et chez les livreurs.
  select coalesce(sum(private.doit_encore(c)), 0) as du, coalesce(sum(c.total_millimes + private.regle_par_avoir(c) - c.rembourse_millimes), 0) as livre,
         coalesce(sum(private.du_livreur(c)) filter (where c.mode_paiement = 'cod' and c.mode_livraison = 'domicile' and not exists (select 1 from public.versement_commandes v where v.commande_id = c.id)), 0)
         - coalesce(sum(private.a_remettre(c)) filter (where c.mode_paiement <> 'cod' and c.mode_livraison = 'domicile' and not exists (select 1 from public.versement_commandes v where v.commande_id = c.id)), 0) as livreurs
    into x from public.commandes c where c.boutique_id = b and c.statut = 'livree';
  r := private.argent_livre(b, now() - interval '100 days', null, null);
  if (r ->> 'livre_millimes')::bigint <> x.livre or (r ->> 'a_regler_millimes')::bigint <> x.du then insert into ecarts values (k, g, 'encaissements', concat_ws(' ', r, x)); end if;
  if (public.gestion_reglements_dus(b) ->> 'du_millimes')::bigint <> x.du then insert into ecarts values (k, g, 'encaissements', concat_ws(' ', public.gestion_reglements_dus(b) ->> 'du_millimes', x)); end if;
  select coalesce(sum((z ->> 'total_millimes')::bigint), 0) as du into f from jsonb_array_elements(public.gestion_encaissements(b) -> 'a_recevoir') z;
  if f.du <> x.livreurs then insert into ecarts values (k, g, 'livreurs', concat_ws(' ', f.du, x)); end if;

  -- Le stock : ses mouvements, et la somme des magasins.
  insert into ecarts
  select k, g, 'stock', v.sku || ' ' || v.stock from public.variantes v where v.boutique_id = b and v.id in (tests.id('foulard'), tests.id('broche'), tests.id('manteau'), tests.id('cable'))
     and (v.stock <> (select sum(z.delta) from public.stock_mouvements z where z.variante_id = v.id) or v.stock <> (select sum(z.quantite) from public.stock_lieux z where z.variante_id = v.id));
  -- Une facture faite ne bouge plus, quoi qu'il arrive ensuite à sa commande.
  insert into ecarts select k, g, 'feuille', fa.numero from feuilles z join public.factures fa on fa.id = z.id where md5(fa.contenu::text) <> z.empreinte;
  -- La fiche de chaque client : ce qu'il doit, ce qu'on lui doit.
  insert into ecarts
  select k, g, 'fiche du client', concat_ws(' ', h, z)
    from (select c.client_id, nullif(coalesce(sum(private.doit_encore(c)) filter (where c.statut = 'livree'), 0), 0) as du, coalesce(sum(private.a_rendre(c)) filter (where c.payee_avance), 0) as rendre from public.commandes c join cde d on d.numero = c.numero where c.boutique_id = b and c.client_id is not null group by 1) z
    cross join lateral (select public.gestion_client(b, z.client_id::text) -> 'chiffres' as h) q
   where (h #>> '{du,du_millimes}')::bigint is distinct from z.du or (h ->> 'a_rendre')::bigint <> z.rendre;
  -- Ce que lit le client : jamais une date de règlement changée, s'il a payé d'avance.
  insert into ecarts select k, g, 'ce qu''il lit', concat_ws(' ', c.numero, private.dit_a_l_acheteur(c)) from public.commandes c join cde d on d.numero = c.numero where c.boutique_id = b and c.payee_avance and private.dit_a_l_acheteur(c) -> 'echeance_changee' <> 'null'::jsonb;
end $$;

-- ---------------------------------------------------------------------
-- Le tirage : chaque tour joue tous les gestes une fois, dans un ordre à lui
-- ---------------------------------------------------------------------
create function tests.joue(p_tours int) returns void language plpgsql as $$
declare k int := 0; g text; n text; v_message text; v_etat text;
begin
  for tour in 1 .. p_tours loop
    for g in select x from unnest(array['vendre', 'vendre', 'vendre', 'vendre', 'vendre', 'deja_paye', 'deja_paye', 'deja_paye', 'part', 'part', 'part', 'part', 'livre', 'livre', 'livre', 'livre', 'refuse', 'annuler', 'annuler_partie', 'sort_du_colis', 'defaire', 'defaire', 'prix_en_route', 'prix_en_route', 'modifier', 'corriger_le_jour', 'paye_autrement',
                                         'retour', 'retour', 'retour', 'annuler_retour', 'annuler_retour', 'echange', 'echange', 'annuler_echange', 'rendre_l_avance', 'regler', 'regler_deux', 'erreur_de_saisie', 'rendre_un_paiement', 'versement', 'versement', 'completer_versement', 'completer_versement', 'defaire_versement', 'facturer', 'facturer', 'avoir']) with ordinality u(x, i)
              order by case when tour = 1 and x in ('vendre', 'part') then 0 else 1 end, md5(tour || '-' || i) loop
      k := k + 1;
      begin
        n := tests.geste(k, g);
        perform tests.apres(k);
      exception when others then
        get stacked diagnostics v_message = message_text, v_etat = returned_sqlstate;
        insert into refus values (g, v_message, v_etat);
        n := null;
      end;
      if n is not null then insert into faits values (k, g || ' ' || n); end if;
      -- (tous les 18 gestes, pour tenir en quelques secondes : à 1, on trouve lequel a fait l'écart)
      if k % 18 = 0 then perform tests.verifie(k, g || ' ' || coalesce(n, '')); end if;
      if exists (select 1 from ecarts) then return; end if;
    end loop;
  end loop;
  perform tests.verifie(k, 'fin');
end $$;

select setseed(0.474);
select tests.joue(6);
-- (un écart arrête le tirage)
create function pg_temp.ecart(p_quoi text) returns text language sql as $$ select 'geste ' || k || ', ' || geste || ' : ' || left(vu, 600) from ecarts where quoi = p_quoi order by k limit 1 $$;
select is(pg_temp.ecart('caisse'), null, 'la caisse, jour par jour et magasin par magasin');
select is(pg_temp.ecart('caisse du mois'), null, 'la caisse du mois, et son tableur');
select is(pg_temp.ecart('commande'), null, 'chaque commande : ce qu''elle a reçu, ce qui est rendu, ses étapes dans l''ordre');
select is(pg_temp.ecart('TVA'), null, 'la TVA compte ce qui est livré');
select is(pg_temp.ecart('bilan'), null, 'le bilan du mois');
select is(pg_temp.ecart('tableur'), null, 'le tableur des commandes');
select is(pg_temp.ecart('encaissements'), null, 'ce que doivent les clients : Encaissements et Revenus');
select is(pg_temp.ecart('livreurs'), null, 'ce que doivent les livreurs');
select is(pg_temp.ecart('stock'), null, 'le stock');
select is(pg_temp.ecart('feuille'), null, 'les factures déjà faites');
select is(pg_temp.ecart('fiche du client'), null, 'la fiche du client');
select is(pg_temp.ecart('ce qu''il lit'), null, 'ce que lit le client');
-- Et le tirage a vraiment tiré : sur 27 sortes de gestes, presque toutes ont réussi, et aucun refus n'est une panne.
select cmp_ok((select count(distinct split_part(geste, ' ', 1))::int from faits), '>=', 24, 'presque toutes les sortes de gestes ont réussi au moins une fois');
select is((select string_agg(distinct geste || ' : ' || etat || ' ' || left(erreur, 200), ' | ') from refus where etat not in ('23514', 'P0002', '42501')), null, 'un refus se dit en français, jamais une panne');
select cmp_ok((select count(*)::int from faits), '>=', 150, 'au moins 150 gestes acceptés');

select * from finish();
rollback;
