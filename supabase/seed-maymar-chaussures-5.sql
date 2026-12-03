-- =====================================================================
-- Maymar (aperçu, démonstration de chaussures), cinquième passe : ce qu'un
-- visiteur de la démonstration doit pouvoir voir du backoffice sans rien
-- régler lui-même.
--   · Le stock en deux lieux (réglage stock.lieux) : « Magasin », qui sert
--     les commandes, garde une ou deux paires par pointure ; « Dépôt », qui
--     reçoit les arrivages, garde le reste. La somme reste le stock à vendre.
--   · Deux tickets d'assistance d'exemple (l'un résolu, l'autre où SkanEcom
--     attend la réponse de la boutique), pour montrer le fil des échanges.
-- Rejouable sans effet : rien n'est fait si la boutique a déjà des lieux.
-- =====================================================================
do $$
declare
  b        uuid := (select id from plateforme.boutiques where slug = 'maymar');
  magasin  uuid;
  depot    uuid;
  gerant   uuid;
  support  uuid;
  t        uuid;
begin
  if b is null or not exists (select 1 from public.categories where boutique_id = b and slug = 'escarpins')
     or exists (select 1 from public.lieux_stock where boutique_id = b) then
    return;
  end if;

  -- Les lieux
  insert into public.reglages (boutique_id, cle, valeur) values (b, 'stock.lieux', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
  insert into public.lieux_stock (boutique_id, nom, position, sert_les_commandes, recoit_les_arrivages)
  values (b, 'Magasin', 0, true, false) returning id into magasin;
  insert into public.lieux_stock (boutique_id, nom, position, sert_les_commandes, recoit_les_arrivages)
  values (b, 'Dépôt', 1, false, true) returning id into depot;
  insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
  select b, magasin, v.id, least(v.stock, 2) from public.variantes v where v.boutique_id = b and v.stock > 0;
  insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
  select b, depot, v.id, v.stock - 2 from public.variantes v where v.boutique_id = b and v.stock > 2;

  -- Les tickets d'exemple (s'il y a quelqu'un pour les avoir écrits)
  -- Qui les a écrits : le compte de démonstration commun (« demo@… »), jamais le compte d'une personne
  -- (son adresse se lirait dans le ticket, que tout visiteur de la démonstration peut ouvrir).
  select m.user_id into gerant from plateforme.membres m join auth.users u on u.id = m.user_id
   where m.boutique_id = b and m.actif and m.role = 'proprietaire' and u.email like 'demo@%' order by m.user_id limit 1;
  select a.user_id into support from plateforme.administrateurs a order by a.user_id limit 1;
  if gerant is null or exists (select 1 from plateforme.tickets where boutique_id = b) then
    return;
  end if;

  insert into plateforme.tickets (boutique_id, sujet, categorie, etat, ouvert_par, ouvert_le, pris_par, premiere_reponse_le,
                                  dernier_le, dernier_cote, resolu_le, vu_boutique_le, vu_skanecom_le)
  values (b, 'Passer des paires du dépôt au magasin', 'question', 'resolu', gerant, now() - interval '6 days', support,
          now() - interval '6 days' + interval '25 minutes', now() - interval '6 days' + interval '2 hours', 'boutique',
          now() - interval '6 days' + interval '2 hours', now(), now())
  returning id into t;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, evenement, cree_le) values
    (t, 'boutique', gerant, E'Bonjour,\nnous avons reçu l''arrivage au dépôt. Comment faire passer une partie des pointures au magasin sans tout ressaisir ?', null, now() - interval '6 days'),
    (t, 'skanecom', support, E'Bonjour,\ndans Stock, onglet Lieux, ouvrez « Transférer des pièces » : choisissez le dépôt, tapez les quantités par pointure (ou scannez les boîtes), puis « Transférer ».\nLe stock à vendre ne bouge pas : seules les paires changent de lieu.', null, now() - interval '6 days' + interval '25 minutes'),
    (t, 'boutique', gerant, 'Parfait, c''est fait pour 14 paires. Merci !', null, now() - interval '6 days' + interval '2 hours'),
    (t, 'boutique', gerant, null, 'resolu', now() - interval '6 days' + interval '2 hours' + interval '1 second');

  insert into plateforme.tickets (boutique_id, sujet, categorie, etat, ouvert_par, ouvert_le, pris_par, premiere_reponse_le,
                                  dernier_le, dernier_cote, vu_boutique_le, vu_skanecom_le)
  values (b, 'Des étiquettes de prix pour les boîtes', 'idee', 'attente', gerant, now() - interval '1 day', support,
          now() - interval '1 day' + interval '40 minutes', now() - interval '1 day' + interval '40 minutes', 'skanecom',
          now() - interval '1 day', now())
  returning id into t;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, cree_le) values
    (t, 'boutique', gerant, E'Bonjour,\nau magasin nous collons une étiquette sur chaque boîte. Serait-il possible de les imprimer depuis le backoffice, avec le prix et le code-barres ?', now() - interval '1 day'),
    (t, 'skanecom', support, E'Bonjour, c''est noté.\nPour voir ce qui est faisable : imprimez-vous sur des planches A4 d''étiquettes, ou avec une imprimante à étiquettes ? Et combien par semaine, à peu près ?', now() - interval '1 day' + interval '40 minutes');
end
$$;
