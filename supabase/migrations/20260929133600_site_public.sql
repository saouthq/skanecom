-- =====================================================================
-- SkanEcom · le site public de la plateforme (skanecom.com)
-- =====================================================================
-- La page qui vend SkanEcom : l'offre, les modèles (les vraies vitrines
-- de démonstration, en aperçu vivant), les formules, et un formulaire
-- dont la demande devient un prospect de la console (source « site »,
-- à rappeler aujourd'hui), comme « Vous voulez la même ? » sur une
-- démonstration (…_demandes_demonstration).
--
-- Ce qui s'y montre se décide dans la console :
--   · une démonstration n'y paraît que si la console l'y met
--     (plateforme.boutiques.sur_le_site, éteint par défaut — fiche de la
--     boutique, carte « Boutique de démonstration ») ;
--   · une formule montre son prix seulement quand SkanEcom l'a fixé.
--
-- Le serveur seul lit et écrit (service_role) : public.site_contenu,
-- public.site_demander. Contre les robots, comme les démonstrations : le
-- compte des demandes d'un même visiteur (une empreinte de son adresse,
-- jamais l'adresse) et un plafond à l'heure ; un même numéro qui
-- redemande dans la journée ne crée pas un second prospect.
-- =====================================================================

alter table plateforme.boutiques add column sur_le_site boolean not null default false;

comment on column plateforme.boutiques.sur_le_site is
  'Une démonstration montrée sur le site public de SkanEcom (les modèles). Éteint par défaut ; sans effet sur une boutique cliente.';


-- ---------------------------------------------------------------------
-- La console : la mettre sur le site, ou l'en retirer
-- ---------------------------------------------------------------------
create function public.console_montrer_sur_le_site(p_acteur uuid, p_boutique_id uuid, p_oui boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_b plateforme.boutiques;
begin
  perform private.console_exige_admin(p_acteur);
  if p_oui is null then
    raise exception 'Sur le site ou non ?' using errcode = 'check_violation';
  end if;
  select * into v_b from plateforme.boutiques b where b.id = p_boutique_id for update;
  if v_b.id is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if p_oui and not v_b.demonstration then
    raise exception 'Seule une boutique de démonstration se montre sur le site de SkanEcom' using errcode = 'check_violation', hint = 'demonstration';
  end if;
  if v_b.sur_le_site = p_oui then
    return;
  end if;
  update plateforme.boutiques set sur_le_site = p_oui where id = p_boutique_id;
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.sur_le_site',
    case when p_oui then 'montrée sur le site' else 'retirée du site' end,
    jsonb_build_object('sur_le_site', v_b.sur_le_site), jsonb_build_object('sur_le_site', p_oui));
end;
$$;

revoke execute on function public.console_montrer_sur_le_site(uuid, uuid, boolean) from public, anon, authenticated;
grant  execute on function public.console_montrer_sur_le_site(uuid, uuid, boolean) to service_role;

-- Une cliente redevenue démonstration ne revient pas d'elle-même sur le site : la console l'y remet.
create function private.site_retirer_cliente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.sur_le_site := false;
  return new;
end;
$$;
revoke execute on function private.site_retirer_cliente() from public, anon, authenticated;

create trigger boutiques_site_cliente before update of demonstration on plateforme.boutiques
  for each row when (not new.demonstration and new.sur_le_site)
  execute function private.site_retirer_cliente();

-- Ce que la fiche de la console en dit.
create function public.console_sur_le_site(p_acteur uuid, p_boutique_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((select b.sur_le_site from plateforme.boutiques b where b.id = p_boutique_id), false);
end;
$$;

revoke execute on function public.console_sur_le_site(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_sur_le_site(uuid, uuid) to service_role;


-- ---------------------------------------------------------------------
-- Ce que la page publique montre
-- ---------------------------------------------------------------------
-- Les formules (le prix s'il est fixé, les fonctions qu'elles ouvrent),
-- les démonstrations mises sur le site et ouvertes (avec leur domaine
-- principal et leur structure), les métiers (le choix du formulaire).
create function public.site_contenu()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'formules', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', f.code, 'nom', f.nom, 'description', f.description, 'prix_mensuel_millimes', f.prix_mensuel_millimes,
               'droits', coalesce((select jsonb_agg(fd.droit order by fd.droit) from plateforme.formule_droits fd where fd.formule = f.code), '[]'::jsonb))
             order by f.position, f.code)
        from plateforme.formules f), '[]'::jsonb),
    'droits', coalesce((
      select jsonb_agg(jsonb_build_object('code', d.code, 'groupe', d.groupe, 'libelle', d.libelle_fr, 'description', d.description_fr)
             order by d.groupe, d.position, d.code)
        from plateforme.droits d
       where exists (select 1 from plateforme.formule_droits fd where fd.droit = d.code)), '[]'::jsonb),
    'demonstrations', coalesce((
      select jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom, 'hote', dp.hote, 'structure', t.code) order by t.code, b.nom)
        from plateforme.boutiques b
        join plateforme.domaines dp on dp.boutique_id = b.id and dp.principal
        left join public.themes t on t.boutique_id = b.id
       where b.demonstration and b.sur_le_site and b.statut = 'active'), '[]'::jsonb),
    'metiers', coalesce((
      select jsonb_agg(jsonb_build_object('code', m.code, 'nom', m.nom) order by m.position, m.code)
        from plateforme.metiers m), '[]'::jsonb));
$$;

comment on function public.site_contenu() is
  'Le site public de SkanEcom : les formules (prix s''il est fixé, fonctions), les démonstrations que la console y met, les métiers. Lu par le serveur seul.';

revoke execute on function public.site_contenu() from public, anon, authenticated;
grant  execute on function public.site_contenu() to service_role;


-- ---------------------------------------------------------------------
-- « Je veux ma boutique » : la demande devient un prospect
-- ---------------------------------------------------------------------
create table private.demandes_site (
  id        bigint generated always as identity primary key,
  empreinte bytea,
  cree_le   timestamptz not null default now()
);
create index demandes_site_cree_le on private.demandes_site (cree_le);
comment on table private.demandes_site is
  'Le compte des demandes du site public (une ligne par demande, deux jours) : il borne les envois, il ne garde rien de la personne.';

create function public.site_demander(
  p_commerce  text,
  p_contact   text,
  p_telephone text,
  p_email     text,
  p_metier    text,
  p_ville     text,
  p_message   text,
  p_modele    text,
  p_empreinte text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_commerce  text := nullif(regexp_replace(btrim(coalesce(p_commerce, '')), '\s+', ' ', 'g'), '');
  v_contact   text := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '\s+', ' ', 'g'), '');
  v_tel       text := private.telephone_contact(p_telephone);
  v_email     text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_metier    text := (select m.code from plateforme.metiers m where m.code = nullif(btrim(coalesce(p_metier, '')), ''));
  v_ville     text := nullif(regexp_replace(btrim(coalesce(p_ville, '')), '\s+', ' ', 'g'), '');
  v_message   text := nullif(btrim(coalesce(p_message, '')), '');
  v_modele    text := nullif(regexp_replace(btrim(coalesce(p_modele, '')), '\s+', ' ', 'g'), '');
  v_empreinte bytea := case when nullif(btrim(coalesce(p_empreinte, '')), '') is not null
                            then sha256(convert_to('site' || p_empreinte, 'UTF8')) end;
  v_note      text;
  v_id        uuid;
  v_nouveau   boolean := false;
begin
  if v_commerce is null or char_length(v_commerce) < 2 then
    raise exception 'Le nom de votre commerce est demandé' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if char_length(v_commerce) > 120 then
    raise exception 'Un nom de 120 caractères au plus' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if char_length(coalesce(v_contact, '')) > 120 then
    raise exception 'Un nom de 120 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;
  if v_tel is null then
    raise exception 'Numéro illisible : huit chiffres, ou l''indicatif du pays' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200) then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;
  if char_length(coalesce(v_ville, '')) > 80 then
    raise exception 'Une ville de 80 caractères au plus' using errcode = 'check_violation', hint = 'ville';
  end if;
  if char_length(coalesce(v_message, '')) > 1000 then
    raise exception 'Un message de 1 000 caractères au plus' using errcode = 'check_violation', hint = 'message';
  end if;

  delete from private.demandes_site d where d.cree_le < now() - interval '2 days';
  if v_empreinte is not null and (select count(*) from private.demandes_site d
       where d.empreinte = v_empreinte and d.cree_le > now() - interval '1 hour') >= 5 then
    raise exception 'Votre demande est déjà partie : nous vous rappelons' using errcode = 'check_violation', hint = 'essais';
  end if;
  if (select count(*) from private.demandes_site d where d.cree_le > now() - interval '1 hour') >= 40 then
    raise exception 'Beaucoup de demandes en ce moment : réessayez dans une heure' using errcode = 'check_violation', hint = 'essais';
  end if;
  insert into private.demandes_site (empreinte) values (v_empreinte);

  v_note := left(concat_ws(E'\n',
    'Demande laissée sur le site de SkanEcom.',
    case when v_modele is not null then 'Le modèle qui lui plaît : ' || left(v_modele, 120) || '.' end,
    case when v_message is not null then 'Son message : « ' || v_message || ' »' end), 2000);

  -- Le même numéro, déjà noté aujourd'hui et pas encore rappelé : un seul prospect, complété.
  select p.id into v_id from plateforme.prospects p
   where p.telephone = v_tel and p.source = 'site' and p.etape = 'a_contacter' and p.cree_le > now() - interval '1 day'
   order by p.cree_le desc limit 1;
  if v_id is null then
    insert into plateforme.prospects (nom, contact_nom, telephone, email, ville, metier, source, etape, prochaine_action, prochaine_le, note)
    values (v_commerce, v_contact, v_tel, v_email, v_ville, v_metier, 'site', 'a_contacter', 'Le rappeler : il a demandé sa boutique',
            (now() at time zone 'Africa/Tunis')::date, v_note)
    returning id into v_id;
    v_nouveau := true;
  else
    update plateforme.prospects p
       set email = coalesce(p.email, v_email), ville = coalesce(p.ville, v_ville), metier = coalesce(p.metier, v_metier),
           contact_nom = coalesce(p.contact_nom, v_contact),
           note = left(concat_ws(E'\n\n', p.note, v_note), 2000), modifie_le = now()
     where p.id = v_id;
  end if;

  return jsonb_build_object(
    'prospect', v_id,
    'nouveau', v_nouveau,
    'equipe', coalesce((
      select jsonb_agg(distinct u.email)
        from plateforme.administrateurs a join auth.users u on u.id = a.user_id
       where u.email is not null), '[]'::jsonb));
end;
$$;

revoke execute on function public.site_demander(text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.site_demander(text, text, text, text, text, text, text, text, text) to service_role;
