-- =====================================================================
-- APPELER À L'HEURE QU'IL A DEMANDÉE (alpha, Nadia N111).
--
-- Hichem a écrit sur sa commande : « Celui-ci est pour mon fils. Appelez
-- après 17 h. » La file des appels ne lisait que la dernière note de l'équipe,
-- et seulement le jour où elle était écrite : trois matins de suite,
-- « Appeler la suivante » le proposait en premier, à 9 h.
--
-- Une heure demandée vaut tous les jours, jusqu'à ce qu'il en donne une autre :
-- la note de sa commande, ses messages, et ce que l'équipe a noté en le
-- mettant « à rappeler ». Avant cette heure il est passé ; après, il reprend
-- sa place. Un rendez-vous pris pour aujourd'hui (« à 14 h ») l'emporte.
--
-- « Livrer après 17 h » n'est pas une heure d'appel : elle ne retient rien.
-- =====================================================================

-- L'heure avant laquelle ne pas appeler, écrite en clair ; null : aucune. `p_client` : ses mots à lui, où il faut
-- qu'il soit question d'appeler ; dans la note de l'équipe sur un appel, ça va de soi.
create function private.pas_avant_heure(p_texte text, p_client boolean default true)
returns time
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_appel constant text := '(r?appel|t[ée]l[ée]phon|joign|joind|coup de fil|\m[ck]all?e?m(ni|ouni|ouna)|كلم|اتصل|إتصل|عيط)';
  c_livre constant text := '(livr|d[ée]pos|\mpasse[rz]?\M|\mvenir\M|\mvenez\M)';
  c_heure constant text := '(?:^|[^a-zà-ÿ])(?:apr[eè]s|à partir de|a partir de|d[eè]s|pas avant|بعد)\s*(?:les\s+)?([01]?[0-9]|2[0-3])\s*(?:h|heures?|:)\s*([0-5][0-9])?(?![0-9a-z])';
  v_phrase text;
  v_m      text[];
  v_avant  text;
  v_apres  text;
  v_h      integer;
begin
  for v_phrase in select x from regexp_split_to_table(lower(translate(coalesce(p_texte, ''), '’', '''')), '[.!?;\n]+') x loop
    v_m := regexp_match(v_phrase, c_heure);
    -- « Ne m'appelez pas après 20 h » dit le contraire.
    if v_m is null or v_phrase ~ '\mpas\s+(\S+\s+)?apr[eè]s' then continue; end if;
    v_avant := split_part(regexp_replace(v_phrase, c_heure, E'\x01'), E'\x01', 1);
    v_apres := split_part(regexp_replace(v_phrase, c_heure, E'\x01'), E'\x01', 2);
    -- L'heure tient au verbe le plus proche : « livrez après 17 h, appelez avant » parle de la livraison.
    if v_avant ~ c_appel then
      if regexp_replace(v_avant, '^.*' || c_appel, '') ~ c_livre then continue; end if;
    elsif v_avant ~ c_livre then
      continue;
    elsif p_client and (v_apres !~ c_appel or regexp_replace(v_apres, c_appel || '.*$', '') ~ c_livre) then
      continue;
    end if;
    v_h := v_m[1]::integer;
    -- « Après 5 h » : personne ne se fait appeler à l'aube.
    if v_h between 1 and 7 then v_h := v_h + 12; end if;
    return make_time(v_h, coalesce(v_m[2], '0')::integer, 0);
  end loop;
  return null;
end;
$$;
revoke execute on function private.pas_avant_heure(text, boolean) from public, anon, authenticated, service_role;

-- À partir de quand appeler cette commande : son dernier essai, puis l'heure qu'il a demandée.
create function private.appeler_des(p_boutique_id uuid, p_commande_id uuid, p_maintenant timestamptz default now())
returns timestamptz
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  z       record;
  v_des   timestamptz;
  v_heure time;
  v_local timestamp;
begin
  select k.resultat::text as resultat, k.note, k.created_at into z from public.confirmations k
   where k.boutique_id = p_boutique_id and k.commande_id = p_commande_id order by k.created_at desc limit 1;
  -- Injoignable, mais il s'est manifesté depuis : il reprend sa place.
  if found and (z.resultat <> 'injoignable' or not private.s_est_manifeste(p_boutique_id, p_commande_id, z.created_at)) then
    v_des := private.rappeler_a_partir(z.resultat, z.note, z.created_at);
    -- Un rendez-vous pris, à une heure dite, pour aujourd'hui ou plus tard : c'est celui-là.
    if z.resultat = 'rappeler' and v_des >= date_trunc('day', p_maintenant at time zone 'Africa/Tunis') at time zone 'Africa/Tunis'
       and z.note ~* '[0-9]\s*(h|heures?|:)' then
      return v_des;
    end if;
  end if;
  -- La dernière heure demandée, d'où qu'elle vienne.
  select x.heure into v_heure from (
    select c.created_at as le, private.pas_avant_heure(c.note_client) as heure from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id
    union all
    select d.cree_le, private.pas_avant_heure(d.message) from public.commande_demandes d
     where d.boutique_id = p_boutique_id and d.commande_id = p_commande_id and d.genre <> 'boutique'
    union all
    select k.created_at, private.pas_avant_heure(k.note, false) from public.confirmations k
     where k.boutique_id = p_boutique_id and k.commande_id = p_commande_id and k.resultat = 'rappeler') x
   where x.heure is not null order by x.le desc limit 1;
  if v_heure is null then
    return v_des;
  end if;
  v_local := greatest(v_des, p_maintenant) at time zone 'Africa/Tunis';
  if v_local::time < v_heure then
    return (v_local::date + v_heure) at time zone 'Africa/Tunis';
  end if;
  return v_des;
end;
$$;
revoke execute on function private.appeler_des(uuid, uuid, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.gestion_prochain_appel(p_boutique_id uuid, p_sauf text default null)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return (
    select jsonb_build_object('numero', x.numero, 'contact_nom', x.contact_nom, 'note_client', x.note_client,
             -- Personne d'autre à appeler avant : quand l'appeler.
             'pas_avant', case when x.des > now() then x.des end)
      from (select c.numero, c.contact_nom, c.note_client, c.created_at,
                   coalesce(private.appeler_des(c.boutique_id, c.id), '-infinity'::timestamptz) as des
              from public.commandes c
             where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue') and c.numero is distinct from p_sauf
               and private.a_ma_portee(c.boutique_id, c.lieu_id)) x
     order by greatest(x.des, now()), x.created_at, x.numero
     limit 1);
end;
$$;
