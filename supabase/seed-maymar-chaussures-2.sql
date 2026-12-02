-- =====================================================================
-- Maymar chaussures, deuxième passe (APERÇU SEULEMENT, après
-- seed-maymar-chaussures.sql) : ce qui restait des valises, et les cartes.
--
--   · « Garantie 24 mois » venait des réglages des valises : des souliers
--     ne s'annoncent pas garantis deux ans. La garantie annoncée tombe à
--     zéro (plus de ligne en tête du site ni dans les engagements) et la
--     question de la page d'aide parle de l'échange de pointure.
--   · Une boutique de sept marques : la marque au-dessus du nom sur les
--     cartes (catalogue.marque_carte), et un seul fond sous les photos
--     (style « fonds » : fondus ; les photos elles-mêmes ont été ramenées
--     au blanc, outils/demo-chaussures/fonds.mjs).
-- Rejouable sans effet : chaque geste est une mise à jour.
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'maymar');
begin
  if b is null then
    return;
  end if;

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'sav.garantie_mois', '0'),
    (b, 'catalogue.marque_carte', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

  update public.themes
     set style = coalesce(style, '{}'::jsonb) || '{"fonds": "fondus"}'::jsonb
   where boutique_id = b;

  update public.pages_boutique
     set corps_fr = replace(corps_fr,
       E'### Mes articles sont-ils garantis ?\nOui, 24 mois. Un souci ? Signalez-le depuis « Mes commandes » : nous vous rappelons. Le détail : [Garantie et SAV](/garantie-et-sav).',
       E'### Et si la pointure ne va pas ?\nL''échange de pointure est offert sous 7 jours : chaussures non portées, dans leur boîte. Demandez-le depuis « Mes commandes » : nous vous rappelons.')
   where boutique_id = b and slug = 'questions-frequentes';
end
$$;
