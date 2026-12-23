-- =====================================================================
-- SkanEcom — LE DEVIS FAIT À LA MAIN, ET SON LIEN (alpha, Mourad, N029, N038)
-- =====================================================================
--
-- « Un artisan m'appelle ou m'envoie sa liste par WhatsApp : ni moi ni Rim ne
-- pouvons lui faire un devis. » Un devis ne naissait que du panier d'un client
-- connecté, et ne se lisait que dans son compte.
--
--   · public.gestion_enregistrer_devis : un devis neuf (un client du fichier ou
--     créé sur place, une liste d'articles), ou la liste d'un devis en cours,
--     corrigée (« mets-en 80 plutôt que 60 »). Prix pro du client proposés
--     d'office. La direction fixe les prix et envoie ; la personne aux appels
--     (confirmation) prépare la liste aux prix proposés, sans l'envoyer ;
--   · LE LIEN (private.devis_liens) : à l'envoi, un jeton de 256 bits tiré au
--     hasard, propre à ce devis. Il ouvre ce devis seul, sans compte, et meurt
--     le jour où le devis n'est plus valable. Il est gardé en clair, hors de
--     portée de l'API : l'équipe le renvoie par WhatsApp autant de fois qu'il
--     faut. Tout passe par le serveur (service_role) : l'anti-robots et la
--     limite par visiteur du tunnel ne se contournent pas ;
--   · ACCEPTER : par le lien, ou au téléphone (l'équipe le note). La commande
--     naît comme aujourd'hui, aux prix du devis, avec son moyen de règlement ;
--   · IL MANQUE DES PIÈCES (60 demandées, 10 en stock) : l'accord n'est pas
--     perdu. Le devis passe « accordé » (statut accorde), garde l'adresse
--     donnée, et la commande se crée d'un geste quand le stock y est ;
--   · le journal note le vrai total, transport compris (3 390,000, pas
--     3 330,000).

alter table public.devis
  add column origine         text not null default 'client' constraint devis_origine check (origine in ('client', 'equipe')),
  add column cree_par        uuid references auth.users (id) on delete set null,
  add column cle_idempotence text constraint devis_cle check (char_length(cle_idempotence) between 16 and 100),
  add column reglement_moyen text constraint devis_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement')),
  add column reglement_delai smallint constraint devis_reglement_delai check (reglement_delai in (0, 30, 60)),
  add column reglement_date  date,
  add column accord_le       timestamptz,
  add column accord_par      text constraint devis_accord_par check (accord_par in ('client', 'equipe')),
  add column accord          jsonb constraint devis_accord_forme check (accord is null or jsonb_typeof(accord) = 'object'),
  add constraint devis_cle_unique unique (boutique_id, cle_idempotence),
  drop constraint devis_statut,
  add constraint devis_statut check (statut in ('demande', 'envoye', 'accorde', 'accepte', 'refuse', 'annule'));
comment on column public.devis.statut is
  'demande (à chiffrer, ou brouillon de l''équipe), envoye, accorde (accepté, des pièces manquent encore), accepte (devenu une commande), refuse, annule.';
comment on column public.devis.accord is 'L''accord donné avant que le stock y soit : { contact, livraison, canal }, repris pour créer la commande.';

create table private.devis_liens (
  devis_id    uuid primary key references public.devis (id) on delete cascade,
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  jeton       text not null unique check (jeton ~ '^[0-9a-f]{64}$'),
  cree_le     timestamptz not null default now()
);
create index devis_liens_boutique_idx on private.devis_liens (boutique_id);
revoke all on private.devis_liens from public, anon, authenticated, service_role;
comment on table private.devis_liens is
  'Le lien d''un devis envoyé (…_devis_a_la_main) : il l''ouvre sans compte, lui seul, tant qu''il est valable. Jamais lu par l''API : public.gestion_devis le rend à la direction, public.devis_par_lien le reconnaît.';

-- Envoyé, quel que soit le geste qui l'envoie : il a son lien (le même s'il est renvoyé).
create function private.devis_prend_lien()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.statut in ('envoye', 'accorde') then
    insert into private.devis_liens (devis_id, boutique_id, jeton) values (new.id, new.boutique_id, private.nouveau_jeton()) on conflict (devis_id) do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function private.devis_prend_lien() from public, anon, authenticated;
create trigger devis_lien after insert or update of statut on public.devis for each row execute function private.devis_prend_lien();
insert into private.devis_liens (devis_id, boutique_id, jeton)
  select d.id, d.boutique_id, private.nouveau_jeton() from public.devis d where d.statut = 'envoye' on conflict do nothing;

-- « Un client vous demande un prix » : pas pour un devis que l'équipe fait elle-même.
drop trigger devis_previent_equipe on public.devis;
create trigger devis_previent_equipe after insert on public.devis
  for each row when (new.statut = 'demande' and new.origine = 'client') execute function private.previent_equipe('devis');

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

-- ---------------------------------------------------------------------
-- Le journal : le vrai total
-- ---------------------------------------------------------------------
-- « articles » et « total » (transport compris). Une trace d'avant n'a que « total » (les articles) et « frais » : l'écran les additionne.
select pg_temp.retouche('public.gestion_chiffrer_devis(uuid, text, jsonb, bigint, integer, text, boolean, timestamp with time zone)',
  $a$  update public.devis_lignes l set prix_devis_millimes = $a$,
  $b$  -- Renvoyé : l'ancien total, avant que les prix changent (gestion_enregistrer_devis a déjà changé la liste : il le passe).
  v_avant := case when v_d.statut = 'envoye' then coalesce(nullif(current_setting('skanecom.devis_avant', true), '')::bigint, private.total_devis(p_boutique_id, v_d.id)) end;
  update public.devis_lignes l set prix_devis_millimes = $b$,
  $a$  v_total bigint;
begin$a$, $b$  v_total bigint;
  v_avant bigint;
begin$b$,
  $a$      case when v_d.statut = 'envoye' then jsonb_build_object('total', private.total_devis(p_boutique_id, v_d.id)) end,
      jsonb_build_object('total', v_total, 'frais', p_frais,$a$,
  $b$      case when v_avant is not null then jsonb_build_object('articles', v_avant, 'frais', v_d.frais_livraison_millimes, 'total', v_avant + coalesce(v_d.frais_livraison_millimes, 0)) end,
      jsonb_build_object('articles', v_total, 'total', v_total + coalesce(p_frais, 0), 'frais', p_frais,$b$);

-- ---------------------------------------------------------------------
-- Un devis neuf, ou sa liste corrigée
-- ---------------------------------------------------------------------
-- p_lignes : [{ "variante_id", "quantite", "prix_millimes" (null : le prix proposé) }], dans l'ordre du devis.
-- p_options : { "frais" (null : ceux de la boutique), "validite_jours", "note", "reglement": { "moyen", "delai" | "date" } }.
create function public.gestion_enregistrer_devis(
  p_boutique_id uuid, p_numero text, p_cle text, p_client jsonb, p_lignes jsonb, p_options jsonb default '{}'::jsonb,
  p_envoyer boolean default false, p_version timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_direction boolean := private.est_membre(p_boutique_id, '{proprietaire,admin}');
  v_opt       jsonb := case when jsonb_typeof(p_options) = 'object' then p_options else '{}'::jsonb end;
  v_statut    text;
  v_d         public.devis;
  v_c         public.clients;
  v_pro       boolean;
  v_rang      integer;
  v_reglement jsonb;
  v_article   text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  if not private.devis_actif(p_boutique_id) then
    raise exception 'Le module des devis n''est pas actif' using errcode = 'check_violation', hint = 'module';
  end if;
  if coalesce(p_envoyer, false) and not v_direction then
    raise exception 'Un devis engage un prix : la direction l''envoie' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  perform 1 from private.lignes_panier(p_lignes);
  if exists (select 1 from jsonb_array_elements(p_lignes) l group by l ->> 'variante_id' having count(*) > 1) then
    raise exception 'Un article est deux fois dans la liste : réunissez ses quantités' using errcode = 'check_violation', hint = 'panier';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lignes) l
              where jsonb_typeof(coalesce(l -> 'prix_millimes', 'null'::jsonb)) not in ('number', 'null')
                 or (jsonb_typeof(l -> 'prix_millimes') = 'number' and ((l ->> 'prix_millimes')::numeric not between 0 and 100000000000
                                                                        or (l ->> 'prix_millimes')::numeric <> trunc((l ->> 'prix_millimes')::numeric)))) then
    raise exception 'Prix illisibles' using errcode = 'check_violation', hint = 'prix';
  end if;

  if coalesce(btrim(p_numero), '') = '' then
    select b.statut::text into v_statut from plateforme.boutiques b where b.id = p_boutique_id for no key update;
    if v_statut in ('suspendue', 'fermee') then
      raise exception 'La boutique est % : un nouveau devis ne s''enregistre pas', case v_statut when 'suspendue' then 'suspendue' else 'fermée' end
        using errcode = 'check_violation', hint = v_statut;
    end if;
    if p_cle is null or p_cle !~ '^[A-Za-z0-9-]{16,100}$' then
      raise exception 'La saisie a expiré : rechargez la page' using errcode = 'check_violation', hint = 'cle';
    end if;
    -- Un double envoi du même écran : le même devis.
    select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.cle_idempotence = p_cle;
    if found then
      return jsonb_build_object('numero', v_d.numero, 'statut', v_d.statut, 'rejoue', true);
    end if;
    v_c := private.client_choisi(p_boutique_id, p_client);
    select coalesce(max(d.rang), 0) + 1 into v_rang from public.devis d where d.boutique_id = p_boutique_id;
    insert into public.devis (boutique_id, rang, numero, client_id, origine, cree_par, cle_idempotence)
    values (p_boutique_id, v_rang, 'DEV-' || lpad(v_rang::text, 5, '0'), v_c.id, 'equipe', auth.uid(), p_cle)
    returning * into v_d;
    perform private.console_trace(auth.uid(), p_boutique_id, 'devis.creer', v_d.numero, null, jsonb_build_object('client', private.nom_du_client(v_c)));
  else
    select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.numero = btrim(p_numero) for update;
    if not found then
      raise exception 'Devis introuvable' using errcode = 'no_data_found', hint = 'devis';
    end if;
    if p_version is not null and v_d.updated_at <> p_version then
      raise exception 'Le devis a changé entre-temps : il est à jour ci-dessous' using errcode = 'check_violation', hint = 'change';
    end if;
    if v_d.statut not in ('demande', 'envoye') then
      raise exception 'Ce devis n''est plus à chiffrer' using errcode = 'check_violation', hint = 'etat';
    end if;
    -- Son client le lit déjà : on ne change pas ses prix sous ses yeux sans le lui renvoyer.
    if v_d.statut = 'envoye' and not coalesce(p_envoyer, false) then
      raise exception 'Ce devis est chez le client : renvoyez-le pour que les changements comptent' using errcode = 'check_violation', hint = 'envoye';
    end if;
    -- La personne aux appels corrige le brouillon qu'elle a préparé, pas les prix de la direction.
    if not v_direction and (v_d.origine <> 'equipe' or v_d.statut <> 'demande' or v_d.cree_par is distinct from auth.uid()) then
      raise exception 'Un devis engage un prix : il revient à la direction' using errcode = 'insufficient_privilege', hint = 'role';
    end if;
    select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.id = v_d.client_id;
  end if;
  perform set_config('skanecom.devis_avant', coalesce(private.total_devis(p_boutique_id, v_d.id)::text, ''), true);

  -- Un article qu'on ajoute est en vente ; ceux déjà au devis y restent, le client les a demandés.
  select coalesce(p.nom_fr, p.nom_ar, 'cet article') into v_article
    from private.lignes_panier(p_lignes) l
    left join public.variantes v on v.boutique_id = p_boutique_id and v.id = l.variante_id
    left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
   where not (coalesce(v.actif, false) and coalesce(p.publie, false))
     and not exists (select 1 from public.devis_lignes dl where dl.boutique_id = p_boutique_id and dl.devis_id = v_d.id and dl.variante_id = l.variante_id)
   limit 1;
  if found then
    raise exception 'Un article n''est plus en vente : %', v_article using errcode = 'check_violation', hint = 'panier';
  end if;

  v_pro := private.comptes_pro_actif(p_boutique_id)
           and exists (select 1 from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = v_c.id and cp.statut = 'valide');
  delete from public.devis_lignes dl
   where dl.boutique_id = p_boutique_id and dl.devis_id = v_d.id
     and not exists (select 1 from private.lignes_panier(p_lignes) l where l.variante_id = dl.variante_id);
  insert into public.devis_lignes as dl (boutique_id, devis_id, variante_id, position, quantite, produit_nom, variante_libelle, sku,
                                         prix_catalogue_millimes, prix_devis_millimes)
  select p_boutique_id, v_d.id, v.id, x.n::integer, (x.l ->> 'quantite')::integer, coalesce(p.nom_fr, p.nom_ar),
         private.libelle_variante(p_boutique_id, p.id, v.options), v.sku, v.prix_millimes,
         case when v_direction and jsonb_typeof(x.l -> 'prix_millimes') = 'number' then (x.l ->> 'prix_millimes')::bigint
              when v_pro then least(coalesce(pp.prix_millimes, v.prix_millimes), v.prix_millimes)
              else v.prix_millimes end
    from jsonb_array_elements(p_lignes) with ordinality as x(l, n)
    join public.variantes v on v.boutique_id = p_boutique_id and v.id = (x.l ->> 'variante_id')::uuid
    join public.produits  p on p.boutique_id = v.boutique_id and p.id = v.produit_id
    left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
  on conflict (boutique_id, devis_id, variante_id) do update
    set position = excluded.position, quantite = excluded.quantite, prix_devis_millimes = excluded.prix_devis_millimes;

  if v_direction then
    v_reglement := private.reglement_lisible(p_boutique_id, v_c.id, v_opt -> 'reglement');
    update public.devis set reglement_moyen = v_reglement ->> 'moyen', reglement_delai = (v_reglement ->> 'delai')::smallint, reglement_date = (v_reglement ->> 'date')::date
     where boutique_id = p_boutique_id and id = v_d.id;
    if jsonb_typeof(coalesce(v_opt -> 'frais', 'null'::jsonb)) not in ('number', 'null') then
      raise exception 'Frais de livraison invalides' using errcode = 'check_violation', hint = 'frais';
    end if;
    -- Les frais, la validité, la note, l'envoi : la règle de toujours.
    perform public.gestion_chiffrer_devis(p_boutique_id, v_d.numero,
      (select jsonb_object_agg(dl.id, dl.prix_devis_millimes) from public.devis_lignes dl where dl.boutique_id = p_boutique_id and dl.devis_id = v_d.id),
      (v_opt ->> 'frais')::bigint, coalesce((v_opt ->> 'validite_jours')::integer, 15), v_opt ->> 'note', coalesce(p_envoyer, false), null);
    perform set_config('skanecom.devis_avant', '', true);
  else
    if char_length(coalesce(v_opt ->> 'note', '')) > 1000 then
      raise exception 'Note trop longue (1 000 caractères au plus)' using errcode = 'check_violation', hint = 'note';
    end if;
    update public.devis set note_boutique = nullif(btrim(coalesce(v_opt ->> 'note', '')), '') where boutique_id = p_boutique_id and id = v_d.id;
  end if;
  return jsonb_build_object('numero', v_d.numero, 'statut', case when coalesce(p_envoyer, false) then 'envoye' else v_d.statut end,
                            'client_id', v_c.id, 'rejoue', false);
end;
$$;
comment on function public.gestion_enregistrer_devis(uuid, text, text, jsonb, jsonb, jsonb, boolean, timestamptz) is
  'Un devis fait par l''équipe, ou la liste corrigée d''un devis en cours (N029). La direction chiffre et envoie ; la confirmation prépare aux prix proposés.';
revoke execute on function public.gestion_enregistrer_devis(uuid, text, text, jsonb, jsonb, jsonb, boolean, timestamptz) from public, anon;
grant execute on function public.gestion_enregistrer_devis(uuid, text, text, jsonb, jsonb, jsonb, boolean, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- La commande aux prix du devis, sans que son client soit connecté
-- ---------------------------------------------------------------------
-- skanecom.devis_par : « equipe » ou « lien », posé par les seules fonctions ci-dessous le temps de leur geste
-- (PostgREST ne laisse poser aucun réglage de ce nom à un appelant).
create function private.client_du_devis(p_boutique_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.client_id from public.devis d
   where d.boutique_id = p_boutique_id and coalesce(current_setting('skanecom.devis_par', true), '') in ('equipe', 'lien')
     and d.id::text = nullif(current_setting('skanecom.devis_id', true), '');
$$;
revoke execute on function private.client_du_devis(uuid) from public, anon, authenticated;

select pg_temp.retouche('private.chiffre_sans_lots(uuid, jsonb, text, boolean)',
  $a$and d.id = v_designe::uuid and d.statut = 'envoye'
       and cl.user_id = auth.uid() and auth.uid() is not null;$a$,
  $b$and d.id = v_designe::uuid and d.statut in ('envoye', 'accorde')
       and ((cl.user_id = auth.uid() and auth.uid() is not null) or private.client_du_devis(p_boutique_id) = cl.id);$b$);
-- Saisie par l'équipe depuis un devis : la fiche est celle du devis, pas celle qu'un numéro retrouverait.
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  v_fiche := private.fiche_du_numero(p_boutique_id, v_tel);$a$,
  $b$  v_fiche := coalesce(private.client_du_devis(p_boutique_id), private.fiche_du_numero(p_boutique_id, v_tel));$b$,
  -- Le règlement convenu au devis est déjà accordé : il ne se rejuge pas (ni son auteur, ni une date passée entre-temps).
  $a$  perform set_config('skanecom.reglement', coalesce(private.reglement_accorde(p_boutique_id, v_client.id, p_ajustements -> 'reglement')::text, ''), true);
$a$, $b$  if private.client_du_devis(p_boutique_id) is null then
    perform set_config('skanecom.reglement', coalesce(private.reglement_accorde(p_boutique_id, v_client.id, p_ajustements -> 'reglement')::text, ''), true);
  end if;
$b$);
-- Accepté par le lien : ni compte, ni fiche nouvelle ; tout le reste est celui du tunnel.
select pg_temp.retouche('public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)',
  $a$  if v_uid is null and coalesce((private.reglage(p_boutique_id, 'compte.obligatoire'))::boolean, true) then$a$,
  $b$  if v_uid is null and private.client_du_devis(p_boutique_id) is null and coalesce((private.reglage(p_boutique_id, 'compte.obligatoire'))::boolean, true) then$b$,
  $a$  if v_uid is not null then
    insert into public.clients as c$a$,
  $b$  if private.client_du_devis(p_boutique_id) is not null then
    update public.clients c set nom = coalesce(c.nom, v_nom), email = coalesce(c.email, v_email)
     where c.boutique_id = p_boutique_id and c.id = private.client_du_devis(p_boutique_id)
    returning c.* into v_client;
  elsif v_uid is not null then
    insert into public.clients as c$b$);

-- Le règlement convenu au devis suit la commande ; rien de dit : les conditions du client.
create function private.reglement_du_devis(p_d public.devis)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(case when p_d.reglement_moyen is not null
                       then jsonb_strip_nulls(jsonb_build_object('moyen', p_d.reglement_moyen, 'delai', p_d.reglement_delai, 'date', p_d.reglement_date))::text end, '');
$$;
revoke execute on function private.reglement_du_devis(public.devis) from public, anon, authenticated;
select pg_temp.retouche('public.accepter_devis(uuid, text, text, jsonb, jsonb)',
  $a$  v_resultat := public.passer_commande($a$, $b$  perform set_config('skanecom.reglement', private.reglement_du_devis(v_devis), true);
  v_resultat := public.passer_commande($b$,
  $a$  perform set_config('skanecom.devis_id', '', true);
$a$, $b$  perform set_config('skanecom.devis_id', '', true);
  perform set_config('skanecom.reglement', '', true);
$b$,
  $a$    statut = 'accepte', clos_le = now(),$a$, $b$    statut = 'accepte', clos_le = now(), accord_le = now(), accord_par = 'client',$b$,
  $a$  return v_resultat || $a$, $b$  perform private.console_trace(null, p_boutique_id, 'devis.accord', v_devis.numero, null, jsonb_build_object('par', 'client', 'commande', v_resultat ->> 'numero'));
  return v_resultat || $b$);
select pg_temp.retouche('private.mon_devis_ouvert(uuid, text)',
  $a$  if v_devis.statut <> 'envoye' then$a$, $b$  if v_devis.statut = 'accorde' then
    raise exception 'Votre accord est noté : la boutique réunit les pièces et vous rappelle' using errcode = 'check_violation', hint = 'deja';
  end if;
  if v_devis.statut <> 'envoye' then$b$);

-- Ce qui part de la boutique pour ce devis : ses lignes, et ce qui manque à la commande. Le devis est déjà désigné.
create function private.lignes_du_devis(p_boutique_id uuid, p_devis_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite) order by l.position)
    from public.devis_lignes l where l.boutique_id = p_boutique_id and l.devis_id = p_devis_id;
$$;
create function private.designe_devis(p_devis_id uuid, p_par text)
returns void
language sql
set search_path = ''
as $$
  select set_config('skanecom.devis_id', coalesce(p_devis_id::text, ''), true), set_config('skanecom.devis_par', case when p_devis_id is null then '' else p_par end, true);
$$;
revoke execute on function private.lignes_du_devis(uuid, uuid), private.designe_devis(uuid, text) from public, anon, authenticated;

-- L'équipe apprend la réponse d'un client qui n'a pas fait de commande (accord en attente de pièces, refus).
alter table public.courriels_equipe drop constraint courriels_equipe_genre_check;
alter table public.courriels_equipe add constraint courriels_equipe_genre_check check (genre in ('compte_pro', 'devis', 'devis_reponse'));
select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
  $a$       where d.id = v_e.cible and d.statut = 'demande';
$a$, $b$       where d.id = v_e.cible and d.statut = 'demande';
    elsif v_e.genre = 'devis_reponse' then
      select jsonb_build_object('numero', d.numero, 'reponse', d.statut, 'message', d.motif, 'client_id', d.client_id,
                                'nom', private.nom_du_client(c), 'telephone', c.telephone)
        into v_d
        from public.devis d join public.clients c on c.id = d.client_id
       where d.id = v_e.cible and d.statut in ('accorde', 'refuse');
$b$);
create trigger devis_reponse_previent_equipe after update of statut on public.devis
  for each row when (old.statut = 'envoye' and (new.statut = 'refuse' or (new.statut = 'accorde' and new.accord_par = 'client')))
  execute function private.previent_equipe('devis_reponse');

-- ---------------------------------------------------------------------
-- L'accord donné au téléphone, noté par l'équipe
-- ---------------------------------------------------------------------
create function public.gestion_accorder_devis(
  p_boutique_id uuid, p_numero text, p_cle text, p_canal text, p_contact jsonb, p_livraison jsonb,
  p_confirmee boolean default true, p_version timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d       public.devis;
  v_mode    text := coalesce(nullif(btrim(p_livraison ->> 'mode'), ''), 'domicile');
  v_lignes  jsonb;
  v_chiffre jsonb;
  v_manque  jsonb;
  v_c       jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.numero = p_numero for update;
  if not found then
    raise exception 'Devis introuvable' using errcode = 'no_data_found', hint = 'devis';
  end if;
  if v_d.statut = 'accepte' then
    raise exception 'Ce devis est déjà accepté : sa commande existe' using errcode = 'check_violation', hint = 'etat';
  end if;
  if p_version is not null and v_d.updated_at <> p_version then
    raise exception 'Le devis a changé entre-temps : il est à jour ci-dessous' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_d.statut not in ('demande', 'envoye', 'accorde') then
    raise exception 'Ce devis est clos : faites-en un nouveau' using errcode = 'check_violation', hint = 'etat';
  end if;
  if private.statut_devis(v_d.statut, v_d.valide_jusqu_au) = 'expire' then
    raise exception 'Ce devis n''est plus valable depuis le % : renvoyez-le d''abord', to_char(v_d.valide_jusqu_au, 'DD/MM/YYYY') using errcode = 'check_violation', hint = 'expire';
  end if;
  -- « C'est bon, envoie » pendant l'appel : le brouillon de la direction vaut un devis envoyé.
  if v_d.statut = 'demande' then
    perform public.gestion_chiffrer_devis(p_boutique_id, v_d.numero, '{}'::jsonb, v_d.frais_livraison_millimes, 15, v_d.note_boutique, true, null);
    select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.id = v_d.id;
  end if;

  v_lignes := private.lignes_du_devis(p_boutique_id, v_d.id);
  perform private.designe_devis(v_d.id, 'equipe');
  v_chiffre := private.chiffre_commande(p_boutique_id, v_lignes, case when v_mode = 'domicile' then nullif(btrim(p_livraison ->> 'gouvernorat'), '') end, v_mode = 'retrait');
  if not (v_chiffre ->> 'complet')::boolean then
    perform private.designe_devis(null, null);
    update public.devis set statut = 'accorde', accord_le = coalesce(accord_le, now()), accord_par = coalesce(accord_par, 'equipe'),
      accord = jsonb_build_object('contact', p_contact, 'livraison', p_livraison, 'canal', p_canal)
     where boutique_id = p_boutique_id and id = v_d.id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'devis.accord', v_d.numero, null, jsonb_build_object('par', 'equipe', 'attente', true));
    return jsonb_build_object('attente', true);
  end if;
  -- Aux prix du devis : la remise et les frais de l'équipe y sont déjà. Au comptoir, sans livraison.
  perform set_config('skanecom.reglement', private.reglement_du_devis(v_d), true);
  v_c := public.gestion_saisir_commande(p_boutique_id, p_cle, p_canal, p_contact, v_lignes, p_livraison, '{}'::jsonb, p_confirmee, 'Devis ' || v_d.numero || ' accepté',
           (v_chiffre ->> 'sous_total_millimes')::bigint + case when v_mode = 'domicile' then (v_chiffre ->> 'frais_livraison_millimes')::bigint else 0 end);
  perform private.designe_devis(null, null);
  update public.devis set statut = 'accepte', clos_le = now(), accord_le = coalesce(accord_le, now()), accord_par = coalesce(accord_par, 'equipe'),
    commande_id = (select c.id from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_c ->> 'numero')
   where boutique_id = p_boutique_id and id = v_d.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'devis.accord', v_d.numero, null, jsonb_build_object('par', 'equipe', 'commande', v_c ->> 'numero'));
  return v_c || jsonb_build_object('attente', false);
end;
$$;
comment on function public.gestion_accorder_devis(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz) is
  'L''accord d''un client donné au téléphone : le devis devient une commande à ses prix, ou attend ses pièces (statut accorde).';
revoke execute on function public.gestion_accorder_devis(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz) from public, anon;
grant execute on function public.gestion_accorder_devis(uuid, text, text, text, jsonb, jsonb, boolean, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Le lien du client, par le serveur de la vitrine seulement
-- ---------------------------------------------------------------------
create function private.devis_du_lien(p_boutique_id uuid, p_jeton text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.devis_id from private.devis_liens l
    join plateforme.boutiques b on b.id = l.boutique_id and b.statut = 'active'
   where p_jeton ~ '^[0-9a-f]{64}$' and l.boutique_id = p_boutique_id and l.jeton = p_jeton and private.devis_actif(p_boutique_id);
$$;
revoke execute on function private.devis_du_lien(uuid, text) from public, anon, authenticated;

-- Ce que le lien montre : le devis entier tant qu'il est valable ; ensuite, son numéro et la date, rien de plus.
create function public.devis_par_lien(p_boutique_id uuid, p_jeton text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when d.valide_jusqu_au < (now() at time zone 'Africa/Tunis')::date
              then jsonb_build_object('numero', d.numero, 'statut', 'expire', 'valide_jusqu_au', d.valide_jusqu_au)
              when d.statut = 'annule' then jsonb_build_object('numero', d.numero, 'statut', 'annule', 'valide_jusqu_au', d.valide_jusqu_au, 'motif', d.motif)
              when d.statut = 'demande' then null
    else jsonb_build_object(
      'numero', d.numero, 'statut', d.statut, 'cree_le', d.created_at, 'envoye_le', d.envoye_le, 'valide_jusqu_au', d.valide_jusqu_au,
      'note', d.note_boutique, 'frais_livraison_millimes', d.frais_livraison_millimes, 'tva_livraison', private.tva_livraison(d.boutique_id),
      'total_millimes', private.total_devis(d.boutique_id, d.id),
      'reglement', case when d.reglement_moyen is not null then jsonb_build_object('moyen', d.reglement_moyen, 'delai', d.reglement_delai, 'date', d.reglement_date)
                        else private.reglement_du_client(d.boutique_id, d.client_id) end,
      'commande', (select c.numero from public.commandes c where c.boutique_id = d.boutique_id and c.id = d.commande_id),
      'client', (select jsonb_build_object('nom', cl.nom, 'raison_sociale', private.raison_du_client(cl), 'matricule_fiscal', private.matricule_du_client(cl),
                                           'telephone', cl.telephone, 'email', cl.email)
                   from public.clients cl where cl.boutique_id = d.boutique_id and cl.id = d.client_id),
      'lignes', (select jsonb_agg(jsonb_build_object('id', l.id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'sku', l.sku, 'quantite', l.quantite,
                                                     'prix_millimes', l.prix_devis_millimes, 'prix_catalogue_millimes', l.prix_catalogue_millimes,
                                                     'tva', private.tva_ligne(l.boutique_id, null, l.variante_id, private.tva_defaut(l.boutique_id))) order by l.position)
                   from public.devis_lignes l where l.boutique_id = d.boutique_id and l.devis_id = d.id)) end
    from public.devis d where d.boutique_id = p_boutique_id and d.id = private.devis_du_lien(p_boutique_id, p_jeton);
$$;

-- Le devis d'un lien, verrouillé, encore à accepter ; sinon, pourquoi.
create function private.devis_du_lien_ouvert(p_boutique_id uuid, p_jeton text)
returns public.devis
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.devis;
begin
  select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.id = private.devis_du_lien(p_boutique_id, p_jeton) for update;
  if not found or v_d.statut in ('demande', 'annule') then
    raise exception 'Ce devis n''est pas (ou plus) à accepter' using errcode = 'check_violation', hint = 'devis';
  end if;
  if v_d.statut in ('accepte', 'accorde') then
    raise exception 'Ce devis est déjà accepté' using errcode = 'check_violation', hint = 'deja';
  end if;
  if v_d.statut = 'refuse' then
    raise exception 'Vous avez refusé ce devis : demandez-en un nouveau à la boutique' using errcode = 'check_violation', hint = 'devis';
  end if;
  if private.statut_devis(v_d.statut, v_d.valide_jusqu_au) = 'expire' then
    raise exception 'Ce devis n''est plus valable depuis le % : demandez-en un nouveau', to_char(v_d.valide_jusqu_au, 'DD/MM/YYYY') using errcode = 'check_violation', hint = 'expire';
  end if;
  return v_d;
end;
$$;
revoke execute on function private.devis_du_lien_ouvert(uuid, text) from public, anon, authenticated;

-- Le total pour une livraison (les frais « habituels » dépendent du gouvernorat) ; rien n'est réservé.
create function public.devis_lien_chiffrer(p_boutique_id uuid, p_jeton text, p_gouvernorat text, p_mode text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.devis := private.devis_du_lien_ouvert(p_boutique_id, p_jeton);
  v   jsonb;
begin
  if coalesce(p_mode, 'domicile') not in ('domicile', 'retrait') then
    raise exception 'Mode de livraison inconnu' using errcode = 'check_violation', hint = 'adresse';
  end if;
  perform private.designe_devis(v_d.id, 'lien');
  v := private.chiffre_commande(p_boutique_id, private.lignes_du_devis(p_boutique_id, v_d.id), nullif(btrim(coalesce(p_gouvernorat, '')), ''), coalesce(p_mode = 'retrait', false));
  perform private.designe_devis(null, null);
  -- Pas le stock de chaque ligne : un visiteur ne lit pas l'inventaire.
  return jsonb_build_object('frais_livraison_millimes', v -> 'frais_livraison_millimes', 'total_millimes', v -> 'total_millimes');
end;
$$;

create function public.devis_lien_accepter(
  p_boutique_id uuid, p_jeton text, p_cle text, p_contact jsonb, p_livraison jsonb, p_total_attendu_millimes bigint, p_passage text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d       public.devis := private.devis_du_lien_ouvert(p_boutique_id, p_jeton);
  v_mode    text := coalesce(nullif(btrim(p_livraison ->> 'mode'), ''), 'domicile');
  v_lignes  jsonb := private.lignes_du_devis(p_boutique_id, v_d.id);
  v_chiffre jsonb;
  v_r       jsonb;
begin
  if (p_contact -> 'accepte_conditions') is distinct from 'true'::jsonb then
    raise exception 'Acceptez les conditions de vente et la politique de confidentialité pour commander' using errcode = 'check_violation', hint = 'conditions';
  end if;
  perform private.designe_devis(v_d.id, 'lien');
  v_chiffre := private.chiffre_commande(p_boutique_id, v_lignes, case when v_mode = 'domicile' then nullif(btrim(p_livraison ->> 'gouvernorat'), '') end, v_mode = 'retrait');
  -- Il manque des pièces : son accord est gardé, la boutique le rappelle. Son passage n'a pas servi.
  if not (v_chiffre ->> 'complet')::boolean then
    perform private.designe_devis(null, null);
    if private.telephone_tunisien(p_contact ->> 'telephone') is null or char_length(coalesce(btrim(p_contact ->> 'nom'), '')) not between 2 and 80 then
      raise exception 'Indiquez votre nom et votre numéro : la boutique vous rappelle' using errcode = 'check_violation', hint = 'contact';
    end if;
    update public.devis set statut = 'accorde', accord_le = now(), accord_par = 'client',
      accord = jsonb_build_object('contact', jsonb_build_object('nom', left(p_contact ->> 'nom', 80), 'telephone', left(p_contact ->> 'telephone', 30), 'email', left(p_contact ->> 'email', 254)),
        'livraison', jsonb_strip_nulls(jsonb_build_object('mode', v_mode, 'ligne1', left(p_livraison ->> 'ligne1', 200), 'ligne2', left(p_livraison ->> 'ligne2', 200), 'ville', left(p_livraison ->> 'ville', 80),
          'gouvernorat', left(p_livraison ->> 'gouvernorat', 40), 'code_postal', left(p_livraison ->> 'code_postal', 4), 'magasin', left(p_livraison ->> 'magasin', 40))))
     where boutique_id = p_boutique_id and id = v_d.id;
    perform private.console_trace(null, p_boutique_id, 'devis.accord', v_d.numero, null, jsonb_build_object('par', 'client', 'attente', true));
    return jsonb_build_object('attente', true);
  end if;
  perform set_config('skanecom.reglement', private.reglement_du_devis(v_d), true);
  v_r := public.passer_commande(p_boutique_id, p_cle, v_lignes, p_contact, p_livraison, p_total_attendu_millimes, 'Devis ' || v_d.numero || ' accepté', null, p_passage);
  perform set_config('skanecom.reglement', '', true);
  perform private.designe_devis(null, null);
  update public.devis set statut = 'accepte', clos_le = now(), accord_le = now(), accord_par = 'client',
    commande_id = (select c.id from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_r ->> 'numero')
   where boutique_id = p_boutique_id and id = v_d.id;
  perform private.console_trace(null, p_boutique_id, 'devis.accord', v_d.numero, null, jsonb_build_object('par', 'client', 'commande', v_r ->> 'numero'));
  return v_r || jsonb_build_object('attente', false);
end;
$$;

create function public.devis_lien_refuser(p_boutique_id uuid, p_jeton text, p_motif text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d     public.devis := private.devis_du_lien_ouvert(p_boutique_id, p_jeton);
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
begin
  if char_length(coalesce(v_motif, '')) > 300 then
    raise exception 'Motif trop long (300 caractères au plus)' using errcode = 'check_violation', hint = 'motif';
  end if;
  update public.devis set statut = 'refuse', motif = v_motif, clos_le = now() where boutique_id = p_boutique_id and id = v_d.id;
  perform private.console_trace(null, p_boutique_id, 'devis.refus', v_d.numero, null, jsonb_build_object('motif', v_motif));
end;
$$;
revoke execute on function public.devis_par_lien(uuid, text), public.devis_lien_chiffrer(uuid, text, text, text),
  public.devis_lien_accepter(uuid, text, text, jsonb, jsonb, bigint, text), public.devis_lien_refuser(uuid, text, text) from public, anon, authenticated;
grant execute on function public.devis_par_lien(uuid, text), public.devis_lien_chiffrer(uuid, text, text, text),
  public.devis_lien_accepter(uuid, text, text, jsonb, jsonb, bigint, text), public.devis_lien_refuser(uuid, text, text) to service_role;

-- L'e-mail du devis (envoyé par le serveur juste après le geste) : à qui, et le lien.
create function public.devis_courriel(p_boutique_id uuid, p_numero text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero', d.numero, 'jeton', l.jeton, 'valide_jusqu_au', d.valide_jusqu_au, 'note', d.note_boutique,
    'articles_millimes', private.total_devis(d.boutique_id, d.id), 'frais_millimes', d.frais_livraison_millimes,
    'nom', cl.nom, 'raison_sociale', private.raison_du_client(cl), 'telephone', cl.telephone,
    'email', coalesce((select nullif(btrim(u.email), '') from auth.users u where u.id = cl.user_id), nullif(btrim(cl.email), ''),
                      (select cp.acces_email from public.comptes_pro cp where cp.boutique_id = cl.boutique_id and cp.client_id = cl.id)),
    'lignes', (select jsonb_agg(jsonb_build_object('nom', x.produit_nom, 'detail', x.variante_libelle, 'quantite', x.quantite, 'prix_millimes', x.prix_devis_millimes) order by x.position)
                 from public.devis_lignes x where x.boutique_id = d.boutique_id and x.devis_id = d.id),
    'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'ouverte', b.statut = 'active'))
    from public.devis d
    join private.devis_liens l on l.devis_id = d.id
    join public.clients cl on cl.boutique_id = d.boutique_id and cl.id = d.client_id
    join plateforme.boutiques b on b.id = d.boutique_id
   where d.boutique_id = p_boutique_id and d.numero = p_numero and d.statut = 'envoye';
$$;
revoke execute on function public.devis_courriel(uuid, text) from public, anon, authenticated;
grant execute on function public.devis_courriel(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Le compte du client, et les gestes déjà là
-- ---------------------------------------------------------------------
-- Un brouillon de l'équipe n'est pas une demande du client : il ne le voit pas avant l'envoi.
select pg_temp.retouche('public.mes_devis(uuid)',
  $a$       and private.devis_actif(p_boutique_id)
$a$, $b$       and private.devis_actif(p_boutique_id) and (d.origine = 'client' or d.envoye_le is not null)
$b$,
  $a$             'tva_livraison', private.tva_livraison(d.boutique_id),
$a$, $b$             'tva_livraison', private.tva_livraison(d.boutique_id), 'origine', d.origine,
             'reglement', case when d.statut = 'demande' then null when d.reglement_moyen is not null then jsonb_build_object('moyen', d.reglement_moyen, 'delai', d.reglement_delai, 'date', d.reglement_date)
                               else private.reglement_du_client(d.boutique_id, d.client_id) end,
$b$);
select pg_temp.retouche('public.demander_devis(uuid, jsonb, text)',
  $a$d.client_id = v_client.id and d.statut in ('demande', 'envoye')$a$, $b$d.client_id = v_client.id and d.origine = 'client' and d.statut in ('demande', 'envoye')$b$);
select pg_temp.retouche('public.refuser_devis(uuid, text, text)',
  $a$  if not found or v_devis.statut not in ('demande', 'envoye') then$a$, $b$  if not found or v_devis.statut not in ('demande', 'envoye') or (v_devis.origine = 'equipe' and v_devis.envoye_le is null) then$b$,
  $a$   where boutique_id = p_boutique_id and id = v_devis.id;
end;$a$, $b$   where boutique_id = p_boutique_id and id = v_devis.id;
  perform private.console_trace(null, p_boutique_id, 'devis.refus', v_devis.numero, null, jsonb_build_object('motif', v_motif));
end;$b$);
select pg_temp.retouche('public.gestion_annuler_devis(uuid, text, text)',
  $a$  if v_d.statut not in ('demande', 'envoye') then$a$, $b$  if v_d.statut not in ('demande', 'envoye', 'accorde') then$b$,
  -- Un brouillon que le client n'a jamais vu : rien à lui expliquer.
  $a$  if v_motif is null or char_length(v_motif) > 300 then$a$, $b$  if v_d.origine = 'equipe' and v_d.envoye_le is null then
    v_motif := coalesce(v_motif, 'Brouillon abandonné');
  end if;
  if v_motif is null or char_length(v_motif) > 300 then$b$);
select pg_temp.retouche('private.produit_retenu(uuid, uuid)',
  $a$private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye')$a$, $b$private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye', 'accorde')$b$);
select pg_temp.retouche('public.gestion_supprimer_declinaison(uuid, uuid)',
  $a$private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye')$a$, $b$private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye', 'accorde')$b$);
select pg_temp.retouche('public.supprimer_mon_compte(uuid)',
  $a$and d.statut in ('demande', 'envoye')) then$a$, $b$and d.statut in ('demande', 'envoye', 'accorde')) then$b$);
