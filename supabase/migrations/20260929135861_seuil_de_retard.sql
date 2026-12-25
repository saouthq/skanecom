-- =====================================================================
-- LE RETARD D'UN CLIENT, DIT ET RÉGLÉ (console, N095)
-- =====================================================================
-- « 1 client en retard » sur Revenus, et rien dans « À surveiller » : le
-- signal n'y paraît qu'après quinze jours, un choix du cadrage que rien
-- ne disait à l'écran. L'écran Revenus le dit maintenant, et le nombre de
-- jours s'y règle : chacun relance à son rythme. Quinze d'office, comme
-- avant.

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

create or replace function private.retard_seuil()
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (r.valeur #>> '{}')::integer from plateforme.reglages_plateforme r where r.cle = 'facturation.seuil_retard_jours'), 15)
$$;
revoke execute on function private.retard_seuil() from public, anon, authenticated, service_role;

create or replace function public.console_regler_seuil_retard(p_acteur uuid, p_jours integer)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_avant integer := private.retard_seuil();
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_jours is null or p_jours < 0 or p_jours > 90 then
    raise exception 'De 0 (dès le premier jour de retard) à 90 jours' using errcode = 'check_violation', hint = 'seuil_retard';
  end if;
  if p_jours = v_avant then return p_jours; end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par)
  values ('facturation.seuil_retard_jours', to_jsonb(p_jours), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  perform private.console_trace(p_acteur, null, 'plateforme.seuil_retard', null, jsonb_build_object('jours', v_avant), jsonb_build_object('jours', p_jours));
  return p_jours;
end;
$$;
revoke execute on function public.console_regler_seuil_retard(uuid, integer) from public, anon, authenticated;
grant execute on function public.console_regler_seuil_retard(uuid, integer) to service_role;

select pg_temp.retouche('public.console_revenus(uuid)',
  $a$  return jsonb_build_object(
    'formules',$a$, $b$  return jsonb_build_object(
    'seuil_retard', private.retard_seuil(),
    'formules',$b$);
select pg_temp.retouche('public.console_pilotage()',
  $a$'situation', s.situation, 'lue_le', s.lue_le,$a$, $b$'situation', s.situation, 'lue_le', s.lue_le, 'seuil_retard', private.retard_seuil(),$b$);
