-- =====================================================================
-- Du prospect à sa démonstration (alpha, console N086 et N089)
-- =====================================================================
--   · Un rendez-vous a une heure, pas seulement un jour.
--   · La fiche mène à la démonstration à montrer : celle qui lui a plu sur
--     le site, ou celle qu'on choisit.
--   · Préparer une boutique de démonstration pour un prospect le disait
--     « gagné » : il sortait des prospects en cours et son rendez-vous
--     n'était plus rappelé. Il reste où il en est, avec sa démonstration.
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

alter table plateforme.prospects
  add column prochaine_a time,
  add column demo_id uuid references plateforme.boutiques (id) on delete set null;
comment on column plateforme.prospects.prochaine_a is 'L''heure du rendez-vous, s''il en a une (heure de Tunis).';
comment on column plateforme.prospects.demo_id is 'La boutique de démonstration à lui montrer : celle qui lui a plu sur le site, ou choisie par l''équipe.';

-- La démonstration citée par une demande déjà reçue.
update plateforme.prospects p set demo_id = b.id
  from plateforme.boutiques b
 where b.demonstration and p.demo_id is null
   and (p.note like '%Le modèle qui lui plaît : ' || b.nom || '.%' or p.note like '%la démonstration « ' || b.nom || ' »%');

-- Celles qu'on peut montrer, avec leur adresse.
create function public.console_demonstrations(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom,
             'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal)) order by b.nom)
      from plateforme.boutiques b where b.demonstration and b.statut = 'active'), '[]'::jsonb);
end;
$$;
revoke execute on function public.console_demonstrations(uuid) from public, anon, authenticated;
grant  execute on function public.console_demonstrations(uuid) to service_role;

select pg_temp.retouche('public.console_prospects(uuid)',
  $a$'prochaine_le', p.prochaine_le, $a$, $b$'prochaine_le', p.prochaine_le, 'prochaine_a', to_char(p.prochaine_a, 'HH24:MI'),
             'demo', (select x.slug from plateforme.boutiques x where x.id = p.demo_id and x.demonstration and x.statut = 'active'), $b$,
  $a$p.prochaine_le nulls last, p.modifie_le desc$a$, $b$p.prochaine_le nulls last, p.prochaine_a nulls last, p.modifie_le desc$b$);

select pg_temp.retouche('public.console_enregistrer_prospect(uuid, uuid, jsonb)',
  $a$  v_le     date;$a$, $b$  v_le     date;
  v_a      time;
  v_demo   uuid;$b$,
  $a$    raise exception 'Date illisible' using errcode = 'check_violation', hint = 'prochaine_le';
  end;$a$,
  $b$    raise exception 'Date illisible' using errcode = 'check_violation', hint = 'prochaine_le';
  end;
  begin
    v_a := nullif(p_prospect ->> 'prochaine_a', '')::time;
  exception when others then
    raise exception 'Heure illisible' using errcode = 'check_violation', hint = 'prochaine_le';
  end;
  if v_a is not null and v_le is null then
    raise exception 'Donnez aussi le jour du rendez-vous' using errcode = 'check_violation', hint = 'prochaine_le';
  end if;
  if nullif(p_prospect ->> 'demo', '') is not null then
    select b.id into v_demo from plateforme.boutiques b where b.slug = p_prospect ->> 'demo' and b.demonstration;
    if v_demo is null then
      raise exception 'Cette démonstration n''existe plus' using errcode = 'check_violation', hint = 'demo';
    end if;
  end if;$b$,
  $a$source, prochaine_action, prochaine_le, note, cree_par$a$, $b$source, prochaine_action, prochaine_le, prochaine_a, demo_id, note, cree_par$b$,
  $a$            v_le,
$a$, $b$            v_le, v_a, v_demo,
$b$,
  $a$      prochaine_le = v_le,$a$, $b$      prochaine_le = v_le, prochaine_a = v_a, demo_id = v_demo,$b$);

-- Une démonstration préparée pour lui n'est pas une vente.
create or replace function public.console_lier_prospect(p_acteur uuid, p_id uuid, p_boutique_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nom  text;
  v_demo boolean;
begin
  perform private.console_exige_admin(p_acteur);
  select b.demonstration into v_demo from plateforme.boutiques b where b.id = p_boutique_id;
  if v_demo is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if v_demo then
    update plateforme.prospects set demo_id = p_boutique_id, modifie_le = now(), modifie_par = p_acteur
     where id = p_id returning nom into v_nom;
  else
    update plateforme.prospects
       set boutique_id = p_boutique_id, etape = 'gagne', motif_perte = null, modifie_le = now(), modifie_par = p_acteur
     where id = p_id returning nom into v_nom;
  end if;
  if v_nom is null then
    raise exception 'Prospect introuvable' using errcode = 'no_data_found';
  end if;
  perform private.console_trace(p_acteur, p_boutique_id, case when v_demo then 'prospect.demonstration' else 'prospect.gagne' end,
    v_nom, null, jsonb_build_object('id', p_id));
end;
$$;

-- Le modèle qui lui plaît, sur le site ou sur une démonstration : retenu.
select pg_temp.retouche('public.site_demander(text, text, text, text, text, text, text, text, text)',
  $a$  return jsonb_build_object(
    'prospect', v_id,$a$,
  $b$  if v_modele is not null then
    update plateforme.prospects p set demo_id = b.id from plateforme.boutiques b
     where p.id = v_id and b.demonstration and b.nom = v_modele;
  end if;

  return jsonb_build_object(
    'prospect', v_id,$b$);
select pg_temp.retouche('public.demonstration_demander(uuid, text, text, text, text)',
  $a$  return jsonb_build_object(
    'prospect', v_id,$a$,
  $b$  update plateforme.prospects p set demo_id = coalesce(p.demo_id, p_boutique_id) where p.id = v_id;

  return jsonb_build_object(
    'prospect', v_id,$b$);
