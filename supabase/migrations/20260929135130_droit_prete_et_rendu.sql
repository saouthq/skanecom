-- =====================================================================
-- Un droit rendu rallume son module, un droit prêté a une date de fin
-- (alpha, console N074 et N075).
--   · Retirer un droit coupait le module, le rendre ne le rallumait pas : la
--     boutique restait sans ses promotions tant que personne n'y pensait.
--     La base retient les modules coupés faute de droit, et les rallume
--     quand le droit revient ; pas ceux coupés à la main.
--   · « Éteint : … » ne cite plus que ce que le changement vient d'éteindre.
--   · « Promotions offertes jusqu'au 31/01 » : le droit prêté porte son
--     dernier jour, se ferme seul le lendemain, et se dit au commerçant.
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

alter table plateforme.modules_actifs add column attend_droit boolean not null default false;
comment on column plateforme.modules_actifs.attend_droit is 'Coupé parce que son droit a été retiré : il se rallume quand le droit revient.';

alter table plateforme.droits_boutique add column jusqu_au date,
  add constraint droits_boutique_jusqu_au_check check (jusqu_au is null or accorde);
comment on column plateforme.droits_boutique.jusqu_au is 'Un droit ajouté, prêté jusqu''à ce jour compris (heure de Tunis) ; null : sans fin.';
create index droits_boutique_jusqu_au_idx on plateforme.droits_boutique (jusqu_au) where jusqu_au is not null;

-- Le droit prêté se ferme au premier instant du lendemain, sans attendre la tâche de l'heure.
select pg_temp.retouche('private.droit(uuid, text)',
  $a$where x.boutique_id = b.id and x.droit = p_droit)$a$,
  $b$where x.boutique_id = b.id and x.droit = p_droit
          and (x.jusqu_au is null or x.jusqu_au >= (now() at time zone 'Africa/Tunis')::date))$b$);

select pg_temp.retouche('private.couper_modules_hors_formule(uuid, uuid)',
  $a$set actif = false, active_le$a$, $b$set actif = false, attend_droit = true, active_le$b$);

create function private.rallumer_modules_rendus(p_acteur uuid, p_boutique_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rallumes text[] := '{}';
  v_m        text;
begin
  for v_m in
    select ma.module from plateforme.modules_actifs ma join plateforme.modules m on m.code = ma.module
     where ma.boutique_id = p_boutique_id and ma.attend_droit and not ma.actif and m.disponible
       and private.droit(p_boutique_id, 'module.' || ma.module)
     order by ma.module
  loop
    update plateforme.modules_actifs set actif = true, attend_droit = false, active_le = now(), active_par = p_acteur
     where boutique_id = p_boutique_id and module = v_m;
    perform private.console_trace(p_acteur, p_boutique_id, 'module.activer', v_m,
      jsonb_build_object('actif', false), jsonb_build_object('actif', true, 'raison', 'droit rendu'));
    v_rallumes := v_rallumes || v_m;
  end loop;
  return v_rallumes;
end;
$$;
revoke execute on function private.rallumer_modules_rendus(uuid, uuid) from public;

-- Activé ou coupé à la main : le module n'attend plus rien.
select pg_temp.retouche('public.console_changer_module(uuid, uuid, text, boolean)',
  $a$set actif = excluded.actif, active_le$a$, $b$set actif = excluded.actif, attend_droit = false, active_le$b$);

-- ---------------------------------------------------------------------
-- Chaque geste qui rend un droit rallume ses modules
-- ---------------------------------------------------------------------

select pg_temp.retouche('public.console_ouvrir_droit(uuid, uuid, text, boolean)',
  $a$set accorde = excluded.accorde, modifie_le$a$, $b$set accorde = excluded.accorde, jusqu_au = null, modifie_le$b$,
  $a$  if not p_ouvert then
    v_coupes := private.couper_modules_hors_formule(p_acteur, b.id);
  end if;$a$,
  $b$  if p_ouvert then
    perform private.rallumer_modules_rendus(p_acteur, b.id);
  else
    v_coupes := private.couper_modules_hors_formule(p_acteur, b.id);
  end if;$b$);

select pg_temp.retouche('public.console_enregistrer_formule(uuid, text, text, text, integer, text[], smallint)',
  $a$    v_coupes := v_coupes + coalesce(array_length(v_n, 1), 0);$a$,
  $b$    v_coupes := v_coupes + coalesce(array_length(v_n, 1), 0);
    perform private.rallumer_modules_rendus(p_acteur, v_b);$b$);

select pg_temp.retouche('public.console_changer_formule(uuid, uuid, text)',
  $a$  v_coupes  text[];$a$, $b$  v_coupes  text[];
  v_rallumes text[];
  v_ouverts text[];$b$,
  $a$  update plateforme.boutiques set formule = v_formule, updated_at = now()$a$,
  $b$  select array_agg(d.code) into v_ouverts from plateforme.droits d where private.droit(p_boutique_id, d.code);
  update plateforme.boutiques set formule = v_formule, updated_at = now()$b$,
  $a$  v_coupes := private.couper_modules_hors_formule(p_acteur, p_boutique_id);$a$,
  $b$  v_coupes := private.couper_modules_hors_formule(p_acteur, p_boutique_id);
  v_rallumes := private.rallumer_modules_rendus(p_acteur, p_boutique_id);$b$,
  $a$where r.boutique_id = p_boutique_id and r.valeur <> c.defaut$a$,
  $b$where r.boutique_id = p_boutique_id and r.cle = any (v_ouverts) and r.valeur <> c.defaut$b$,
  $a$'modules_coupes', to_jsonb(v_coupes)));
  return jsonb_build_object('change', true, 'modules_coupes', to_jsonb(v_coupes), $a$,
  $b$'modules_coupes', to_jsonb(v_coupes)));
  return jsonb_build_object('change', true, 'modules_coupes', to_jsonb(v_coupes), 'modules_rallumes', to_jsonb(v_rallumes), $b$);

-- ---------------------------------------------------------------------
-- La formule personnalisée : le dernier jour d'un droit prêté
-- ---------------------------------------------------------------------

drop function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date);
create function public.console_personnaliser_formule(p_acteur uuid, p_boutique_id uuid, p_droits text[], p_prix_millimes integer,
  p_ttc boolean default false, p_premiere_le date default null, p_jusqu jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b          plateforme.boutiques;
  v_jour     date := (now() at time zone 'Africa/Tunis')::date;
  v_ouverts  text[];
  v_avant    jsonb;
  v_apres    jsonb;
  v_coupes   text[];
  v_rallumes text[];
  v_eteintes jsonb;
  v_ajoutes  jsonb;
  v_retires  jsonb;
  v_inconnu  text;
  v_ht       integer;
  v_ttc      integer;
begin
  perform private.console_exige_super_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id for update;
  if not found then
    raise exception 'Boutique introuvable' using errcode = 'P0002';
  end if;
  select u into v_inconnu from unnest(coalesce(p_droits, '{}')) u where not exists (select 1 from plateforme.droits d where d.code = u) limit 1;
  if v_inconnu is not null then
    raise exception 'Droit inconnu « % »', v_inconnu using errcode = '22023';
  end if;
  if p_prix_millimes is not null and p_prix_millimes not between 0 and 100000000 then
    raise exception 'Un prix va de 0 à 100 000 TND par mois' using errcode = '22023';
  end if;
  -- (une date déjà passée ne se convient pas ; celle qui l'était déjà reste)
  if p_premiere_le < v_jour and p_premiere_le is distinct from b.premiere_facture_le then
    raise exception 'La première facture se convient pour aujourd''hui ou plus tard' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each_text(coalesce(p_jusqu, '{}'::jsonb)) j where j.key = any (coalesce(p_droits, '{}')) and j.value::date < v_jour) then
    raise exception 'Un droit se prête jusqu''à aujourd''hui ou plus tard' using errcode = '22023';
  end if;
  v_ttc := case when p_ttc then p_prix_millimes end;
  v_ht  := case when p_ttc then private.abonnement_ht(p_prix_millimes) else p_prix_millimes end;

  -- Ce qui était ouvert, pour dire ce qui change. Un droit prêté se lit « code: son dernier jour ».
  select coalesce(array_agg(d.code), '{}') into v_ouverts from plateforme.droits d where private.droit(b.id, d.code);
  v_avant := jsonb_build_object(
    'exceptions', coalesce((select jsonb_object_agg(x.droit, coalesce(to_jsonb(x.jusqu_au), to_jsonb(x.accorde))) from plateforme.droits_boutique x where x.boutique_id = b.id), '{}'::jsonb),
    'prix', b.prix_mensuel_millimes, 'ttc', b.prix_ttc_millimes, 'premiere_le', b.premiere_facture_le);
  select coalesce(jsonb_agg(d.libelle_fr order by d.libelle_fr) filter (where d.code = any (coalesce(p_droits, '{}')) and not d.code = any (v_ouverts)), '[]'::jsonb),
         coalesce(jsonb_agg(d.libelle_fr order by d.libelle_fr) filter (where not (d.code = any (coalesce(p_droits, '{}'))) and d.code = any (v_ouverts)), '[]'::jsonb)
    into v_ajoutes, v_retires
    from plateforme.droits d;

  -- Les exceptions : seulement ce qui diffère de la formule.
  delete from plateforme.droits_boutique x where x.boutique_id = b.id;
  insert into plateforme.droits_boutique (boutique_id, droit, accorde, jusqu_au, modifie_par)
  select b.id, d.code, d.code = any (coalesce(p_droits, '{}')),
         case when d.code = any (coalesce(p_droits, '{}')) then nullif(p_jusqu ->> d.code, '')::date end, p_acteur
    from plateforme.droits d
   where (d.code = any (coalesce(p_droits, '{}')))
         <> (b.formule is null or exists (select 1 from plateforme.formule_droits fd where fd.formule = b.formule and fd.droit = d.code));
  update plateforme.boutiques set prix_mensuel_millimes = v_ht, prix_ttc_millimes = v_ttc, premiere_facture_le = p_premiere_le where id = b.id;

  v_apres := jsonb_build_object(
    'exceptions', coalesce((select jsonb_object_agg(x.droit, coalesce(to_jsonb(x.jusqu_au), to_jsonb(x.accorde))) from plateforme.droits_boutique x where x.boutique_id = b.id), '{}'::jsonb),
    'prix', v_ht, 'ttc', v_ttc, 'premiere_le', p_premiere_le);
  if v_avant = v_apres then
    return jsonb_build_object('change', false, 'ajoutes', '[]'::jsonb, 'retires', '[]'::jsonb, 'modules_coupes', '[]'::jsonb, 'modules_rallumes', '[]'::jsonb,
                              'fonctions_eteintes', '[]'::jsonb, 'pretes', '[]'::jsonb);
  end if;

  v_coupes   := private.couper_modules_hors_formule(p_acteur, b.id);
  v_rallumes := private.rallumer_modules_rendus(p_acteur, b.id);
  -- Les fonctions que ce changement éteint : ouvertes juste avant, allumées, et sans droit maintenant.
  select coalesce(jsonb_agg(c.libelle_fr order by c.libelle_fr), '[]'::jsonb) into v_eteintes
    from public.reglages r join plateforme.reglages_catalogue c on c.cle = r.cle
   where r.boutique_id = b.id and r.cle = any (v_ouverts) and r.valeur <> c.defaut and not private.droit(b.id, r.cle);

  perform private.console_trace(p_acteur, b.id, 'boutique.droits', null, v_avant,
    v_apres || jsonb_build_object('modules_coupes', to_jsonb(v_coupes)));
  return jsonb_build_object('change', true, 'ajoutes', v_ajoutes, 'retires', v_retires,
    'modules_coupes', to_jsonb(v_coupes), 'modules_rallumes', to_jsonb(v_rallumes), 'fonctions_eteintes', v_eteintes,
    -- Les prêts posés ou déplacés par ce geste.
    'pretes', (select coalesce(jsonb_agg(jsonb_build_object('libelle', d.libelle_fr, 'jusqu_au', x.jusqu_au) order by d.libelle_fr), '[]'::jsonb)
                 from plateforme.droits_boutique x join plateforme.droits d on d.code = x.droit
                where x.boutique_id = b.id and x.jusqu_au is not null and to_jsonb(x.jusqu_au) is distinct from v_avant -> 'exceptions' -> x.droit),
    'prix_change', (b.prix_mensuel_millimes, b.prix_ttc_millimes) is distinct from (v_ht, v_ttc), 'prix', v_ht, 'ttc', v_ttc,
    'date_change', b.premiere_facture_le is distinct from p_premiere_le, 'premiere_le', p_premiere_le);
end;
$$;
comment on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date, jsonb) is
  'Ce qui est ouvert à une boutique, droit par droit, et son prix ; p_jusqu : le dernier jour de chaque droit prêté.';
revoke execute on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date, jsonb) from public, anon, authenticated;
grant  execute on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date, jsonb) to service_role;

select pg_temp.retouche('public.console_droits_boutique(uuid, uuid)',
  $a$              'effectif', private.droit(b.id, d.code))$a$,
  $b$              'jusqu_au', (select x.jusqu_au from plateforme.droits_boutique x where x.boutique_id = b.id and x.droit = d.code),
               'effectif', private.droit(b.id, d.code))$b$);

-- Le commerçant le lit dans son Abonnement, et la console le voit venir.
select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$'ouvert', private.droit(b.id, d.code),$a$,
  $b$'ouvert', private.droit(b.id, d.code),
               'jusqu_au', (select x.jusqu_au from plateforme.droits_boutique x where x.boutique_id = b.id and x.droit = d.code and private.droit(b.id, d.code)),$b$);
select pg_temp.retouche('public.console_sante(uuid)',
  $a$      'formule', b.formule$a$,
  $b$      -- Les droits prêtés qui finissent dans la semaine.
      'prets', coalesce((select jsonb_agg(jsonb_build_object('libelle', d.libelle_fr, 'jusqu_au', x.jusqu_au) order by x.jusqu_au, d.libelle_fr)
                           from plateforme.droits_boutique x join plateforme.droits d on d.code = x.droit
                          where x.boutique_id = b.id and x.jusqu_au between (now() at time zone 'Africa/Tunis')::date and (now() at time zone 'Africa/Tunis')::date + 7), '[]'::jsonb),
      'formule', b.formule$b$);

-- ---------------------------------------------------------------------
-- La fin d'un prêt (la tâche de l'heure)
-- ---------------------------------------------------------------------

create function public.droits_prets_finir(p_limite integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jour   date := (now() at time zone 'Africa/Tunis')::date;
  v        record;
  v_finis  jsonb;
  v_coupes text[];
  v_faits  integer := 0;
  v_slugs  jsonb := '[]'::jsonb;
begin
  for v in select b.id, b.slug from plateforme.boutiques b
            where exists (select 1 from plateforme.droits_boutique x where x.boutique_id = b.id and x.jusqu_au < v_jour)
            order by b.slug limit greatest(1, least(coalesce(p_limite, 200), 2000)) for update of b skip locked loop
    with partis as (delete from plateforme.droits_boutique x where x.boutique_id = v.id and x.jusqu_au < v_jour returning x.droit, x.jusqu_au)
    select jsonb_object_agg(p.droit, p.jusqu_au) into v_finis from partis p;
    v_coupes := private.couper_modules_hors_formule(null, v.id);
    perform private.console_trace(null, v.id, 'boutique.droits', null, jsonb_build_object('exceptions', v_finis),
      jsonb_build_object('exceptions', '{}'::jsonb, 'fin_du_pret', true, 'modules_coupes', to_jsonb(v_coupes)));
    v_faits := v_faits + 1;
    v_slugs := v_slugs || to_jsonb(v.slug);
  end loop;
  return jsonb_build_object('faits', v_faits, 'boutiques', v_slugs);
end;
$$;
comment on function public.droits_prets_finir(integer) is 'Referme les droits prêtés dont le dernier jour est passé : leurs modules se coupent, le geste est au journal. Rend les boutiques touchées.';
revoke execute on function public.droits_prets_finir(integer) from public, anon, authenticated;
grant  execute on function public.droits_prets_finir(integer) to service_role;
