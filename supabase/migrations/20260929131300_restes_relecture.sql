-- =====================================================================
-- SkanEcom · les restes de la relecture du 05/12 (ce qui ne dépendait que de nous)
-- =====================================================================
--  A. Livraison offerte et code promo : réglage livraison.seuil_apres_remise
--     (éteint : le seuil se juge sur les articles, avant la remise — comme
--     avant ; allumé : sur ce que le client paie).
--  B. Un paiement Konnect qui arrive après l'annulation (ou le refus) : tracé
--     au journal, montré à l'équipe, et « Remboursement fait » le clôt.
--  C. La connexion de l'équipe : 5 échecs par adresse, ou 20 par adresse IP,
--     en un quart d'heure, et on attend (GoTrue ne voit que l'IP du Worker).
--  D. « Mot de passe oublié » : limité aussi par adresse IP.
--  E. Un retour remboursé « en avoir » donne au client un vrai code : un solde
--     (chaque commande y prend ce qu'il faut, le reste demeure), un an,
--     valable même sans le module Promotions ; annuler le retour retire le
--     code, pas s'il a servi.
--  G. « Ce qui se vend » (tableau de bord) : sans les pièces rapportées.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. Le seuil de la livraison offerte, avant ou après le code promo
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('livraison.seuil_apres_remise', 'booleen', null, 'false', 'livraison', null, true,
     'Livraison offerte : le seuil après le code promo',
     'Non = le seuil de la livraison offerte se juge sur les articles, avant la remise d''un code promo (310 TND d''articles avec 20 TND de remise : livraison offerte dès 300). Oui = sur ce que le client paie, remise déduite (290 TND : la livraison est payée).', 15);

-- ---------------------------------------------------------------------
-- E (début). Les avoirs : des codes à part
-- ---------------------------------------------------------------------
alter table public.codes_promo add column avoir boolean not null default false;
comment on column public.codes_promo.avoir is
  'Un avoir rendu au client sur un retour (commande_remboursements.code_promo_id) : accepté même sans le module Promotions.';
alter table public.commande_remboursements add column code_promo_id uuid;
alter table public.commande_remboursements
  add constraint commande_remboursements_code_fk foreign key (boutique_id, code_promo_id)
  references public.codes_promo (boutique_id, id) on delete set null (code_promo_id);


-- Un retour remboursé en avoir : le code naît avec lui.
create function private.avoir_creer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_c    public.commandes;
begin
  if new.mode <> 'avoir' or new.montant_millimes < 1000 or new.code_promo_id is not null then
    return new;
  end if;
  select * into v_c from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  loop
    v_code := 'AVOIR-' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 10));
    exit when not exists (select 1 from public.codes_promo p where p.boutique_id = new.boutique_id and p.code = v_code);
  end loop;
  insert into public.codes_promo (boutique_id, code, type, valeur, debut, fin, limite_utilisations, une_fois_par_client, avoir, note, cree_par)
  values (new.boutique_id, v_code, 'montant', least(new.montant_millimes, 100000000), now(), now() + interval '1 year', null, false, true,
          left('Avoir · ' || coalesce(v_c.numero, '') || ' · ' || coalesce(v_c.contact_nom, 'client'), 200), auth.uid())
  returning id into new.code_promo_id;
  return new;
end;
$$;
revoke execute on function private.avoir_creer() from public, anon, authenticated;
create trigger commande_remboursements_avoir before insert on public.commande_remboursements
  for each row execute function private.avoir_creer();

-- Le solde d'un avoir : son montant, moins ce que les commandes (non annulées) y ont pris.
create function private.avoir_solde(p_boutique_id uuid, p_code_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, p.valeur - coalesce((select sum(o.remise_millimes) from public.commandes o
                                            where o.boutique_id = p.boutique_id and o.code_promo_id = p.id and o.statut <> 'annulee'), 0))::bigint
    from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = p_code_id and p.avoir;
$$;
revoke execute on function private.avoir_solde(uuid, uuid) from public, anon, authenticated;

-- Le retour annulé : son avoir part avec lui (un avoir qui a servi bloque l'annulation, plus haut).
create function private.avoir_retirer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.code_promo_id is not null and not exists (
       select 1 from public.commandes o where o.boutique_id = old.boutique_id and o.code_promo_id = old.code_promo_id) then
    delete from public.codes_promo p where p.boutique_id = old.boutique_id and p.id = old.code_promo_id and p.avoir;
  end if;
  return old;
end;
$$;
revoke execute on function private.avoir_retirer() from public, anon, authenticated;
create trigger commande_remboursements_avoir_retire after delete on public.commande_remboursements
  for each row execute function private.avoir_retirer();

-- La vitrine : un avoir en cours ouvre le champ du code au tunnel, même sans le module Promotions.
create function public.vitrine_avoirs_ouverts(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.codes_promo p
                  where p.boutique_id = p_boutique_id and p.avoir and p.actif and (p.fin is null or p.fin > now())
                    and private.avoir_solde(p.boutique_id, p.id) > 0);
$$;
revoke execute on function public.vitrine_avoirs_ouverts(uuid) from public;
grant  execute on function public.vitrine_avoirs_ouverts(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- B. Konnect : le remboursement d'une commande payée puis annulée ou refusée
-- ---------------------------------------------------------------------
create function public.gestion_paiement_rembourse(p_boutique_id uuid, p_numero text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.commandes;
begin
  v := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin}', null);
  if v.mode_paiement <> 'konnect' or v.statut_paiement <> 'paye' or v.statut not in ('annulee', 'refusee') then
    raise exception 'Rien à rembourser : la commande n''est pas payée en ligne puis annulée ou refusée'
      using errcode = 'check_violation', hint = 'rembourse';
  end if;
  update public.commandes set statut_paiement = 'rembourse' where boutique_id = p_boutique_id and id = v.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v.id, v.statut, v.statut,
          'Paiement en ligne remboursé au client (' || replace(to_char(v.total_millimes / 1000.0, 'FM999999990.000'), '.', ',') || ' TND, fait chez Konnect).',
          private.auteur());
end;
$$;
revoke execute on function public.gestion_paiement_rembourse(uuid, text) from public, anon;
grant  execute on function public.gestion_paiement_rembourse(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- C. La connexion de l'équipe : les échecs comptés
-- ---------------------------------------------------------------------
create table plateforme.connexions_echouees (
  id    bigint generated always as identity primary key,
  email text not null,
  ip    text,
  le    timestamptz not null default now()
);
create index connexions_echouees_email on plateforme.connexions_echouees (email, le);
create index connexions_echouees_ip on plateforme.connexions_echouees (ip, le) where ip is not null;
alter table plateforme.connexions_echouees enable row level security;
revoke all on plateforme.connexions_echouees from anon, authenticated;

-- Les minutes à attendre avant un nouvel essai (0 : permis).
create function public.connexion_attente(p_email text, p_ip text default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, ceil(extract(epoch from (greatest(
           (select case when count(*) >= 5 then max(e.le) end from plateforme.connexions_echouees e
             where e.email = lower(btrim(coalesce(p_email, ''))) and e.le > now() - interval '15 minutes'),
           (select case when count(*) >= 20 then max(e.le) end from plateforme.connexions_echouees e
             where nullif(p_ip, '') is not null and e.ip = p_ip and e.le > now() - interval '15 minutes'))
         + interval '15 minutes' - now())) / 60))::integer;
$$;

create function public.connexion_noter(p_email text, p_ip text, p_reussie boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  delete from plateforme.connexions_echouees e where e.le < now() - interval '1 day';
  if p_reussie then
    delete from plateforme.connexions_echouees e where e.email = v_email;
  elsif v_email <> '' then
    insert into plateforme.connexions_echouees (email, ip) values (left(v_email, 200), left(nullif(p_ip, ''), 64));
  end if;
end;
$$;
revoke execute on function public.connexion_attente(text, text) from public, anon, authenticated;
revoke execute on function public.connexion_noter(text, text, boolean) from public, anon, authenticated;
grant  execute on function public.connexion_attente(text, text) to service_role;
grant  execute on function public.connexion_noter(text, text, boolean) to service_role;

-- ---------------------------------------------------------------------
-- D. « Mot de passe oublié » : par adresse, et par adresse IP
-- ---------------------------------------------------------------------
alter table plateforme.demandes_mot_de_passe add column ip text;
drop function public.compte_demande_mot_de_passe(text);
create function public.compte_demande_mot_de_passe(p_email text, p_ip text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ip    text := left(nullif(btrim(coalesce(p_ip, '')), ''), 64);
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return false;
  end if;
  -- (trois mois suffisent)
  delete from plateforme.demandes_mot_de_passe d where d.le < now() - interval '90 days';
  if exists (select 1 from plateforme.demandes_mot_de_passe d where d.email = v_email and d.le > now() - interval '2 minutes')
     or (select count(*) from plateforme.demandes_mot_de_passe d where d.email = v_email and d.le > now() - interval '1 hour') >= 5
     -- Une même adresse IP qui demande pour vingt adresses en une heure : un robot qui sonde.
     or (v_ip is not null and (select count(*) from plateforme.demandes_mot_de_passe d where d.ip = v_ip and d.le > now() - interval '1 hour') >= 20) then
    return false;
  end if;
  insert into plateforme.demandes_mot_de_passe (email, ip) values (v_email, v_ip);
  return true;
end;
$$;
revoke execute on function public.compte_demande_mot_de_passe(text, text) from public, anon, authenticated;
grant  execute on function public.compte_demande_mot_de_passe(text, text) to service_role;

-- ---------------------------------------------------------------------
-- Les fonctions reprises (définitions du 05/12, seuls les passages commentés changent)
-- ---------------------------------------------------------------------

-- A + E : le code tapé au tunnel
CREATE OR REPLACE FUNCTION private.applique_code(p_boutique_id uuid, p_chiffrage jsonb, p_code text, p_client_id uuid DEFAULT NULL::uuid, p_telephone text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_saisi  text := private.code_saisi(p_code);
  v_c      public.codes_promo;
  v_sous   bigint := coalesce((p_chiffrage ->> 'sous_total_millimes')::bigint, 0);
  v_frais  bigint := (p_chiffrage ->> 'frais_livraison_millimes')::bigint;
  v_raison text;
  v_remise bigint;
  v_frais_apres bigint;
  v_supp_apres  bigint;
begin
  if v_saisi is null then
    return p_chiffrage || jsonb_build_object('code', null, 'remise_millimes', 0);
  end if;
  -- Un avoir (rendu au client sur un retour) se prend même sans le module Promotions.
  select c.* into v_c from public.codes_promo c
   where c.boutique_id = p_boutique_id and c.code = v_saisi and (c.avoir or private.promotions_actif(p_boutique_id));

  v_raison := case
    when v_c.id is null then 'inconnu'
    when not v_c.actif then 'coupe'
    when v_c.debut is not null and now() < v_c.debut then 'pas_encore'
    when v_c.fin is not null and now() >= v_c.fin then 'expire'
    when p_chiffrage ->> 'tarif' = 'devis' then 'devis'
    when v_c.limite_utilisations is not null
         and private.utilisations_code(p_boutique_id, v_c.id) >= v_c.limite_utilisations then 'epuise'
    -- Un avoir dont tout le solde a servi.
    when v_c.avoir and private.avoir_solde(p_boutique_id, v_c.id) <= 0 then 'epuise'
    when v_c.une_fois_par_client and exists (
           select 1 from public.commandes o
            where o.boutique_id = p_boutique_id and o.code_promo_id = v_c.id and o.statut <> 'annulee'
              and (o.client_id = p_client_id or o.contact_telephone = p_telephone)) then 'deja'
    when v_sous < v_c.minimum_millimes then 'minimum'
    when v_c.type = 'livraison' and p_chiffrage ->> 'mode' = 'retrait' then 'retrait'
    when v_c.type = 'livraison' and v_frais = 0 then 'offerte'
  end;

  if v_raison is null then
    v_remise := case v_c.type
      when 'pourcentage' then v_sous * v_c.valeur / 100
      -- Un avoir : ce qui reste de son solde, au plus les articles (le reste demeure pour une autre fois).
      when 'montant'     then least(case when v_c.avoir then private.avoir_solde(p_boutique_id, v_c.id) else v_c.valeur end, v_sous)
      -- La livraison offerte : ses frais, connus avec le gouvernorat.
      else v_frais
    end;
  end if;

  -- Réglage livraison.seuil_apres_remise : le seuil de la livraison offerte se juge sur ce que le
  -- client paie, remise déduite. Un panier de 310 TND avec 20 TND de remise repasse sous 300 :
  -- les frais reviennent. Éteint (par défaut) : le seuil se juge sur les articles, avant le code.
  if v_raison is null and v_c.type in ('pourcentage', 'montant') and coalesce(v_remise, 0) > 0
     and coalesce((private.reglage(p_boutique_id, 'livraison.seuil_apres_remise') #>> '{}')::boolean, false)
     and coalesce(p_chiffrage ->> 'mode', 'domicile') <> 'retrait'
     and p_chiffrage #>> '{gouvernorat,code}' is not null then
    v_frais_apres := public.frais_livraison_millimes(p_boutique_id, p_chiffrage #>> '{gouvernorat,code}', v_sous - v_remise,
                                                     (p_chiffrage ->> 'poids_grammes')::integer);
    v_supp_apres := case when v_frais_apres > 0 then private.supplement_poids(p_boutique_id, (p_chiffrage ->> 'poids_grammes')::integer) else 0 end;
    if v_frais_apres = coalesce(v_frais, 0) then
      v_frais_apres := null;
    end if;
  end if;

  return p_chiffrage || jsonb_build_object(
    'code', jsonb_build_object(
      'code',             v_saisi,
      'applique',         v_raison is null,
      'raison',           v_raison,
      'type',             case when v_raison <> 'inconnu' or v_raison is null then v_c.type end,
      'valeur',           case when v_raison <> 'inconnu' or v_raison is null then v_c.valeur end,
      'minimum_millimes', case when v_c.minimum_millimes > 0 then v_c.minimum_millimes end,
      'manque_millimes',  case when v_raison = 'minimum' then v_c.minimum_millimes - v_sous end,
      'debut',            case when v_raison = 'pas_encore' then v_c.debut end,
      'fin',              case when v_raison is null or v_raison = 'expire' then v_c.fin end,
      'avoir',            coalesce(v_c.avoir, false),
      'solde_millimes',   case when v_c.avoir and v_raison is null then private.avoir_solde(p_boutique_id, v_c.id) end),
    'remise_millimes', coalesce(v_remise, 0),
    'total_millimes',  (p_chiffrage ->> 'total_millimes')::bigint - coalesce(v_remise, 0)
                       + coalesce(v_frais_apres - coalesce(v_frais, 0), 0))
  || case when v_frais_apres is null then '{}'::jsonb else jsonb_build_object(
       'frais_livraison_millimes',  v_frais_apres,
       'supplement_poids_millimes', v_supp_apres,
       -- Pour le récapitulatif : la remise fait repasser sous le seuil de la livraison offerte.
       'livraison_reprise',         true) end;
end;
$function$;

-- B : le paiement Konnect noté
CREATE OR REPLACE FUNCTION public.konnect_noter(p_reference text, p_statut text, p_montant_paye bigint, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v plateforme.paiements;
  v_statut public.statut_paiement;
begin
  select * into v from plateforme.paiements p where p.reference = p_reference for update;
  if v.id is null then
    raise exception 'Paiement inconnu' using errcode = 'no_data_found';
  end if;
  v_statut := case
    when p_statut = 'paye' and p_montant_paye is not null and p_montant_paye >= v.montant_millimes then 'paye'
    when p_statut in ('echoue', 'expire') then 'echoue'
    else 'en_attente' end::public.statut_paiement;
  if v.statut = 'paye' then
    update plateforme.paiements p set verifie_le = now() where p.id = v.id;
    return jsonb_build_object('statut', 'paye', 'change', false, 'numero', (select numero from public.commandes where id = v.commande_id));
  end if;
  update plateforme.paiements p
     set statut = v_statut, verifie_le = now(), details = case when octet_length(coalesce(p_details, '{}'::jsonb)::text) <= 8000 then p_details
                        else jsonb_build_object('tronque', true) end,
         paye_le = case when v_statut = 'paye' then now() end
   where p.id = v.id;
  if v_statut = 'paye' then
    update public.commandes c set statut_paiement = 'paye', mode_paiement = 'konnect' where c.id = v.commande_id;
    -- Payée alors qu'elle n'est plus en cours (annulée, refusée) : l'argent est chez la boutique,
    -- le client doit être remboursé. Le journal le dit ; la fiche et « Aujourd'hui » le montrent.
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire)
    select c.boutique_id, c.id, c.statut, c.statut,
           'Paiement en ligne reçu après ' || case c.statut when 'annulee' then 'l''annulation' else 'le refus' end
           || ' : ' || replace(to_char(v.montant_millimes / 1000.0, 'FM999999990.000'), '.', ',') || ' TND à rembourser au client depuis Konnect.'
      from public.commandes c where c.id = v.commande_id and c.statut in ('annulee', 'refusee');
  elsif v_statut = 'echoue' and not exists (select 1 from plateforme.paiements p
                                             where p.commande_id = v.commande_id and p.statut = 'en_attente') then
    update public.commandes c set statut_paiement = 'echoue' where c.id = v.commande_id and c.mode_paiement = 'konnect';
  end if;
  return jsonb_build_object('statut', v_statut, 'change', v_statut is distinct from v.statut,
                            'numero', (select numero from public.commandes where id = v.commande_id));
end;
$function$;

-- E : annuler un retour dont l'avoir a servi
CREATE OR REPLACE FUNCTION private.retour_a_annuler(p_boutique_id uuid, p_commande commandes)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r        public.commande_remboursements;
  v_pieces integer;
  v_remises integer;
  v_raison text;
begin
  select * into r from public.commande_remboursements x
   where x.boutique_id = p_boutique_id and x.commande_id = p_commande.id
   order by x.created_at desc, x.id desc limit 1;
  if r.id is null then
    return jsonb_build_object('possible', false);
  end if;
  select coalesce(sum(rt.quantite), 0)::int, coalesce(sum(rt.quantite) filter (where rt.remis_en_stock), 0)::int
    into v_pieces, v_remises
    from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.remboursement_id = r.id;
  -- (un retour d'avant le rattachement des pièces : on ne sait pas les retrouver)
  if v_pieces = 0 then
    return jsonb_build_object('possible', false);
  end if;

  if r.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce retour.';
  elsif p_commande.statut <> 'livree' then
    v_raison := 'La commande n''est plus livrée.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.remboursement_id = r.id and s.etat = 'fait') then
    v_raison := 'Son avoir est déjà parti chez SkanFact.';
  elsif r.code_promo_id is not null and exists (
          select 1 from public.commandes o
           where o.boutique_id = p_boutique_id and o.code_promo_id = r.code_promo_id and o.statut <> 'annulee') then
    v_raison := 'Le code d''avoir donné au client a déjà servi à une commande.';
  elsif exists (
    -- Les pièces remises en vente : toujours là, au lieu où elles étaient revenues.
    with revenues as (
      select m.variante_id, ml.lieu_id, sum(coalesce(ml.delta, m.delta))::int as q
        from public.stock_mouvements m
        left join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
       where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id and m.motif = 'retour_client'
         and m.delta > 0 and m.created_at >= r.created_at
       group by m.variante_id, ml.lieu_id
    )
    select 1 from revenues v
      join public.variantes va on va.boutique_id = p_boutique_id and va.id = v.variante_id
     where va.stock < (select sum(w.q) from revenues w where w.variante_id = v.variante_id)
        or (v.lieu_id is not null and coalesce((select s.quantite from public.stock_lieux s
                                                 where s.boutique_id = p_boutique_id and s.lieu_id = v.lieu_id and s.variante_id = v.variante_id), 0) < v.q)
  ) then
    v_raison := 'Les pièces remises en vente ne sont plus toutes en stock (vendues, réservées ou déplacées).';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison, 'id', r.id, 'le', r.created_at,
    'jusqu_a', r.created_at + interval '24 hours', 'pieces', v_pieces, 'remises', v_remises,
    'rendu_millimes', r.montant_millimes, 'mode', r.mode, 'auteur', r.auteur_id);
end;
$function$;

-- E : la fiche montre le code d'avoir
CREATE OR REPLACE FUNCTION public.gestion_retours_commande(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found', hint = 'commande';
  end if;
  return jsonb_build_object(
    'possible', v_c.statut = 'livree',
    'total_millimes', v_c.total_millimes,
    'rembourse_millimes', v_c.rembourse_millimes,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ligne_id', l.id, 'nom', l.produit_nom, 'libelle', l.variante_libelle, 'sku', l.sku, 'quantite', l.quantite,
               -- Le prix payé d'une pièce (remises de la ligne comprises) : ce que le formulaire propose de rendre.
               'prix_unitaire_millimes', case when l.quantite > 0 then round(l.total_ligne_millimes::numeric / l.quantite
                 * case when v_c.sous_total_millimes > 0 and coalesce(v_c.remise_millimes, 0) > 0
                        then greatest(0, 1 - v_c.remise_millimes::numeric / v_c.sous_total_millimes) else 1 end)::bigint else 0 end,
               'retournees', coalesce((select sum(rt.quantite) from public.commande_retours rt where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0)::int,
               -- Une fiche supprimée depuis : la pièce peut revenir, pas être remise en vente.
               'en_catalogue', l.variante_id is not null)
             order by l.created_at, l.id)
        from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id), '[]'::jsonb),
    'retours', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', rt.quantite, 'remis_en_stock', rt.remis_en_stock,
               'raison', rt.raison, 'note', rt.note, 'le', rt.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = rt.auteur_id))
             order by rt.created_at)
        from public.commande_retours rt join public.commande_lignes l on l.id = rt.ligne_id
       where rt.boutique_id = p_boutique_id and rt.commande_id = v_c.id), '[]'::jsonb),
    'remboursements', coalesce((
      select jsonb_agg(jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = r.auteur_id))
             -- L'avoir : le code donné au client, sa fin, et ce qui en reste (seulement quand il y en a un).
             || coalesce((select jsonb_build_object('avoir', jsonb_build_object('code', p.code, 'fin', p.fin,
                                  'solde_millimes', private.avoir_solde(p.boutique_id, p.id)))
                           from public.codes_promo p where p.boutique_id = r.boutique_id and p.id = r.code_promo_id), '{}'::jsonb)
             order by r.created_at)
        from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = v_c.id), '[]'::jsonb));
end;
$function$;

-- G : ce qui se vend, sans les pièces rapportées
CREATE OR REPLACE FUNCTION public.gestion_tableau_de_bord(p_boutique_id uuid, p_jours integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jours   integer := case when p_jours in (7, 30, 90) then p_jours else 30 end;
  v_aujourd date := (now() at time zone 'Africa/Tunis')::date;
  v_debut   timestamptz := ((v_aujourd - (v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
  v_avant   timestamptz := ((v_aujourd - (2 * v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture}');

  return (
    with periode as (
      select c.*, case when c.created_at >= v_debut then 'courante' else 'precedente' end as tranche
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.created_at >= v_avant and c.statut <> 'a_arbitrer'
    ), chiffres as (
      select p.tranche,
             count(*)                                                        as recues,
             count(*) filter (where p.confirmee_at is not null)              as confirmees,
             -- Confirmées à l'instant même où elles sont nées (confirmation automatique, saisie
             -- confirmée avec le client) : elles ne disent rien de la vitesse de l'équipe.
             count(*) filter (where p.confirmee_at = p.created_at)           as d_emblee,
             count(*) filter (where p.statut = 'livree')                     as livrees,
             -- Un colis livré : pas une vente remise au comptoir (rien n'a pu y être refusé).
             count(*) filter (where p.statut = 'livree' and not p.sur_place) as livres_colis,
             count(*) filter (where p.statut = 'refusee')                    as refusees,
             count(*) filter (where p.statut = 'annulee')                    as annulees,
             count(*) filter (where p.statut in ('recue', 'confirmee', 'expediee')) as en_cours,
             count(*) filter (where p.statut = 'recue')                      as a_confirmer,
             coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0)  as encaisse,
             coalesce(sum(p.total_millimes) filter (where p.statut = 'refusee'), 0) as perdu,
             coalesce(round(avg(p.total_millimes) filter (where p.statut <> 'annulee')), 0) as panier_moyen,
             percentile_cont(0.5) within group (order by extract(epoch from p.confirmee_at - p.created_at) / 60)
               filter (where p.confirmee_at is not null and p.confirmee_at <> p.created_at) as confirmation_minutes
        from periode p group by p.tranche
    ), synthese as (
      select c.tranche, jsonb_build_object(
               'recues', c.recues, 'confirmees', c.confirmees, 'livrees', c.livrees, 'refusees', c.refusees,
               'annulees', c.annulees, 'en_cours', c.en_cours, 'a_confirmer', c.a_confirmer,
               'encaisse_millimes', c.encaisse, 'perdu_millimes', c.perdu, 'panier_moyen_millimes', c.panier_moyen,
               -- Confirmées parmi les commandes tranchées (confirmées, ou annulées sans l'être).
               'taux_confirmation', case when c.recues - c.a_confirmer - c.d_emblee > 0
                                         then round((c.confirmees - c.d_emblee)::numeric / (c.recues - c.a_confirmer - c.d_emblee), 3) end,
               -- Refusées parmi les colis arrivés au bout (livrés ou refusés).
               'taux_refus', case when c.livres_colis + c.refusees > 0 then round(c.refusees::numeric / (c.livres_colis + c.refusees), 3) end,
               'confirmation_minutes', round(c.confirmation_minutes::numeric)) as j
        from chiffres c
    )
    select jsonb_build_object(
      'jours', v_jours,
      -- Le livré de la période, ventilé : reçu, chez les livreurs, retenu par eux, remboursé (…_argent_vrai).
      'argent', private.argent_livre(p_boutique_id, v_debut, null),
      'du', v_aujourd - (v_jours - 1),
      'au', v_aujourd,
      'courante', coalesce((select s.j from synthese s where s.tranche = 'courante'), '{}'::jsonb),
      'precedente', coalesce((select s.j from synthese s where s.tranche = 'precedente'), '{}'::jsonb),
      'par_jour', (
        select jsonb_agg(jsonb_build_object(
                 'jour', d.jour,
                 'recues', (select count(*) from periode p where p.tranche = 'courante' and (p.created_at at time zone 'Africa/Tunis')::date = d.jour),
                 'livrees', (select count(*) from periode p where p.tranche = 'courante' and p.statut = 'livree'
                                and (p.created_at at time zone 'Africa/Tunis')::date = d.jour))
               order by d.jour)
          from (select gs::date as jour
                  from generate_series((v_aujourd - (v_jours - 1))::timestamp, v_aujourd::timestamp, interval '1 day') gs) d),
      'refus_origines', coalesce((
        select jsonb_agg(jsonb_build_object('origine', x.origine, 'refus', x.n) order by x.n desc, x.origine)
          from (select p.refus_origine::text as origine, count(*) as n from periode p
                 where p.tranche = 'courante' and p.statut = 'refusee' group by 1) x), '[]'::jsonb),
      'gouvernorats', coalesce((
        select jsonb_agg(jsonb_build_object('code', x.code, 'nom', x.nom, 'arrivees', x.arrivees, 'refusees', x.refusees,
                                            'taux_refus', round(x.refusees::numeric / x.arrivees, 3))
                         order by x.refusees desc, x.arrivees desc, x.nom)
          from (select p.livraison_gouvernorat as code, coalesce(g.nom_fr, p.livraison_gouvernorat) as nom,
                       count(*) as arrivees, count(*) filter (where p.statut = 'refusee') as refusees
                  from periode p left join public.gouvernorats g on g.code = p.livraison_gouvernorat
                 where p.tranche = 'courante' and p.statut in ('livree', 'refusee') and p.mode_livraison = 'domicile'
                 group by 1, 2 order by 4 desc, 3 desc limit 6) x), '[]'::jsonb),
      -- D'où viennent les commandes : la vitrine, ou le canal de celles que l'équipe saisit.
      'canaux', coalesce((
        select jsonb_agg(jsonb_build_object('canal', x.canal, 'commandes', x.n, 'livrees', x.l, 'encaisse_millimes', x.e)
                         order by x.n desc, x.e desc, x.canal)
          from (select case when p.origine = 'manuelle' then p.canal else p.origine::text end as canal,
                       count(*) as n, count(*) filter (where p.statut = 'livree') as l,
                       coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as e
                  from periode p where p.tranche = 'courante' group by 1) x), '[]'::jsonb),
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object('produit', x.produit, 'quantite', x.q, 'montant_millimes', x.m) order by x.q desc, x.produit)
          -- Les pièces rapportées par le client (retour après livraison) ne sont plus vendues.
          from (select l.produit_nom as produit, sum(l.quantite - coalesce(rt.q, 0)) as q,
                       sum(case when l.quantite > 0 then round(l.total_ligne_millimes::numeric * (l.quantite - coalesce(rt.q, 0)) / l.quantite) else 0 end)::bigint as m
                  from periode p join public.commande_lignes l on l.boutique_id = p.boutique_id and l.commande_id = p.id
                  left join lateral (select sum(r.quantite)::int as q from public.commande_retours r
                                      where r.boutique_id = l.boutique_id and r.ligne_id = l.id) rt on true
                 where p.tranche = 'courante' and p.statut = 'livree'
                 group by 1 having sum(l.quantite - coalesce(rt.q, 0)) > 0 order by 2 desc, 1 limit 5) x), '[]'::jsonb)
    )
  );
end;
$function$;
