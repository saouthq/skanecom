-- =====================================================================
-- SkanEcom · une deuxième déclinaison sur un produit qui n'en avait
-- qu'une (demandé par Skander, 04/12, sur DEWALT Tunisie)
-- =====================================================================
-- Un produit à « déclinaison unique » n'avait pas d'axe (taille, couleur…)
-- et la fiche ne proposait rien pour lui en donner un : les axes ne
-- naissaient qu'à la création, à l'import ou en dupliquant. Un geste :
-- ce qui distingue les déclinaisons (Couleur, Taille, Longueur…), la
-- valeur de celle qui existe (elle garde son stock, son prix, ses ventes,
-- son code-barres) et celle de la nouvelle (sa référence, son prix ; elle
-- arrive sans stock). Tout ou rien.
-- =====================================================================

create function public.gestion_ajouter_premiere_declinaison(
  p_boutique_id       uuid,
  p_produit_id        uuid,
  p_axe               text,
  p_valeur_existante  text,
  p_valeur_nouvelle   text,
  p_sku               text,
  p_prix              bigint
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label  text := btrim(coalesce(p_axe, ''));
  v_cle    text;
  v_avant  text := btrim(coalesce(p_valeur_existante, ''));
  v_apres  text := btrim(coalesce(p_valeur_nouvelle, ''));
  v_id     uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  perform 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id for update;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  if exists (select 1 from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id) then
    raise exception 'Ce produit a déjà ses déclinaisons : ajoutez-en une depuis « Ajouter une déclinaison »'
      using errcode = 'check_violation', hint = 'axes';
  end if;
  if v_label = '' or length(v_label) > 40 then
    raise exception 'Dites ce qui distingue les déclinaisons (Couleur, Taille…)' using errcode = 'check_violation', hint = 'axe';
  end if;
  -- La clé de l'axe : le nom en minuscules, sans accents ni espaces (« Longueur de câble » → longueur_de_cable).
  v_cle := btrim(regexp_replace(translate(lower(v_label), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa'),
                                 '[^a-z0-9]+', '_', 'g'), '_');
  if v_cle = '' then
    raise exception 'Le nom « % » n''est pas lisible', v_label using errcode = 'check_violation', hint = 'axe';
  end if;
  if v_avant = '' or v_apres = '' or length(v_avant) > 60 or length(v_apres) > 60 then
    raise exception 'Donnez une valeur à chacune des deux déclinaisons' using errcode = 'check_violation', hint = 'options';
  end if;
  if lower(v_avant) = lower(v_apres) then
    raise exception 'Les deux déclinaisons ont la même valeur : « % »', v_apres using errcode = 'check_violation', hint = 'combinaison';
  end if;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  values (p_boutique_id, p_produit_id, v_cle, v_label, 0);
  -- Celle qui existe (et une ancienne retirée de la vente, s'il y en a) reçoit son nom.
  update public.variantes v set options = jsonb_build_object(v_cle, v_avant)
   where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id;

  v_id := public.gestion_ajouter_variante(p_boutique_id, p_produit_id, jsonb_build_object(v_cle, v_apres), p_sku, p_prix);
  perform private.console_trace(auth.uid(), p_boutique_id, 'produit.premiere_declinaison', p_produit_id::text, null,
    jsonb_build_object('axe', v_label, 'existante', v_avant, 'nouvelle', v_apres));
  return v_id;
end;
$$;

comment on function public.gestion_ajouter_premiere_declinaison(uuid, uuid, text, text, text, text, bigint) is
  'Un produit à déclinaison unique en reçoit une deuxième : son premier axe, le nom de celle qui existe, la nouvelle.';
revoke execute on function public.gestion_ajouter_premiere_declinaison(uuid, uuid, text, text, text, text, bigint) from public, anon;
grant  execute on function public.gestion_ajouter_premiere_declinaison(uuid, uuid, text, text, text, text, bigint) to authenticated;
