-- =====================================================================
-- Fermer une boutique à une date, et voir ses colis qui dorment (alpha,
-- console N116 et N117).
--
-- La librairie arrête « le 28 février au soir » : la console ne savait
-- fermer que tout de suite, et l'associé devait y penser ce jour-là. Ici,
-- on note la date ; le commerçant la voit dans son backoffice ; la tâche de
-- l'heure ferme la boutique le lendemain à 0 h (heure de Tunis) ; jusque-là
-- un geste annule.
--
-- « 12 colis en route » ne disait pas qu'ils valent 405,700 TND, ni qu'ils
-- étaient partis depuis 21 jours : le montant qui reste à encaisser et les
-- colis sans nouvelle se comptent ici, avec le seuil du commerçant.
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

-- ---------------------------------------------------------------------
-- 1. La fermeture notée d'avance
-- ---------------------------------------------------------------------
create table plateforme.fermetures_prevues (
  boutique_id uuid primary key references plateforme.boutiques (id) on delete cascade,
  -- Son dernier jour servi : elle ferme quand il est fini.
  le          date not null,
  message     text check (message is null or char_length(message) between 1 and 600),
  -- Prévenir ses propriétaires le jour où elle ferme.
  prevenir    boolean not null default true,
  par         uuid references auth.users (id) on delete set null,
  notee_le    timestamptz not null default now()
);
alter table plateforme.fermetures_prevues enable row level security;
revoke all on plateforme.fermetures_prevues from public, anon, authenticated;
create index fermetures_prevues_par_date on plateforme.fermetures_prevues (le);
comment on table plateforme.fermetures_prevues is 'Les boutiques qui ferment à une date : le dernier jour servi, le mot du commerçant. La ligne part à la fermeture.';

create function public.console_prevoir_fermeture(p_acteur uuid, p_boutique_id uuid, p_le date, p_message text default null, p_prevenir boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_statut  text;
  v_avant   date;
begin
  perform private.console_exige_super_admin(p_acteur);
  select b.statut::text into v_statut from plateforme.boutiques b where b.id = p_boutique_id for update;
  if v_statut is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if v_statut = 'fermee' then
    raise exception 'Cette boutique est déjà fermée' using errcode = 'check_violation', hint = 'statut';
  end if;
  if p_le is null or p_le < private.jour_tunis() then
    raise exception 'Choisissez un jour qui n''est pas passé' using errcode = 'check_violation', hint = 'le';
  end if;
  if p_le > private.jour_tunis() + 366 then
    raise exception 'Au plus un an d''avance' using errcode = 'check_violation', hint = 'le';
  end if;
  if char_length(v_message) > 600 then
    raise exception 'Le message fait 600 caractères au plus' using errcode = 'check_violation', hint = 'message';
  end if;
  select f.le into v_avant from plateforme.fermetures_prevues f where f.boutique_id = p_boutique_id;
  insert into plateforme.fermetures_prevues (boutique_id, le, message, prevenir, par)
  values (p_boutique_id, p_le, v_message, coalesce(p_prevenir, true), p_acteur)
  on conflict (boutique_id) do update set le = excluded.le, message = excluded.message, prevenir = excluded.prevenir, par = excluded.par, notee_le = now();
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.fermeture_prevue', to_char(p_le, 'DD/MM/YYYY'),
    case when v_avant is not null then jsonb_build_object('le', v_avant) end, jsonb_build_object('le', p_le, 'message', v_message));
  return jsonb_build_object('le', p_le, 'message', v_message, 'courriels', to_jsonb(private.courriels_proprietaires(p_boutique_id)),
                            'en_cours', private.boutique_en_cours(p_boutique_id));
end;
$$;

create function public.console_annuler_fermeture(p_acteur uuid, p_boutique_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_le date;
begin
  perform private.console_exige_super_admin(p_acteur);
  delete from plateforme.fermetures_prevues f where f.boutique_id = p_boutique_id returning f.le into v_le;
  if v_le is null then return false; end if;
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.fermeture_annulee', to_char(v_le, 'DD/MM/YYYY'), jsonb_build_object('le', v_le), null);
  return true;
end;
$$;

-- La tâche de l'heure : celles dont le dernier jour est fini, à Tunis. Rend de quoi écrire à leurs propriétaires.
create function public.fermetures_du_jour(p_limite integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r   record;
  v_r jsonb := '[]'::jsonb;
begin
  for r in select f.boutique_id, f.le, f.message, f.prevenir, f.par, b.slug, b.nom, b.statut::text as statut, b.demonstration
             from plateforme.fermetures_prevues f join plateforme.boutiques b on b.id = f.boutique_id
            where f.le < private.jour_tunis()
            order by f.le limit greatest(p_limite, 0)
            for update of f, b skip locked loop
    if r.statut = 'fermee' then
      delete from plateforme.fermetures_prevues f where f.boutique_id = r.boutique_id;
      continue;
    end if;
    -- (le déclencheur ouvre son départ et retire la ligne)
    update plateforme.boutiques b set statut = 'fermee', suspension_motif = null, suspension_message = null, suspendue_le = null where b.id = r.boutique_id;
    update plateforme.departs d set fermee_par = r.par, message = r.message where d.boutique_id = r.boutique_id;
    perform private.console_trace(r.par, r.boutique_id, 'boutique.statut', 'fermee',
      jsonb_build_object('statut', r.statut), jsonb_build_object('statut', 'fermee', 'prevue_le', r.le));
    v_r := v_r || (select jsonb_build_object('boutique_id', r.boutique_id, 'slug', r.slug, 'nom', r.nom, 'message', r.message, 'effacer_avant', d.effacer_avant,
                     'en_cours', private.boutique_en_cours(r.boutique_id),
                     'courriels', case when r.prevenir and not r.demonstration then to_jsonb(private.courriels_proprietaires(r.boutique_id)) else '[]'::jsonb end)
                     from plateforme.departs d where d.boutique_id = r.boutique_id);
  end loop;
  return v_r;
end;
$$;

revoke execute on function public.console_prevoir_fermeture(uuid, uuid, date, text, boolean), public.console_annuler_fermeture(uuid, uuid),
  public.fermetures_du_jour(integer) from public, anon, authenticated;
grant execute on function public.console_prevoir_fermeture(uuid, uuid, date, text, boolean), public.console_annuler_fermeture(uuid, uuid),
  public.fermetures_du_jour(integer) to service_role;

-- Fermée, par la date ou à la main : plus rien de prévu.
select pg_temp.retouche('private.depart_suit_le_statut()', $a$  if new.statut = 'fermee' then
$a$, $b$  if new.statut = 'fermee' then
    delete from plateforme.fermetures_prevues f where f.boutique_id = new.id;
$b$);

-- L'effacement d'une boutique : la date a servi, elle part avec le reste (rien à garder).

-- ---------------------------------------------------------------------
-- 2. Le commerçant la voit, dans le bandeau de son backoffice
-- ---------------------------------------------------------------------
create or replace function public.gestion_suspension(p_boutique_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case b.statut::text
           when 'suspendue' then jsonb_build_object('motif', b.suspension_motif, 'message', b.suspension_message, 'le', b.suspendue_le, 'ferme_le', f.le)
           when 'fermee' then jsonb_build_object('fermee', true, 'motif', null, 'message', d.message, 'le', d.fermee_le, 'effacer_avant', d.effacer_avant,
                                   'export_le', d.export_le, 'peut_exporter', private.est_membre(b.id, '{proprietaire,admin}'::text[]))
           else jsonb_build_object('prevue', true, 'motif', null, 'message', f.message, 'le', null, 'ferme_le', f.le,
                                   'peut_exporter', private.est_membre(b.id, '{proprietaire,admin}'::text[])) end
    from plateforme.boutiques b
    left join plateforme.departs d on d.boutique_id = b.id
    left join plateforme.fermetures_prevues f on f.boutique_id = b.id
   where b.id = p_boutique_id and (b.statut in ('suspendue', 'fermee') or f.boutique_id is not null)
     and (private.est_membre(b.id, private.roles_du_volet('commun'))
          or exists (select 1 from plateforme.acces_support s
                      where s.boutique_id = b.id and s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()))
$$;

-- La coquille le lit toujours : une boutique ouverte peut avoir sa date.
select pg_temp.retouche('public.gestion_coquille(uuid, boolean)',
  $a$'gestion_tickets_etat', 'gestion_acces_etat'] || case when p_suspendue then array['gestion_suspension'] else array[]::text[] end$a$,
  $b$'gestion_tickets_etat', 'gestion_acces_etat', 'gestion_suspension']$b$);

-- ---------------------------------------------------------------------
-- 3. Ce qui est en route, combien, et depuis quand
-- ---------------------------------------------------------------------
-- Parti chez le client depuis plus longtemps que ça : un appel au transporteur. La même attente partout.
create function private.attente_colis()
returns interval language sql immutable set search_path = '' as $$ select interval '5 days' $$;

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$and c.expediee_at < now() - interval '5 days'$a$, $b$and c.expediee_at < now() - private.attente_colis()$b$);

-- Les colis d'une boutique : combien, ce qu'ils doivent encore rapporter, et ceux dont on n'a pas de nouvelle.
-- (`paye` : réglé en ligne ou d'avance, il ne reste rien à encaisser à la porte)
create function private.colis_en_route(p_boutique_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select jsonb_build_object(
             'en_route_millimes', coalesce(sum(x.du), 0),
             'colis_en_retard', count(*) filter (where x.dort),
             'colis_en_retard_millimes', coalesce(sum(x.du) filter (where x.dort), 0),
             'colis_depuis', min(x.expediee_at) filter (where x.dort))
      from (select c.expediee_at, c.mode_livraison = 'domicile' and c.expediee_at < now() - private.attente_colis() as dort,
                   case when c.statut_paiement = 'paye' then 0 else greatest(c.total_millimes - c.deduit_millimes - c.regle_millimes, 0) end as du
              from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'expediee') x);
end;
$$;
revoke execute on function private.attente_colis(), private.colis_en_route(uuid) from public, anon, authenticated, service_role;

-- (dans l'état d'une boutique qui part, et dans l'accueil de la console)
select pg_temp.retouche('private.boutique_en_cours(uuid)',
  $a$where d.boutique_id = p_boutique_id and d.statut in ('demande', 'envoye')))
$a$, $b$where d.boutique_id = p_boutique_id and d.statut in ('demande', 'envoye'))) || private.colis_en_route(p_boutique_id)
$b$);
select pg_temp.retouche('private.commandes_en_attente(uuid)',
  $a$    'equipe', private.equipe_joignable(p_boutique_id))
$a$, $b$    'equipe', private.equipe_joignable(p_boutique_id)) || private.colis_en_route(p_boutique_id)
$b$);

-- La console : la date prévue, et la demande du commerçant s'il l'a écrite dans l'assistance.
create function private.arret_demande(p_boutique_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return (select jsonb_build_object('numero', t.numero, 'le', t.ouvert_le)
            from plateforme.tickets t
           where t.boutique_id = p_boutique_id and t.origine = 'boutique' and t.sujet = 'Arrêter mon abonnement' and t.etat <> 'resolu'
           order by t.ouvert_le limit 1);
end;
$$;
revoke execute on function private.arret_demande(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.console_depart(uuid, uuid)',
  $a$    'en_cours', private.boutique_en_cours(b.id),
$a$, $b$    'en_cours', private.boutique_en_cours(b.id),
    'prevue', (select jsonb_build_object('le', f.le, 'message', f.message, 'prevenir', f.prevenir, 'par', private.nom_affiche(f.par), 'notee_le', f.notee_le)
                 from plateforme.fermetures_prevues f where f.boutique_id = b.id),
    'demande', private.arret_demande(b.id),
$b$);

select pg_temp.retouche('public.console_pilotage()',
  $a$        'ouverture_demandee', private.ouverture_demandee(b.id),
$a$, $b$        'ouverture_demandee', private.ouverture_demandee(b.id),
        -- Elle ferme à une date, ou le commerçant l'a demandé.
        'ferme_le', (select f.le from plateforme.fermetures_prevues f where f.boutique_id = b.id),
        'arret_demande', private.arret_demande(b.id),
$b$);
