-- =====================================================================
-- « J'ai perdu mon ancienne boîte e-mail » (alpha, console N076)
-- =====================================================================
-- Changer d'adresse de connexion demande un oui dans l'ancienne boîte. Qui
-- n'y entre plus était renvoyé vers SkanEcom, qui n'avait rien à cliquer.
--
-- La console le fait donc à sa place : un super-administrateur, seulement
-- après avoir rappelé la personne lui-même (comme pour la double
-- authentification). Il donne l'accord de l'ancienne boîte ; la nouvelle
-- confirme toujours, par le lien qu'elle reçoit. Rien d'autre ne change :
-- ni le mot de passe, ni la double authentification, ni les accès.
-- =====================================================================

alter table plateforme.changements_adresse add column autorise_par uuid references auth.users (id) on delete set null;
comment on column plateforme.changements_adresse.autorise_par is
  'L''ancienne boîte est perdue : l''administrateur SkanEcom qui a rappelé la personne et donné l''accord à sa place.';

create function public.console_adresse_demander(p_acteur uuid, p_user_id uuid, p_boutique_id uuid, p_nouvelle text, p_rappelee boolean,
  p_empreinte_ancienne text, p_empreinte_nouvelle text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_user_id = p_acteur then
    raise exception 'Votre propre adresse se change dans « Mon compte »' using errcode = 'check_violation', hint = 'soi';
  end if;
  if not exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_user_id and m.actif) then
    raise exception 'Ce compte ne fait pas partie de l''équipe de cette boutique' using errcode = 'check_violation', hint = 'membre';
  end if;
  -- Un administrateur de SkanEcom ne se fait pas déplacer par le détour d'une boutique.
  if exists (select 1 from plateforme.administrateurs a where a.user_id = p_user_id) then
    raise exception 'Ce compte est aussi celui de l''équipe SkanEcom : il change son adresse lui-même' using errcode = 'check_violation', hint = 'soi';
  end if;
  if p_rappelee is not true then
    raise exception 'Rappelez d''abord la personne vous-même, à un numéro que vous connaissiez déjà, et cochez que c''est fait'
      using errcode = 'check_violation', hint = 'rappel';
  end if;
  v := public.compte_adresse_demander(p_user_id, p_nouvelle, p_empreinte_ancienne, p_empreinte_nouvelle);
  if (v ->> 'prise')::boolean then
    raise exception 'Cette adresse ouvre déjà un autre compte SkanEcom : invitez-la plutôt dans l''équipe de la boutique'
      using errcode = 'check_violation', hint = 'adresse';
  end if;
  update plateforme.changements_adresse c set ancienne_le = now(), autorise_par = p_acteur where c.empreinte_ancienne = p_empreinte_ancienne;
  perform private.console_trace(p_acteur, p_boutique_id, 'compte.adresse_autorisee', v ->> 'nouvelle',
    jsonb_build_object('email', v ->> 'ancienne'), jsonb_build_object('email', v ->> 'nouvelle', 'rappelee', true));
  return v - 'prise';
end;
$$;
comment on function public.console_adresse_demander(uuid, uuid, uuid, text, boolean, text, text) is
  'L''ancienne boîte d''un commerçant est perdue : après l''avoir rappelé, un super-administrateur demande sa nouvelle adresse à sa place. Elle ne change qu''une fois confirmée depuis la nouvelle boîte.';
revoke execute on function public.console_adresse_demander(uuid, uuid, uuid, text, boolean, text, text) from public, anon, authenticated;
grant  execute on function public.console_adresse_demander(uuid, uuid, uuid, text, boolean, text, text) to service_role;
