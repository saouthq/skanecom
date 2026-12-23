-- =====================================================================
-- SkanEcom — LE NOM D'UNE SOCIÉTÉ SUR SA FICHE (alpha, Mourad, N039)
-- =====================================================================
--
-- « La fiche client de Bâtiplus s'intitule « Sans nom » alors que la raison
-- sociale est connue. » Un client qui demande un compte professionnel avant
-- d'avoir commandé n'a pas de nom : le formulaire ne lui demande que celui de
-- son entreprise. Il était « Sans nom » dans la liste, sur sa fiche, dans la
-- palette et dans l'export, et un simple numéro sur ses devis et ses avis.
--
--   · private.raison_du_client : la société d'un client, là où on la connaît
--     (son compte professionnel, sa fiche, la facture de sa dernière commande) ;
--   · private.nom_du_client : son nom, sinon sa société. Tous les écrans de
--     l'équipe le lisent ; la recherche trouve un client par l'un ou l'autre ;
--   · la fiche porte aussi la raison sociale et le matricule fiscal d'une
--     société qui n'a pas de compte professionnel : on la crée à la main avec
--     son devis. Quand elle a un compte, c'est lui qui les garde.

alter table public.clients
  add column raison_sociale   text constraint clients_raison check (char_length(raison_sociale) between 2 and 120),
  add column matricule_fiscal text constraint clients_matricule check (char_length(matricule_fiscal) between 5 and 30);
comment on column public.clients.raison_sociale is
  'La société d''un client, saisie par l''équipe ; celle de son compte professionnel, s''il en a un, passe devant.';

create function private.raison_du_client(p_c public.clients)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select cp.raison_sociale from public.comptes_pro cp where cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.id),
    p_c.raison_sociale,
    (select nullif(btrim(c.facturation ->> 'raison_sociale'), '') from public.commandes c
      where c.boutique_id = p_c.boutique_id and c.client_id = p_c.id and c.facturation ->> 'raison_sociale' is not null
      order by c.created_at desc limit 1));
$$;
comment on function private.raison_du_client(public.clients) is
  'La société d''un client : son compte professionnel, sa fiche, sinon la facture de sa dernière commande.';

create function private.matricule_du_client(p_c public.clients)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select cp.matricule_fiscal from public.comptes_pro cp where cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.id),
    p_c.matricule_fiscal,
    (select nullif(btrim(c.facturation ->> 'matricule_fiscal'), '') from public.commandes c
      where c.boutique_id = p_c.boutique_id and c.client_id = p_c.id and c.facturation ->> 'matricule_fiscal' is not null
      order by c.created_at desc limit 1));
$$;

create function private.nom_du_client(p_c public.clients)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_c.nom), ''), private.raison_du_client(p_c));
$$;
comment on function private.nom_du_client(public.clients) is
  'Le nom d''un client tel que l''équipe le lit : le sien, sinon celui de sa société (N039).';

-- Une raison sociale et un matricule tels qu'on les garde (les mêmes règles que demander_compte_pro).
create function private.societe_lisible(p_raison text, p_matricule text, out raison text, out matricule text)
language plpgsql
immutable
set search_path = ''
as $$
begin
  raison := nullif(btrim(regexp_replace(coalesce(p_raison, ''), '\s+', ' ', 'g')), '');
  matricule := nullif(upper(regexp_replace(coalesce(p_matricule, ''), '\s+', '', 'g')), '');
  if raison is not null and char_length(raison) not between 2 and 120 then
    raise exception 'La raison sociale : de 2 à 120 caractères' using errcode = 'check_violation', hint = 'raison_sociale';
  end if;
  if matricule is not null
     and (char_length(matricule) > 30 or regexp_replace(matricule, '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z][A-Z0-9]{0,8}$') then
    raise exception 'Le matricule fiscal : sept chiffres et une lettre, puis le reste (par exemple 1234567A/M/000). Laissez vide si vous ne l''avez pas sous la main'
      using errcode = 'check_violation', hint = 'matricule';
  end if;
  if matricule is not null and raison is null then
    raise exception 'Un matricule fiscal va avec une raison sociale : écrivez le nom de la société' using errcode = 'check_violation', hint = 'raison_sociale';
  end if;
end;
$$;
revoke execute on function private.raison_du_client(public.clients), private.matricule_du_client(public.clients),
  private.nom_du_client(public.clients), private.societe_lisible(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Créer ou corriger un client : une société sans nom de personne a sa fiche
-- ---------------------------------------------------------------------
-- p_raison_sociale et p_matricule : null, on n'y touche pas (un appel d'avant ce chantier) ; vide, on les retire.
drop function public.gestion_enregistrer_client(uuid, uuid, text, text, text);
create function public.gestion_enregistrer_client(
  p_boutique_id uuid, p_client_id uuid, p_nom text, p_telephone text, p_email text,
  p_raison_sociale text default null, p_matricule text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c         public.clients;
  v_n         public.clients;
  v_nom       text := nullif(btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')), '');
  v_tel       text := private.telephone_tunisien(p_telephone);
  v_email     text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_raison    text;
  v_matricule text;
  v_societe   boolean := p_raison_sociale is not null or p_matricule is not null;
  v_autre     text;
  v_pro       public.comptes_pro;
  v_id        uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select s.raison, s.matricule into v_raison, v_matricule from private.societe_lisible(p_raison_sociale, p_matricule) s;
  -- Le nom de quelqu'un, ou celui de la société : l'un des deux suffit.
  if (v_nom is null and v_raison is null) or length(v_nom) not between 2 and 80 then
    raise exception 'Le nom du client : de 2 à 80 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;

  if p_client_id is null then
    if v_tel is null then
      raise exception 'Numéro illisible : huit chiffres, par exemple 20 123 456' using errcode = 'check_violation', hint = 'telephone';
    end if;
    select private.nom_du_client(c) into v_autre from public.clients c where c.boutique_id = p_boutique_id and c.telephone = v_tel order by c.created_at limit 1;
    if found then
      raise exception 'Ce numéro est déjà celui d''un client de la boutique%', coalesce(' : ' || v_autre, '')
        using errcode = 'unique_violation', hint = 'double';
    end if;
    insert into public.clients (boutique_id, nom, telephone, email, raison_sociale, matricule_fiscal)
    values (p_boutique_id, v_nom, v_tel, v_email, v_raison, v_matricule) returning id into v_id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'client.creer', coalesce(v_nom, v_raison), null, jsonb_build_object('telephone', v_tel));
    return jsonb_build_object('id', v_id, 'cree', true, 'nom', coalesce(v_nom, v_raison));
  end if;

  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.id = p_client_id for update;
  if not found then
    raise exception 'Client introuvable' using errcode = 'no_data_found', hint = 'client';
  end if;
  if v_c.user_id is not null then
    -- Son compte : il se connecte avec ce numéro, et change lui-même numéro et e-mail.
    if (v_tel is not null and v_tel <> v_c.telephone) or (p_email is not null and v_email is distinct from nullif(lower(btrim(coalesce(v_c.email, ''))), '')) then
      raise exception 'Ce client a un compte sur votre vitrine : il change lui-même son numéro et son e-mail, dans « Mon compte ». Vous pouvez corriger son nom'
        using errcode = 'check_violation', hint = 'compte';
    end if;
    v_tel := v_c.telephone;
    v_email := v_c.email;
  else
    if v_tel is null then
      raise exception 'Numéro illisible : huit chiffres, par exemple 20 123 456' using errcode = 'check_violation', hint = 'telephone';
    end if;
    if v_tel <> v_c.telephone then
      select private.nom_du_client(c) into v_autre from public.clients c
       where c.boutique_id = p_boutique_id and c.telephone = v_tel and c.id <> v_c.id order by c.created_at limit 1;
      if found then
        raise exception 'Ce numéro est déjà celui d''un autre client de la boutique%', coalesce(' : ' || v_autre, '')
          using errcode = 'unique_violation', hint = 'double';
      end if;
    end if;
  end if;

  -- Sa société : le compte professionnel la garde quand il existe (et ne reste jamais sans raison sociale).
  select * into v_pro from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = v_c.id for update;
  if v_societe and v_pro.id is not null and v_raison is null then
    raise exception 'Son compte professionnel porte cette raison sociale : corrigez-la, elle ne se retire pas' using errcode = 'check_violation', hint = 'raison_sociale';
  end if;
  v_n := v_c;
  v_n.nom := v_nom; v_n.telephone := v_tel; v_n.email := v_email;
  if v_societe then
    v_n.raison_sociale := v_raison; v_n.matricule_fiscal := v_matricule;
  end if;
  if v_n is not distinct from v_c
     and (not v_societe or v_pro.id is null or (v_pro.raison_sociale, v_pro.matricule_fiscal) is not distinct from (v_raison, v_matricule)) then
    return jsonb_build_object('id', v_c.id, 'cree', false, 'nom', private.nom_du_client(v_c), 'inchange', true);
  end if;
  update public.clients set nom = v_n.nom, telephone = v_n.telephone, email = v_n.email,
                            raison_sociale = v_n.raison_sociale, matricule_fiscal = v_n.matricule_fiscal
   where boutique_id = p_boutique_id and id = v_c.id;
  if v_societe and v_pro.id is not null then
    update public.comptes_pro set raison_sociale = v_raison, matricule_fiscal = v_matricule where boutique_id = p_boutique_id and id = v_pro.id;
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'client.modifier', coalesce(v_nom, v_raison),
    jsonb_strip_nulls(jsonb_build_object('nom', v_c.nom, 'telephone', v_c.telephone, 'email', v_c.email,
      'raison_sociale', coalesce(v_pro.raison_sociale, v_c.raison_sociale), 'matricule_fiscal', coalesce(v_pro.matricule_fiscal, v_c.matricule_fiscal))),
    jsonb_strip_nulls(jsonb_build_object('nom', v_nom, 'telephone', v_tel, 'email', v_email,
      'raison_sociale', case when v_societe then v_raison else coalesce(v_pro.raison_sociale, v_c.raison_sociale) end,
      'matricule_fiscal', case when v_societe then v_matricule else coalesce(v_pro.matricule_fiscal, v_c.matricule_fiscal) end)));
  return jsonb_build_object('id', v_c.id, 'cree', false, 'nom', coalesce(v_nom, v_raison));
end;
$$;
revoke execute on function public.gestion_enregistrer_client(uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.gestion_enregistrer_client(uuid, uuid, text, text, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Tous les écrans de l'équipe
-- ---------------------------------------------------------------------
-- D'autres chantiers récrivent peut-être les mêmes fonctions : on remplace une phrase dans la version en
-- place. Une phrase absente, ou trouvée deux fois, arrête la migration.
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

-- La liste : son nom ou sa société, trouvés l'un comme l'autre.
select pg_temp.retouche('public.gestion_liste_clients(uuid, text, text, integer, integer)',
  $a$    select cl.*,
$a$, $b$    select cl.*, private.nom_du_client(cl) as nom_dit, private.raison_du_client(cl) as raison_dite,
$b$,
  $a$or cl.email ilike '%' || v_q || '%'$a$,
  $b$or public.sans_accents(private.raison_du_client(cl)) ilike '%' || public.sans_accents(v_q) || '%'
            or cl.email ilike '%' || v_q || '%'$b$,
  $a$'id', f.id, 'nom', f.nom,$a$, $b$'id', f.id, 'nom', f.nom_dit, 'raison_sociale', f.raison_dite,$b$);

-- La fiche : le nom à lire, le nom saisi (celui du formulaire), la société et son matricule.
select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$'id', v_cl.id, 'nom', v_cl.nom,$a$,
  $b$'id', v_cl.id, 'nom', private.nom_du_client(v_cl), 'nom_saisi', v_cl.nom,
    'raison_sociale', private.raison_du_client(v_cl), 'matricule_fiscal', private.matricule_du_client(v_cl),$b$);

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'nom', cl.nom, 'telephone', cl.telephone,$a$, $b$'nom', private.nom_du_client(cl), 'raison_sociale', private.raison_du_client(cl), 'telephone', cl.telephone,$b$);
select pg_temp.retouche('public.gestion_liste_devis(uuid, text, integer, integer)',
  $a$'id', cl.id, 'nom', cl.nom,$a$, $b$'id', cl.id, 'nom', private.nom_du_client(cl), 'raison_sociale', private.raison_du_client(cl),$b$);
select pg_temp.retouche('public.gestion_devis(uuid, text)',
  $a$'id', cl.id, 'nom', cl.nom,$a$,
  $b$'id', cl.id, 'nom', private.nom_du_client(cl), 'raison_sociale', private.raison_du_client(cl), 'matricule_fiscal', private.matricule_du_client(cl), 'email', cl.email,$b$);
select pg_temp.retouche('public.gestion_saisie_client(uuid, text)',
  $a$'id', v_client.id, 'nom', v_client.nom,$a$, $b$'id', v_client.id, 'nom', private.nom_du_client(v_client), 'raison_sociale', private.raison_du_client(v_client),$b$);
do $$
declare
  v text;
begin
  select p.oid::regprocedure::text into v from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'gestion_liste_avis';
  perform pg_temp.retouche(v, $a$'id', cl.id, 'nom', cl.nom,$a$, $b$'id', cl.id, 'nom', private.nom_du_client(cl),$b$);
end $$;

-- L'export : la société et son matricule, en colonnes ; et jamais une ligne sans nom quand on connaît la société.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$'nom', cl.nom, 'telephone', cl.telephone, 'email', cl.email, 'compte', cl.user_id is not null,$a$,
  $b$'nom', private.nom_du_client(cl), 'raison_sociale', private.raison_du_client(cl), 'matricule_fiscal', private.matricule_du_client(cl),
               'telephone', cl.telephone, 'email', cl.email, 'compte', cl.user_id is not null,$b$);

-- La facture SkanFact d'une société sans compte professionnel part à son nom.
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'raison_sociale'$a$,
  $b$where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide'),
                                (select cl.matricule_fiscal from public.clients cl where cl.boutique_id = k.boutique_id and cl.id = k.client_id)),
          'raison_sociale'$b$,
  $a$where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'frais'$a$,
  $b$where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide'),
                                     (select cl.raison_sociale from public.clients cl where cl.boutique_id = k.boutique_id and cl.id = k.client_id)),
          'frais'$b$);
