-- =====================================================================
-- Une demande de compte pro, une demande de devis : l'équipe est prévenue
--
-- Alpha, 23/12 : un quincaillier avait allumé « Prévenir l'équipe : aussi
-- par e-mail ». Une commande lui arrivait par e-mail ; ni la demande de
-- compte pro d'une société, ni son devis de 3 720 TND. On ne les voyait
-- qu'en ouvrant « Aujourd'hui ».
--
-- Le même réglage (commande.courriel_equipe), les mêmes destinataires (le
-- propriétaire et les administrateurs), la même façon : la base met
-- l'e-mail dans une file, le serveur la vide (src/lib/courriels/equipe.ts)
-- après la demande, à l'ouverture du backoffice, aux tâches de fond ; un
-- envoi manqué est retenté, cinq fois au plus.
-- =====================================================================

create table public.courriels_equipe (
  id             bigint generated always as identity primary key,
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  genre          text not null check (genre in ('compte_pro', 'devis')),
  -- La demande : public.comptes_pro.id ou public.devis.id, relue au moment d'écrire l'e-mail.
  cible          uuid not null,
  etat           text not null default 'a_envoyer' check (etat in ('a_envoyer', 'fait', 'refuse', 'sans_objet')),
  essais         integer not null default 0 check (essais >= 0),
  prochain_essai timestamptz not null default now(),
  erreur         text check (char_length(erreur) <= 600),
  cree_le        timestamptz not null default now(),
  fait_le        timestamptz,
  unique (boutique_id, id)
);
create index courriels_equipe_file_idx on public.courriels_equipe (etat, prochain_essai);
-- Une demande complétée dix fois avant que l'e-mail parte n'en fait partir qu'un.
create unique index courriels_equipe_en_attente on public.courriels_equipe (genre, cible) where etat = 'a_envoyer';
alter table public.courriels_equipe enable row level security;
-- Sans règle de lecture : elle paraît vide à tous, comme public.courriels_commandes.
revoke insert, update, delete, truncate on public.courriels_equipe from anon, authenticated;
create trigger courriels_equipe_boutique_immuable before update of boutique_id on public.courriels_equipe
  for each row execute function private.boutique_immuable();

create function private.previent_equipe()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((private.reglage(new.boutique_id, 'commande.courriel_equipe'))::boolean, false) then
    insert into public.courriels_equipe (boutique_id, genre, cible)
    values (new.boutique_id, tg_argv[0], new.id)
    on conflict (genre, cible) where etat = 'a_envoyer' do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.previent_equipe() from public, anon, authenticated;

create trigger devis_previent_equipe after insert on public.devis
  for each row when (new.statut = 'demande') execute function private.previent_equipe('devis');
create trigger comptes_pro_previent_equipe after insert on public.comptes_pro
  for each row when (new.statut = 'demande') execute function private.previent_equipe('compte_pro');
-- Redemandé après un refus ou un retrait : la boutique tranche de nouveau, elle est prévenue de nouveau.
create trigger comptes_pro_previent_equipe_encore after update of statut on public.comptes_pro
  for each row when (new.statut = 'demande' and old.statut <> 'demande') execute function private.previent_equipe('compte_pro');

create function public.courriels_equipe_file(p_boutique_id uuid default null, p_limite integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e      public.courriels_equipe;
  v_a      text[];
  v_d      jsonb;
  v_sortie jsonb := '[]'::jsonb;
begin
  for v_e in
    select * from public.courriels_equipe e
     where e.etat = 'a_envoyer' and e.prochain_essai <= now()
       and (p_boutique_id is null or e.boutique_id = p_boutique_id)
     order by e.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
    select array_agg(distinct u.email) into v_a
      from plateforme.membres m join auth.users u on u.id = m.user_id
     where m.boutique_id = v_e.boutique_id and m.actif and m.role in ('proprietaire', 'admin') and u.email is not null;
    if v_e.genre = 'devis' then
      -- Déjà chiffré ou annulé : plus rien à dire.
      select jsonb_build_object(
               'numero', d.numero, 'message', d.message, 'client_id', d.client_id,
               'nom', coalesce((select cp.raison_sociale from public.comptes_pro cp where cp.boutique_id = d.boutique_id and cp.client_id = d.client_id), c.nom),
               'telephone', c.telephone,
               'lignes', coalesce((select jsonb_agg(jsonb_build_object('nom', l.produit_nom, 'detail', l.variante_libelle, 'quantite', l.quantite) order by l.position, l.id)
                                     from public.devis_lignes l where l.devis_id = d.id), '[]'::jsonb))
        into v_d
        from public.devis d join public.clients c on c.id = d.client_id
       where d.id = v_e.cible and d.statut = 'demande';
    else
      select jsonb_build_object('nom', cp.raison_sociale, 'contact', c.nom, 'telephone', c.telephone, 'client_id', cp.client_id,
                                'metier', cp.metier, 'matricule', cp.matricule_fiscal, 'message', cp.message)
        into v_d
        from public.comptes_pro cp join public.clients c on c.id = cp.client_id
       where cp.id = v_e.cible and cp.statut = 'demande';
    end if;
    if v_d is null or coalesce(cardinality(v_a), 0) = 0 then
      update public.courriels_equipe set etat = 'sans_objet', fait_le = now() where id = v_e.id;
      continue;
    end if;
    update public.courriels_equipe set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_e.id;
    v_sortie := v_sortie || jsonb_build_object(
      'id', v_e.id, 'genre', v_e.genre, 'a', to_jsonb(v_a), 'demande', v_d,
      'boutique', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_e.boutique_id));
    v_d := null;
  end loop;
  return v_sortie;
end;
$$;

create function public.courriels_equipe_noter(p_id bigint, p_ok boolean, p_erreur text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.courriels_equipe e
     set etat = case when p_ok then 'fait' when e.essais >= 5 then 'refuse' else 'a_envoyer' end,
         fait_le = case when p_ok or e.essais >= 5 then now() end,
         erreur = case when p_ok then null else left(p_erreur, 600) end,
         prochain_essai = case when p_ok then e.prochain_essai else now() + make_interval(mins => 5 * e.essais) end
   where e.id = p_id;
end;
$$;

revoke all on function public.courriels_equipe_file(uuid, integer) from public, anon, authenticated;
revoke all on function public.courriels_equipe_noter(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.courriels_equipe_file(uuid, integer) to service_role;
grant execute on function public.courriels_equipe_noter(bigint, boolean, text) to service_role;

update plateforme.reglages_catalogue
   set description_fr = description_fr || ' Une demande de compte professionnel ou de devis part de même.'
 where cle = 'commande.courriel_equipe';

-- ---------------------------------------------------------------------
-- « Vu à » : la dernière activité, pas l'heure de la connexion
-- ---------------------------------------------------------------------
-- L'équipe lisait « vu aujourd'hui à 09:22 » d'un préparateur qui finissait un inventaire à 09:32 : c'était l'heure où
-- il s'était connecté. Le backoffice note désormais chaque page ouverte, à la minute près (une écriture par minute au
-- plus, à part de plateforme.membres pour ne réveiller aucun de ses déclencheurs).
create table plateforme.membres_vus (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  vu_le       timestamptz not null default now(),
  primary key (boutique_id, user_id)
);
create index membres_vus_user_idx on plateforme.membres_vus (user_id);
alter table plateforme.membres_vus enable row level security;
revoke all on plateforme.membres_vus from public, anon, authenticated;

create function public.gestion_vu(p_boutique_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  -- Un membre actif seulement : un accès support de SkanEcom n'est pas une activité de l'équipe.
  insert into plateforme.membres_vus as v (boutique_id, user_id)
  select m.boutique_id, m.user_id from plateforme.membres m
   where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif
  on conflict (boutique_id, user_id) do update set vu_le = now() where v.vu_le < now() - interval '1 minute'
$$;
create function public.gestion_equipe_vus(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((select jsonb_object_agg(v.user_id, v.vu_le) from plateforme.membres_vus v where v.boutique_id = p_boutique_id), '{}'::jsonb);
end;
$$;
revoke all on function public.gestion_vu(uuid) from public, anon;
revoke all on function public.gestion_equipe_vus(uuid) from public, anon;
grant execute on function public.gestion_vu(uuid) to authenticated;
grant execute on function public.gestion_equipe_vus(uuid) to authenticated;
