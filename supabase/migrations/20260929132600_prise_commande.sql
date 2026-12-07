-- =====================================================================
-- SkanEcom · deux employés sur la même commande : « Je m'en occupe »
-- =====================================================================
-- Les tests de concurrence du 07/12 (outils/concurrence.sh) : quand deux
-- personnes de l'équipe touchaient « Je m'en occupe » sur la même commande
-- au même moment, la dernière gagnait sans que personne le sache — chacune
-- croyait la commande à elle, deux appels partaient au même client. Et un
-- préparateur pouvait « libérer » la commande d'un collègue.
--
-- Désormais :
--   1. Prendre une commande qu'un autre a déjà prise est refusé (indice
--      « prise », le message nomme le collègue) ; seuls le propriétaire et
--      l'administrateur la confient à quelqu'un d'autre, ou la reprennent.
--   2. Un membre ne libère que sa propre commande (la direction, toutes).
--   3. Le geste dit ce que la fiche montrait (p_vu : l'identifiant de qui
--      l'avait, '' pour personne) : si la prise a changé entre-temps, même
--      pour la direction, le geste est refusé (« prise ») au lieu d'écraser
--      le choix d'un collègue. Sans p_vu (les appels d'avant), seules les
--      règles 1 et 2 s'appliquent.
--   La ligne de la commande est verrouillée : deux gestes simultanés se
--   suivent, le second voit le premier.
-- =====================================================================

drop function public.gestion_prendre_commande(uuid, text, uuid);

create function public.gestion_prendre_commande(p_boutique_id uuid, p_numero text, p_user uuid, p_vu text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_qui       text;
  v_actuel    uuid;
  v_direction boolean;
  v_collegue  text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur}');
  v_direction := private.est_membre(p_boutique_id, '{proprietaire,admin}');
  if p_user is not null and p_user <> auth.uid() and not v_direction then
    raise exception 'Seuls le propriétaire et l''administrateur confient une commande à quelqu''un d''autre'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  if p_user is not null and not exists (select 1 from plateforme.membres m
                                          where m.boutique_id = p_boutique_id and m.user_id = p_user and m.actif) then
    raise exception 'Cette personne ne fait pas partie de l''équipe' using errcode = 'check_violation', hint = 'membre';
  end if;

  select c.pris_par into v_actuel from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
   for update;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found', hint = 'commande';
  end if;

  -- Rien ne change (je la prends alors qu'elle est déjà à moi) : rien à refuser.
  if v_actuel is not distinct from p_user then
    select u.email into v_qui from auth.users u where u.id = p_user;
    return jsonb_build_object('pris_par', p_user, 'qui', v_qui);
  end if;

  select u.email into v_collegue from auth.users u where u.id = v_actuel;
  if p_vu is not null and coalesce(v_actuel::text, '') <> p_vu then
    raise exception '%', case when v_actuel is null
        then 'La commande vient d''être libérée entre-temps : la fiche est à jour, vérifiez avant de recommencer.'
        else format('%s vient de prendre cette commande : la fiche est à jour, vérifiez avant de recommencer.', coalesce(v_collegue, 'Un collègue')) end
      using errcode = 'check_violation', hint = 'prise';
  end if;
  if v_actuel is not null and v_actuel <> auth.uid() and not v_direction then
    raise exception '%', format('%s s''en occupe déjà : seuls le propriétaire et l''administrateur la confient à quelqu''un d''autre.',
                              coalesce(v_collegue, 'Un collègue'))
      using errcode = 'insufficient_privilege', hint = 'prise';
  end if;

  update public.commandes c set pris_par = p_user, pris_le = case when p_user is null then null else now() end
   where c.boutique_id = p_boutique_id and c.numero = p_numero;
  select u.email into v_qui from auth.users u where u.id = p_user;
  return jsonb_build_object('pris_par', p_user, 'qui', v_qui);
end;
$$;

comment on function public.gestion_prendre_commande(uuid, text, uuid, text) is
  'Prendre une commande (« Je m''en occupe »), la libérer ou la confier (direction). Jamais celle d''un collègue sans être de la direction ; p_vu (qui l''avait à l''écran, '''' pour personne) refuse un geste fait sur une fiche périmée (indice « prise »).';

revoke execute on function public.gestion_prendre_commande(uuid, text, uuid, text) from public, anon;
grant  execute on function public.gestion_prendre_commande(uuid, text, uuid, text) to authenticated;
