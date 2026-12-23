-- =====================================================================
-- SkanEcom · jeux de démonstration de l'aperçu : VRAIS EN TOUTE SAISON
-- =====================================================================
-- · Maison Selma annonçait « Le lin d'été est arrivé » en décembre : ses
--   phrases ne disent plus de saison ; sa robe « en lin » est en maille, on
--   le voit sur la photo (alpha, clients).
-- · Atelier Ocre promettait la mer à La Marsa, qu'aucune photo ne montre, et
--   un WhatsApp sur un numéro fixe.
-- · Dar Alia et Yasmine Beauté n'avaient que les commandes de leurs avis :
--   deux mois et demi d'activité, comme les autres (console N085). Leurs
--   dates avancent ensuite toutes seules (demonstrations_rafraichir).
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh). Rejouable ; sans effet si la boutique n'existe pas,
-- ou si sa phrase a déjà été changée à la main.
-- =====================================================================

do $$
declare
  selma uuid := (select id from plateforme.boutiques where slug = 'maison-selma' and demonstration);
  ocre  uuid := (select id from plateforme.boutiques where slug = 'atelier-ocre' and demonstration);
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

  for b in
    select x.id,
           floor(extract(epoch from now() - (select max(c.created_at) from public.commandes c where c.boutique_id = x.id)) / 86400)::integer as retard
      from plateforme.boutiques x
     where x.slug in ('dar-alia', 'yasmine-beaute') and x.demonstration
       and (select count(*) from public.commandes c where c.boutique_id = x.id) <= 20
       and not exists (select 1 from public.vitrine_visites w where w.boutique_id = x.id having count(*) >= 500)
  loop
    if b.retard >= 1 then perform private.demonstration_avancer(b.id, b.retard); end if;
    perform private.simuler_activite_complete(b.id, 75);
  end loop;
end $$;
