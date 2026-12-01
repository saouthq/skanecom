-- ============================================================================
-- PRIX D'ACHAT, MARGES, FOURNISSEURS ET COMMANDES FOURNISSEUR SUIVIES
--
-- Joué le 30/11 sur DeWalt : « combien je gagne sur cette perceuse ? », « que
-- vaut mon stock ? », « qu'est-ce qu'EMG ne m'a pas encore livré ? » — aucune
-- réponse dans le backoffice.
--
-- Réglage achats.suivi (coupé par défaut) :
--   · un prix d'achat par déclinaison (le coût moyen pondéré : chaque
--     réception d'un arrivage au prix connu le recalcule) ;
--   · la marge : par commande, par produit, par mois, et le stock valorisé ;
--   · des fournisseurs, et des arrivages qui deviennent des commandes
--     fournisseur : un fournisseur, un prix d'achat par ligne, et une
--     réception partielle qui laisse un RELIQUAT (un nouvel arrivage attendu
--     pour ce qui manque), au lieu de clore l'arrivage sur ce qui est venu.
--
-- Rien de tout cela n'est lisible par l'API en direct : les coûts ne passent
-- que par des fonctions réservées au propriétaire et à l'administrateur (un
-- préparateur reçoit les colis, il ne voit pas les marges).
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('achats.suivi', 'booleen', null, 'false', 'commande', null, false,
     'Prix d''achat, marges et fournisseurs',
     'Oui = un prix d''achat par déclinaison, la marge des commandes et du mois, la valeur du stock, des fournisseurs ; un arrivage reçu en partie laisse un reliquat attendu. Non = le backoffice ne parle que de prix de vente.', 42);

create function private.achats_actif(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.reglage(p_boutique_id, 'achats.suivi'))::text::boolean, false);
$$;
revoke execute on function private.achats_actif(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Le coût d'une déclinaison, et celui de chaque ligne vendue
-- ---------------------------------------------------------------------
create table public.couts_variantes (
  boutique_id          uuid not null references plateforme.boutiques (id) on delete cascade,
  variante_id          uuid not null,
  prix_achat_millimes  bigint not null check (prix_achat_millimes >= 0),
  updated_at           timestamptz not null default now(),
  updated_by           uuid references auth.users (id) on delete set null,
  primary key (boutique_id, variante_id),
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade
);
comment on table public.couts_variantes is
  'Le prix d''achat (coût moyen pondéré) de chaque déclinaison. Lu seulement par les fonctions gestion_* (propriétaire, administrateur).';

-- Le coût au moment de la vente : la marge d'une commande ne bouge plus quand le prix d'achat change ensuite.
create table public.couts_lignes (
  boutique_id             uuid not null references plateforme.boutiques (id) on delete cascade,
  ligne_id                uuid not null,
  cout_unitaire_millimes  bigint not null check (cout_unitaire_millimes >= 0),
  primary key (boutique_id, ligne_id),
  foreign key (boutique_id, ligne_id) references public.commande_lignes (boutique_id, id) on delete cascade
);
comment on table public.couts_lignes is
  'Le prix d''achat de chaque ligne de commande au moment de la commande (déclencheur). Lu seulement par les fonctions gestion_*.';

alter table public.couts_variantes enable row level security;
alter table public.couts_lignes enable row level security;
revoke insert, update, delete, truncate on public.couts_variantes, public.couts_lignes from anon, authenticated;
create trigger couts_variantes_boutique_immuable before update of boutique_id on public.couts_variantes
  for each row execute function private.boutique_immuable();
create trigger couts_lignes_boutique_immuable before update of boutique_id on public.couts_lignes
  for each row execute function private.boutique_immuable();

create function private.fige_cout_ligne()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.couts_lignes (boutique_id, ligne_id, cout_unitaire_millimes)
  select new.boutique_id, new.id, c.prix_achat_millimes
    from public.couts_variantes c
   where c.boutique_id = new.boutique_id and c.variante_id = new.variante_id
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function private.fige_cout_ligne() from public, anon, authenticated;
create trigger commande_lignes_fige_cout after insert on public.commande_lignes
  for each row execute function private.fige_cout_ligne();

-- ---------------------------------------------------------------------
-- 2. Les fournisseurs ; l'arrivage devient une commande fournisseur
-- ---------------------------------------------------------------------
create table public.fournisseurs (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  nom         text not null check (char_length(btrim(nom)) between 2 and 80),
  telephone   text check (telephone is null or char_length(telephone) <= 30),
  email       text check (email is null or char_length(email) <= 120),
  note        text check (note is null or char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (boutique_id, id)
);
create unique index fournisseurs_nom_idx on public.fournisseurs (boutique_id, lower(btrim(nom)));
create trigger fournisseurs_updated_at before update on public.fournisseurs
  for each row execute function private.set_updated_at();
create trigger fournisseurs_boutique_immuable before update of boutique_id on public.fournisseurs
  for each row execute function private.boutique_immuable();
alter table public.fournisseurs enable row level security;
create policy "fournisseurs : l'équipe lit" on public.fournisseurs for select
  using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.fournisseurs from anon, authenticated;

alter table public.arrivages
  add column fournisseur_id uuid,
  add column reliquat_de uuid,
  add constraint arrivages_fournisseur_fk foreign key (boutique_id, fournisseur_id)
    references public.fournisseurs (boutique_id, id) on delete set null (fournisseur_id),
  add constraint arrivages_reliquat_fk foreign key (boutique_id, reliquat_de)
    references public.arrivages (boutique_id, id) on delete set null (reliquat_de);
comment on column public.arrivages.reliquat_de is
  'Le reste attendu d''un arrivage reçu en partie (réglage achats.suivi) : l''arrivage d''origine.';

-- Le prix d'achat d'une ligne d'arrivage : à part, pour que l'équipe qui lit
-- les arrivages (préparateur compris) ne lise pas les prix.
create table public.arrivage_prix (
  boutique_id          uuid not null references plateforme.boutiques (id) on delete cascade,
  arrivage_id          uuid not null,
  variante_id          uuid not null,
  prix_achat_millimes  bigint not null check (prix_achat_millimes >= 0),
  primary key (boutique_id, arrivage_id, variante_id),
  foreign key (boutique_id, arrivage_id, variante_id)
    references public.arrivage_lignes (boutique_id, arrivage_id, variante_id) on delete cascade
);
alter table public.arrivage_prix enable row level security;
revoke insert, update, delete, truncate on public.arrivage_prix from anon, authenticated;
create trigger arrivage_prix_boutique_immuable before update of boutique_id on public.arrivage_prix
  for each row execute function private.boutique_immuable();

-- ---------------------------------------------------------------------
-- 3. Les gestes (propriétaire, administrateur)
-- ---------------------------------------------------------------------
create function private.achats_exige(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.achats_actif(p_boutique_id) then
    raise exception 'Le suivi des achats est coupé (Réglages)' using errcode = 'check_violation', hint = 'coupe';
  end if;
end;
$$;
revoke execute on function private.achats_exige(uuid) from public, anon, authenticated;

-- L'état : allumé, et lisible par moi ?
create function public.gestion_achats_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'actif', private.achats_actif(p_boutique_id),
    'lisible', private.achats_actif(p_boutique_id) and private.est_membre(p_boutique_id, '{proprietaire,admin}'));
end;
$$;

-- Les prix d'achat des déclinaisons d'un produit (null : inconnu).
create function public.gestion_couts_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  return coalesce((select jsonb_object_agg(v.id, c.prix_achat_millimes)
                     from public.variantes v
                     left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
                    where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id), '{}'::jsonb);
end;
$$;

-- Tous les prix d'achat connus de la boutique (l'annonce d'un arrivage les propose).
create function public.gestion_couts(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  return coalesce((select jsonb_object_agg(c.variante_id, c.prix_achat_millimes)
                     from public.couts_variantes c where c.boutique_id = p_boutique_id), '{}'::jsonb);
end;
$$;

-- Poser (ou retirer, null) le prix d'achat d'une déclinaison.
create function public.gestion_enregistrer_cout(p_boutique_id uuid, p_variante_id uuid, p_prix_achat bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  if not exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id = p_variante_id) then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  if p_prix_achat is null then
    delete from public.couts_variantes where boutique_id = p_boutique_id and variante_id = p_variante_id;
    return;
  end if;
  if p_prix_achat < 0 or p_prix_achat > 1000000000 then
    raise exception 'Prix d''achat invalide' using errcode = 'check_violation', hint = 'prix_achat';
  end if;
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
  values (p_boutique_id, p_variante_id, p_prix_achat, auth.uid())
  on conflict (boutique_id, variante_id) do update
    set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
end;
$$;

-- La marge d'une commande : ce que coûtent ses lignes, si on le sait.
create function public.gestion_marge_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  perform private.achats_exige(p_boutique_id);
  select jsonb_build_object(
           'ventes', coalesce(sum(cl.total_ligne_millimes), 0),
           'ventes_couvertes', coalesce(sum(cl.total_ligne_millimes) filter (where k.ligne_id is not null), 0),
           'cout', coalesce(sum(k.cout_unitaire_millimes * cl.quantite), 0),
           'lignes', count(*), 'lignes_sans_cout', count(*) filter (where k.ligne_id is null))
    into v_r
    from public.commandes c
    join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
    left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
   where c.boutique_id = p_boutique_id and c.numero = p_numero;
  return v_r || jsonb_build_object('marge', (v_r ->> 'ventes_couvertes')::bigint - (v_r ->> 'cout')::bigint);
end;
$$;

-- Les marges : douze mois (commandes livrées, au mois de la livraison), les
-- produits qui rapportent le plus sur 90 jours, la valeur du stock.
create function public.gestion_marges(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debut date := (date_trunc('month', now() at time zone 'Africa/Tunis') - interval '11 months')::date;
begin
  perform private.achats_exige(p_boutique_id);
  return jsonb_build_object(
    'mois', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mois', to_char(m.mois, 'YYYY-MM'),
               'ventes', coalesce(x.ventes, 0), 'ventes_couvertes', coalesce(x.couvertes, 0),
               'cout', coalesce(x.cout, 0), 'commandes', coalesce(x.commandes, 0)) order by m.mois)
        from generate_series(v_debut, (now() at time zone 'Africa/Tunis')::date, interval '1 month') m(mois)
        left join lateral (
          select sum(cl.total_ligne_millimes) as ventes,
                 sum(cl.total_ligne_millimes) filter (where k.ligne_id is not null) as couvertes,
                 sum(k.cout_unitaire_millimes * cl.quantite) as cout,
                 count(distinct c.id) as commandes
            from public.commandes c
            join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
            left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
           where c.boutique_id = p_boutique_id and c.statut = 'livree'
             and date_trunc('month', c.livree_at at time zone 'Africa/Tunis') = m.mois) x on true), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(t order by (t ->> 'marge')::bigint desc)
        from (select jsonb_build_object('produit_id', v.produit_id, 'produit', max(cl.produit_nom),
                       'pieces', sum(cl.quantite), 'ventes', sum(cl.total_ligne_millimes),
                       'marge', sum(cl.total_ligne_millimes - k.cout_unitaire_millimes * cl.quantite)) as t
                from public.commandes c
                join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
               where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at > now() - interval '90 days'
               group by v.produit_id
               order by sum(cl.total_ligne_millimes - k.cout_unitaire_millimes * cl.quantite) desc
               limit 10) s), '[]'::jsonb),
    'stock', (
      select jsonb_build_object(
               'valeur_achat', coalesce(sum(greatest(v.stock, 0) * c.prix_achat_millimes) filter (where c.variante_id is not null), 0),
               'valeur_vente', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes), 0),
               'valeur_vente_couverte', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes) filter (where c.variante_id is not null), 0),
               'pieces', coalesce(sum(greatest(v.stock, 0)), 0),
               'declinaisons_sans_cout', count(*) filter (where c.variante_id is null and v.stock > 0))
        from public.variantes v
        left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
       where v.boutique_id = p_boutique_id and v.actif));
end;
$$;

-- Les fournisseurs, avec ce qu'ils ont en cours.
create function public.gestion_fournisseurs(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', f.id, 'nom', f.nom, 'telephone', f.telephone, 'email', f.email, 'note', f.note,
             'attendus', (select count(*) from public.arrivages a
                           where a.boutique_id = f.boutique_id and a.fournisseur_id = f.id and a.statut = 'attendu'),
             'pieces_attendues', (select coalesce(sum(al.quantite), 0) from public.arrivages a
                                    join public.arrivage_lignes al on al.boutique_id = a.boutique_id and al.arrivage_id = a.id
                                   where a.boutique_id = f.boutique_id and a.fournisseur_id = f.id and a.statut = 'attendu'),
             'montant_attendu', (select coalesce(sum(al.quantite * ap.prix_achat_millimes), 0) from public.arrivages a
                                   join public.arrivage_lignes al on al.boutique_id = a.boutique_id and al.arrivage_id = a.id
                                   join public.arrivage_prix ap on ap.boutique_id = al.boutique_id and ap.arrivage_id = al.arrivage_id
                                                               and ap.variante_id = al.variante_id
                                  where a.boutique_id = f.boutique_id and a.fournisseur_id = f.id and a.statut = 'attendu'),
             'recus', (select count(*) from public.arrivages a
                        where a.boutique_id = f.boutique_id and a.fournisseur_id = f.id and a.statut = 'recu'))
           order by lower(f.nom))
      from public.fournisseurs f where f.boutique_id = p_boutique_id), '[]'::jsonb);
end;
$$;

create function public.gestion_enregistrer_fournisseur(p_boutique_id uuid, p_id uuid, p_nom text, p_telephone text, p_email text, p_note text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_nom text := btrim(coalesce(p_nom, ''));
begin
  perform private.achats_exige(p_boutique_id);
  if char_length(v_nom) not between 2 and 80 then
    raise exception 'Le nom du fournisseur : de 2 à 80 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if exists (select 1 from public.fournisseurs f where f.boutique_id = p_boutique_id and lower(btrim(f.nom)) = lower(v_nom)
              and f.id is distinct from p_id) then
    raise exception 'Un fournisseur porte déjà ce nom' using errcode = 'unique_violation', hint = 'double';
  end if;
  if p_id is null then
    insert into public.fournisseurs (boutique_id, nom, telephone, email, note)
    values (p_boutique_id, v_nom, nullif(btrim(p_telephone), ''), nullif(btrim(p_email), ''), nullif(btrim(p_note), ''))
    returning id into v_id;
  else
    update public.fournisseurs set nom = v_nom, telephone = nullif(btrim(p_telephone), ''),
           email = nullif(btrim(p_email), ''), note = nullif(btrim(p_note), '')
     where boutique_id = p_boutique_id and id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Fournisseur introuvable' using errcode = 'no_data_found', hint = 'introuvable';
    end if;
  end if;
  return v_id;
end;
$$;

-- Le fournisseur et les prix d'achat d'un arrivage (après gestion_enregistrer_arrivage).
create function public.gestion_arrivage_achats(p_boutique_id uuid, p_arrivage_id uuid, p_fournisseur_id uuid, p_prix jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  if not exists (select 1 from public.arrivages a where a.boutique_id = p_boutique_id and a.id = p_arrivage_id and a.statut = 'attendu') then
    raise exception 'Cet arrivage est déjà reçu ou annulé' using errcode = 'check_violation', hint = 'etat';
  end if;
  if p_fournisseur_id is not null
     and not exists (select 1 from public.fournisseurs f where f.boutique_id = p_boutique_id and f.id = p_fournisseur_id) then
    raise exception 'Fournisseur introuvable' using errcode = 'no_data_found', hint = 'fournisseur';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_prix, '[]'::jsonb)) x
              where coalesce(x ->> 'prix_achat', '') !~ '^[0-9]{1,10}$') then
    raise exception 'Un prix d''achat est illisible' using errcode = 'check_violation', hint = 'prix_achat';
  end if;
  update public.arrivages set fournisseur_id = p_fournisseur_id where boutique_id = p_boutique_id and id = p_arrivage_id;
  delete from public.arrivage_prix where boutique_id = p_boutique_id and arrivage_id = p_arrivage_id;
  insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
  select p_boutique_id, p_arrivage_id, al.variante_id, (x ->> 'prix_achat')::bigint
    from jsonb_array_elements(coalesce(p_prix, '[]'::jsonb)) x
    join public.arrivage_lignes al on al.boutique_id = p_boutique_id and al.arrivage_id = p_arrivage_id
                                  and al.variante_id::text = x ->> 'variante_id';
end;
$$;

-- Ce que l'écran des arrivages ajoute quand le suivi est allumé : fournisseurs,
-- prix d'achat par ligne, reliquats.
create function public.gestion_arrivages_achats(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.achats_exige(p_boutique_id);
  return jsonb_build_object(
    'fournisseurs', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nom', f.nom) order by lower(f.nom))
                                from public.fournisseurs f where f.boutique_id = p_boutique_id), '[]'::jsonb),
    'arrivages', coalesce((
      select jsonb_object_agg(a.id, jsonb_build_object(
               'fournisseur_id', a.fournisseur_id,
               'fournisseur', (select f.nom from public.fournisseurs f where f.boutique_id = a.boutique_id and f.id = a.fournisseur_id),
               'reliquat_de', a.reliquat_de,
               'reliquat_de_nom', (select o.nom from public.arrivages o where o.boutique_id = a.boutique_id and o.id = a.reliquat_de),
               'reliquat', (select jsonb_build_object('id', r.id, 'nom', r.nom, 'statut', r.statut,
                                                      'pieces', (select coalesce(sum(rl.quantite), 0) from public.arrivage_lignes rl
                                                                  where rl.boutique_id = r.boutique_id and rl.arrivage_id = r.id))
                              from public.arrivages r where r.boutique_id = a.boutique_id and r.reliquat_de = a.id
                              order by r.created_at desc limit 1),
               'prix', coalesce((select jsonb_object_agg(ap.variante_id, ap.prix_achat_millimes)
                                   from public.arrivage_prix ap where ap.boutique_id = a.boutique_id and ap.arrivage_id = a.id), '{}'::jsonb)))
        from public.arrivages a
       where a.boutique_id = p_boutique_id
         and (a.statut = 'attendu' or a.updated_at > now() - interval '60 days')), '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Recevoir un arrivage : le coût moyen, et le reliquat
-- ---------------------------------------------------------------------
create or replace function public.gestion_recevoir_arrivage(p_boutique_id uuid, p_arrivage_id uuid, p_lignes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a        public.arrivages;
  v_recu     jsonb;
  v_reliquat public.arrivages;
  v_reste    integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  select a.* into v_a from public.arrivages a where a.boutique_id = p_boutique_id and a.id = p_arrivage_id for update;
  if not found then
    raise exception 'Cet arrivage n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  if v_a.statut <> 'attendu' then
    raise exception 'Cet arrivage est déjà reçu ou annulé' using errcode = 'check_violation', hint = 'etat';
  end if;
  v_recu := public.gestion_reception(p_boutique_id, p_lignes, 'Arrivage « ' || v_a.nom || ' »');
  update public.arrivages set statut = 'recu', recu_le = now() where boutique_id = p_boutique_id and id = v_a.id;

  -- Le coût moyen pondéré : ce qui était en stock à l'ancien coût, ce qui arrive au prix de l'arrivage.
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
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

  -- Le reliquat (suivi des achats allumé) : ce qui manque reste attendu, dans un nouvel arrivage.
  if private.achats_actif(p_boutique_id) then
    select coalesce(sum(greatest(al.quantite - coalesce(r.quantite, 0), 0)), 0) into v_reste
      from public.arrivage_lignes al
      left join (select (l ->> 'variante_id')::uuid as variante_id, (l ->> 'quantite')::integer as quantite
                   from jsonb_array_elements(p_lignes) l) r on r.variante_id = al.variante_id
     where al.boutique_id = p_boutique_id and al.arrivage_id = v_a.id;
    if v_reste > 0 then
      insert into public.arrivages (boutique_id, nom, date_prevue, note, cree_par, fournisseur_id, reliquat_de)
      values (p_boutique_id, left(v_a.nom, 49) || ' (reliquat)',
              greatest(v_a.date_prevue, (now() at time zone 'Africa/Tunis')::date + 7), v_a.note, auth.uid(), v_a.fournisseur_id, v_a.id)
      returning * into v_reliquat;
      insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite)
      select p_boutique_id, v_reliquat.id, al.variante_id, al.quantite - coalesce(r.quantite, 0)
        from public.arrivage_lignes al
        left join (select (l ->> 'variante_id')::uuid as variante_id, (l ->> 'quantite')::integer as quantite
                     from jsonb_array_elements(p_lignes) l) r on r.variante_id = al.variante_id
       where al.boutique_id = p_boutique_id and al.arrivage_id = v_a.id and al.quantite > coalesce(r.quantite, 0);
      insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
      select p_boutique_id, v_reliquat.id, ap.variante_id, ap.prix_achat_millimes
        from public.arrivage_prix ap
        join public.arrivage_lignes rl on rl.boutique_id = ap.boutique_id and rl.arrivage_id = v_reliquat.id and rl.variante_id = ap.variante_id
       where ap.boutique_id = p_boutique_id and ap.arrivage_id = v_a.id;
      -- Les précommandes pas encore servies attendent désormais le reliquat.
      update public.commande_lignes cl set precommande_arrivage_id = v_reliquat.id
       where cl.boutique_id = p_boutique_id and cl.precommande_arrivage_id = v_a.id and cl.precommande_servie_le is null
         and exists (select 1 from public.arrivage_lignes rl
                      where rl.boutique_id = p_boutique_id and rl.arrivage_id = v_reliquat.id and rl.variante_id = cl.variante_id);
    end if;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'arrivage.recevoir', v_a.id::text, null,
    jsonb_build_object('nom', v_a.nom, 'pieces', v_recu -> 'pieces', 'reliquat', v_reste));
  return v_recu || jsonb_build_object(
    'nom', v_a.nom,
    'reliquat', case when v_reliquat.id is null then null
                     else jsonb_build_object('id', v_reliquat.id, 'nom', v_reliquat.nom, 'pieces', v_reste, 'date_prevue', v_reliquat.date_prevue) end,
    -- Servies pendant cette réception (le même instant de transaction).
    'servies', coalesce((select jsonb_agg(distinct c.numero)
                           from public.commande_lignes cl
                           join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
                          where cl.boutique_id = p_boutique_id and cl.precommande_servie_le = now()
                            and not c.en_attente_arrivage), '[]'::jsonb),
    'en_attente', (select count(*) from public.commandes c
                    where c.boutique_id = p_boutique_id and c.en_attente_arrivage
                      and c.statut in ('a_arbitrer', 'recue', 'confirmee')));
end;
$$;

revoke execute on function public.gestion_achats_etat(uuid) from public, anon;
revoke execute on function public.gestion_couts_produit(uuid, uuid) from public, anon;
revoke execute on function public.gestion_couts(uuid) from public, anon;
revoke execute on function public.gestion_enregistrer_cout(uuid, uuid, bigint) from public, anon;
revoke execute on function public.gestion_marge_commande(uuid, text) from public, anon;
revoke execute on function public.gestion_marges(uuid) from public, anon;
revoke execute on function public.gestion_fournisseurs(uuid) from public, anon;
revoke execute on function public.gestion_enregistrer_fournisseur(uuid, uuid, text, text, text, text) from public, anon;
revoke execute on function public.gestion_arrivage_achats(uuid, uuid, uuid, jsonb) from public, anon;
revoke execute on function public.gestion_arrivages_achats(uuid) from public, anon;
grant execute on function public.gestion_achats_etat(uuid), public.gestion_couts_produit(uuid, uuid), public.gestion_couts(uuid),
  public.gestion_enregistrer_cout(uuid, uuid, bigint), public.gestion_marge_commande(uuid, text), public.gestion_marges(uuid),
  public.gestion_fournisseurs(uuid), public.gestion_enregistrer_fournisseur(uuid, uuid, text, text, text, text),
  public.gestion_arrivage_achats(uuid, uuid, uuid, jsonb), public.gestion_arrivages_achats(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Une boutique de démonstration : des prix d'achat plausibles
-- ---------------------------------------------------------------------
-- Pour que la démo montre ses marges : chaque déclinaison reçoit un prix
-- d'achat de 62 à 78 % de son prix (stable d'un tirage à l'autre : il dépend
-- de la référence), les lignes déjà vendues le reçoivent aussi, et les
-- arrivages attendus se rattachent à un fournisseur nommé « Importateur
-- (démo) ». Jamais sur une vraie boutique.
create function private.demo_achats(p_boutique_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_f uuid;
  v_n integer;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration) then
    return 0;
  end if;
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes)
  select v.boutique_id, v.id, round(v.prix_millimes * (0.62 + (abs(hashtext(v.sku)) % 17) / 100.0) / 100) * 100
    from public.variantes v where v.boutique_id = p_boutique_id
  on conflict do nothing;
  get diagnostics v_n = row_count;
  insert into public.couts_lignes (boutique_id, ligne_id, cout_unitaire_millimes)
  select cl.boutique_id, cl.id, c.prix_achat_millimes
    from public.commande_lignes cl
    join public.couts_variantes c on c.boutique_id = cl.boutique_id and c.variante_id = cl.variante_id
   where cl.boutique_id = p_boutique_id
  on conflict do nothing;
  insert into public.fournisseurs (boutique_id, nom, note)
  values (p_boutique_id, 'Importateur (démo)', 'Fournisseur fictif de la boutique de démonstration.')
  on conflict do nothing;
  select f.id into v_f from public.fournisseurs f where f.boutique_id = p_boutique_id and f.nom = 'Importateur (démo)';
  update public.arrivages set fournisseur_id = v_f where boutique_id = p_boutique_id and fournisseur_id is null;
  insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
  select al.boutique_id, al.arrivage_id, al.variante_id, c.prix_achat_millimes
    from public.arrivage_lignes al
    join public.couts_variantes c on c.boutique_id = al.boutique_id and c.variante_id = al.variante_id
   where al.boutique_id = p_boutique_id
  on conflict do nothing;
  return v_n;
end;
$$;
revoke execute on function private.demo_achats(uuid) from public, anon, authenticated;
