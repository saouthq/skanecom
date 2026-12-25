-- =====================================================================
-- Le prix d'achat garde son histoire (alpha, Mourad N085)
-- =====================================================================
-- « Stock à une date » prenait le prix d'achat moyen tant qu'aucun arrivage
-- n'était venu depuis, et sinon le prix brut du dernier arrivage : les anciens
-- prix moyens n'étaient gardés nulle part. Le stock de Mourad au 31 décembre
-- valait 2 284,000 pour la gaine de 25 lu le 2 janvier (55 × 41,527, le prix
-- que ses marges comptent), et 2 266,000 lu le 18, un arrivage plus tard. Un
-- inventaire de fin d'année ne bouge pas.
--
-- Chaque changement du prix d'achat d'une déclinaison s'inscrit désormais, avec
-- ce qui l'a changé : une saisie, un fichier, un arrivage et son prix. « Stock
-- à une date » lit celui de ce soir-là, et la fiche de l'article raconte d'où
-- vient le prix d'aujourd'hui.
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

create table public.couts_historique (
  id           uuid primary key default gen_random_uuid(),
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  variante_id  uuid not null,
  prix_avant   bigint check (prix_avant >= 0),
  prix_apres   bigint check (prix_apres >= 0),
  -- depart : relevé à la mise en place de cet historique ; defait : un import annulé.
  provenance   text not null default 'saisie' check (provenance in ('depart', 'saisie', 'grille', 'fichier', 'defait', 'arrivage')),
  arrivage_id  uuid,
  auteur_id    uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default clock_timestamp(),
  unique (boutique_id, id),
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, arrivage_id) references public.arrivages (boutique_id, id) on delete set null (arrivage_id)
);
comment on table public.couts_historique is
  'Chaque changement du prix d''achat moyen d''une déclinaison (couts_variantes), et ce qui l''a changé. prix_apres null : retiré. Lu seulement par les fonctions gestion_*.';
create index couts_historique_variante_idx on public.couts_historique (boutique_id, variante_id, created_at desc);
alter table public.couts_historique enable row level security;
revoke insert, update, delete, truncate on public.couts_historique from anon, authenticated;
create trigger couts_historique_boutique_immuable before update of boutique_id on public.couts_historique
  for each row execute function private.boutique_immuable();

-- skanecom.motif_cout : ce qui change les prix dans cette transaction (« fichier », « arrivage <id> »…) ; vide, une saisie.
create function private.trace_cout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motif text := coalesce(nullif(current_setting('skanecom.motif_cout', true), ''), 'saisie');
begin
  if tg_op = 'DELETE' then
    -- L'article ou la boutique s'efface : son histoire part avec.
    if exists (select 1 from public.variantes v where v.boutique_id = old.boutique_id and v.id = old.variante_id)
       and exists (select 1 from plateforme.boutiques b where b.id = old.boutique_id) then
      insert into public.couts_historique (boutique_id, variante_id, prix_avant, provenance, auteur_id)
      values (old.boutique_id, old.variante_id, old.prix_achat_millimes, split_part(v_motif, ' ', 1), auth.uid());
    end if;
    return null;
  end if;
  if tg_op = 'UPDATE' and new.prix_achat_millimes = old.prix_achat_millimes then return null; end if;
  insert into public.couts_historique (boutique_id, variante_id, prix_avant, prix_apres, provenance, arrivage_id, auteur_id)
  values (new.boutique_id, new.variante_id, case when tg_op = 'UPDATE' then old.prix_achat_millimes end, new.prix_achat_millimes,
          split_part(v_motif, ' ', 1), nullif(split_part(v_motif, ' ', 2), '')::uuid, new.updated_by);
  return null;
end;
$$;
revoke execute on function private.trace_cout() from public, anon, authenticated, service_role;

-- Ce qu'on sait du passé : les prix d'achat figés sur les ventes, les arrivages reçus et leur prix, le prix d'aujourd'hui.
-- Après un arrivage, la moyenne se recalcule comme gestion_recevoir_arrivage ; sans prix connu avant lui, la première
-- vente qui suit la dit.
do $$
declare
  e       record;
  v_qui   uuid;
  v_prix  bigint;
  v_doute uuid;
  v_moy   bigint;
begin
  for e in
    select x.* from (
      select l.boutique_id, l.variante_id, l.created_at as le, 1 as rang, k.cout_unitaire_millimes as prix, null::uuid as arrivage_id, null::integer as recues, null::integer as apres
        from public.couts_lignes k join public.commande_lignes l on l.boutique_id = k.boutique_id and l.id = k.ligne_id
       where l.variante_id is not null
      union all
      select ap.boutique_id, ap.variante_id, a.recu_le, 0, ap.prix_achat_millimes, a.id, m.delta, m.stock_apres
        from public.arrivage_prix ap
        join public.arrivages a on a.boutique_id = ap.boutique_id and a.id = ap.arrivage_id
        left join lateral (select m.delta, m.stock_apres from public.stock_mouvements m
                            where m.boutique_id = ap.boutique_id and m.variante_id = ap.variante_id and m.motif = 'reception' and m.delta > 0
                              and m.created_at between a.recu_le and a.recu_le + interval '2 minutes' order by m.created_at limit 1) m on true
       where a.statut = 'recu' and a.recu_le is not null
      union all
      select c.boutique_id, c.variante_id, c.updated_at, 2, c.prix_achat_millimes, null, null, null from public.couts_variantes c) x
     order by x.variante_id, x.le, x.rang
  loop
    if v_qui is distinct from e.variante_id then
      v_qui := e.variante_id; v_prix := null; v_doute := null;
    end if;
    if e.arrivage_id is not null then
      v_moy := case when v_prix is null or e.recues is null or e.apres - e.recues <= 0 then e.prix
                    else round((v_prix::numeric * (e.apres - e.recues) + e.prix::numeric * e.recues) / e.apres)::bigint end;
      if v_moy is distinct from v_prix then
        insert into public.couts_historique (boutique_id, variante_id, prix_avant, prix_apres, provenance, arrivage_id, created_at)
        values (e.boutique_id, e.variante_id, v_prix, v_moy, 'arrivage', e.arrivage_id, e.le)
        returning case when v_prix is null then id end into v_doute;
        v_prix := v_moy;
      else
        v_doute := null;
      end if;
    elsif e.prix is distinct from v_prix then
      if v_doute is not null then
        update public.couts_historique set prix_apres = e.prix where id = v_doute;
      else
        insert into public.couts_historique (boutique_id, variante_id, prix_avant, prix_apres, provenance, created_at)
        values (e.boutique_id, e.variante_id, v_prix, e.prix, 'depart', e.le);
      end if;
      v_prix := e.prix; v_doute := null;
    else
      v_doute := null;
    end if;
  end loop;
end;
$$;

create trigger couts_variantes_trace after insert or update or delete on public.couts_variantes
  for each row execute function private.trace_cout();

-- Ce qui change les prix le dit.
select pg_temp.retouche('public.gestion_recevoir_arrivage(uuid, uuid, jsonb)',
  $a$  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)$a$,
  $b$  perform set_config('skanecom.motif_cout', 'arrivage ' || v_a.id, true);
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)$b$,
  $a$    set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
$a$,
  $b$    set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
  perform set_config('skanecom.motif_cout', '', true);
$b$);
select pg_temp.retouche('private.import_appliquer(uuid, uuid, jsonb)',
  $a$  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)$a$,
  $b$  perform set_config('skanecom.motif_cout', 'fichier', true);
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)$b$,
  $a$    where public.couts_variantes.prix_achat_millimes <> excluded.prix_achat_millimes;
$a$,
  $b$    where public.couts_variantes.prix_achat_millimes <> excluded.prix_achat_millimes;
  perform set_config('skanecom.motif_cout', '', true);
$b$);
select pg_temp.retouche('private.import_defaire(uuid, uuid)',
  $a$  delete from public.couts_variantes c using pg_temp.import_remis r$a$,
  $b$  perform set_config('skanecom.motif_cout', 'defait', true);
  delete from public.couts_variantes c using pg_temp.import_remis r$b$,
  $a$    from pg_temp.import_remis r where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ->> 'achat' is not null;
$a$,
  $b$    from pg_temp.import_remis r where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ->> 'achat' is not null;
  perform set_config('skanecom.motif_cout', '', true);
$b$);
select pg_temp.retouche('public.gestion_enregistrer_grille(uuid, jsonb)',
  $a$  delete from public.couts_variantes c using pg_temp.grille g$a$,
  $b$  perform set_config('skanecom.motif_cout', 'grille', true);
  delete from public.couts_variantes c using pg_temp.grille g$b$,
  $a$  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
$a$,
  $b$  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
  perform set_config('skanecom.motif_cout', '', true);
$b$);

-- Le stock à une date : le prix d'achat moyen de ce soir-là ; à défaut, l'arrivage ou la vente d'avant ; à défaut, celui d'aujourd'hui.
select pg_temp.retouche('private.stock_au(uuid, timestamptz, uuid)',
  $a$  ), prix as (
    -- Le dernier prix d'achat connu avant cette date.$a$,
  $b$  ), moyen as (
    -- Son prix d'achat moyen ce soir-là (…_prix_d_achat_garde).
    select distinct on (h.variante_id) h.variante_id, h.prix_apres as prix
      from public.couts_historique h where h.boutique_id = p_boutique_id and h.created_at < p_fin
     order by h.variante_id, h.created_at desc
  ), prix as (
    -- Avant le début de cet historique : le dernier prix d'un arrivage ou d'une vente.$b$,
  $a$         case when cv.updated_at < p_fin then cv.prix_achat_millimes else coalesce(prix.prix, cv.prix_achat_millimes) end,
         cv.updated_at < p_fin or prix.prix is not null$a$,
  $b$         case when moyen.variante_id is not null then moyen.prix else coalesce(prix.prix, cv.prix_achat_millimes) end,
         moyen.variante_id is not null or prix.prix is not null$b$,
  $a$    left join prix on prix.variante_id = v.id
$a$,
  $b$    left join moyen on moyen.variante_id = v.id
    left join prix on prix.variante_id = v.id
$b$);

-- D'où vient le prix d'achat de cet article : ses trente derniers changements.
create function public.gestion_couts_historique(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('variante_id', h.variante_id, 'avant', h.prix_avant, 'apres', h.prix_apres, 'provenance', h.provenance, 'le', h.created_at,
             'arrivage', a.nom, 'prix_arrivage', ap.prix_achat_millimes) order by h.created_at desc, h.id)
      from (select x.* from public.couts_historique x join public.variantes v on v.boutique_id = x.boutique_id and v.id = x.variante_id
             where x.boutique_id = p_boutique_id and v.produit_id = p_produit_id order by x.created_at desc, x.id limit 30) h
      left join public.arrivages a on a.boutique_id = h.boutique_id and a.id = h.arrivage_id
      left join public.arrivage_prix ap on ap.boutique_id = h.boutique_id and ap.arrivage_id = h.arrivage_id and ap.variante_id = h.variante_id), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_couts_historique(uuid, uuid) from public, anon;
grant execute on function public.gestion_couts_historique(uuid, uuid) to authenticated;

select pg_temp.retouche('private.export_tables()', $a$couts_variantes,couts_lignes,$a$, $b$couts_variantes,couts_historique,couts_lignes,$b$);
