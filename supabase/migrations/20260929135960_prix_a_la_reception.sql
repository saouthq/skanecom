-- =====================================================================
-- Le prix d'achat à la réception (alpha, Mourad N092 ; Nadia N111)
--
-- « Réceptionner » ne montrait que des quantités : le bon du fournisseur, en
-- main à ce moment-là, porte pourtant ses prix. Un prix changé depuis
-- l'annonce entrait donc à l'ancien, et la marge était fausse. Le prix se
-- corrige maintenant à côté de la quantité ; le prix moyen se calcule comme
-- avant (ce qui était en stock à l'ancien prix, ce qui arrive au nouveau).
-- La réception sans annonce entrait, elle, sans aucun prix : même règle.
--
-- Et la fiche de l'article dit quand son prix d'achat a changé, et
-- pourquoi : « Historique des prix : aucun changement » restait affiché
-- juste après un arrivage plus cher.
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

-- 1. L'historique du prix d'achat. À part de prix_historique, que toute l'équipe lit : un prix d'achat ne se
--    montre qu'au propriétaire et à l'administrateur (gestion_couts_historique).
create table public.couts_historique (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  variante_id uuid not null,
  avant       bigint,
  apres       bigint,
  motif       text check (length(motif) <= 200),
  auteur_id   uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default clock_timestamp(),
  unique (boutique_id, id),
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade
);
comment on table public.couts_historique is
  'Chaque changement du prix d''achat d''une version (déclencheur sur couts_variantes) : avant, après, qui, quand, pourquoi. Se lit par gestion_couts_historique.';
create index couts_historique_variante_idx on public.couts_historique (boutique_id, variante_id, created_at desc);
alter table public.couts_historique enable row level security;
revoke insert, update, delete, truncate on public.couts_historique from anon, authenticated;
create trigger couts_historique_boutique_immuable before update of boutique_id on public.couts_historique
  for each row execute function private.boutique_immuable();

create function private.trace_cout()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v public.couts_variantes := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and new.prix_achat_millimes = old.prix_achat_millimes then return null; end if;
  -- L'article créé avec son prix d'achat dans le même geste (un import) n'a rien changé ; l'article effacé non plus.
  if not exists (select 1 from public.variantes x
                  where x.boutique_id = v.boutique_id and x.id = v.variante_id and (tg_op <> 'INSERT' or x.created_at < now())) then
    return null;
  end if;
  insert into public.couts_historique (boutique_id, variante_id, avant, apres, motif, auteur_id)
  values (v.boutique_id, v.variante_id,
          case when tg_op <> 'INSERT' then old.prix_achat_millimes end, case when tg_op <> 'DELETE' then new.prix_achat_millimes end,
          left(coalesce(nullif(current_setting('skanecom.motif_cout', true), ''), nullif(current_setting('skanecom.motif_prix', true), '')), 200),
          auth.uid());
  return null;
end;
$$;
revoke execute on function private.trace_cout() from public, anon, authenticated, service_role;
create trigger couts_variantes_trace after insert or update of prix_achat_millimes or delete on public.couts_variantes
  for each row execute function private.trace_cout();

create function public.gestion_couts_historique(p_boutique_id uuid, p_produit_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.achats_exige(p_boutique_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('variante_id', x.variante_id, 'avant', x.avant, 'apres', x.apres, 'motif', x.motif, 'created_at', x.created_at)
                     order by x.created_at desc)
      from (select h.* from public.couts_historique h
              join public.variantes v on v.boutique_id = h.boutique_id and v.id = h.variante_id
             where h.boutique_id = p_boutique_id and v.produit_id = p_produit_id
             order by h.created_at desc limit 30) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_couts_historique(uuid, uuid) from public, anon;
grant execute on function public.gestion_couts_historique(uuid, uuid) to authenticated;

-- 2. Le prix moyen, à un seul endroit : ce qui était en stock à l'ancien prix, ce qui vient d'entrer au nouveau.
--    À appeler APRÈS l'entrée en stock. Rend combien de prix d'achat ont changé.
create function private.recoit_au_prix(p_boutique_id uuid, p_lignes jsonb, p_prix jsonb, p_motif text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_change integer;
begin
  perform set_config('skanecom.motif_cout', p_motif, true);
  with neufs as (
    select ap.variante_id, c.prix_achat_millimes as avant,
           case when c.variante_id is null or v.stock - r.quantite <= 0 then ap.prix
                else round((c.prix_achat_millimes::numeric * (v.stock - r.quantite) + ap.prix::numeric * r.quantite) / v.stock)::bigint
           end as apres
      from (select (x ->> 'variante_id')::uuid as variante_id, (x ->> 'prix_achat')::bigint as prix
              from jsonb_array_elements(p_prix) x where x ->> 'prix_achat' is not null) ap
      join (select (l ->> 'variante_id')::uuid as variante_id, (l ->> 'quantite')::integer as quantite
              from jsonb_array_elements(p_lignes) l) r on r.variante_id = ap.variante_id
      join public.variantes v on v.boutique_id = p_boutique_id and v.id = ap.variante_id
      left join public.couts_variantes c on c.boutique_id = p_boutique_id and c.variante_id = ap.variante_id
  ), poses as (
    insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
    select p_boutique_id, n.variante_id, n.apres, auth.uid() from neufs n
    on conflict (boutique_id, variante_id) do update
      set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by
    returning variante_id
  )
  select count(*) filter (where n.avant is distinct from n.apres) into v_change from neufs n join poses p using (variante_id);
  perform set_config('skanecom.motif_cout', '', true);
  return v_change;
end;
$$;
comment on function private.recoit_au_prix(uuid, jsonb, jsonb, text) is
  'Après une entrée en stock : le prix d''achat moyen de chaque version reçue avec un prix. Rend le nombre de prix changés.';
revoke execute on function private.recoit_au_prix(uuid, jsonb, jsonb, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_recevoir_arrivage(uuid,uuid,jsonb)',
  $a$  v_reste    integer := 0;
begin$a$,
  $b$  v_reste    integer := 0;
  v_couts    integer := 0;
begin$b$,
  $a$  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
  select p_boutique_id, ap.variante_id,
         case when c.variante_id is null or v.stock - r.quantite <= 0 then ap.prix_achat_millimes
              else round((c.prix_achat_millimes::numeric * (v.stock - r.quantite) + ap.prix_achat_millimes::numeric * r.quantite) / v.stock)::bigint
         end,
         auth.uid()
    from public.arrivage_prix ap
    join (select (l ->> 'variante_id')::uuid as variante_id, (l ->> 'quantite')::integer as quantite
            from jsonb_array_elements(p_lignes) l) r on r.variante_id = ap.variante_id
    join public.variantes v on v.boutique_id = ap.boutique_id and v.id = ap.variante_id
    left join public.couts_variantes c on c.boutique_id = ap.boutique_id and c.variante_id = ap.variante_id
   where ap.boutique_id = p_boutique_id and ap.arrivage_id = v_a.id
  on conflict (boutique_id, variante_id) do update
    set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
$a$,
  $b$  v_couts := private.recoit_au_prix(p_boutique_id, p_lignes, (
    select coalesce(jsonb_agg(jsonb_build_object('variante_id', ap.variante_id, 'prix_achat', ap.prix_achat_millimes)), '[]'::jsonb)
      from public.arrivage_prix ap where ap.boutique_id = p_boutique_id and ap.arrivage_id = v_a.id), 'Arrivage « ' || v_a.nom || ' »');
$b$,
  $a$    'nom', v_a.nom,
    'reliquat', case$a$,
  $b$    'nom', v_a.nom,
    'prix_changes', case when (public.gestion_achats_etat(p_boutique_id) ->> 'lisible')::boolean then v_couts end,
    'reliquat', case$b$);

-- 3. Les prix tapés à la réception. Une ligne de p_prix sans prix (null) : cette ligne n'en a pas ; une ligne
--    absente de p_prix garde le sien. Les prix de tout l'arrivage comptent, même d'une ligne pas reçue : le
--    reliquat les emporte.
create function private.prix_lisibles(p_prix jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p_prix, '[]'::jsonb)) x
              where x ->> 'prix_achat' is not null and (x ->> 'prix_achat' !~ '^[0-9]{1,10}$' or (x ->> 'prix_achat')::bigint > 1000000000)) then
    raise exception 'Un prix d''achat est illisible' using errcode = 'check_violation', hint = 'prix_achat';
  end if;
end;
$$;
revoke execute on function private.prix_lisibles(jsonb) from public, anon, authenticated, service_role;

create function public.gestion_recevoir_arrivage_prix(p_boutique_id uuid, p_arrivage_id uuid, p_lignes jsonb, p_prix jsonb, p_lieu_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_statut text;
begin
  perform private.achats_exige(p_boutique_id);
  perform private.prix_lisibles(p_prix);
  select a.statut into v_statut from public.arrivages a where a.boutique_id = p_boutique_id and a.id = p_arrivage_id for update;
  if v_statut = 'attendu' then
    delete from public.arrivage_prix ap using jsonb_array_elements(coalesce(p_prix, '[]'::jsonb)) x
     where ap.boutique_id = p_boutique_id and ap.arrivage_id = p_arrivage_id and ap.variante_id::text = x ->> 'variante_id';
    insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
    select p_boutique_id, p_arrivage_id, al.variante_id, (x ->> 'prix_achat')::bigint
      from jsonb_array_elements(coalesce(p_prix, '[]'::jsonb)) x
      join public.arrivage_lignes al on al.boutique_id = p_boutique_id and al.arrivage_id = p_arrivage_id and al.variante_id::text = x ->> 'variante_id'
     where x ->> 'prix_achat' is not null;
  end if;
  -- Un arrivage inconnu ou déjà reçu : la réception le refuse, avec ses mots.
  if p_lieu_id is not null then return public.gestion_recevoir_arrivage_lieu(p_boutique_id, p_lieu_id, p_arrivage_id, p_lignes); end if;
  return public.gestion_recevoir_arrivage(p_boutique_id, p_arrivage_id, p_lignes);
end;
$$;
revoke execute on function public.gestion_recevoir_arrivage_prix(uuid, uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.gestion_recevoir_arrivage_prix(uuid, uuid, jsonb, jsonb, uuid) to authenticated;

create function public.gestion_reception_prix(p_boutique_id uuid, p_lignes jsonb, p_commentaire text, p_prix jsonb, p_lieu_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_r jsonb;
begin
  perform private.achats_exige(p_boutique_id);
  perform private.prix_lisibles(p_prix);
  if p_lieu_id is not null then v_r := public.gestion_reception_lieu(p_boutique_id, p_lieu_id, p_lignes, p_commentaire);
  else v_r := public.gestion_reception(p_boutique_id, p_lignes, p_commentaire); end if;
  return v_r || jsonb_build_object('prix_changes', private.recoit_au_prix(p_boutique_id, p_lignes, coalesce(p_prix, '[]'::jsonb),
    left(coalesce(nullif(btrim(coalesce(p_commentaire, '')), ''), 'Réception'), 200)));
end;
$$;
revoke execute on function public.gestion_reception_prix(uuid, jsonb, text, jsonb, uuid) from public, anon;
grant execute on function public.gestion_reception_prix(uuid, jsonb, text, jsonb, uuid) to authenticated;

-- 4. « Reste à recevoir : 90,000 » alors que trente-trois articles n'avaient pas de prix (N111) : le montant dit ce
--    qu'il laisse de côté.
select pg_temp.retouche('public.gestion_fournisseurs(uuid)',
  $a$             'recus', (select count(*) from public.arrivages a$a$,
  $b$             'lignes_sans_prix', (select count(*) from public.arrivages a
                                    join public.arrivage_lignes al on al.boutique_id = a.boutique_id and al.arrivage_id = a.id
                                   where a.boutique_id = f.boutique_id and a.fournisseur_id = f.id and a.statut = 'attendu'
                                     and not exists (select 1 from public.arrivage_prix ap
                                                      where ap.boutique_id = al.boutique_id and ap.arrivage_id = al.arrivage_id and ap.variante_id = al.variante_id)),
             'recus', (select count(*) from public.arrivages a$b$);

-- 5. L'export de la boutique emporte la nouvelle table.
select pg_temp.retouche('private.export_tables()', 'couts_variantes,couts_lignes', 'couts_variantes,couts_historique,couts_lignes');
