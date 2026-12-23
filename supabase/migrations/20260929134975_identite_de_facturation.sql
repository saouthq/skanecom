-- =====================================================================
-- « JE N'AI PAS DE MATRICULE FISCAL » : UNE CASE FAITE POUR LA CIN
-- (alpha, nadia N076)
-- =====================================================================
-- Pour facturer une commerçante sans matricule, SkanEcom lui a demandé son numéro
-- de carte d'identité dans un ticket : « vous pouvez l'écrire ici, j'effacerai
-- ensuite ». Il serait parti par e-mail, lu de toute son équipe.
--
-- Le propriétaire le donne maintenant dans son Abonnement, et lui seul. Le
-- serveur de l'application le chiffre (AES-GCM, la clé hors de la base) : la base
-- n'en garde que le chiffré et les trois derniers caractères. Un
-- super-administrateur SkanEcom peut le lire, un à la fois, et chaque lecture
-- s'écrit au journal, que le propriétaire voit. Ni e-mail, ni ticket, ni export :
-- il n'est nulle part ailleurs. Il part avec les données de la boutique.
-- =====================================================================

create table plateforme.identites_facturation (
  boutique_id   uuid primary key references plateforme.boutiques (id) on delete cascade,
  genre         text not null check (genre in ('cin', 'sejour', 'passeport')),
  -- Le nom porté par la pièce : celui de la facture.
  nom           text not null check (char_length(nom) between 3 and 120),
  numero_chiffre text not null check (char_length(numero_chiffre) between 20 and 400),
  fin           text not null check (fin ~ '^[0-9A-Z]{3}$'),
  donnee_par    uuid references auth.users (id) on delete set null,
  donnee_le     timestamptz not null default now(),
  lue_le        timestamptz
);
comment on table plateforme.identites_facturation is
  'La pièce d''identité d''un commerçant sans matricule fiscal, pour sa facture : le numéro chiffré par l''application, jamais en clair ici.';
alter table plateforme.identites_facturation enable row level security;
revoke all on plateforme.identites_facturation from public, anon, authenticated;
grant all on plateforme.identites_facturation to service_role;

-- ---------------------------------------------------------------------
-- Côté boutique : le propriétaire, et personne d'autre (ni l'administrateur, ni un accès support).
-- ---------------------------------------------------------------------
create function private.exige_proprietaire(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.session_membre_suffisante() or not exists (
       select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif and m.role = 'proprietaire') then
    raise exception 'Seul le propriétaire de la boutique donne ou voit cette pièce' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
end;
$$;
revoke execute on function private.exige_proprietaire(uuid) from public, anon, authenticated;

create function public.gestion_identite(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.exige_proprietaire(p_boutique_id);
  return jsonb_build_object(
    'matricule', nullif(btrim(coalesce(private.reglage(p_boutique_id, 'legal.matricule_fiscal') #>> '{}', '')), ''),
    'piece', (select jsonb_build_object('genre', i.genre, 'nom', i.nom, 'fin', i.fin, 'donnee_le', i.donnee_le, 'lue_le', i.lue_le)
                from plateforme.identites_facturation i where i.boutique_id = p_boutique_id));
end;
$$;
comment on function public.gestion_identite(uuid) is
  'La pièce d''identité donnée pour les factures SkanEcom, pour son propriétaire : son genre et ses trois derniers caractères, jamais le numéro.';
revoke execute on function public.gestion_identite(uuid) from public, anon;
grant  execute on function public.gestion_identite(uuid) to authenticated, service_role;

create function public.gestion_enregistrer_identite(p_boutique_id uuid, p_genre text, p_nom text, p_chiffre text, p_fin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
begin
  perform private.exige_proprietaire(p_boutique_id);
  if coalesce(p_genre, '') not in ('cin', 'sejour', 'passeport') then
    raise exception 'Choisissez la pièce' using errcode = 'check_violation', hint = 'genre';
  end if;
  if char_length(v_nom) not between 3 and 120 then
    raise exception 'Écrivez le nom porté par la pièce' using errcode = 'check_violation', hint = 'nom';
  end if;
  insert into plateforme.identites_facturation (boutique_id, genre, nom, numero_chiffre, fin, donnee_par)
  values (p_boutique_id, p_genre, v_nom, p_chiffre, upper(p_fin), auth.uid())
  on conflict (boutique_id) do update
     set genre = excluded.genre, nom = excluded.nom, numero_chiffre = excluded.numero_chiffre, fin = excluded.fin,
         donnee_par = excluded.donnee_par, donnee_le = now(), lue_le = null;
  -- Le journal dit qu'une pièce a été donnée ; ni son numéro, ni sa fin.
  perform private.console_trace(auth.uid(), p_boutique_id, 'identite.donnee', null, null, jsonb_build_object('genre', p_genre));
end;
$$;
revoke execute on function public.gestion_enregistrer_identite(uuid, text, text, text, text) from public, anon;
grant  execute on function public.gestion_enregistrer_identite(uuid, text, text, text, text) to authenticated, service_role;

create function public.gestion_retirer_identite(p_boutique_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.exige_proprietaire(p_boutique_id);
  delete from plateforme.identites_facturation i where i.boutique_id = p_boutique_id;
  if not found then
    return false;
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'identite.retiree', null, null, null);
  return true;
end;
$$;
revoke execute on function public.gestion_retirer_identite(uuid) from public, anon;
grant  execute on function public.gestion_retirer_identite(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Côté console : savoir qu'elle est là (tous les administrateurs), la lire (super-administrateur, et ça se voit).
-- ---------------------------------------------------------------------
create function public.console_identite(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (select jsonb_build_object('genre', i.genre, 'nom', i.nom, 'fin', i.fin, 'donnee_le', i.donnee_le, 'lue_le', i.lue_le)
            from plateforme.identites_facturation i where i.boutique_id = p_boutique_id);
end;
$$;
revoke execute on function public.console_identite(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_identite(uuid, uuid) to service_role;

create function public.console_lire_identite(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v plateforme.identites_facturation;
begin
  perform private.console_exige_super_admin(p_acteur);
  update plateforme.identites_facturation i set lue_le = now() where i.boutique_id = p_boutique_id returning * into v;
  if v.boutique_id is null then
    raise exception 'Aucune pièce donnée' using errcode = 'no_data_found', hint = 'identite';
  end if;
  perform private.console_trace(p_acteur, p_boutique_id, 'identite.lue', null, null, jsonb_build_object('genre', v.genre));
  return jsonb_build_object('genre', v.genre, 'nom', v.nom, 'chiffre', v.numero_chiffre);
end;
$$;
comment on function public.console_lire_identite(uuid, uuid) is
  'Le chiffré de la pièce, que l''application déchiffre pour l''écran : super-administrateur seulement, chaque lecture au journal.';
revoke execute on function public.console_lire_identite(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_lire_identite(uuid, uuid) to service_role;
