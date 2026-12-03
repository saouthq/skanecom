-- =====================================================================
-- ÉCRIRE À SES INSCRITS — jusqu'ici, la lettre d'information ne faisait
-- que recueillir des adresses : pour leur écrire, il fallait les exporter
-- vers un autre outil. La direction écrit maintenant sa lettre dans le
-- backoffice (un sujet, un texte, un bouton vers une page de sa vitrine),
-- s'en envoie un essai, puis l'envoie à tous ses inscrits confirmés.
--
-- Ce qui protège les inscrits, la boutique et la plateforme :
--   · chaque e-mail porte un lien de désinscription propre à l'inscrit,
--     qui l'efface sur-le-champ (le même geste que le lien de confirmation) ;
--   · le bouton ne mène qu'à une page de la vitrine (jamais à un autre site) ;
--   · une lettre par jour au plus, et jamais au-delà du quota d'e-mails du
--     mois de la boutique (formule, exception, crédits) : le refus le dit ;
--   · l'envoi passe par une file, par lots, hors du geste : une panne du
--     fournisseur retarde, elle ne perd ni ne double rien (trois essais) ;
--   · une lettre en cours s'arrête d'un geste ; ce qui est parti est parti.
-- =====================================================================

-- La clé de la boutique dont dérive le lien de désinscription de chaque
-- inscrit : le lien se recalcule, on ne garde aucun jeton par inscrit.
create table plateforme.lettre_cles (
  boutique_id uuid primary key references plateforme.boutiques (id) on delete cascade,
  cle         text not null default (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
);
alter table plateforme.lettre_cles enable row level security;
comment on table plateforme.lettre_cles is
  'La clé secrète d''une boutique, d''où dérive le lien de désinscription de chacun de ses inscrits (jamais lue hors de la base).';

create table public.lettre_campagnes (
  id            uuid primary key default gen_random_uuid(),
  boutique_id   uuid not null references plateforme.boutiques (id) on delete cascade,
  sujet         text not null check (char_length(sujet) between 3 and 120),
  texte         text not null check (char_length(texte) between 20 and 5000),
  -- Le bouton : une page de la vitrine (« /categorie/soldes »), et ce qu'il dit.
  lien          text check (lien ~ '^/[^\s]*$' and lien !~ '^//' and char_length(lien) <= 300),
  lien_libelle  text check (char_length(lien_libelle) between 2 and 40),
  statut        text not null default 'brouillon' check (statut in ('brouillon', 'en_cours', 'envoyee', 'arretee')),
  cree_par      uuid references auth.users (id) on delete set null,
  cree_le       timestamptz not null default now(),
  modifie_le    timestamptz not null default now(),
  lancee_par    uuid references auth.users (id) on delete set null,
  lancee_le     timestamptz,
  finie_le      timestamptz,
  destinataires integer not null default 0 check (destinataires >= 0),
  partis        integer not null default 0 check (partis >= 0),
  echecs        integer not null default 0 check (echecs >= 0),
  unique (boutique_id, id),
  constraint lettre_campagnes_bouton check ((lien is null) = (lien_libelle is null)),
  constraint lettre_campagnes_lancee check ((statut = 'brouillon') = (lancee_le is null))
);
create index lettre_campagnes_idx on public.lettre_campagnes (boutique_id, cree_le desc);
create unique index lettre_campagnes_une_en_cours on public.lettre_campagnes (boutique_id) where statut = 'en_cours';
alter table public.lettre_campagnes enable row level security;
create trigger lettre_campagnes_boutique_immuable before update of boutique_id on public.lettre_campagnes
  for each row execute function private.boutique_immuable();
comment on table public.lettre_campagnes is
  'Les lettres qu''une boutique écrit à ses inscrits : le brouillon, puis l''envoi (combien de destinataires, partis, en échec).';

-- La file : un e-mail dû par inscrit et par lettre.
create table public.lettre_envois (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  campagne_id uuid not null,
  abonne_id   uuid not null,
  statut      text not null default 'a_envoyer' check (statut in ('a_envoyer', 'parti', 'echec')),
  essais      smallint not null default 0,
  pris_le     timestamptz,
  traite_le   timestamptz,
  raison      text check (char_length(raison) <= 300),
  primary key (boutique_id, campagne_id, abonne_id),
  foreign key (boutique_id, campagne_id) references public.lettre_campagnes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, abonne_id) references public.lettre_abonnes (boutique_id, id) on delete cascade
);
create index lettre_envois_dus on public.lettre_envois (pris_le nulls first) where statut = 'a_envoyer';
alter table public.lettre_envois enable row level security;
create trigger lettre_envois_boutique_immuable before update of boutique_id on public.lettre_envois
  for each row execute function private.boutique_immuable();
comment on table public.lettre_envois is
  'La file d''envoi d''une lettre : un e-mail par inscrit, à envoyer, parti ou en échec (trois essais).';


-- ---------------------------------------------------------------------
-- Le lien de désinscription d'un inscrit
-- ---------------------------------------------------------------------
create function private.jeton_desinscription(p_boutique_id uuid, p_abonne_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(k.cle || ':' || p_abonne_id::text, 'UTF8')), 'hex')
    from plateforme.lettre_cles k where k.boutique_id = p_boutique_id;
$$;
revoke execute on function private.jeton_desinscription(uuid, uuid) from public, anon, authenticated;

-- Se désinscrire : par le lien de l'e-mail de confirmation (comme avant), ou
-- par celui d'une lettre reçue. L'adresse est effacée sur-le-champ.
create or replace function public.lettre_desinscrire(p_boutique_id uuid, p_jeton text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_jeton is null or p_jeton !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('etat', 'inconnu');
  end if;
  update public.lettre_abonnes a
     set statut = 'desinscrit', email = null, jeton_hash = null, desinscrit_le = now(), desinscrit_par = 'abonne'
   where a.boutique_id = p_boutique_id and a.jeton_hash = sha256(convert_to(p_jeton, 'UTF8'))
  returning a.id into v_id;
  if v_id is null then
    update public.lettre_abonnes a
       set statut = 'desinscrit', email = null, jeton_hash = null, desinscrit_le = now(), desinscrit_par = 'abonne'
     where a.boutique_id = p_boutique_id and a.statut = 'inscrit'
       and private.jeton_desinscription(p_boutique_id, a.id) = p_jeton
    returning a.id into v_id;
  end if;
  return jsonb_build_object('etat', case when v_id is null then 'inconnu' else 'desinscrit' end);
end;
$$;


-- ---------------------------------------------------------------------
-- Le backoffice : écrire, lancer, arrêter
-- ---------------------------------------------------------------------

-- Ce qu'il faut pour écrire : combien d'inscrits, ce que le mois permet
-- encore, pourquoi l'envoi est fermé s'il l'est, et les lettres.
create function public.gestion_lettre_campagnes(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mois     date := private.mois_tunis(now());
  v_quota    integer := private.quota_envois(p_boutique_id, 'email', v_mois);
  v_envoyes  integer := coalesce((select sum(c.envoyes) from plateforme.consommations c
                                   where c.boutique_id = p_boutique_id and c.canal = 'email' and c.mois = v_mois), 0);
  v_inscrits integer := (select count(*) from public.lettre_abonnes a where a.boutique_id = p_boutique_id and a.statut = 'inscrit');
  v_derniere timestamptz := (select max(c.lancee_le) from public.lettre_campagnes c where c.boutique_id = p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture}');
  return jsonb_build_object(
    'inscrits', v_inscrits,
    'quota', v_quota, 'envoyes', v_envoyes,
    'reste', case when v_quota is null then null else greatest(v_quota - v_envoyes, 0) end,
    'prochaine_le', case when v_derniere > now() - interval '24 hours' then v_derniere + interval '24 hours' end,
    'campagnes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'sujet', c.sujet, 'texte', c.texte, 'lien', c.lien, 'lien_libelle', c.lien_libelle, 'statut', c.statut,
               'cree_le', c.cree_le, 'modifie_le', c.modifie_le, 'lancee_le', c.lancee_le, 'finie_le', c.finie_le,
               'par', private.nom_affiche(coalesce(c.lancee_par, c.cree_par)),
               'destinataires', c.destinataires, 'partis', c.partis, 'echecs', c.echecs)
             order by (c.statut = 'brouillon') desc, coalesce(c.lancee_le, c.modifie_le) desc)
        from (select * from public.lettre_campagnes x where x.boutique_id = p_boutique_id
               order by coalesce(x.lancee_le, x.modifie_le) desc limit 30) c), '[]'::jsonb));
end;
$$;

-- Écrire (p_id nul) ou reprendre un brouillon. Rend son id.
create function public.gestion_enregistrer_campagne(
  p_boutique_id uuid, p_id uuid, p_sujet text, p_texte text, p_lien text default null, p_lien_libelle text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sujet   text := nullif(regexp_replace(btrim(coalesce(p_sujet, '')), '\s+', ' ', 'g'), '');
  v_texte   text := nullif(regexp_replace(btrim(replace(coalesce(p_texte, ''), E'\r', ''), E' \n\t'), E'\n{3,}', E'\n\n', 'g'), '');
  v_lien    text := nullif(btrim(coalesce(p_lien, '')), '');
  v_libelle text := nullif(regexp_replace(btrim(coalesce(p_lien_libelle, '')), '\s+', ' ', 'g'), '');
  v_id      uuid := p_id;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if v_sujet is null or char_length(v_sujet) < 3 or char_length(v_sujet) > 120 then
    raise exception 'Le sujet : de 3 à 120 caractères (c''est la ligne que l''inscrit voit dans sa boîte)'
      using errcode = 'check_violation', hint = 'sujet';
  end if;
  if v_texte is null or char_length(v_texte) < 20 then
    raise exception 'Écrivez votre lettre (quelques phrases au moins)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 5000 then
    raise exception 'Lettre trop longue (5 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if v_lien is not null and (v_lien !~ '^/[^\s]*$' or v_lien ~ '^//' or char_length(v_lien) > 300) then
    raise exception 'Le bouton mène à une page de votre vitrine : son adresse commence par « / » (par exemple /categorie/nouveautes)'
      using errcode = 'check_violation', hint = 'lien';
  end if;
  if v_lien is not null and v_libelle is null then
    v_libelle := 'Voir sur la boutique';
  end if;
  if v_lien is null then
    v_libelle := null;
  elsif char_length(v_libelle) < 2 or char_length(v_libelle) > 40 then
    raise exception 'Le texte du bouton : de 2 à 40 caractères' using errcode = 'check_violation', hint = 'lien_libelle';
  end if;

  if v_id is null then
    if (select count(*) from public.lettre_campagnes c where c.boutique_id = p_boutique_id and c.statut = 'brouillon') >= 10 then
      raise exception 'Dix brouillons au plus : envoyez-en ou supprimez-en un' using errcode = 'check_violation', hint = 'nombre';
    end if;
    insert into public.lettre_campagnes (boutique_id, sujet, texte, lien, lien_libelle, cree_par)
    values (p_boutique_id, v_sujet, v_texte, v_lien, v_libelle, auth.uid()) returning id into v_id;
  else
    update public.lettre_campagnes c
       set sujet = v_sujet, texte = v_texte, lien = v_lien, lien_libelle = v_libelle, modifie_le = now()
     where c.boutique_id = p_boutique_id and c.id = v_id and c.statut = 'brouillon';
    if not found then
      raise exception 'Ce brouillon n''existe plus, ou la lettre est déjà partie' using errcode = 'no_data_found', hint = 'campagne';
    end if;
  end if;
  return v_id;
end;
$$;

create function public.gestion_supprimer_campagne(p_boutique_id uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  delete from public.lettre_campagnes c where c.boutique_id = p_boutique_id and c.id = p_id and c.statut = 'brouillon';
  if not found then
    raise exception 'Seul un brouillon se supprime' using errcode = 'check_violation', hint = 'campagne';
  end if;
end;
$$;

-- Envoyer : la lettre est figée, chaque inscrit confirmé entre dans la file.
create function public.gestion_lancer_campagne(p_boutique_id uuid, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c        public.lettre_campagnes;
  v_mois     date := private.mois_tunis(now());
  v_quota    integer;
  v_envoyes  integer;
  v_inscrits integer;
  v_derniere timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  -- (verrou : deux « Envoyer » en même temps n'en font qu'un)
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for update;
  select * into v_c from public.lettre_campagnes c where c.boutique_id = p_boutique_id and c.id = p_id;
  if v_c.id is null or v_c.statut <> 'brouillon' then
    raise exception 'Cette lettre est déjà partie, ou n''existe plus' using errcode = 'check_violation', hint = 'campagne';
  end if;
  if (select b.statut::text from plateforme.boutiques b where b.id = p_boutique_id) <> 'active' then
    raise exception 'La boutique n''est pas ouverte : la lettre partira quand elle le sera' using errcode = 'check_violation', hint = 'boutique';
  end if;
  select max(c.lancee_le) into v_derniere from public.lettre_campagnes c where c.boutique_id = p_boutique_id;
  if v_derniere > now() - interval '24 hours' then
    raise exception 'Une lettre par jour au plus : la dernière est partie il y a moins de 24 heures'
      using errcode = 'check_violation', hint = 'trop';
  end if;
  select count(*) into v_inscrits from public.lettre_abonnes a where a.boutique_id = p_boutique_id and a.statut = 'inscrit';
  if v_inscrits = 0 then
    raise exception 'Personne n''est encore inscrit à votre lettre' using errcode = 'check_violation', hint = 'inscrits';
  end if;
  if v_inscrits > 20000 then
    raise exception 'Au-delà de 20 000 inscrits, l''envoi se prépare avec SkanEcom : écrivez-nous depuis Assistance'
      using errcode = 'check_violation', hint = 'volume';
  end if;
  v_quota := private.quota_envois(p_boutique_id, 'email', v_mois);
  v_envoyes := coalesce((select sum(c.envoyes) from plateforme.consommations c
                          where c.boutique_id = p_boutique_id and c.canal = 'email' and c.mois = v_mois), 0);
  if v_quota is not null and v_envoyes + v_inscrits > v_quota then
    raise exception 'Votre formule comprend % e-mails ce mois-ci et % sont déjà partis : il en faudrait % pour écrire à vos % inscrits',
      v_quota, v_envoyes, v_inscrits, v_inscrits using errcode = 'check_violation', hint = 'quota';
  end if;

  insert into plateforme.lettre_cles (boutique_id) values (p_boutique_id) on conflict do nothing;
  insert into public.lettre_envois (boutique_id, campagne_id, abonne_id)
  select p_boutique_id, p_id, a.id from public.lettre_abonnes a where a.boutique_id = p_boutique_id and a.statut = 'inscrit';
  update public.lettre_campagnes c
     set statut = 'en_cours', lancee_le = now(), lancee_par = auth.uid(), destinataires = v_inscrits
   where c.id = p_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'lettre.envoyer', v_c.sujet, null, jsonb_build_object('destinataires', v_inscrits));
  return jsonb_build_object('destinataires', v_inscrits);
end;
$$;

-- Arrêter une lettre en cours : ce qui n'est pas parti ne part pas.
create function public.gestion_arreter_campagne(p_boutique_id uuid, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.lettre_campagnes;
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_c from public.lettre_campagnes c where c.boutique_id = p_boutique_id and c.id = p_id for update;
  if v_c.id is null or v_c.statut <> 'en_cours' then
    raise exception 'Cette lettre n''est pas en cours d''envoi' using errcode = 'check_violation', hint = 'campagne';
  end if;
  delete from public.lettre_envois e where e.boutique_id = p_boutique_id and e.campagne_id = p_id and e.statut = 'a_envoyer';
  get diagnostics v_n = row_count;
  update public.lettre_campagnes c set statut = 'arretee', finie_le = now() where c.id = p_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'lettre.arreter', v_c.sujet, null, jsonb_build_object('retenus', v_n, 'partis', v_c.partis));
  return jsonb_build_object('retenus', v_n, 'partis', v_c.partis);
end;
$$;

revoke execute on function public.gestion_lettre_campagnes(uuid) from public, anon;
revoke execute on function public.gestion_enregistrer_campagne(uuid, uuid, text, text, text, text) from public, anon;
revoke execute on function public.gestion_supprimer_campagne(uuid, uuid) from public, anon;
revoke execute on function public.gestion_lancer_campagne(uuid, uuid) from public, anon;
revoke execute on function public.gestion_arreter_campagne(uuid, uuid) from public, anon;
grant  execute on function public.gestion_lettre_campagnes(uuid) to authenticated;
grant  execute on function public.gestion_enregistrer_campagne(uuid, uuid, text, text, text, text) to authenticated;
grant  execute on function public.gestion_supprimer_campagne(uuid, uuid) to authenticated;
grant  execute on function public.gestion_lancer_campagne(uuid, uuid) to authenticated;
grant  execute on function public.gestion_arreter_campagne(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- La file, vue du serveur (clé de service) : prendre un lot, noter le résultat
-- ---------------------------------------------------------------------

-- Un lot d'e-mails dus, pris pour dix minutes (un tour qui meurt les rend).
-- Un inscrit parti entre-temps sort de la file sans rien recevoir.
create function public.lettre_file_prendre(p_limite integer default 50, p_boutique_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lot jsonb;
begin
  delete from public.lettre_envois e
   using public.lettre_abonnes a
   where a.boutique_id = e.boutique_id and a.id = e.abonne_id and e.statut = 'a_envoyer' and a.statut <> 'inscrit';
  -- Trois jours après son départ, une lettre ne retente plus rien : ce qui reste est en échec.
  with perimes as (
    update public.lettre_envois e set statut = 'echec', traite_le = now(), raison = coalesce(e.raison, 'Pas parti en trois jours')
      from public.lettre_campagnes c
     where c.boutique_id = e.boutique_id and c.id = e.campagne_id and c.statut = 'en_cours'
       and c.lancee_le < now() - interval '3 days' and e.statut = 'a_envoyer'
    returning e.campagne_id
  )
  update public.lettre_campagnes c set echecs = c.echecs + x.n
    from (select campagne_id, count(*) as n from perimes group by 1) x where c.id = x.campagne_id;
  with dus as (
    select e.boutique_id, e.campagne_id, e.abonne_id
      from public.lettre_envois e
      join public.lettre_campagnes c on c.boutique_id = e.boutique_id and c.id = e.campagne_id and c.statut = 'en_cours'
      join plateforme.boutiques b on b.id = e.boutique_id and b.statut = 'active'
     where e.statut = 'a_envoyer' and (e.pris_le is null or e.pris_le < now() - interval '10 minutes')
       and (p_boutique_id is null or e.boutique_id = p_boutique_id)
     order by e.pris_le nulls first
     limit greatest(1, least(coalesce(p_limite, 50), 100))
       for update of e skip locked
  ), pris as (
    update public.lettre_envois e set pris_le = now(), essais = e.essais + 1
      from dus d where e.boutique_id = d.boutique_id and e.campagne_id = d.campagne_id and e.abonne_id = d.abonne_id
    returning e.boutique_id, e.campagne_id, e.abonne_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom),
           'campagne', jsonb_build_object('id', c.id, 'sujet', c.sujet, 'texte', c.texte, 'lien', c.lien, 'lien_libelle', c.lien_libelle),
           'abonne', a.id, 'a', a.email, 'jeton', private.jeton_desinscription(p.boutique_id, p.abonne_id))), '[]'::jsonb)
    into v_lot
    from pris p
    join plateforme.boutiques b on b.id = p.boutique_id
    join public.lettre_campagnes c on c.id = p.campagne_id
    join public.lettre_abonnes a on a.id = p.abonne_id;
  -- Une lettre dont la file est vide (tous ses inscrits sont partis entre-temps) est finie.
  update public.lettre_campagnes c set statut = 'envoyee', finie_le = now()
   where c.statut = 'en_cours'
     and not exists (select 1 from public.lettre_envois e where e.campagne_id = c.id and e.statut = 'a_envoyer');
  return v_lot;
end;
$$;

-- Le résultat d'un lot : [{ boutique, campagne, abonne, ok, raison, lot }]. Parti :
-- compté (la consommation du mois, nature « lettre », et le journal des
-- envois, l'adresse masquée). Refusé : retenté plus tard, trois essais en tout.
-- « lot » : c'est tout le lot que le fournisseur a refusé (une panne, un
-- domaine, pas cette adresse) — l'essai n'est pas compté, le journal n'en
-- garde qu'une ligne, et la lettre retente jusqu'à trois jours.
create function public.lettre_file_noter(p_resultats jsonb, p_fournisseur text default null, p_expediteur text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r       record;
  v_e     public.lettre_envois;
  v_email text;
  v_sujet text;
  v_ok    integer := 0;
  v_ko    integer := 0;
  v_lot_note boolean := false;
begin
  for r in select (x ->> 'boutique')::uuid as boutique_id, (x ->> 'campagne')::uuid as campagne_id, (x ->> 'abonne')::uuid as abonne_id,
                  coalesce((x ->> 'ok')::boolean, false) as ok, left(x ->> 'raison', 300) as raison,
                  coalesce((x ->> 'lot')::boolean, false) as lot
             from jsonb_array_elements(coalesce(p_resultats, '[]'::jsonb)) x
  loop
    select * into v_e from public.lettre_envois e
     where e.boutique_id = r.boutique_id and e.campagne_id = r.campagne_id and e.abonne_id = r.abonne_id and e.statut = 'a_envoyer'
       for update;
    continue when v_e.abonne_id is null;
    select a.email into v_email from public.lettre_abonnes a where a.id = r.abonne_id;
    select c.sujet into v_sujet from public.lettre_campagnes c where c.id = r.campagne_id;
    if r.ok then
      update public.lettre_envois e set statut = 'parti', traite_le = now(), raison = null
       where e.boutique_id = r.boutique_id and e.campagne_id = r.campagne_id and e.abonne_id = r.abonne_id;
      update public.lettre_campagnes c set partis = c.partis + 1 where c.id = r.campagne_id;
      v_ok := v_ok + 1;
    elsif r.lot then
      update public.lettre_envois e set raison = r.raison, essais = greatest(e.essais - 1, 0)
       where e.boutique_id = r.boutique_id and e.campagne_id = r.campagne_id and e.abonne_id = r.abonne_id;
      v_ko := v_ko + 1;
      continue when v_lot_note;
      v_lot_note := true;
    elsif v_e.essais >= 3 then
      update public.lettre_envois e set statut = 'echec', traite_le = now(), raison = r.raison
       where e.boutique_id = r.boutique_id and e.campagne_id = r.campagne_id and e.abonne_id = r.abonne_id;
      update public.lettre_campagnes c set echecs = c.echecs + 1 where c.id = r.campagne_id;
      v_ko := v_ko + 1;
    else
      update public.lettre_envois e set raison = r.raison
       where e.boutique_id = r.boutique_id and e.campagne_id = r.campagne_id and e.abonne_id = r.abonne_id;
      v_ko := v_ko + 1;
    end if;
    perform public.console_noter_envoi('email', coalesce(v_email, ''), p_expediteur, v_sujet, p_fournisseur, r.ok, r.raison, r.boutique_id, 'lettre');
  end loop;
  update public.lettre_campagnes c set statut = 'envoyee', finie_le = now()
   where c.statut = 'en_cours'
     and not exists (select 1 from public.lettre_envois e where e.campagne_id = c.id and e.statut = 'a_envoyer');
  return jsonb_build_object('partis', v_ok, 'refuses', v_ko,
    'restants', (select count(*) from public.lettre_envois e
                   join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                  where e.statut = 'a_envoyer'));
end;
$$;

revoke execute on function public.lettre_file_prendre(integer, uuid) from public, anon, authenticated;
revoke execute on function public.lettre_file_noter(jsonb, text, text) from public, anon, authenticated;
grant  execute on function public.lettre_file_prendre(integer, uuid) to service_role;
grant  execute on function public.lettre_file_noter(jsonb, text, text) to service_role;


-- ---------------------------------------------------------------------
-- Le menu du backoffice sait qu'une lettre s'envoie ; les tâches de fond
-- de la plateforme (chaque heure) font avancer la file des lettres, et la
-- console la montre avec les autres (État technique → Tâches de fond).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestion_lettre_etat(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'actif', coalesce((private.reglage(p_boutique_id, 'vitrine.lettre'))::boolean, false),
    'inscrits', (select count(*) from public.lettre_abonnes a where a.boutique_id = p_boutique_id and a.statut = 'inscrit'),
    -- Une lettre en cours d'envoi : le backoffice ouvert fait avancer sa file.
    'envoi_en_cours', exists (select 1 from public.lettre_campagnes c where c.boutique_id = p_boutique_id and c.statut = 'en_cours'));
end;
$function$;

alter table plateforme.taches_tours drop constraint taches_tours_tache_check;
alter table plateforme.taches_tours add constraint taches_tours_tache_check check (tache in ('courriels', 'skanfact', 'lettres'));

CREATE OR REPLACE FUNCTION private.taches_restants(p_tache text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_tache
    when 'courriels' then (select count(*)::int from public.courriels_commandes c where c.etat = 'a_envoyer')
    when 'skanfact' then (select count(*)::int from public.skanfact_envois e where e.etat = 'a_envoyer')
                       + (select count(*)::int from plateforme.skanfact_coupures k)
    when 'lettres' then (select count(*)::int from public.lettre_envois e
                           join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                          where e.statut = 'a_envoyer')
    else 0 end
$function$;

CREATE OR REPLACE FUNCTION public.console_taches(p_acteur uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out jsonb := '[]'::jsonb;
  v_tache text;
begin
  perform private.console_exige_admin(p_acteur);
  foreach v_tache in array array['courriels', 'skanfact', 'lettres'] loop
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'tache', v_tache,
      'dernier', (select jsonb_build_object('debut', t.debut, 'fin', t.fin, 'ok', t.ok, 'faits', t.faits, 'echecs', t.echecs,
                                            'restants', t.restants, 'detail', t.detail, 'declencheur', t.declencheur)
                    from plateforme.taches_tours t where t.tache = v_tache order by t.debut desc limit 1),
      'derniere_heure', (select max(t.debut) from plateforme.taches_tours t where t.tache = v_tache and t.declencheur = 'heure'),
      'tours_24h', (select count(*) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'faits_24h', (select coalesce(sum(t.faits), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'echecs_24h', (select coalesce(sum(t.echecs), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'en_file', private.taches_restants(v_tache),
      'dus', case v_tache
               when 'courriels' then (select count(*) from public.courriels_commandes c where c.etat = 'a_envoyer' and c.prochain_essai <= now())
               when 'lettres' then (select count(*) from public.lettre_envois e
                                      join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                                     where e.statut = 'a_envoyer' and (e.pris_le is null or e.pris_le < now() - interval '10 minutes'))
               else (select count(*) from public.skanfact_envois e where e.etat = 'a_envoyer' and e.prochain_essai <= now()) end
    ));
  end loop;
  return jsonb_build_object('taches', v_out, 'surveillance', (
    select jsonb_build_object('debut', p.debut, 'fin', p.fin, 'declencheur', p.declencheur, 'verifies', p.verifies, 'defauts', p.defauts)
      from plateforme.surveillance_passages p order by p.debut desc limit 1));
end;
$function$;
