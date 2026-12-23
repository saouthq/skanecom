-- =====================================================================
-- SkanEcom · Migration : QUI APPELER MAINTENANT
-- =====================================================================
-- « Appeler la suivante » renvoyait à la cliente qu'on venait de noter injoignable, et « Aujourd'hui »
-- remettait en premier celle qu'on avait notée « rappeler ce soir vers 19h » (alpha, nadia N062) : la
-- file ne connaissait que l'âge des commandes. Une commande qu'on vient d'essayer attend son tour :
--   · injoignable : deux heures ;
--   · à rappeler : l'heure écrite dans la note (« vers 19h », « demain 9 h »), sinon trois heures.
-- D'ici là, les autres passent devant, la plus ancienne d'abord. Quand il ne reste qu'elles, la
-- fonction rend celle qu'on pourra rappeler le plus tôt, et dit quand.
-- La liste « À confirmer », elle, ne bouge pas : la plus ancienne reste en haut.
-- =====================================================================
create function private.rappeler_a_partir(p_resultat text, p_note text, p_le timestamptz)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_heure text[] := regexp_match(lower(coalesce(p_note, '')), '(?:^|[^0-9])([01]?[0-9]|2[0-3])\s*(?:h|heures?|:)\s*([0-5][0-9])?(?![0-9a-z])');
  v_local timestamp := p_le at time zone 'Africa/Tunis';
  v_quand timestamp;
begin
  if p_resultat = 'injoignable' then return p_le + interval '2 hours'; end if;
  if p_resultat <> 'rappeler' or p_resultat is null then return p_le; end if;
  if v_heure is null then
    return case when p_note ~* '\mdemain\M' then (date_trunc('day', v_local) + interval '1 day 9 hours') at time zone 'Africa/Tunis' else p_le + interval '3 hours' end;
  end if;
  v_quand := date_trunc('day', v_local) + make_interval(hours => v_heure[1]::int, mins => coalesce(v_heure[2], '0')::int);
  -- « Demain 9h », ou une heure déjà passée aujourd'hui : c'est pour demain.
  if p_note ~* '\mdemain\M' or v_quand <= v_local then v_quand := v_quand + interval '1 day'; end if;
  return v_quand at time zone 'Africa/Tunis';
end;
$$;
comment on function private.rappeler_a_partir(text, text, timestamptz) is 'À partir de quand rappeler une commande déjà essayée : l''heure écrite dans la note, sinon deux ou trois heures après.';
revoke execute on function private.rappeler_a_partir(text, text, timestamptz) from public, anon, authenticated, service_role;

create function public.gestion_prochain_appel(p_boutique_id uuid, p_sauf text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return (
    select jsonb_build_object('numero', x.numero, 'contact_nom', x.contact_nom, 'note_client', x.note_client,
             -- Personne d'autre à appeler avant : quand la rappeler.
             'pas_avant', case when x.des > now() then x.des end)
      from (select c.numero, c.contact_nom, c.note_client, c.created_at, coalesce(k.des, '-infinity'::timestamptz) as des
              from public.commandes c
              left join lateral (select private.rappeler_a_partir(z.resultat::text, z.note, z.created_at) as des
                                   from public.confirmations z where z.boutique_id = c.boutique_id and z.commande_id = c.id
                                  order by z.created_at desc limit 1) k on true
             where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue') and c.numero is distinct from p_sauf
               and private.a_ma_portee(c.boutique_id, c.lieu_id)) x
     order by greatest(x.des, now()), x.created_at, x.numero
     limit 1);
end;
$$;
comment on function public.gestion_prochain_appel(uuid, text) is 'La commande à confirmer qu''il faut appeler maintenant : la plus ancienne, sauf celles qu''on vient d''essayer (elles attendent l''heure notée).';
revoke execute on function public.gestion_prochain_appel(uuid, text) from public, anon;
grant  execute on function public.gestion_prochain_appel(uuid, text) to authenticated;

notify pgrst, 'reload schema';
