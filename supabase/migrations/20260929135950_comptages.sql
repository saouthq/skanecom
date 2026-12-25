-- =====================================================================
-- Un inventaire garde ce qui a été compté (alpha, Mourad N091). Deux
-- cent trente-six pots de peinture comptés à deux : le journal du stock ne
-- gardait que les écarts, l'écran réaffichait « 236 versions à compter »,
-- et le comptable n'avait rien à lire.
--
-- Chaque comptage s'écrit maintenant, même juste : qui, quand, dans quel
-- lieu, compté, attendu, et le prix d'achat de ce jour-là. La liste à
-- compter dit « compté le 8 février par Bilel » ; la feuille d'inventaire
-- (la direction et la comptabilité) dit le compté, l'écart et la valeur. Au
-- prix d'achat pour la direction ; la comptabilité ne le lit que si la
-- boutique le lui ouvre (…_comptable_et_prix_d_achat) : sans cela, elle a
-- les pièces et leur prix de vente.
--
-- Un compte refusé, parce que le stock a bougé pendant qu'on comptait
-- (…_inventaire_ouvert), ne s'écrit pas : il est à refaire.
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

create table public.comptages (
  id             uuid not null default gen_random_uuid() primary key,
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  variante_id    uuid not null,
  -- Le lieu compté ; vide : toute la boutique (un seul stock).
  lieu_id        uuid,
  -- Son nom ce jour-là : un magasin fermé puis retiré garde ses comptages à lui (lieu_id se vide).
  lieu_nom       text check (char_length(lieu_nom) <= 80),
  -- Ce qu'on a trouvé sur l'étagère, et ce qui devait y être (à vendre et promis).
  compte         integer not null check (compte between 0 and 999999),
  attendu        integer not null,
  -- Ce que ce comptage a changé au stock à vendre (0 : il était juste).
  corrige        integer not null default 0,
  -- Le prix d'achat moyen ce jour-là, hors taxe : la feuille du 8 février ne change pas en mars.
  achat_millimes bigint check (achat_millimes >= 0),
  note           text check (char_length(note) <= 300),
  auteur_id      uuid references auth.users (id) on delete set null,
  compte_le      timestamptz not null default clock_timestamp(),
  unique (boutique_id, id),
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade,
  constraint comptages_lieu_fk foreign key (boutique_id, lieu_id) references public.lieux_stock (boutique_id, id) on delete set null (lieu_id)
);
comment on table public.comptages is 'Chaque comptage d''inventaire enregistré, même juste. Porte un prix d''achat : ne se lit que par gestion_inventaire_liste, gestion_feuille_inventaire et l''export.';
create index comptages_variante_idx on public.comptages (boutique_id, variante_id, compte_le desc);
create index comptages_jour_idx on public.comptages (boutique_id, compte_le desc);
alter table public.comptages enable row level security;
-- (aucune politique : personne ne la lit en direct, comme les prix d'achat)
revoke insert, update, delete, truncate on public.comptages from anon, authenticated;
create trigger comptages_boutique_immuable before update of boutique_id on public.comptages
  for each row execute function private.boutique_immuable();

create function private.note_comptage(p_boutique_id uuid, p_variante_id uuid, p_lieu_id uuid, p_compte integer, p_attendu integer, p_corrige integer, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.comptages (boutique_id, variante_id, lieu_id, lieu_nom, compte, attendu, corrige, achat_millimes, note, auteur_id)
  values (p_boutique_id, p_variante_id, p_lieu_id, (select left(x.nom, 80) from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id),
          p_compte, p_attendu, p_corrige,
          (select k.prix_achat_millimes from public.couts_variantes k where k.boutique_id = p_boutique_id and k.variante_id = p_variante_id),
          nullif(nullif(left(btrim(coalesce(p_note, '')), 300), ''), 'Inventaire'), auth.uid());
end;
$$;
revoke execute on function private.note_comptage(uuid, uuid, uuid, integer, integer, integer, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Les gestes : le comptage s'écrit là où l'on compte (la liste, la fiche)
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_mouvement_stock(uuid, uuid, text, integer, text)',
  $a$    v_delta := greatest(p_quantite - v_reserve, 0) - v_stock;
$a$, $b$    v_delta := greatest(p_quantite - v_reserve, 0) - v_stock;
    perform private.note_comptage(p_boutique_id, p_variante_id, null, p_quantite, v_stock + v_reserve, v_delta, v_note);
$b$);

select pg_temp.retouche('public.gestion_mouvement_stock_lieu(uuid, uuid, uuid, text, integer, text)',
  $a$    if greatest(p_quantite - v_reserve, 0) = v_la then
      return v_stock;$a$, $b$    perform private.note_comptage(p_boutique_id, p_variante_id, p_lieu_id, p_quantite, v_la + v_reserve, greatest(p_quantite - v_reserve, 0) - v_la, p_commentaire);
    if greatest(p_quantite - v_reserve, 0) = v_la then
      return v_stock;$b$);

select pg_temp.retouche('public.gestion_inventaire(uuid, jsonb, text, jsonb)',
  $a$    if v_compte = v_avant + v_reserve then
$a$, $b$    if v_compte = v_avant + v_reserve then
      perform private.note_comptage(p_boutique_id, e.key::uuid, null, v_compte, v_avant + v_reserve, 0, v_note);
$b$);

select pg_temp.retouche('public.gestion_inventaire_lieu(uuid, uuid, jsonb, text, jsonb)',
  $a$    perform 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id = e.key::uuid for update;
$a$, $b$    perform 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id = e.key::uuid for update;
    if not found then
      raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
    end if;
$b$,
  $a$    if greatest(v_compte - v_reserve, 0) = v_la then
$a$, $b$    if greatest(v_compte - v_reserve, 0) = v_la then
      perform private.note_comptage(p_boutique_id, e.key::uuid, p_lieu_id, v_compte, v_la + v_reserve, 0, v_note);
$b$);

-- ---------------------------------------------------------------------
-- La liste à compter : le dernier comptage de chaque ligne
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_inventaire_liste(uuid, uuid)',
  $a$ i.position limit 1)))
           order by$a$, $b$ i.position limit 1))) || coalesce(k.dernier, '{}'::jsonb)
           order by$b$,
  $a$      left join res on res.variante_id = v.id
$a$, $b$      left join res on res.variante_id = v.id
      left join lateral (
        select jsonb_build_object('compte', x.compte, 'compte_le', x.compte_le, 'compte_par', (select u.email from auth.users u where u.id = x.auteur_id)) as dernier
          from public.comptages x where x.boutique_id = v.boutique_id and x.variante_id = v.id and x.lieu_id is null and x.lieu_nom is null
         order by x.compte_le desc limit 1) k on true
$b$);

select pg_temp.retouche('public.gestion_inventaire_liste_lieu(uuid, uuid, uuid)',
  $a$ i.position limit 1)))
           order by$a$, $b$ i.position limit 1))) || coalesce(k.dernier, '{}'::jsonb)
           order by$b$,
  $a$      left join res on res.variante_id = v.id
$a$, $b$      left join res on res.variante_id = v.id
      left join lateral (
        select jsonb_build_object('compte', x.compte, 'compte_le', x.compte_le, 'compte_par', (select u.email from auth.users u where u.id = x.auteur_id)) as dernier
          from public.comptages x where x.boutique_id = v.boutique_id and x.variante_id = v.id and x.lieu_id = p_lieu_id
         order by x.compte_le desc limit 1) k on true
$b$);

-- À deux dans le même rayon : l'écran demande de temps en temps si quelqu'un d'autre a enregistré.
create function public.gestion_dernier_comptage(p_boutique_id uuid, p_lieu_id uuid default null)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  v_lieu uuid;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
  v_lieu := coalesce(private.mon_lieu(p_boutique_id), p_lieu_id);
  return (select max(x.compte_le) from public.comptages x
           where x.boutique_id = p_boutique_id and x.lieu_id is not distinct from v_lieu and (v_lieu is not null or x.lieu_nom is null));
end;
$$;
revoke execute on function public.gestion_dernier_comptage(uuid, uuid) from public, anon;
grant  execute on function public.gestion_dernier_comptage(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- La feuille d'inventaire : du premier au dernier jour où l'on a compté
-- ---------------------------------------------------------------------
-- Qui y lit les prix d'achat : la direction ; la comptabilité si la boutique le règle. La règle de
-- private.achats_lisibles (…_comptable_et_prix_d_achat) ; le réglage pas encore au catalogue : non.
create function private.feuille_au_prix_d_achat(p_boutique_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return private.achats_actif(p_boutique_id)
     and (private.est_membre(p_boutique_id, '{proprietaire,admin}')
          or (private.est_membre(p_boutique_id, '{comptable}') and coalesce((private.reglage(p_boutique_id, 'equipe.comptable_achats') #>> '{}')::boolean, false)));
end;
$$;
revoke execute on function private.feuille_au_prix_d_achat(uuid) from public, anon, authenticated, service_role;

-- Une ligne par version et par lieu : le dernier compte. L'écart additionne ce que les comptages d'avant ont
-- corrigé dans la période ; « attendu » est donc ce que la boutique croyait avoir, sans aucun inventaire.
create function private.feuille_inventaire(p_boutique_id uuid, p_de timestamptz, p_a timestamptz, p_lieu uuid)
returns table (variante_id uuid, lieu_id uuid, lieu_nom text, compte integer, ecart integer, achat bigint, achat_date boolean, compte_le timestamptz, auteur_id uuid)
language sql stable security definer set search_path = '' as $$
  select k.variante_id, k.lieu_id, k.lieu_nom, k.compte, (k.corrections - k.corrige + k.compte - k.attendu)::integer,
         coalesce(k.achat_millimes, cv.prix_achat_millimes), k.achat_millimes is not null, k.compte_le, k.auteur_id
    from (select x.*, row_number() over (l order by x.compte_le desc, x.id) as rang, sum(x.corrige) over l as corrections
            from public.comptages x
           where x.boutique_id = p_boutique_id and x.compte_le >= p_de and x.compte_le < p_a and (p_lieu is null or x.lieu_id = p_lieu)
          window l as (partition by x.variante_id, coalesce(x.lieu_id::text, x.lieu_nom))) k
    left join public.couts_variantes cv on cv.boutique_id = k.boutique_id and cv.variante_id = k.variante_id
   where k.rang = 1;
$$;
revoke execute on function private.feuille_inventaire(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated, service_role;

create function private.lignes_feuille_inventaire(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_fin    timestamptz := private.fin_du_jour(p_au);
  v_achats boolean := private.feuille_au_prix_d_achat(p_boutique_id);
begin
  if p_du is null or p_du > p_au then
    raise exception 'Le premier jour vient avant le dernier' using errcode = 'check_violation', hint = 'date';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'rayon', q.rayon, 'produit_id', q.produit_id, 'produit', q.nom, 'declinaison', q.libelle, 'reference', q.sku, 'code_barres', q.code_barres, 'lieu', q.lieu,
             'attendu', q.compte - q.ecart, 'compte', q.compte, 'ecart', q.ecart, 'compte_le', q.compte_le, 'compte_par', q.par,
             'vente', q.vente, 'valeur_vente', q.compte * q.vente)
           || case when v_achats then jsonb_build_object('achat', q.achat, 'valeur_achat', q.compte * q.achat, 'valeur_ecart', q.ecart * q.achat, 'prix_du_jour', q.achat is not null and not q.achat_date)
                   else jsonb_build_object('valeur_ecart', q.ecart * q.vente) end
           order by q.rayon nulls last, q.nom, q.position, q.sku, q.lieu), '[]'::jsonb)
      from (select f.*, p.id as produit_id, coalesce(p.nom_fr, p.nom_ar) as nom, private.libelle_variante(p_boutique_id, p.id, v.options) as libelle, v.sku, v.code_barres, v.position,
                   v.prix_millimes as vente, coalesce(x.nom, f.lieu_nom) as lieu, (select u.email::text from auth.users u where u.id = f.auteur_id) as par,
                   (select case when c.parent_id is null then '' else (select coalesce(r.nom_fr, r.nom_ar) || ' › ' from public.categories r where r.boutique_id = c.boutique_id and r.id = c.parent_id) end
                           || coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p_boutique_id and c.id = p.categorie_id) as rayon
              from private.feuille_inventaire(p_boutique_id, p_du::timestamp at time zone 'Africa/Tunis', v_fin, p_lieu) f
              join public.variantes v on v.boutique_id = p_boutique_id and v.id = f.variante_id
              join public.produits p on p.boutique_id = p_boutique_id and p.id = v.produit_id
              left join public.lieux_stock x on x.boutique_id = p_boutique_id and x.id = f.lieu_id) q);
end;
$$;
revoke execute on function private.lignes_feuille_inventaire(uuid, date, date, uuid) from public, anon, authenticated, service_role;

create function public.gestion_feuille_inventaire(p_boutique_id uuid, p_du date default null, p_au date default null, p_lieu uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_lieu   uuid;
  v_dernier date;
  v_du     date;
  v_au     date;
  v_achats boolean;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  v_achats := private.feuille_au_prix_d_achat(p_boutique_id);
  v_lieu := private.lieu_regarde(p_boutique_id, p_lieu);
  select (max(x.compte_le) at time zone 'Africa/Tunis')::date into v_dernier
    from public.comptages x where x.boutique_id = p_boutique_id and (v_lieu is null or x.lieu_id = v_lieu);
  -- Sans jour demandé : le dernier où l'on a compté.
  v_au := coalesce(p_au, p_du, v_dernier, (now() at time zone 'Africa/Tunis')::date);
  v_du := coalesce(p_du, v_au);
  return jsonb_build_object(
    -- (suivis, mais pas pour ce rôle : l'écran le dit)
    'du', v_du, 'au', v_au, 'achats', v_achats, 'achats_reserves', not v_achats and private.achats_actif(p_boutique_id), 'lieux', private.choix_lieux(p_boutique_id),
    'lieu', (select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu),
    -- Les jours où l'on a compté, le plus récent d'abord.
    'jours', (select coalesce(jsonb_agg(jsonb_build_object('le', j.le, 'versions', j.versions) order by j.le desc), '[]'::jsonb)
                from (select (x.compte_le at time zone 'Africa/Tunis')::date as le, count(distinct (x.variante_id, coalesce(x.lieu_id::text, x.lieu_nom)))::integer as versions
                        from public.comptages x where x.boutique_id = p_boutique_id and (v_lieu is null or x.lieu_id = v_lieu)
                       group by 1 order by 1 desc limit 8) j),
    'lignes', private.lignes_feuille_inventaire(p_boutique_id, v_du, v_au, v_lieu));
end;
$$;
revoke execute on function public.gestion_feuille_inventaire(uuid, date, date, uuid) from public, anon;
grant  execute on function public.gestion_feuille_inventaire(uuid, date, date, uuid) to authenticated, service_role;

create function public.gestion_export_inventaire(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  v_lignes := private.lignes_feuille_inventaire(p_boutique_id, p_du, p_au, private.lieu_regarde(p_boutique_id, p_lieu));
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.inventaire', null, null, jsonb_build_object('lignes', jsonb_array_length(v_lignes), 'du', p_du, 'au', p_au));
  return v_lignes;
end;
$$;
revoke execute on function public.gestion_export_inventaire(uuid, date, date, uuid) from public, anon;
grant  execute on function public.gestion_export_inventaire(uuid, date, date, uuid) to authenticated, service_role;

-- « Vos données » : les comptages suivent le journal du stock.
select pg_temp.retouche('private.export_tables()',
  $a$'{stock_mouvements,stock_mouvement_lieux,commande_envois}'$a$, $b$'{stock_mouvements,stock_mouvement_lieux,comptages,commande_envois}'$b$);

-- La douchette lit un code que la liste n'a pas : inconnu, ou rangé dans un autre rayon ? (« pas dans ce rayon » pour les deux)
select pg_temp.retouche('public.gestion_trouver_code(uuid, text)',
  $a$'sku', v.sku, 'stock', v.stock, 'actif', v.actif)$a$,
  $b$'sku', v.sku, 'stock', v.stock, 'actif', v.actif,
                                    'rayon', (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id))$b$);
