-- =====================================================================
-- mehdi (aperçu seulement) : la démonstration créée dans la console était
-- restée vide — cinq rayons de la maison, aucun article. Elle reçoit ce que
-- le bouton « Remplir » de la console lui aurait donné : le catalogue, les
-- photos et l'accueil de Dar Alia (même métier, mêmes rayons), puis une
-- activité simulée pour que son backoffice ait des commandes à montrer.
-- Par les fonctions de la console, donc tracé au journal ; l'acteur est le
-- premier administrateur de la plateforme.
-- Rejouable sans effet ; sans boutique « mehdi » (en local), ne fait rien.
-- =====================================================================
do $$
declare
  c uuid := (select id from plateforme.boutiques where slug = 'mehdi' and demonstration);
  s uuid := (select id from plateforme.boutiques where slug = 'dar-alia' and demonstration);
  a uuid := (select user_id from plateforme.administrateurs order by created_at, user_id limit 1);
begin
  if c is null or s is null or a is null then
    return;
  end if;
  if not exists (select 1 from public.produits where boutique_id = c) then
    perform public.console_remplir_demonstration(a, c, s);
  end if;
  if not exists (select 1 from public.commandes where boutique_id = c) then
    perform public.console_simuler_activite(a, c, 75);
  end if;
end
$$;
