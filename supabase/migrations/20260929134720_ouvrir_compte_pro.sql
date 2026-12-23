-- =====================================================================
-- SkanEcom — OUVRIR SOI-MÊME UN COMPTE PROFESSIONNEL (alpha, Mourad, N029)
-- =====================================================================
--
-- « Ouvrir moi-même un compte pro à mes clients de vingt ans. » Un compte
-- professionnel ne naissait que d'une demande faite en ligne ; la fiche d'un
-- client offrait bien un champ « Raison sociale », mais sans matricule, et la
-- fiche d'un client sans compte en ligne ne servait à rien : le jour où il se
-- connectait, il avait une fiche neuve, au prix public.
--
--   · public.gestion_ouvrir_compte_pro : pour un client du fichier, ou créé sur
--     place (raison sociale, nom, numéro, e-mail) ; sans demande de sa part ;
--   · SES PRIX DÈS QU'IL SE CONNECTE. Avec son numéro (vérifié par le code SMS),
--     ou avec l'e-mail que l'équipe a donné EN OUVRANT le compte
--     (comptes_pro.acces_email). Pas l'e-mail d'une commande passée sans compte :
--     n'importe qui peut taper le numéro d'un autre et sa propre adresse, et
--     lirait alors ses commandes ;
--   · le client est prévenu comme pour une réponse à sa demande
--     (public.compte_pro_reponse), avec d'autres mots : il n'a rien demandé.

alter table public.comptes_pro
  add column origine     text not null default 'client' constraint comptes_pro_origine check (origine in ('client', 'equipe')),
  add column acces_email text constraint comptes_pro_acces_email check (char_length(acces_email) <= 254);
comment on column public.comptes_pro.acces_email is
  'L''adresse que l''équipe a donnée en ouvrant le compte : qui la prouve par un code retrouve cette fiche et ses prix pro.';
create index comptes_pro_acces_email_idx on public.comptes_pro (boutique_id, acces_email) where acces_email is not null;

-- ---------------------------------------------------------------------
-- La fiche qui attend la personne connectée
-- ---------------------------------------------------------------------
create function private.fiche_a_rattacher(p_boutique_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  -- Son numéro prouvé d'abord (comme avant) ; sinon l'e-mail prouvé d'un compte pro ouvert par l'équipe.
  -- Rien si elle a déjà sa fiche dans cette boutique.
  select x.id from (
    select c.id, 0 as rang, c.created_at
      from auth.users u
      join public.clients c on c.boutique_id = p_boutique_id and c.user_id is null and c.telephone = private.telephone_tunisien(u.phone)
     where u.id = auth.uid() and u.phone_confirmed_at is not null
    union all
    select c.id, 1, c.created_at
      from auth.users u
      join public.comptes_pro cp on cp.boutique_id = p_boutique_id and cp.acces_email = lower(u.email) and cp.statut = 'valide'
      join public.clients c on c.boutique_id = cp.boutique_id and c.id = cp.client_id and c.user_id is null
     where u.id = auth.uid() and u.email_confirmed_at is not null) x
   where not exists (select 1 from public.clients d where d.boutique_id = p_boutique_id and d.user_id = auth.uid())
   order by x.rang, x.created_at, x.id
   limit 1;
$$;
revoke execute on function private.fiche_a_rattacher(uuid) from public, anon, authenticated;

create or replace function public.rattacher_mon_client(p_boutique_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    return false;
  end if;
  v_id := private.fiche_a_rattacher(p_boutique_id);
  if v_id is null then
    return false;
  end if;
  update public.clients c set user_id = auth.uid()
   where c.boutique_id = p_boutique_id and c.id = v_id and c.user_id is null;
  return found;
end;
$$;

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
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- Les prix pro valent dès la connexion, avant même que « Mes commandes » ait rattaché la fiche.
select pg_temp.retouche('private.est_pro(uuid)',
  $a$else auth.uid() is not null and cl.user_id = auth.uid() end$a$,
  $b$else auth.uid() is not null and (cl.user_id = auth.uid() or (cl.user_id is null and cl.id = private.fiche_a_rattacher(p_boutique_id))) end$b$);

-- Une demande en ligne après coup retrouve d'abord la fiche que l'équipe a faite ; elle redevient celle du client.
select pg_temp.retouche('public.demander_compte_pro(uuid, text, text, text, text)',
  $a$  v_tel := private.telephone_tunisien((select u.phone from auth.users u where u.id = v_uid));
$a$, $b$  perform public.rattacher_mon_client(p_boutique_id);
  v_tel := private.telephone_tunisien((select u.phone from auth.users u where u.id = v_uid));
$b$,
  $a$    set statut = 'demande', raison_sociale$a$, $b$    set statut = 'demande', origine = 'client', raison_sociale$b$);

-- ---------------------------------------------------------------------
-- Un client choisi au fichier, ou créé sur place
-- ---------------------------------------------------------------------
-- { "id" } : celui-là. Sinon { "telephone", "nom", "email", "raison_sociale", "matricule_fiscal" } : la fiche de ce
-- numéro, ou celle du compte de cet e-mail, sinon une fiche neuve. Ce qu'on tape complète une fiche, sans rien effacer.
create function private.client_choisi(p_boutique_id uuid, p_client jsonb)
returns public.clients
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c         public.clients;
  v_tel       text := private.telephone_tunisien(p_client ->> 'telephone');
  v_nom       text := nullif(btrim(regexp_replace(coalesce(p_client ->> 'nom', ''), '\s+', ' ', 'g')), '');
  v_email     text := nullif(lower(btrim(coalesce(p_client ->> 'email', ''))), '');
  v_raison    text;
  v_matricule text;
begin
  if p_client is null or jsonb_typeof(p_client) <> 'object' then
    raise exception 'Choisissez un client, ou créez sa fiche' using errcode = 'check_violation', hint = 'client';
  end if;
  select s.raison, s.matricule into v_raison, v_matricule from private.societe_lisible(p_client ->> 'raison_sociale', p_client ->> 'matricule_fiscal') s;
  if v_nom is not null and length(v_nom) not between 2 and 80 then
    raise exception 'Le nom du client : de 2 à 80 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;

  if coalesce(p_client ->> 'id', '') <> '' then
    select * into v_c from public.clients c
     where c.boutique_id = p_boutique_id and c.id::text = p_client ->> 'id' for update;
    if not found then
      raise exception 'Client introuvable' using errcode = 'no_data_found', hint = 'client';
    end if;
  else
    if v_tel is null then
      raise exception 'Numéro illisible : huit chiffres, par exemple 20 123 456' using errcode = 'check_violation', hint = 'telephone';
    end if;
    -- Un client à la fois par numéro (le verrou de la saisie d'une commande et du tunnel).
    perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));
    select * into v_c from public.clients c
     where c.boutique_id = p_boutique_id and c.id = coalesce(
             private.fiche_du_numero(p_boutique_id, v_tel),
             (select d.id from public.clients d join auth.users u on u.id = d.user_id
               where d.boutique_id = p_boutique_id and v_email is not null and u.email_confirmed_at is not null and lower(u.email) = v_email))
     for update;
    if not found then
      if v_nom is null and v_raison is null then
        raise exception 'Le nom du client, ou la raison sociale de sa société' using errcode = 'check_violation', hint = 'nom';
      end if;
      insert into public.clients (boutique_id, nom, telephone, email, raison_sociale, matricule_fiscal)
      values (p_boutique_id, v_nom, v_tel, v_email, v_raison, v_matricule) returning * into v_c;
      perform private.console_trace(auth.uid(), p_boutique_id, 'client.creer', coalesce(v_nom, v_raison), null, jsonb_build_object('telephone', v_tel));
      return v_c;
    end if;
  end if;
  update public.clients c
     set nom = coalesce(c.nom, v_nom), email = coalesce(c.email, v_email),
         raison_sociale = coalesce(c.raison_sociale, v_raison), matricule_fiscal = coalesce(c.matricule_fiscal, v_matricule)
   where c.boutique_id = p_boutique_id and c.id = v_c.id
     and (c.nom, c.email, c.raison_sociale, c.matricule_fiscal)
         is distinct from (coalesce(c.nom, v_nom), coalesce(c.email, v_email), coalesce(c.raison_sociale, v_raison), coalesce(c.matricule_fiscal, v_matricule));
  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.id = v_c.id;
  return v_c;
end;
$$;
revoke execute on function private.client_choisi(uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Ouvrir le compte
-- ---------------------------------------------------------------------
create function public.gestion_ouvrir_compte_pro(p_boutique_id uuid, p_client jsonb, p_metier text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c         public.clients;
  v_cp        public.comptes_pro;
  v_raison    text;
  v_matricule text;
  v_metier    text := nullif(btrim(coalesce(p_metier, '')), '');
  v_email     text := nullif(lower(btrim(coalesce(p_client ->> 'email', ''))), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.comptes_pro_actif(p_boutique_id) then
    raise exception 'Le module des comptes professionnels n''est pas actif' using errcode = 'check_violation', hint = 'module';
  end if;
  if char_length(coalesce(v_metier, '')) > 80 then
    raise exception 'Métier trop long (80 caractères au plus)' using errcode = 'check_violation', hint = 'metier';
  end if;
  v_c := private.client_choisi(p_boutique_id, p_client);
  select s.raison, s.matricule into v_raison, v_matricule from private.societe_lisible(p_client ->> 'raison_sociale', p_client ->> 'matricule_fiscal') s;
  v_raison := coalesce(v_raison, private.raison_du_client(v_c));
  if v_raison is null then
    raise exception 'La raison sociale du client : son compte et ses factures la portent' using errcode = 'check_violation', hint = 'raison_sociale';
  end if;
  if v_c.niveau_risque = 'bloque' then
    raise exception 'Ce client est bloqué : rétablissez sa confiance sur sa fiche avant de lui ouvrir un compte' using errcode = 'check_violation', hint = 'bloque';
  end if;
  -- Une adresse n'ouvre qu'une fiche : elle ferait lire à l'un les commandes de l'autre. Seule l'adresse DONNÉE ICI
  -- ouvre la fiche : celle qui traîne sur une commande passée sans compte n'est à personne de sûr.
  if v_email is not null and exists (select 1 from public.comptes_pro x
                                      where x.boutique_id = p_boutique_id and x.acces_email = v_email and x.client_id <> v_c.id) then
    raise exception 'Cette adresse e-mail ouvre déjà le compte professionnel d''un autre client' using errcode = 'unique_violation', hint = 'email';
  end if;

  select * into v_cp from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = v_c.id for update;
  if v_cp.statut = 'valide' then
    raise exception 'Ce client a déjà un compte professionnel ouvert (%)', v_cp.raison_sociale using errcode = 'check_violation', hint = 'deja', detail = v_c.id::text;
  end if;
  insert into public.comptes_pro as cp (boutique_id, client_id, statut, origine, raison_sociale, matricule_fiscal, metier, acces_email, decide_le, decide_par)
  values (p_boutique_id, v_c.id, 'valide', 'equipe', v_raison, coalesce(v_matricule, private.matricule_du_client(v_c)), v_metier, v_email, now(), auth.uid())
  on conflict (boutique_id, client_id) do update
    set statut = 'valide', motif = null, raison_sociale = excluded.raison_sociale,
        matricule_fiscal = coalesce(excluded.matricule_fiscal, cp.matricule_fiscal), metier = coalesce(excluded.metier, cp.metier),
        acces_email = coalesce(excluded.acces_email, cp.acces_email), decide_le = now(), decide_par = auth.uid(),
        -- Une demande en attente reste la sienne : on y répond.
        origine = case when cp.statut = 'demande' then cp.origine else 'equipe' end;
  perform private.console_trace(auth.uid(), p_boutique_id, 'clients.compte_pro', v_c.id::text,
    case when v_cp.id is not null then jsonb_build_object('statut', v_cp.statut) end,
    jsonb_build_object('statut', 'valide', 'raison_sociale', v_raison));
  return jsonb_build_object('client_id', v_c.id, 'raison_sociale', v_raison, 'compte', v_c.user_id is not null,
                            'telephone', v_c.telephone, 'email', coalesce(v_email, lower(v_c.email)));
end;
$$;
comment on function public.gestion_ouvrir_compte_pro(uuid, jsonb, text) is
  'Ouvre le compte professionnel d''un client du fichier, ou créé sur place, sans demande de sa part (N029). Propriétaire, administrateur.';
revoke execute on function public.gestion_ouvrir_compte_pro(uuid, jsonb, text) from public, anon;
grant execute on function public.gestion_ouvrir_compte_pro(uuid, jsonb, text) to authenticated, service_role;

-- Ce que la carte du compte montre en plus : qui l'a ouvert, et avec quoi le client se connecte.
select pg_temp.retouche('public.gestion_compte_pro(uuid, uuid)',
  $a$    'actif', private.comptes_pro_actif(p_boutique_id),
$a$, $b$    'actif', private.comptes_pro_actif(p_boutique_id),
    'verification', private.reglage(p_boutique_id, 'compte.verification') #>> '{}',
$b$,
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,$a$,
  $b$'demande_le', cp.demande_le, 'decide_le', cp.decide_le, 'origine', cp.origine, 'acces_email', cp.acces_email,$b$);
select pg_temp.retouche('public.gestion_comptes_pro(uuid, text, integer, integer)',
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,$a$,
  $b$'demande_le', cp.demande_le, 'decide_le', cp.decide_le, 'origine', cp.origine, 'en_ligne', cl.user_id is not null,$b$);

-- La nouvelle au client : à l'adresse que l'équipe vient de donner, et sans parler d'une demande qu'il n'a pas faite.
-- L'adresse donnée exprès suffit, comme pour un devis : elle ne dépend pas des e-mails automatiques des commandes.
select pg_temp.retouche('public.compte_pro_reponse(uuid, uuid)',
  $a$'statut', cp.statut, 'raison_sociale', cp.raison_sociale,$a$, $b$'statut', cp.statut, 'origine', cp.origine, 'raison_sociale', cp.raison_sociale,$b$,
  $a$nullif(btrim(u.email), ''), nullif(btrim(cl.email), '')$a$, $b$nullif(btrim(u.email), ''), cp.acces_email, nullif(btrim(cl.email), '')$b$,
  $a$'email', case when coalesce($a$, $b$'email', case when cp.origine = 'equipe' and cp.statut = 'valide' and cp.acces_email is not null then cp.acces_email when coalesce($b$);
