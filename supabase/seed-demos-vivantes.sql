-- =====================================================================
-- SkanEcom · jeux de démonstration de l'aperçu : VRAIS EN TOUTE SAISON
-- =====================================================================
-- · Maison Selma annonçait « Le lin d'été est arrivé » en décembre : ses
--   phrases ne disent plus de saison ; sa robe « en lin » est en maille, on
--   le voit sur la photo (alpha, clients).
-- · Atelier Ocre promettait la mer à La Marsa, qu'aucune photo ne montre, et
--   un WhatsApp sur un numéro fixe.
-- · Dar Alia, Yasmine Beauté et Maison Selma n'avaient que les commandes de
--   leurs avis, la quincaillerie aucune : deux mois et demi d'activité, comme
--   les autres (console N085). Leurs dates avancent ensuite toutes seules
--   (demonstrations_rafraichir).
-- · Une démonstration remplie avant les versements : « 12 167 TND chez les
--   livreurs depuis 529 jours ». Les livreurs ont payé, sauf la semaine en
--   cours ; et ce qu'ils gardent par colis est noté, plus un écart.
-- · Chacune a son objectif du mois : le livré du mois dernier, plus un dixième.
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh). Rejouable ; sans effet si la boutique n'existe pas,
-- ou si sa phrase a déjà été changée à la main.
-- =====================================================================

do $$
declare
  selma uuid := (select id from plateforme.boutiques where slug = 'maison-selma' and demonstration);
  ocre  uuid := (select id from plateforme.boutiques where slug = 'atelier-ocre' and demonstration);
  ce_mois constant date := date_trunc('month', now() at time zone 'Africa/Tunis')::date;
  jour    constant integer := extract(day from now() at time zone 'Africa/Tunis');
  b     record;
begin
  if selma is not null then
    update public.reglages set valeur = '"Livraison offerte dès 250 dinars, partout en Tunisie"'
     where boutique_id = selma and cle = 'vitrine.annonce' and valeur #>> '{}' like 'Le lin d''été est arrivé%';
    update public.themes t
       set sections = (select jsonb_agg(case when s.x #>> '{textes,titre_fr}' = 'L''été se porte en couleurs.'
                                             then jsonb_set(s.x, '{textes,titre_fr}', '"La vie se porte en couleurs."') else s.x end order by s.o)
                         from jsonb_array_elements(t.sections) with ordinality s(x, o))
     where t.boutique_id = selma and t.sections::text like '%L''été se porte en couleurs.%';
    update public.produits
       set nom_fr = 'Robe à bretelles en maille',
           description_fr = 'Maille de coton côtelée, bretelles fines réglables, longueur genou. Elle suit le corps sans le serrer.'
     where boutique_id = selma and slug = 'robe-bretelles-terracotta' and nom_fr = 'Robe à bretelles en lin';
    update public.produit_images i set alt_fr = replace(i.alt_fr, 'en lin', 'en maille')
      from public.produits p
     where p.boutique_id = selma and p.slug = 'robe-bretelles-terracotta' and i.boutique_id = selma and i.produit_id = p.id;
    update public.avis a set texte = replace(a.texte, 'Le lin est beau et tombe très bien.', 'La maille est belle et tombe très bien.')
      from public.produits p
     where p.boutique_id = selma and p.slug = 'robe-bretelles-terracotta' and a.boutique_id = selma and a.produit_id = p.id
       and a.texte like 'Le lin est beau%';
  end if;

  if ocre is not null then
    update public.produits
       set nom_fr = 'Un appartement clair à La Marsa',
           description_fr = $t$Un appartement des années 1980, cloisonné et sombre, rendu à la lumière. Nous avons ouvert la cuisine sur le séjour, déplacé la salle de bains pour libérer la façade, et choisi des matières simples, qui vieillissent bien : chaux, chêne huilé, lin lavé.

Les rangements disparaissent dans les murs, dessinés sur mesure et fabriqués par un menuisier de Ben Arous : le séjour garde toute sa largeur, et la lumière toute la place.$t$
     where boutique_id = ocre and slug = 'appartement-la-marsa' and nom_fr = 'Un appartement face à la mer, à La Marsa';
    -- 70 est un numéro fixe : on l'appelle, on ne lui écrit pas sur WhatsApp.
    delete from public.reglages where boutique_id = ocre and cle = 'contact.whatsapp' and valeur #>> '{}' like '21670%';
  end if;

  -- Toutes à aujourd'hui d'abord : les mois se comptent ensuite sur leurs vraies dates.
  perform public.demonstrations_rafraichir(50);
  for b in
    select x.id,
           floor(extract(epoch from now() - (select max(c.created_at) from public.commandes c where c.boutique_id = x.id)) / 86400)::integer as retard
      from plateforme.boutiques x
     where x.slug in ('dar-alia', 'yasmine-beaute', 'maison-selma', 'quincaillerie-demo') and private.demonstration_sans_risque(x.id)
       and (select count(*) from public.commandes c where c.boutique_id = x.id) <= 40
       and not exists (select 1 from public.stock_mouvements m where m.boutique_id = x.id and m.commentaire = 'Arrivage (activité simulée)')
  loop
    if b.retard >= 1 then perform private.demonstration_avancer(b.id, b.retard); end if;
    continue when (select count(*) from public.commandes c where c.boutique_id = b.id and c.created_at > now() - interval '90 days') > 20;
    perform private.simuler_activite_complete(b.id, 75);
    perform private.demonstration_visites(b.id);
  end loop;

  for b in
    select x.id from plateforme.boutiques x
     where private.demonstration_sans_risque(x.id)
       and (select count(*) from public.commandes c where c.boutique_id = x.id) > 20
       and not exists (select 1 from public.versements v where v.boutique_id = x.id)
  loop
    perform private.simuler_suites(b.id);
  end loop;
  update public.versements v set frais_colis_millimes = 3000, frais_millimes = 3000 * cardinality(v.numeros)
   where private.demonstration_sans_risque(v.boutique_id) and v.frais_colis_millimes is null and v.annule_le is null
     and v.attendu_millimes - v.recu_millimes = 3000 * cardinality(v.numeros);

  -- L'objectif : les deux derniers mois, l'un tenu, l'autre manqué de peu ; et celui du mois, à portée de son rythme.
  -- Jamais celui que quelqu'un a fixé.
  insert into public.objectifs_mois (boutique_id, mois, montant_millimes)
  select l.id, l.mois, greatest(100000, round(l.vise / 100000) * 100000)::bigint
    from (select x.id, m.mois,
                 case when m.mois < ce_mois then private.livre_du_mois(x.id, m.mois) * m.part
                      when jour < 10 then private.livre_du_mois(x.id, (ce_mois - interval '1 month')::date) * m.part
                      else least(private.livre_du_mois(x.id, (ce_mois - interval '1 month')::date),
                                 private.livre_du_mois(x.id, ce_mois) * 31.0 / jour) * m.part end as vise
            from plateforme.boutiques x
           cross join lateral (values ((ce_mois - interval '2 months')::date, 0.9), ((ce_mois - interval '1 month')::date, 1.05), (ce_mois, 1.1)) m(mois, part)
           where private.demonstration_sans_risque(x.id)) l
   where l.vise > 0
  on conflict (boutique_id, mois) do update set montant_millimes = excluded.montant_millimes where objectifs_mois.fixe_par is null;
end $$;
