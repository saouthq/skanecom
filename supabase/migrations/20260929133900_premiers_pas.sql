-- =====================================================================
-- SkanEcom · Migration : L'ARRIVÉE D'UN COMMERÇANT
-- =====================================================================
-- Trois choses qu'une commerçante de l'alpha a butées dessus dès la première heure (23/12) :
--   · sa boutique neuve ne prévenait personne : ni elle d'une commande reçue, ni sa cliente que la
--     commande est bien passée, et la cliente ne pouvait pas l'annuler. Une boutique créée par la
--     console allume maintenant ces trois réglages (elle peut les éteindre) ; rien ne change pour
--     celles qui existent ;
--   · pour voir sa propre vitrine, elle devait écrire un ticket et attendre : le propriétaire et
--     l'administrateur l'ouvrent eux-mêmes à leur équipe, une fois, tant que la boutique est en
--     préparation. Les visiteurs gardent la page « Ouverture prochaine » ; l'ouverture au public
--     reste à SkanEcom.
-- =====================================================================

create or replace function public.console_creer_boutique(
  p_acteur uuid,
  p_slug   text,
  p_nom    text,
  p_hote   text,
  p_theme  text default 'editorial',
  p_langue text default 'fr',
  p_type   text default 'personnalise'
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_hote text := lower(btrim(p_hote));
begin
  perform private.console_exige_admin(p_acteur);
  if btrim(coalesce(p_nom, '')) = '' then
    raise exception 'Le nom de la boutique est obligatoire' using errcode = 'check_violation';
  end if;
  if p_type not in ('personnalise', 'sous_domaine') then
    raise exception 'Genre de domaine inconnu' using errcode = '22023';
  end if;
  if exists (select 1 from plateforme.domaines d where d.hote = v_hote) then
    raise exception 'Le domaine % mène déjà à une autre boutique', v_hote using errcode = 'unique_violation', hint = 'hote';
  end if;

  insert into plateforme.boutiques (slug, nom, langue_defaut, langues_actives)
  values (lower(btrim(p_slug)), btrim(p_nom), p_langue, array[p_langue])
  returning id into v_id;

  insert into plateforme.domaines (hote, boutique_id, type, principal)
  values (v_hote, v_id, p_type::plateforme.type_domaine, true);

  insert into public.themes (boutique_id, code, updated_by)
  values (v_id, p_theme, p_acteur);

  -- Une commande ne passe pas en silence : l'équipe et la cliente reçoivent un e-mail, et la cliente
  -- peut annuler tant que la boutique n'a pas confirmé.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  select v_id, k.cle, 'true'::jsonb, p_acteur
    from unnest(array['commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client']) k(cle);

  perform private.console_trace(p_acteur, v_id, 'boutique.creer', lower(btrim(p_slug)), null,
    jsonb_build_object('nom', btrim(p_nom), 'hote', v_hote, 'type', p_type, 'theme', p_theme, 'langue', p_langue));
  return v_id;
end;
$$;

create function public.gestion_ouvrir_pour_equipe(p_boutique_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_statut text;
begin
  if not private.est_membre(p_boutique_id, array['proprietaire', 'administrateur']) then
    raise exception 'Seuls le propriétaire et l''administrateur ouvrent la vitrine à l''équipe' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select b.statut::text into v_statut from plateforme.boutiques b where b.id = p_boutique_id for update;
  -- Déjà ouverte (à l'équipe, ou au public) : rien à faire. Suspendue ou fermée : à SkanEcom de la rouvrir.
  if v_statut = 'active' then
    return;
  end if;
  if v_statut is distinct from 'en_preparation' then
    raise exception 'La boutique n''est plus en préparation' using errcode = 'check_violation', hint = 'statut';
  end if;
  -- La page d'attente d'abord, puis l'ouverture : les visiteurs ne voient jamais la vitrine en chantier.
  -- Le mot est celui de la console (src/lib/maintenance.ts, MOT_OUVERTURE).
  insert into plateforme.maintenances (boutique_id, message, par)
  values (p_boutique_id, 'Ouverture prochaine : la boutique se prépare.', auth.uid())
  on conflict (boutique_id) do update set message = excluded.message, par = excluded.par;
  update plateforme.boutiques set statut = 'active' where id = p_boutique_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'boutique.ouverte_equipe', null,
    jsonb_build_object('statut', v_statut), jsonb_build_object('statut', 'active', 'pour', 'equipe'));
end;
$$;
comment on function public.gestion_ouvrir_pour_equipe(uuid) is
  'Le propriétaire ou l''administrateur ouvre sa vitrine à son équipe seulement, tant que la boutique est en préparation : les visiteurs gardent la page « Ouverture prochaine ».';
revoke execute on function public.gestion_ouvrir_pour_equipe(uuid) from public, anon;
grant  execute on function public.gestion_ouvrir_pour_equipe(uuid) to authenticated;
