-- =====================================================================
-- Démonstrations justes (revue de Luna, doc. 6, « les sept métiers »)
-- =====================================================================
-- · Phone House Tunis et DEWALT Tunisie annoncent une garantie (12 mois,
--   3 ans) : le module « Garantie et SAV » est allumé, pour que le client
--   ait un moyen suivi de la faire jouer (« Faire une demande »).
-- · DEWALT : les prix importés étaient au millime (1 962,251 TND), qu'on ne
--   rend pas en espèces au livreur. Arrondis à 100 millimes (le générateur
--   aussi, outils/demo-dewalt/generer.py) ; les émojis du site source (✅)
--   retirés des descriptions.
-- Rejouable : rien ne change la deuxième fois.
-- =====================================================================
do $$
declare
  ph uuid := (select id from plateforme.boutiques where slug = 'phone-house-tunis');
  dw uuid := (select id from plateforme.boutiques where slug = 'dewalt-tunisie');
begin
  if ph is not null then
    insert into plateforme.modules_actifs (boutique_id, module) values (ph, 'sav') on conflict do nothing;
    insert into public.reglages (boutique_id, cle, valeur) values (ph, 'sav.garantie_mois', '12')
      on conflict (boutique_id, cle) do nothing;
  end if;

  if dw is not null then
    insert into plateforme.modules_actifs (boutique_id, module) values (dw, 'sav') on conflict do nothing;
    insert into public.reglages (boutique_id, cle, valeur) values (dw, 'sav.garantie_mois', '36')
      on conflict (boutique_id, cle) do nothing;

    update public.variantes v
       set prix_millimes = round(v.prix_millimes / 100.0)::bigint * 100,
           prix_barre_millimes = case
             when v.prix_barre_millimes is null then null
             when round(v.prix_barre_millimes / 100.0)::bigint * 100 > round(v.prix_millimes / 100.0)::bigint * 100
               then round(v.prix_barre_millimes / 100.0)::bigint * 100
           end
     where v.boutique_id = dw and (v.prix_millimes % 100 <> 0 or coalesce(v.prix_barre_millimes, 0) % 100 <> 0);
    update public.produits p
       set prix_min_millimes = (select min(v.prix_millimes) from public.variantes v where v.boutique_id = dw and v.produit_id = p.id)
     where p.boutique_id = dw and p.prix_min_millimes is distinct from
           (select min(v.prix_millimes) from public.variantes v where v.boutique_id = dw and v.produit_id = p.id);

    update public.produits p
       set description_fr = btrim(regexp_replace(regexp_replace(p.description_fr, '[\U0001F300-\U0001FAFF☀-➿️]', '', 'g'), '[ \t]{2,}', ' ', 'g'))
     where p.boutique_id = dw and p.description_fr ~ '[\U0001F300-\U0001FAFF☀-➿️]';
  end if;
end
$$;
