-- =====================================================================
-- Une demande de compte pro se relance (alpha, clients N033). Karim, plombier,
-- demande le 4 janvier ; il est validé le 18. Entre les deux il n'avait que
-- « Compléter », qui ne prévenait personne : les déclencheurs partaient à
-- l'insertion ou au changement de statut.
--
-- · comptes_pro.prevenue_le : la dernière fois que la boutique a été prévenue de
--   cette demande. Compléter ou relancer (public.relancer_compte_pro) la prévient
--   de nouveau, par e-mail et sur ses téléphones, une fois par 48 heures au plus.
-- · Redemandé après un refus : le téléphone aussi, l'e-mail partait déjà.
-- · mon_compte_pro dit quand il peut relancer ; l'e-mail et la liste de la
--   boutique disent qu'il relance, et depuis quand il attend.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;
alter table public.comptes_pro add column prevenue_le timestamptz;
update public.comptes_pro set prevenue_le = demande_le;
alter table public.comptes_pro alter column prevenue_le set default now(), alter column prevenue_le set not null;
comment on column public.comptes_pro.prevenue_le is 'La dernière fois que la boutique a été prévenue de cette demande : arrivée, complétée ou relancée. Pas plus d''une fois par 48 heures.';

create trigger comptes_pro_previent_equipe_relance after update of prevenue_le on public.comptes_pro
  for each row when (new.statut = 'demande' and old.statut = 'demande' and new.prevenue_le > old.prevenue_le) execute function private.previent_equipe('compte_pro');
create trigger comptes_pro_notifie_encore after update of statut, prevenue_le on public.comptes_pro
  for each row when (new.statut = 'demande' and (old.statut <> 'demande' or new.prevenue_le > old.prevenue_le)) execute function private.notifie_equipe('compte_pro');

select pg_temp.retouche('public.demander_compte_pro(uuid, text, text, text, text)',
  $a$        demande_le = case when cp.statut = 'demande' then cp.demande_le else now() end;$a$,
  $b$        demande_le = case when cp.statut = 'demande' then cp.demande_le else now() end,
        -- Complétée : la boutique est prévenue de nouveau, une fois par 48 heures au plus.
        prevenue_le = case when cp.statut = 'demande' and cp.prevenue_le > now() - interval '48 hours' then cp.prevenue_le else now() end;$b$);

select pg_temp.retouche('public.mon_compte_pro(uuid)',
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,$a$,
  $b$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,
           -- Il attend toujours : quand il a relancé, et s'il peut le faire maintenant.
           'relance_le', case when cp.statut = 'demande' and cp.prevenue_le > cp.demande_le + interval '1 hour' then cp.prevenue_le end,
           'relancable', cp.statut = 'demande' and cp.prevenue_le <= now() - interval '48 hours',$b$);

create function public.relancer_compte_pro(p_boutique_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cp public.comptes_pro;
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour relancer la boutique' using errcode = 'insufficient_privilege', hint = 'compte';
  end if;
  if not private.comptes_pro_actif(p_boutique_id) then
    raise exception 'Cette boutique n''ouvre pas de compte professionnel en ligne' using errcode = 'check_violation', hint = 'module';
  end if;
  select cp.* into v_cp from public.comptes_pro cp join public.clients cl on cl.boutique_id = cp.boutique_id and cl.id = cp.client_id
   where cp.boutique_id = p_boutique_id and cl.user_id = auth.uid() for update of cp;
  if v_cp.id is null or v_cp.statut <> 'demande' then
    raise exception 'Vous n''avez pas de demande en attente' using errcode = 'check_violation', hint = 'deja';
  end if;
  if v_cp.prevenue_le > now() - interval '48 hours' then
    raise exception 'La boutique a déjà été prévenue ces deux derniers jours : laissez-lui le temps de répondre' using errcode = 'check_violation', hint = 'tot';
  end if;
  update public.comptes_pro set prevenue_le = now() where boutique_id = p_boutique_id and id = v_cp.id;
  return public.mon_compte_pro(p_boutique_id);
end;
$$;
revoke execute on function public.relancer_compte_pro(uuid) from public, anon;
grant execute on function public.relancer_compte_pro(uuid) to authenticated, service_role;

select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
  $a$'matricule', cp.matricule_fiscal, 'message', cp.message)$a$,
  $b$'matricule', cp.matricule_fiscal, 'message', cp.message)
             -- Relancée : depuis quand il attend.
             || case when cp.prevenue_le > cp.demande_le + interval '1 hour' then jsonb_build_object('attend_depuis', cp.demande_le) else '{}'::jsonb end$b$);

select pg_temp.retouche('public.gestion_comptes_pro(uuid, text, integer, integer)',
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,$a$,
  $b$'demande_le', cp.demande_le, 'relance_le', case when cp.statut = 'demande' and cp.prevenue_le > cp.demande_le + interval '1 hour' then cp.prevenue_le end, 'decide_le', cp.decide_le,$b$);

select pg_temp.retouche('public.gestion_compte_pro(uuid, uuid)',
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,$a$,
  $b$'demande_le', cp.demande_le, 'relance_le', case when cp.statut = 'demande' and cp.prevenue_le > cp.demande_le + interval '1 hour' then cp.prevenue_le end, 'decide_le', cp.decide_le,$b$);
