-- =====================================================================
-- SkanEcom · une facture simple, dans toutes les formules (bêta, Slim S026)
-- =====================================================================
-- « Une facture simple, numérotée, dans toutes les formules, même sans TVA. »
-- Le client de Slim l'attendait ; le reçu disait « ne vaut pas facture », et
-- les factures venaient avec SkanFact, dans la formule la plus haute. Or une
-- facture est due à tout client qui la demande.
--
--   · public.factures : la facture et l'avoir d'une commande, FIGÉS au moment
--     où ils sont faits (qui vend, à qui, chaque article, le hors taxe, la TVA
--     par taux, le timbre). Ils ne se modifient ni ne s'effacent ;
--   · les numéros se suivent sans trou, par boutique et par année
--     (FA-2026-0001, AV-2026-0001), comme le demande l'article 18 du Code de
--     la TVA ;
--   · se tromper se corrige par un avoir : il annule la facture, une autre se
--     fait. Un remboursement, une annulation, un refus : l'avoir se propose ;
--   · le timbre fiscal est dû par facture : une facture refaite porte le sien,
--     l'avoir ne reprend pas celui de la première (à confirmer par un comptable) ;
--   · le client l'ouvre par son lien, sans compte (comme un devis), et la
--     retrouve dans le sien ;
--   · la direction et la comptabilité ont le registre, et son export.
--
-- SkanFact relié, rien ne change : c'est lui qui facture, et jamais les deux.
-- Le calcul est celui de la TVA du mois (private.tva_ventes, rendus_de) : la
-- facture et la déclaration disent le même millime.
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

-- ---------------------------------------------------------------------
-- 0. Deux réglages, éteints tant que la boutique ne les veut pas
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('facture.timbre_millimes', 'entier', null, '0', 'facture', null, false, 'Timbre fiscal des factures',
   'Ajouté au bas de chaque facture faite ici, en millimes (1 dinar : 1000). 0 : pas de timbre. Il ne change pas le total de la commande.', 1),
  ('facture.mention', 'texte', null, '""', 'facture', null, false, 'Mention au bas des factures',
   'Une phrase imprimée sur chaque facture : votre régime fiscal, vos conditions de paiement, votre RIB.', 2);

create function private.valide_reglages_facture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.cle = 'facture.timbre_millimes' and (new.valeur #>> '{}')::numeric not between 0 and 10000 then
    raise exception 'Le timbre fiscal : entre 0 et 10 dinars' using errcode = 'check_violation', hint = 'limite';
  end if;
  if new.cle = 'facture.mention' and char_length(new.valeur #>> '{}') > 300 then
    raise exception 'La mention des factures : 300 signes au plus' using errcode = 'check_violation', hint = 'limite';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_facture() from public, anon, authenticated, service_role;
create trigger reglages_facture before insert or update on public.reglages
  for each row when (new.cle like 'facture.%') execute function private.valide_reglages_facture();

-- ---------------------------------------------------------------------
-- 1. Les documents, et leurs numéros
-- ---------------------------------------------------------------------
create table public.compteurs_factures (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  genre       text not null check (genre in ('facture', 'avoir')),
  annee       smallint not null,
  dernier     integer not null check (dernier > 0),
  primary key (boutique_id, genre, annee)
);
comment on table public.compteurs_factures is 'Le dernier numéro donné, par boutique, par genre et par année : verrouillé le temps d''en faire un, il ne laisse ni trou ni doublon.';
create trigger compteurs_factures_boutique_immuable before update of boutique_id on public.compteurs_factures
  for each row execute function private.boutique_immuable();
alter table public.compteurs_factures enable row level security;
revoke insert, update, delete, truncate on public.compteurs_factures from public, anon, authenticated;

create table public.factures (
  id               uuid primary key default gen_random_uuid(),
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id      uuid not null,
  genre            text not null check (genre in ('facture', 'avoir')),
  annee            smallint not null,
  rang             integer not null check (rang > 0),
  numero           text not null,
  -- Un avoir : la facture qu'il corrige ; le remboursement qu'il porte (null : il l'annule tout entière) ; pourquoi.
  origine_id       uuid,
  remboursement_id uuid,
  motif            text check (char_length(motif) between 2 and 200),
  -- Une facture : l'avoir qui l'a soldée. Elle n'est alors plus celle de la commande : une autre peut se faire.
  annulee_par      uuid,
  ht_millimes      bigint not null check (ht_millimes >= 0),
  total_millimes   bigint not null check (total_millimes > 0),
  timbre_millimes  bigint not null default 0 check (timbre_millimes >= 0),
  contenu          jsonb not null check (jsonb_typeof(contenu) = 'object'),
  -- L'adresse secrète que le client ouvre (/facture/<jeton>).
  jeton            text not null unique default private.nouveau_jeton(),
  emise_le         timestamptz not null default now(),
  emise_par        uuid references auth.users (id) on delete set null,
  envoyee_le       timestamptz,
  envoyee_a        text check (char_length(envoyee_a) <= 254),
  unique (boutique_id, id),
  unique (boutique_id, numero),
  unique (boutique_id, genre, annee, rang),
  constraint factures_avoir check ((genre = 'avoir') = (origine_id is not null)),
  constraint factures_facture check (genre = 'facture' or (annulee_par is null and timbre_millimes = 0 and motif is not null)),
  constraint factures_remboursement check (remboursement_id is null or genre = 'avoir'),
  constraint factures_ht check (ht_millimes <= total_millimes),
  constraint factures_commande_fk foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade,
  constraint factures_origine_fk foreign key (boutique_id, origine_id) references public.factures (boutique_id, id),
  constraint factures_annulee_fk foreign key (boutique_id, annulee_par) references public.factures (boutique_id, id),
  constraint factures_remboursement_fk foreign key (boutique_id, remboursement_id) references public.commande_remboursements (boutique_id, id)
);
comment on table public.factures is 'Les factures simples et les avoirs faits sur la plateforme, figés à leur date. Ni modifiés, ni effacés : une erreur se corrige par un avoir. Vide quand la boutique facture avec SkanFact.';
-- Une seule facture en cours par commande ; un seul avoir par remboursement et par facture.
create unique index factures_en_cours on public.factures (boutique_id, commande_id) where genre = 'facture' and annulee_par is null;
create unique index factures_avoir_remboursement on public.factures (boutique_id, remboursement_id, origine_id) where remboursement_id is not null;
create index factures_commande on public.factures (boutique_id, commande_id);
create index factures_le on public.factures (boutique_id, emise_le desc, rang desc);
create index factures_origine on public.factures (boutique_id, origine_id) where origine_id is not null;
create index factures_annulee on public.factures (boutique_id, annulee_par) where annulee_par is not null;
create index factures_emise_par on public.factures (emise_par) where emise_par is not null;
create trigger factures_boutique_immuable before update of boutique_id on public.factures
  for each row execute function private.boutique_immuable();
alter table public.factures enable row level security;
-- Aucune règle : elles se lisent et s'écrivent par les fonctions seules.
revoke insert, update, delete, truncate on public.factures from public, anon, authenticated;

-- Une facture faite ne change plus. Seuls s'ajoutent : l'avoir qui l'annule, et l'envoi au client.
create function private.facture_figee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- La boutique fermée puis effacée (le commerçant a reçu ses données) : la seule sortie.
    if exists (select 1 from plateforme.boutiques b where b.id = old.boutique_id and b.statut <> 'fermee') then
      raise exception 'La facture % ne s''efface pas : elle s''annule par un avoir', old.numero using errcode = 'check_violation', hint = 'facture';
    end if;
    return old;
  end if;
  -- Une démonstration rafraîchie (private.demonstration_avancer) : ses factures suivent leurs commandes.
  if current_setting('skanecom.demonstration_avance', true) = 'on' and private.demonstration_sans_risque(old.boutique_id) then
    return new;
  end if;
  if (to_jsonb(new) - '{annulee_par,envoyee_le,envoyee_a,emise_par}'::text[]) is distinct from (to_jsonb(old) - '{annulee_par,envoyee_le,envoyee_a,emise_par}'::text[])
     or (old.annulee_par is not null and new.annulee_par is distinct from old.annulee_par)
     or (new.emise_par is distinct from old.emise_par and new.emise_par is not null) then
    raise exception 'La facture % ne se modifie pas : elle se corrige par un avoir', old.numero using errcode = 'check_violation', hint = 'facture';
  end if;
  return new;
end;
$$;
revoke execute on function private.facture_figee() from public, anon, authenticated, service_role;
create trigger factures_figees before update or delete on public.factures
  for each row execute function private.facture_figee();

-- Le numéro suivant : la ligne du compteur reste verrouillée jusqu'à la fin de la transaction. Un document qui
-- échoue rend son numéro : jamais de trou.
create function private.numero_de_facture(p_boutique_id uuid, p_genre text, out annee smallint, out rang integer, out numero text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  annee := extract(year from private.jour_tunis())::smallint;
  insert into public.compteurs_factures as c (boutique_id, genre, annee, dernier)
  values (p_boutique_id, p_genre, numero_de_facture.annee, 1)
  on conflict on constraint compteurs_factures_pkey do update set dernier = c.dernier + 1
  returning c.dernier into rang;
  numero := case p_genre when 'avoir' then 'AV' else 'FA' end || '-' || annee || '-' || private.rang_ecrit(rang, 4);
end;
$$;
revoke execute on function private.numero_de_facture(uuid, text) from public, anon, authenticated, service_role;

-- La facture en cours d'une commande (son numéro), ou null. Celle qu'un avoir a soldée ne compte plus.
create function private.facture_en_cours(p_boutique_id uuid, p_commande_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select f.numero from public.factures f where f.boutique_id = p_boutique_id and f.commande_id = p_commande_id and f.genre = 'facture' and f.annulee_par is null;
$$;
revoke execute on function private.facture_en_cours(uuid, uuid) from public, anon, authenticated, service_role;

-- Déjà facturée, ici ou chez SkanFact (partie, ou en train de partir) : ce que la facture porte ne bouge plus.
create function private.deja_facturee(p_boutique_id uuid, p_commande_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.facture_en_cours(p_boutique_id, p_commande_id) is not null
      or exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = p_commande_id
                  and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null));
$$;
revoke execute on function private.deja_facturee(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Ce que la facture porte
-- ---------------------------------------------------------------------
-- Une ligne par article, puis la livraison : le prix de l'étiquette, ce que la remise lui a retiré, le hors taxe.
-- Le hors taxe d'une ligne est une différence de cumuls : la colonne fait le total de son taux, au millime.
create function private.lignes_de_facture(p_c public.commandes)
returns table (rang integer, genre text, nom text, detail text, sku text, quantite integer, prix_millimes bigint, remise_millimes bigint, taux smallint, ht bigint, ttc bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select x.*, (x.ligne_id is null) as livraison,
           -- L'ancienne pièce d'un échange peut avoir payé aussi la livraison : le total de la commande fait foi.
           greatest(sum(x.ttc) over () - (p_c.total_millimes + private.regle_par_avoir(p_c)), 0) as trop
      from private.tva_ventes(p_c.boutique_id, array[p_c.id]) x
  ), r as (
    select (row_number() over (order by t.livraison, l.created_at, l.produit_nom, l.variante_libelle, l.id))::integer as rang,
           case when t.livraison then 'livraison' else 'article' end as genre,
           case when t.livraison then 'Livraison' else l.produit_nom end as nom, nullif(l.variante_libelle, '') as detail, nullif(l.sku, '') as sku,
           coalesce(l.quantite, 1) as quantite,
           case when t.livraison then p_c.frais_livraison_millimes else round((l.total_ligne_millimes + l.remise_lot_millimes)::numeric / greatest(l.quantite, 1))::bigint end as prix,
           case when t.livraison then least(t.trop, t.ttc)::bigint
                -- Remisée, la ligne tombe juste : quantité × prix − remise fait son total, même quand le prix à la pièce est arrondi.
                when l.total_ligne_millimes + l.remise_lot_millimes > t.ttc
                  then greatest(round((l.total_ligne_millimes + l.remise_lot_millimes)::numeric / greatest(l.quantite, 1))::bigint * l.quantite - t.ttc, 0)::bigint
                else 0 end as remise,
           t.taux, (t.ttc - case when t.livraison then least(t.trop, t.ttc) else 0 end)::bigint as ttc
      from t left join public.commande_lignes l on l.boutique_id = p_c.boutique_id and l.id = t.ligne_id
  )
  select r.rang, r.genre, r.nom, r.detail, r.sku, r.quantite, r.prix, r.remise, r.taux,
         case when r.taux is null then r.ttc
              else (round(sum(r.ttc) over w * 100.0 / (100 + r.taux)) - round((sum(r.ttc) over w - r.ttc) * 100.0 / (100 + r.taux)))::bigint end, r.ttc
    from r window w as (partition by r.taux order by r.rang);
$$;
revoke execute on function private.lignes_de_facture(public.commandes) from public, anon, authenticated, service_role;

-- Tout ce que la commande a coûté est rendu : il n'y a plus rien à facturer, ni ici ni chez SkanFact.
create function private.tout_rendu(p_c public.commandes)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payee bigint;
begin
  -- Rien de rendu, ni sur elle ni sur un échange parti d'elle : presque toutes.
  if not exists (select 1 from public.commande_remboursements r where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id and r.montant_millimes > 0)
     and not exists (select 1 from public.commandes e where e.boutique_id = p_c.boutique_id and e.echange_de = p_c.id) then return false; end if;
  v_payee := p_c.total_millimes + private.regle_par_avoir(p_c);
  -- (l'argent rendu sur un échange compte d'abord pour la vente d'origine : private.parts_rendues)
  return v_payee > 0 and greatest(case when p_c.echange_de is null then p_c.rembourse_millimes else 0 end,
                                  (select coalesce(sum(x.part), 0) from private.parts_rendues(p_c.boutique_id, p_c.id) x)) >= v_payee;
end;
$$;
revoke execute on function private.tout_rendu(public.commandes) from public, anon, authenticated, service_role;

-- Ce qui empêche de la faire ici ; null : rien.
create function private.facture_empechee(p_c public.commandes)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_taux    integer;
  v_sans    integer;
  v_connue  boolean := private.tva_defaut(p_c.boutique_id) is not null;
  v_payee   bigint := p_c.total_millimes + private.regle_par_avoir(p_c);
  v_relie   boolean := private.skanfact_actif(p_c.boutique_id) and exists (select 1 from plateforme.skanfact_connexions x where x.boutique_id = p_c.boutique_id);
  v_partie  boolean := exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id and s.genre = 'facture'
                                and s.etat = 'a_envoyer' and s.corps is not null);
begin
  if (v_relie and v_partie) or exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id and s.genre = 'facture' and s.etat = 'fait') then
    return 'skanfact_faite';
  end if;
  -- Relié, même coupé un moment (une clé expirée) : ses numéros continuent là-bas. Débranché pour de bon : ici.
  if v_relie then return 'skanfact'; end if;
  if p_c.statut not in ('confirmee', 'expediee', 'livree') then return 'statut'; end if;
  if p_c.echange_de is not null and p_c.total_millimes = 0 then return 'echange'; end if;
  if v_payee <= 0 then return 'rien'; end if;
  if private.tout_rendu(p_c) then return 'rembourse'; end if;
  if cardinality(private.vendeur_incomplet(p_c.boutique_id)) > 0 then return 'vendeur'; end if;
  -- Un taux connu et un autre non : le hors taxe serait faux. Aucun taux nulle part : la boutique ne facture pas la TVA.
  select count(l.taux), count(*) filter (where l.taux is null) into v_taux, v_sans from private.lignes_de_facture(p_c) l;
  if v_sans > 0 and (v_taux > 0 or v_connue) then return 'tva'; end if;
  -- Envoyée à SkanFact, qui n'a jamais répondu, puis la boutique l'a débranché : y est-elle ? Quelqu'un doit regarder
  -- (gestion_faire_facture, p_verifiee).
  if v_partie then return 'skanfact_en_route'; end if;
  return null;
end;
$$;

-- Ce que la loi demande de lire sur la facture, et que la boutique n'a pas encore écrit.
create function private.vendeur_incomplet(p_boutique_id uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.cle order by x.rang), '{}') from (values (1, 'legal.raison_sociale'), (2, 'legal.adresse'), (3, 'legal.matricule_fiscal')) x(rang, cle)
   where nullif(btrim(private.reglage(p_boutique_id, x.cle) #>> '{}'), '') is null;
$$;
revoke execute on function private.vendeur_incomplet(uuid) from public, anon, authenticated, service_role;
revoke execute on function private.facture_empechee(public.commandes) from public, anon, authenticated, service_role;

-- À qui : la société demandée, sinon la personne ; son adresse, si la commande en a une. Un colis livré à quelqu'un
-- d'autre (un cadeau) donne l'adresse de l'autre : elle ne se propose pas.
create function private.client_de_facture(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select nullif(concat_ws(', ', nullif(btrim(p_c.livraison_ligne1), ''), nullif(btrim(p_c.livraison_ligne2), ''),
             nullif(btrim(concat_ws(' ', p_c.livraison_code_postal, p_c.livraison_ville)), ''),
             case when g.nom_fr is distinct from p_c.livraison_ville then g.nom_fr end), '') as livraison
      from (select 1) u left join public.gouvernorats g on g.code = p_c.livraison_gouvernorat
  )
  select jsonb_build_object(
    'societe', p_c.facturation is not null,
    'nom', coalesce(p_c.facturation ->> 'raison_sociale', nullif(p_c.contact_nom, 'Client comptoir')),
    'matricule_fiscal', p_c.facturation ->> 'matricule_fiscal',
    'adresse', case when jsonb_typeof(p_c.facturation -> 'adresse') = 'object'
                    then concat_ws(', ', p_c.facturation #>> '{adresse,ligne1}', concat_ws(' ', p_c.facturation #>> '{adresse,code_postal}', p_c.facturation #>> '{adresse,ville}'))
                    -- (refaite après un avoir : ce que la première a dit, même « pas d'adresse » pour un cadeau livré à un tiers)
                    when p_c.livraison_nom is not null and p_c.facturation is not null and d.nom = p_c.facturation ->> 'raison_sociale' then d.adresse
                    -- (reçue par quelqu'un d'autre : l'adresse est la sienne, pas celle du client ; pour une société, c'est son réceptionnaire)
                    when p_c.mode_livraison = 'domicile' and (p_c.livraison_nom is null or p_c.facturation is not null) then a.livraison end,
    'telephone', nullif(p_c.contact_telephone, ''))
    from a left join lateral (
      select f.contenu #>> '{client,nom}' as nom, f.contenu #>> '{client,adresse}' as adresse from public.factures f
       where f.boutique_id = p_c.boutique_id and f.commande_id = p_c.id and f.genre = 'facture' order by f.emise_le desc, f.rang desc limit 1) d on true;
$$;
revoke execute on function private.client_de_facture(public.commandes) from public, anon, authenticated, service_role;

-- Une société que la boutique connaît déjà, quand la commande n'en porte pas : son compte pro validé, sa fiche, ou la
-- dernière facture qu'elle a demandée. Le matricule n'y est que complet (celui que facturation_lisible accepte). Ce que
-- la première ne dit pas (sa fiche n'a pas d'adresse) se prend aux autres, si c'est la même société.
create function private.societe_connue(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with dites as (
    select 1 as ordre, now() as le, cp.raison_sociale as raison, cp.matricule_fiscal as matricule, null::jsonb as adresse
      from public.comptes_pro cp where cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.client_id and cp.statut = 'valide'
    union all
    select 2, now(), cl.raison_sociale, cl.matricule_fiscal, null from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id
    union all
    (select 3, c.created_at, c.facturation ->> 'raison_sociale', c.facturation ->> 'matricule_fiscal', c.facturation -> 'adresse' from public.commandes c
      where c.boutique_id = p_c.boutique_id and c.client_id = p_c.client_id and c.facturation is not null and c.id <> p_c.id order by c.created_at desc limit 10)
  ), x as (
    select d.ordre, d.le, btrim(d.raison) as raison, lower(regexp_replace(d.raison, '\s', '', 'g')) as nom, case when jsonb_typeof(d.adresse) = 'object' then d.adresse end as adresse,
           case when char_length(d.matricule) <= 30 and regexp_replace(upper(d.matricule), '[^A-Z0-9]', '', 'g') ~ '^[0-9]{7,8}[A-Z][A-Z0-9]{0,8}$' then d.matricule end as matricule,
           -- Les sept chiffres et la lettre : c'est eux qui désignent la société.
           substring(regexp_replace(upper(coalesce(d.matricule, '')), '[^A-Z0-9]', '', 'g') from '^0*([0-9]+[A-Z])') as cle
      from dites d where char_length(btrim(d.raison)) >= 2
  ), elle as (select x.* from x order by x.ordre, x.le desc limit 1),
  avec as (
    select e.raison, e.nom, e.adresse, coalesce(e.matricule, m.matricule) as matricule, coalesce(e.cle, m.cle) as cle
      from elle e left join lateral (select x.matricule, x.cle from x where x.matricule is not null and x.nom = e.nom and (e.cle is null or x.cle = e.cle) order by x.ordre, x.le desc limit 1) m on true
  )
  select jsonb_build_object('raison_sociale', a.raison, 'matricule_fiscal', a.matricule,
           'adresse', coalesce(a.adresse, (select x.adresse from x where x.adresse is not null and case when x.cle is not null and a.cle is not null then x.cle = a.cle else x.nom = a.nom end
                                            order by x.ordre, x.le desc limit 1)))
    from avec a where p_c.facturation is null;
$$;
revoke execute on function private.societe_connue(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Les avoirs : combien reste-t-il d'une facture, et que doit porter un remboursement
-- ---------------------------------------------------------------------
-- Ce qui reste d'une facture, taux par taux, ses avoirs déduits (taux null : une boutique sans TVA).
create function private.reste_de_facture(p_boutique_id uuid, p_facture_id uuid, p_sauf_remboursement uuid default null)
returns table (taux smallint, du bigint, reste bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(t.x ->> 'taux', '')::smallint, (t.x ->> 'ttc')::bigint,
         (t.x ->> 'ttc')::bigint - coalesce((
           select sum((a.y ->> 'ttc')::bigint) from public.factures v cross join lateral jsonb_array_elements(v.contenu -> 'taux') a(y)
            where v.boutique_id = p_boutique_id and v.origine_id = p_facture_id and a.y ->> 'taux' is not distinct from t.x ->> 'taux'
              and (p_sauf_remboursement is null or v.remboursement_id is distinct from p_sauf_remboursement)), 0)::bigint
    from public.factures f cross join lateral jsonb_array_elements(f.contenu -> 'taux') t(x)
   where f.boutique_id = p_boutique_id and f.id = p_facture_id;
$$;
revoke execute on function private.reste_de_facture(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- De l'argent d'un remboursement, ce que SkanFact porte déjà en avoir sur les ventes facturées là-bas.
create index skanfact_envois_remboursement on public.skanfact_envois (boutique_id, remboursement_id) where remboursement_id is not null;
create function private.porte_chez_skanfact(p_boutique_id uuid, p_remboursement_id uuid, p_sauf_commande uuid default null)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(coalesce(s.montant_millimes, r.montant_millimes)), 0)::bigint
    from public.skanfact_envois s join public.commande_remboursements r on r.boutique_id = s.boutique_id and r.id = s.remboursement_id
   where s.boutique_id = p_boutique_id and s.remboursement_id = p_remboursement_id and s.genre = 'retour' and s.etat <> 'annule' and s.commande_id is distinct from p_sauf_commande
     and exists (select 1 from public.skanfact_envois v where v.boutique_id = s.boutique_id and v.commande_id = s.commande_id and v.genre = 'facture' and v.etat <> 'annule');
$$;
revoke execute on function private.porte_chez_skanfact(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Un remboursement, sur quelles factures : sa part de chaque vente, si elle a une facture en cours.
create function private.factures_du_remboursement(p_boutique_id uuid, p_remboursement_id uuid)
returns table (facture_id uuid, commande_id uuid, part bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k       public.commandes;
  v_part  bigint;
  v_f     uuid;
  v_solde bigint;
begin
  select c.* into k from public.commandes c join public.commande_remboursements r on r.boutique_id = c.boutique_id and r.commande_id = c.id
   where r.boutique_id = p_boutique_id and r.id = p_remboursement_id;
  for i in 1 .. 20 loop
    exit when k.id is null;
    select x.part into v_part from private.parts_rendues(p_boutique_id, k.id) x where x.remboursement_id = p_remboursement_id;
    -- La facture en cours, ou celle que cet avoir-ci a soldée.
    select f.id into v_f from public.factures f
     where f.boutique_id = p_boutique_id and f.commande_id = k.id and f.genre = 'facture'
       and (f.annulee_par is null or exists (select 1 from public.factures a where a.boutique_id = f.boutique_id and a.id = f.annulee_par and a.remboursement_id = p_remboursement_id))
     order by (f.annulee_par is null) desc, f.rang desc limit 1;
    if found and v_part > 0 then
      -- Ce qui reste de la facture ; et de cet argent, ce que SkanFact n'a pas déjà porté sur une vente facturée là-bas.
      select least((select coalesce(sum(x.reste), 0) from private.reste_de_facture(p_boutique_id, v_f, p_remboursement_id) x),
                   r.montant_millimes - private.porte_chez_skanfact(p_boutique_id, r.id))
        into v_solde from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = p_remboursement_id;
      if least(v_part, v_solde) > 0 then
        facture_id := v_f; commande_id := k.id; part := least(v_part, v_solde);
        return next;
      end if;
    end if;
    select c.* into k from public.commandes c where c.boutique_id = p_boutique_id and c.id = k.echange_de;
  end loop;
end;
$$;
revoke execute on function private.factures_du_remboursement(uuid, uuid) from public, anon, authenticated, service_role;

-- Une vente, celle d'où elle vient en échange, et ainsi de suite.
create function private.chaine_d_echange(p_boutique_id uuid, p_commande_id uuid)
returns table (commande_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive chaine as (
    select c.id, c.echange_de from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id
    union
    select o.id, o.echange_de from chaine k join public.commandes o on o.boutique_id = p_boutique_id and o.id = k.echange_de
  ) select k.id from chaine k;
$$;
revoke execute on function private.chaine_d_echange(uuid, uuid) from public, anon, authenticated, service_role;

-- Sa part attend le sort d'un échange encore en route, dont l'écart est compté avant lui : refusé à la porte, cet écart
-- s'efface et la part change. Un avoir déjà fait aurait empêché l'échange de se défaire (relecture : 37,500 restés
-- comptés comme rendus, sans issue).
create function private.part_en_suspens(p_boutique_id uuid, p_commande_id uuid, p_remboursement_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.chaine_d_echange(p_boutique_id, p_commande_id) k
      cross join lateral private.parts_rendues(p_boutique_id, k.commande_id) x
      join lateral private.parts_rendues(p_boutique_id, k.commande_id) y on (y.le, y.remboursement_id) < (x.le, x.remboursement_id)
      join public.commande_remboursements q on q.boutique_id = p_boutique_id and q.id = y.remboursement_id
      join public.commandes e on e.boutique_id = p_boutique_id and e.id = q.echange_id and e.statut not in ('livree', 'annulee', 'refusee')
     where x.remboursement_id = p_remboursement_id
       and x.part is distinct from (select z.part from private.parts_rendues(p_boutique_id, k.commande_id, q.id) z where z.remboursement_id = x.remboursement_id));
$$;
revoke execute on function private.part_en_suspens(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Les avoirs qui manquent : la commande facturée puis annulée ou refusée, ou de l'argent rendu.
create function private.avoirs_a_faire(p_boutique_id uuid, p_commande_id uuid default null)
returns table (commande_id uuid, facture_id uuid, remboursement_id uuid, montant bigint, le timestamptz, raison text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive suite as (
    select p_commande_id as id
    union
    select e.id from suite s join public.commandes e on e.boutique_id = p_boutique_id and e.echange_de = s.id
  )
  select f.commande_id, f.id, null::uuid, (select sum(x.reste) from private.reste_de_facture(f.boutique_id, f.id) x)::bigint, coalesce(c.cloturee_at, c.updated_at), c.statut::text
    from public.factures f join public.commandes c on c.boutique_id = f.boutique_id and c.id = f.commande_id
   where f.boutique_id = p_boutique_id and f.genre = 'facture' and f.annulee_par is null and c.statut in ('annulee', 'refusee')
     and (p_commande_id is null or f.commande_id = p_commande_id)
  union all
  select p.commande_id, p.facture_id, r.id, p.part, r.created_at, 'rendu'
    from public.commande_remboursements r
    join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id and c.statut = 'livree'
    cross join lateral private.factures_du_remboursement(r.boutique_id, r.id) p
   where r.boutique_id = p_boutique_id and r.montant_millimes > 0
     -- L'écart d'un échange se rend quand la nouvelle pièce est remise. Avant, rien n'a bougé : refusée à la porte,
     -- l'échange s'efface, et un avoir déjà fait l'en empêcherait.
     and (r.echange_id is null or exists (select 1 from public.commandes e where e.boutique_id = r.boutique_id and e.id = r.echange_id and e.statut = 'livree'))
     -- Une commande : ses remboursements, et ceux des échanges partis d'elle. Toutes : seulement là où il y a une facture.
     and case when p_commande_id is not null then r.commande_id in (select s.id from suite s)
              else c.echange_de is not null or exists (select 1 from public.factures f where f.boutique_id = r.boutique_id and f.commande_id = r.commande_id and f.genre = 'facture' and f.annulee_par is null) end
     and exists (select 1 from public.factures f where f.boutique_id = p_boutique_id)
     -- Déjà porté en entier par des avoirs qui tiennent : presque tous, au bout d'un an.
     and r.montant_millimes > coalesce((select sum(a.total_millimes) from public.factures a join public.factures o on o.boutique_id = a.boutique_id and o.id = a.origine_id
                                         where a.boutique_id = r.boutique_id and a.remboursement_id = r.id and (o.annulee_par is null or o.annulee_par = a.id)), 0)
     and (p_commande_id is null or p.commande_id = p_commande_id)
     and not exists (select 1 from public.factures a where a.boutique_id = r.boutique_id and a.remboursement_id = r.id and a.origine_id = p.facture_id)
     -- (en dernier : seulement pour ceux qu'il reste à faire)
     and case when p.part > 0 then not private.part_en_suspens(r.boutique_id, r.commande_id, r.id) end;
$$;
revoke execute on function private.avoirs_a_faire(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Les gestes
-- ---------------------------------------------------------------------
create function private.dit_facture_empechee(p_raison text)
returns text language sql immutable set search_path = '' as $$
  select case p_raison
    when 'skanfact_faite' then 'La facture de cette commande est déjà dans SkanFact'
    when 'skanfact_en_route' then 'Cette facture partait vers SkanFact quand il a été débranché : regardez d''abord si elle y est'
    when 'skanfact'  then 'Vos factures se font avec SkanFact : faites celle-ci depuis sa carte'
    when 'statut'    then 'Seule une commande confirmée, expédiée ou livrée se facture'
    when 'echange'   then 'Rien n''a été payé en plus sur cet échange : il ne se facture pas'
    when 'rien'      then 'Rien n''a été payé sur cette commande : il n''y a rien à facturer'
    when 'rembourse' then 'Tout a été rendu au client : il n''y a plus rien à facturer'
    when 'vendeur'   then 'La facture doit porter votre raison sociale, votre adresse et votre matricule fiscal : complétez-les dans les réglages'
    when 'tva'       then 'Un article de cette commande, ou la livraison, n''a pas de taux de TVA : indiquez-le d''abord' end;
$$;
revoke execute on function private.dit_facture_empechee(text) from public, anon, authenticated, service_role;

-- p_nom, p_adresse : null, ceux de la commande ; une adresse vidée ('') : pas d'adresse.
-- p_verifiee : la facture partait vers SkanFact quand la boutique l'a débranché ; elle a regardé, elle n'y est pas.
-- p_societe : au nom de la société déjà connue du client (private.societe_connue).
create function public.gestion_faire_facture(p_boutique_id uuid, p_numero text, p_nom text default null, p_adresse text default null, p_verifiee boolean default false, p_societe boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_f       public.factures;
  v_raison  text;
  v_client  jsonb;
  v_connue  jsonb;
  v_montree text;
  v_nom     text := nullif(btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')), '');
  v_adresse text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
  v_lignes  jsonb;
  v_taux    jsonb;
  v_ht      bigint;
  v_ttc     bigint;
  n         record;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', null);
  -- Deux clics : la même facture.
  select * into v_f from public.factures f where f.boutique_id = p_boutique_id and f.commande_id = v_c.id and f.genre = 'facture' and f.annulee_par is null;
  if found then return jsonb_build_object('numero', v_f.numero, 'deja', true); end if;
  v_raison := private.facture_empechee(v_c);
  if v_raison is not null and not (v_raison = 'skanfact_en_route' and coalesce(p_verifiee, false)) then
    raise exception '%', private.dit_facture_empechee(v_raison) using errcode = 'check_violation', hint = v_raison;
  end if;

  if coalesce(p_societe, false) and v_c.facturation is null then
    v_connue := private.societe_connue(v_c);
    if v_connue ->> 'matricule_fiscal' is null then
      raise exception 'Le matricule fiscal de sa société manque, ou n''est pas complet : écrivez-le d''abord' using errcode = 'check_violation', hint = 'facturation';
    end if;
    v_montree := private.client_de_facture(v_c) ->> 'adresse';
    update public.commandes c set facturation = public.facturation_lisible(v_connue) where c.boutique_id = p_boutique_id and c.id = v_c.id returning * into v_c;
    perform private.console_trace(auth.uid(), p_boutique_id, 'commande.facturation', v_c.numero, null, v_c.facturation);
  end if;
  v_client := private.client_de_facture(v_c);
  -- Une société sans adresse connue : celle que la fiche montrait, jamais celle du tiers chez qui on livre un cadeau.
  if v_connue is not null and jsonb_typeof(v_c.facturation -> 'adresse') is distinct from 'object' then
    v_client := v_client || jsonb_build_object('adresse', v_montree);
  end if;
  if not (v_client ->> 'societe')::boolean then
    v_client := v_client || jsonb_build_object('nom', coalesce(v_nom, v_client ->> 'nom'), 'adresse', case when p_adresse is null then v_client ->> 'adresse' else v_adresse end);
  elsif p_adresse is not null and jsonb_typeof(v_c.facturation -> 'adresse') is distinct from 'object' then
    -- Une société sans adresse de facturation : celle de la livraison, sauf si on en écrit une.
    v_client := v_client || jsonb_build_object('adresse', v_adresse);
  end if;
  if v_client ->> 'nom' is null or char_length(v_client ->> 'nom') not between 2 and 120 then
    raise exception 'À quel nom faire la facture ?' using errcode = 'check_violation', hint = 'nom';
  end if;
  -- (celle de la commande peut être plus longue : elle passe telle quelle)
  if char_length(v_adresse) > 300 then
    raise exception 'L''adresse du client : 300 signes au plus' using errcode = 'check_violation', hint = 'adresse';
  end if;

  select jsonb_agg(jsonb_build_object('genre', l.genre, 'nom', l.nom, 'detail', l.detail, 'sku', l.sku, 'quantite', l.quantite, 'prix_millimes', l.prix_millimes,
                                      'remise_millimes', l.remise_millimes, 'taux', l.taux, 'ht', l.ht, 'ttc', l.ttc) order by l.rang), sum(l.ttc)
    into v_lignes, v_ttc from private.lignes_de_facture(v_c) l;
  -- La TVA de chaque taux est ce qui reste du TTC une fois son hors taxe arrondi : HT + TVA font toujours le TTC.
  select jsonb_agg(jsonb_build_object('taux', x.taux, 'ttc', x.ttc, 'ht', x.ht) order by x.taux desc), sum(x.ht) into v_taux, v_ht
    from (select l.taux, sum(l.ttc)::bigint as ttc, case when l.taux is null then sum(l.ttc) else round(sum(l.ttc) * 100.0 / (100 + l.taux)) end::bigint as ht
            from private.lignes_de_facture(v_c) l group by l.taux) x;

  -- Restée en file chez SkanFact (débranché depuis), jamais partie : elle se fait ici, pas deux fois. Ses paiements et
  -- ses retours quittent la file (retirés, pas « annulés » : la refaire un jour chez SkanFact les y remet).
  update public.skanfact_envois s set etat = 'annule', erreur = null, corps = null
   where s.boutique_id = p_boutique_id and s.commande_id = v_c.id and s.genre = 'facture' and s.etat in ('a_envoyer', 'refuse') and s.fait_le is null;
  delete from public.skanfact_envois s
   where s.boutique_id = p_boutique_id and s.commande_id = v_c.id and s.genre in ('paiement', 'retour') and s.etat in ('a_envoyer', 'refuse') and s.fait_le is null;

  select * into n from private.numero_de_facture(p_boutique_id, 'facture');
  insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, ht_millimes, total_millimes, timbre_millimes, emise_par, contenu)
  values (p_boutique_id, v_c.id, 'facture', n.annee, n.rang, n.numero, v_ht, v_ttc, coalesce((private.reglage(p_boutique_id, 'facture.timbre_millimes') #>> '{}')::bigint, 0), auth.uid(),
    jsonb_build_object(
      'vendeur', (select jsonb_build_object('nom', b.nom) from plateforme.boutiques b where b.id = p_boutique_id)
                 || (select jsonb_object_agg(x.nom, nullif(btrim(private.reglage(p_boutique_id, x.cle) #>> '{}'), ''))
                       from (values ('raison_sociale', 'legal.raison_sociale'), ('forme_juridique', 'legal.forme_juridique'), ('adresse', 'legal.adresse'),
                                    ('matricule_fiscal', 'legal.matricule_fiscal'), ('rne', 'legal.identifiant_rne'), ('email', 'legal.email'), ('telephone', 'contact.telephone')) x(nom, cle)),
      'client', v_client,
      'commande', jsonb_build_object('numero', v_c.numero, 'cree_le', v_c.created_at, 'livree_le', v_c.livree_at, 'sur_place', v_c.sur_place, 'mode_livraison', v_c.mode_livraison,
                                     'code_promo', case when private.regle_par_avoir(v_c) = 0 then v_c.code_promo end,
                                     'echange_de', (select o.numero from public.commandes o where o.boutique_id = v_c.boutique_id and o.id = v_c.echange_de)),
      'lignes', v_lignes,
      'taux', v_taux,
      'paiement', jsonb_build_object('mode', v_c.mode_paiement, 'paye', v_c.statut_paiement = 'paye' or (v_c.sur_place and v_c.mode_paiement <> 'echeance'), 'paye_par', v_c.paye_par, 'reference', v_c.paye_reference,
                                     'reglement', private.reglement_convenu(v_c), 'par_avoir_millimes', private.regle_par_avoir(v_c),
                                     'avoir', case when private.regle_par_avoir(v_c) > 0 then v_c.code_promo end),
      'mention', nullif(btrim(private.reglage(p_boutique_id, 'facture.mention') #>> '{}'), '')))
  returning * into v_f;
  -- Celle que le client a déjà (une première, annulée, ou une du carnet) n'est pas celle-ci : elle reste à remettre.
  update public.commandes c set facture_remise_le = null, facture_remise_par = null
   where c.boutique_id = p_boutique_id and c.id = v_c.id and c.facture_remise_le is not null;

  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Facture ' || v_f.numero || ' faite pour ' || (v_client ->> 'nom') || '.', private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'facture.faite', v_f.numero, null, jsonb_build_object('commande', v_c.numero, 'total_millimes', v_f.total_millimes, 'client', v_client ->> 'nom'));
  return jsonb_build_object('numero', v_f.numero, 'deja', false);
end;
$$;
comment on function public.gestion_faire_facture(uuid, text, text, text, boolean, boolean) is 'Fait la facture d''une commande : figée, numérotée à la suite. Refaite deux fois, rend la même.';
revoke execute on function public.gestion_faire_facture(uuid, text, text, text, boolean, boolean) from public, anon;
grant  execute on function public.gestion_faire_facture(uuid, text, text, text, boolean, boolean) to authenticated;

-- Le montant d'un avoir, partagé entre les taux de la facture : celui des pièces rendues (private.rendus_de, comme la TVA
-- du mois), sans jamais dépasser ce qu'il en reste ; toute la facture annulée, ce qui reste de chacun. Le hors taxe est
-- une différence de cumuls : une fois tout rendu, les avoirs font la facture au millime.
create function private.taux_de_l_avoir(p_f public.factures, p_montant bigint, p_remboursement_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with places as materialized (select x.taux, x.du, x.reste from private.reste_de_facture(p_f.boutique_id, p_f.id) x),
  parts as materialized (
    select private.repartit(p_montant,
      (select jsonb_object_agg(coalesce(t.taux::text, ''), t.ttc) from private.rendus_de(p_f.boutique_id, p_f.commande_id) t where t.remboursement_id = p_remboursement_id),
      (select jsonb_object_agg(coalesce(q.taux::text, ''), q.reste) from places q)) as p
  )
  select jsonb_agg(jsonb_build_object('taux', q.taux, 'ttc', v.ttc,
           'ht', case when q.taux is null then v.ttc
                      else (round((q.du - q.reste + v.ttc) * 100.0 / (100 + q.taux)) - round((q.du - q.reste) * 100.0 / (100 + q.taux)))::bigint end) order by q.taux desc)
    from places q cross join parts cross join lateral (select (parts.p ->> coalesce(q.taux::text, ''))::bigint as ttc) v
   where v.ttc > 0;
$$;
revoke execute on function private.taux_de_l_avoir(public.factures, bigint, uuid) from public, anon, authenticated, service_role;

-- p_facture : celle que l'écran montrait. Un onglet resté ouvert annulait la facture refaite entre-temps.
create function public.gestion_faire_avoir(p_boutique_id uuid, p_numero text, p_remboursement_id uuid default null, p_motif text default null, p_facture text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_f       public.factures;
  v_a       public.factures;
  v_r       public.commande_remboursements;
  v_motif   text := nullif(btrim(regexp_replace(coalesce(p_motif, ''), '\s+', ' ', 'g')), '');
  v_solde   bigint;
  v_montant bigint;
  v_taux    jsonb;
  v_lignes  jsonb;
  v_entiere boolean;
  n         record;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, case when p_remboursement_id is null then '{proprietaire,admin,comptable}'::text[]
                                                               else '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}'::text[] end, null);
  select * into v_f from public.factures f where f.boutique_id = p_boutique_id and f.commande_id = v_c.id and f.genre = 'facture' and f.annulee_par is null for update;
  if not found then
    raise exception 'Cette commande n''a pas de facture en cours : rien à corriger' using errcode = 'check_violation', hint = 'sans_facture';
  elsif p_facture is not null and p_facture <> v_f.numero then
    raise exception 'La facture % n''est plus celle de cette commande : c''est la %. Relisez-la avant de la corriger', p_facture, v_f.numero using errcode = 'check_violation', hint = 'change';
  end if;
  select coalesce(sum(x.reste), 0) into v_solde from private.reste_de_facture(p_boutique_id, v_f.id) x;

  if p_remboursement_id is null then
    v_montant := v_solde;
    v_motif := coalesce(v_motif, case v_c.statut::text when 'annulee' then 'Commande annulée' when 'refusee' then 'Commande refusée à la livraison' end);
    if v_motif is null then
      raise exception 'Pourquoi cette facture est-elle annulée ? Le motif se lit sur l''avoir' using errcode = 'check_violation', hint = 'motif';
    end if;
  else
    select a.montant into v_montant from private.avoirs_a_faire(p_boutique_id, v_c.id) a where a.remboursement_id = p_remboursement_id and a.facture_id = v_f.id;
    if v_montant is null then
      raise exception 'Cet avoir est déjà fait, ou le remboursement a été repris' using errcode = 'check_violation', hint = 'change';
    end if;
    select * into v_r from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = p_remboursement_id;
    v_motif := coalesce(v_motif, case when exists (select 1 from public.commande_retours t where t.boutique_id = p_boutique_id and t.remboursement_id = v_r.id)
                                      then 'Retour du client' else 'Remboursement' end);
  end if;
  if char_length(v_motif) not between 2 and 200 then
    raise exception 'Le motif se lit sur l''avoir : entre 2 et 200 signes' using errcode = 'check_violation', hint = 'motif';
  end if;
  v_entiere := v_montant = v_solde;
  v_taux := private.taux_de_l_avoir(v_f, v_montant, p_remboursement_id);

  if v_montant = v_f.total_millimes then
    -- Toute la facture : ses lignes, telles quelles.
    v_lignes := v_f.contenu -> 'lignes';
  else
    -- Une ligne par taux : les pièces rendues à ce taux, ou « Remboursement ».
    select jsonb_agg(jsonb_build_object('genre', 'avoir', 'nom', coalesce(pieces.dit, case when p_remboursement_id is null then 'Solde de la facture ' || v_f.numero else 'Remboursement partiel' end),
                                        'taux', t.x -> 'taux', 'ht', t.x -> 'ht', 'ttc', t.x -> 'ttc') order by (t.x ->> 'taux')::integer desc) into v_lignes
      from jsonb_array_elements(v_taux) t(x)
      left join lateral (
        select string_agg(q.q || ' × ' || q.nom, ', ' order by q.nom) as dit from (
          select sum(rt.quantite) as q, l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', '') as nom
            from public.commande_retours rt join public.commande_lignes l on l.boutique_id = rt.boutique_id and l.id = rt.ligne_id
            left join private.tva_ventes(p_boutique_id, array[v_c.id]) tv on tv.ligne_id = l.id
           where rt.boutique_id = p_boutique_id and rt.remboursement_id = p_remboursement_id and v_r.commande_id = v_c.id
             and (t.x ->> 'taux' is null or tv.taux is not distinct from (t.x ->> 'taux')::smallint)
           group by l.id, l.produit_nom, l.variante_libelle) q) pieces on true;
  end if;

  select * into n from private.numero_de_facture(p_boutique_id, 'avoir');
  insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, origine_id, remboursement_id, motif, ht_millimes, total_millimes, emise_par, contenu)
  values (p_boutique_id, v_c.id, 'avoir', n.annee, n.rang, n.numero, v_f.id, p_remboursement_id, v_motif,
          (select sum((t.x ->> 'ht')::bigint) from jsonb_array_elements(v_taux) t(x)), v_montant, auth.uid(),
          jsonb_build_object('vendeur', v_f.contenu -> 'vendeur', 'client', v_f.contenu -> 'client', 'commande', v_f.contenu -> 'commande',
                             'facture', jsonb_build_object('numero', v_f.numero, 'emise_le', v_f.emise_le),
                             'lignes', v_lignes, 'taux', v_taux,
                             'rendu', case when v_r.id is not null then jsonb_build_object('mode', v_r.mode, 'le', v_r.created_at,
                                        'code', (select p.code from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = v_r.code_promo_id)) end,
                             'mention', v_f.contenu -> 'mention'))
  returning * into v_a;
  if v_entiere then
    update public.factures set annulee_par = v_a.id where boutique_id = p_boutique_id and id = v_f.id;
    -- Plus de facture ici : SkanFact, relié de nouveau, la fait à la livraison (sa ligne « annulée » l'en empêchait).
    delete from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.genre = 'facture' and e.etat = 'annule' and e.fait_le is null;
  end if;
  -- Annulée pour une erreur : celle que le client a ne vaut plus, la prochaine est à remettre.
  if p_remboursement_id is null then
    update public.commandes c set facture_remise_le = null, facture_remise_par = null
     where c.boutique_id = p_boutique_id and c.id = v_c.id and c.facture_remise_le is not null;
  end if;

  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
          left('Avoir ' || v_a.numero || ' fait : ' || private.montant_lisible(v_montant) || case when v_entiere then ', la facture ' || v_f.numero || ' est annulée' else ' sur la facture ' || v_f.numero end || ' (' || v_motif || ').', 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, case when v_entiere then 'facture.annulee' else 'facture.avoir' end, v_a.numero, null,
    jsonb_build_object('commande', v_c.numero, 'facture', v_f.numero, 'total_millimes', v_montant, 'motif', v_motif));
  return jsonb_build_object('numero', v_a.numero, 'facture', v_f.numero, 'entiere', v_entiere);
end;
$$;
comment on function public.gestion_faire_avoir(uuid, text, uuid, text, text) is 'Fait un avoir sur la facture en cours d''une commande : pour un remboursement, ou pour l''annuler tout entière (direction et comptabilité).';
revoke execute on function public.gestion_faire_avoir(uuid, text, uuid, text, text) from public, anon;
grant  execute on function public.gestion_faire_avoir(uuid, text, uuid, text, text) to authenticated;

-- Envoyée au client (l'e-mail est parti) : elle n'est plus « à remettre ».
create function public.gestion_facture_envoyee(p_boutique_id uuid, p_facture text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c uuid;
  v_f public.factures;
  v_a text := btrim(coalesce(p_email, ''));
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}');
  if char_length(v_a) > 254 or v_a !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'Cette adresse e-mail n''est pas complète' using errcode = 'check_violation', hint = 'email';
  end if;
  -- La commande d'abord, comme la faire et faire l'avoir : dans l'autre sens, les deux gestes s'attendaient l'un l'autre.
  select c.id into v_c from public.factures f join public.commandes c on c.boutique_id = f.boutique_id and c.id = f.commande_id
   where f.boutique_id = p_boutique_id and f.numero = p_facture and private.a_ma_portee(c.boutique_id, c.lieu_id) for update of c;
  if not found then raise exception 'Facture introuvable : %', p_facture using errcode = 'no_data_found', hint = 'facture'; end if;
  select f.* into v_f from public.factures f where f.boutique_id = p_boutique_id and f.numero = p_facture;
  update public.factures set envoyee_le = now(), envoyee_a = v_a where boutique_id = p_boutique_id and id = v_f.id;
  update public.commandes c set facture_remise_le = now(), facture_remise_par = auth.uid()
   where c.boutique_id = p_boutique_id and c.id = v_c and c.facturation is not null and c.facture_remise_le is null and v_f.genre = 'facture' and v_f.annulee_par is null;
  -- À qui, sans l'écrire en entier : une facture partie chez quelqu'un d'autre se retrouve.
  perform private.console_trace(auth.uid(), p_boutique_id, 'facture.envoyee', v_f.numero, null, jsonb_build_object('a', private.masquer_adresse(v_a)));
end;
$$;
revoke execute on function public.gestion_facture_envoyee(uuid, text, text) from public, anon;
grant  execute on function public.gestion_facture_envoyee(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Ce que l'équipe en lit
-- ---------------------------------------------------------------------
create function private.facture_dite(p_f public.factures)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('numero', p_f.numero, 'genre', p_f.genre, 'emise_le', p_f.emise_le, 'total_millimes', p_f.total_millimes, 'ht_millimes', p_f.ht_millimes, 'timbre_millimes', p_f.timbre_millimes,
    'client', p_f.contenu #>> '{client,nom}', 'motif', p_f.motif, 'jeton', p_f.jeton, 'envoyee_le', p_f.envoyee_le, 'envoyee_a', p_f.envoyee_a,
    'annulee_par', (select a.numero from public.factures a where a.boutique_id = p_f.boutique_id and a.id = p_f.annulee_par),
    'facture', (select o.numero from public.factures o where o.boutique_id = p_f.boutique_id and o.id = p_f.origine_id));
$$;
revoke execute on function private.facture_dite(public.factures) from public, anon, authenticated, service_role;

-- La carte « Facture » d'une commande.
create function public.gestion_facture_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then
    raise exception 'Commande introuvable : %', p_numero using errcode = 'no_data_found', hint = 'commande';
  end if;
  return jsonb_build_object(
    'en_cours', private.facture_en_cours(p_boutique_id, v_c.id),
    'empechee', private.facture_empechee(v_c),
    'tout_rendu', private.tout_rendu(v_c),
    'manque', to_jsonb(private.vendeur_incomplet(p_boutique_id)),
    'sans_tva', not exists (select 1 from private.lignes_de_facture(v_c) l where l.taux is not null),
    'timbre_millimes', coalesce((private.reglage(p_boutique_id, 'facture.timbre_millimes') #>> '{}')::bigint, 0),
    'client', private.client_de_facture(v_c),
    -- Connu comme société, et la commande ne le dit pas : la boîte demande au nom de qui.
    'societe_connue', private.societe_connue(v_c),
    'documents', coalesce((select jsonb_agg(private.facture_dite(f) order by f.emise_le, f.genre desc, f.rang) from public.factures f where f.boutique_id = p_boutique_id and f.commande_id = v_c.id), '[]'::jsonb),
    'a_faire', coalesce((select jsonb_agg(jsonb_build_object('remboursement_id', a.remboursement_id, 'montant_millimes', a.montant, 'le', a.le, 'raison', a.raison,
                                   'mode', (select r.mode from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = a.remboursement_id)) order by a.le)
                           from private.avoirs_a_faire(p_boutique_id, v_c.id) a), '[]'::jsonb));
end;
$$;

-- L'adresse où écrire au client d'une commande : son compte, sa fiche, la commande (comme la file des e-mails).
create function private.email_de_commande(p_c public.commandes)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(u.email), '') from public.clients cl join auth.users u on u.id = cl.user_id where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id),
                  (select nullif(btrim(cl.email), '') from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id),
                  nullif(btrim(p_c.contact_email), ''));
$$;
revoke execute on function private.email_de_commande(public.commandes) from public, anon, authenticated, service_role;
comment on function public.gestion_facture_commande(uuid, text) is 'La facture simple d''une commande : faite ou pas, ce qui l''empêche, à quel nom, ses documents, les avoirs qui manquent.';
revoke execute on function public.gestion_facture_commande(uuid, text) from public, anon;
grant  execute on function public.gestion_facture_commande(uuid, text) to authenticated;

-- Le document entier, à imprimer ; et ce que le client en lit par son lien.
create function private.document_de_facture(p_f public.factures)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.facture_dite(p_f) || jsonb_build_object('contenu', p_f.contenu, 'commande', p_f.contenu #>> '{commande,numero}',
    'avoirs', coalesce((select jsonb_agg(jsonb_build_object('numero', a.numero, 'emise_le', a.emise_le, 'total_millimes', a.total_millimes, 'jeton', a.jeton) order by a.rang)
                          from public.factures a where a.boutique_id = p_f.boutique_id and a.origine_id = p_f.id), '[]'::jsonb),
    'jeton_facture', (select o.jeton from public.factures o where o.boutique_id = p_f.boutique_id and o.id = p_f.origine_id));
$$;
revoke execute on function private.document_de_facture(public.factures) from public, anon, authenticated, service_role;

create function public.gestion_facture(p_boutique_id uuid, p_facture text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return (select private.document_de_facture(f) || jsonb_build_object('email', private.email_de_commande(c), 'telephone', nullif(c.contact_telephone, ''),
                   'vitrine_ouverte', (select b.statut = 'active' from plateforme.boutiques b where b.id = p_boutique_id),
                   'hote', (select h.hote from plateforme.domaines h where h.boutique_id = p_boutique_id and h.principal))
            from public.factures f join public.commandes c on c.boutique_id = f.boutique_id and c.id = f.commande_id
           where f.boutique_id = p_boutique_id and f.numero = p_facture and private.a_ma_portee(c.boutique_id, c.lieu_id));
end;
$$;
comment on function public.gestion_facture(uuid, text) is 'Une facture ou un avoir, entier, tel qu''il a été fait.';
revoke execute on function public.gestion_facture(uuid, text) from public, anon;
grant  execute on function public.gestion_facture(uuid, text) to authenticated;

-- Le registre : la direction, la comptabilité, la lecture.
create function public.gestion_factures(p_boutique_id uuid, p_mois date default null, p_recherche text default null, p_limite integer default 50, p_decalage integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debut timestamptz := case when p_mois is not null then date_trunc('month', p_mois)::timestamp at time zone 'Africa/Tunis' end;
  v_fin   timestamptz := case when p_mois is not null then (date_trunc('month', p_mois) + interval '1 month')::timestamp at time zone 'Africa/Tunis' end;
  v_mot   text := nullif(lower(btrim(coalesce(p_recherche, ''))), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  return (
    with toutes as (
      select f.* from public.factures f
       where f.boutique_id = p_boutique_id and (v_debut is null or (f.emise_le >= v_debut and f.emise_le < v_fin))
         and (v_mot is null or strpos(lower(f.numero), v_mot) > 0 or strpos(lower(f.contenu #>> '{commande,numero}'), v_mot) > 0 or strpos(lower(coalesce(f.contenu #>> '{client,nom}', '')), v_mot) > 0
              or strpos(lower(coalesce(f.contenu #>> '{client,matricule_fiscal}', '')), v_mot) > 0)
    ), page as (
      select f.id, f.emise_le, f.rang, f.genre, private.facture_dite(f) || jsonb_build_object('commande', f.contenu #>> '{commande,numero}', 'matricule_fiscal', f.contenu #>> '{client,matricule_fiscal}') as j
        from toutes f order by f.emise_le desc, f.rang desc, f.id limit least(greatest(coalesce(p_limite, 50), 1), 200) offset greatest(coalesce(p_decalage, 0), 0)
    )
    select jsonb_build_object(
      'nombre', (select count(*) from toutes),
      'factures', (select count(*) from toutes where genre = 'facture'),
      'avoirs', (select count(*) from toutes where genre = 'avoir'),
      -- Un avoir se retire.
      'ht_millimes', (select coalesce(sum(case genre when 'avoir' then -ht_millimes else ht_millimes end), 0) from toutes),
      'total_millimes', (select coalesce(sum(case genre when 'avoir' then -total_millimes else total_millimes end), 0) from toutes),
      'timbre_millimes', (select coalesce(sum(timbre_millimes), 0) from toutes),
      'documents', (select coalesce(jsonb_agg(p.j order by p.emise_le desc, p.rang desc, p.id), '[]'::jsonb) from page p),
      'mois', (select coalesce(jsonb_agg(to_char(m.m, 'YYYY-MM') order by m.m desc), '[]'::jsonb)
                 from (select distinct date_trunc('month', f.emise_le at time zone 'Africa/Tunis') as m from public.factures f where f.boutique_id = p_boutique_id) m),
      'a_faire', (select coalesce(jsonb_agg(jsonb_build_object('commande', c.numero, 'facture', f.numero, 'client', f.contenu #>> '{client,nom}', 'montant_millimes', a.montant, 'le', a.le, 'raison', a.raison) order by a.le), '[]'::jsonb)
                    from private.avoirs_a_faire(p_boutique_id) a
                    join public.commandes c on c.boutique_id = p_boutique_id and c.id = a.commande_id
                    join public.factures f on f.boutique_id = p_boutique_id and f.id = a.facture_id)));
end;
$$;
comment on function public.gestion_factures(uuid, date, text, integer, integer) is 'Le registre des factures et des avoirs faits ici, par mois ; et les avoirs qui manquent.';
revoke execute on function public.gestion_factures(uuid, date, text, integer, integer) from public, anon;
grant  execute on function public.gestion_factures(uuid, date, text, integer, integer) to authenticated;

-- Pour le comptable : une ligne par document et par taux.
create function public.gestion_export_factures(p_boutique_id uuid, p_du date, p_au date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select coalesce(jsonb_agg(jsonb_build_object(
           'date', (f.emise_le at time zone 'Africa/Tunis')::date, 'genre', f.genre, 'numero', f.numero, 'facture', (select o.numero from public.factures o where o.boutique_id = f.boutique_id and o.id = f.origine_id),
           'commande', f.contenu #>> '{commande,numero}', 'nom', f.contenu #>> '{client,nom}', 'matricule_fiscal', f.contenu #>> '{client,matricule_fiscal}',
           'taux', nullif(t.x ->> 'taux', '')::smallint, 'ht', s.signe * (t.x ->> 'ht')::bigint, 'tva', s.signe * ((t.x ->> 'ttc')::bigint - (t.x ->> 'ht')::bigint), 'ttc', s.signe * (t.x ->> 'ttc')::bigint,
           -- Le timbre, une fois par facture : sur sa première ligne.
           'timbre', case when t.rang = 1 then f.timbre_millimes else 0 end, 'motif', f.motif)
         order by f.emise_le, f.genre desc, f.rang, t.rang), '[]'::jsonb) into v_lignes
    from public.factures f
    cross join lateral (select case f.genre when 'avoir' then -1 else 1 end as signe) s
    cross join lateral jsonb_array_elements(f.contenu -> 'taux') with ordinality t(x, rang)
   where f.boutique_id = p_boutique_id
     and f.emise_le >= (select b.v_debut from private.bornes_periode(p_du, p_au) b) and f.emise_le < (select b.v_fin from private.bornes_periode(p_du, p_au) b);
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.factures', null, null, jsonb_build_object('lignes', jsonb_array_length(v_lignes), 'du', p_du, 'au', p_au));
  return v_lignes;
end;
$$;
comment on function public.gestion_export_factures(uuid, date, date) is 'Les factures et avoirs d''une période, une ligne par taux de TVA, pour le comptable.';
revoke execute on function public.gestion_export_factures(uuid, date, date) from public, anon;
grant  execute on function public.gestion_export_factures(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Ce que le client en lit
-- ---------------------------------------------------------------------
create function public.facture_par_lien(p_boutique_id uuid, p_jeton text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.document_de_facture(f) - '{envoyee_a,envoyee_le}'::text[] from public.factures f where f.boutique_id = p_boutique_id and f.jeton = p_jeton;
$$;
comment on function public.facture_par_lien(uuid, text) is 'Le document qu''ouvre un lien /facture/<jeton> ; au serveur seul.';
revoke execute on function public.facture_par_lien(uuid, text) from public, anon, authenticated;
grant  execute on function public.facture_par_lien(uuid, text) to service_role;

create function public.facture_courriel(p_boutique_id uuid, p_facture text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.document_de_facture(f) || jsonb_build_object('nom', c.contact_nom, 'email', private.email_de_commande(c),
           'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'ouverte', b.statut = 'active'))
    from public.factures f
    join public.commandes c on c.boutique_id = f.boutique_id and c.id = f.commande_id
    join plateforme.boutiques b on b.id = f.boutique_id
   where f.boutique_id = p_boutique_id and f.numero = p_facture;
$$;
comment on function public.facture_courriel(uuid, text) is 'De quoi envoyer une facture à son client par e-mail ; au serveur seul.';
revoke execute on function public.facture_courriel(uuid, text) from public, anon, authenticated;
grant  execute on function public.facture_courriel(uuid, text) to service_role;

-- Sur sa commande : demandée au nom d'une société, faite, remise ; et les documents, avec leur lien.
create or replace function private.facture_pour_acheteur(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select f.numero, f.contenu #>> '{client,nom}' as nom, (f.contenu #>> '{client,societe}')::boolean as societe,
           jsonb_agg(jsonb_build_object('numero', x.numero, 'genre', x.genre, 'le', x.emise_le, 'total_millimes', x.total_millimes, 'annulee', x.annulee_par is not null, 'jeton', x.jeton) order by x.emise_le, x.genre desc, x.rang) as documents
      from (select 1) u
      left join public.factures f on f.boutique_id = p_c.boutique_id and f.commande_id = p_c.id and f.genre = 'facture' and f.annulee_par is null
      join public.factures x on x.boutique_id = p_c.boutique_id and x.commande_id = p_c.id
     group by 1, 2, 3
  )
  select case
    when d.documents is not null then
      -- Annulée ici, puis faite chez SkanFact (relié depuis) : c'est celle-là, la bonne.
      jsonb_build_object('societe', case when d.societe or (d.numero is null and x.numero is not null) then coalesce(d.nom, p_c.facturation ->> 'raison_sociale') end,
        'remise_le', p_c.facture_remise_le, 'numero', coalesce(d.numero, x.numero), 'documents', d.documents)
    -- Un échange sans écart n'en a pas : celle d'origine tient.
    -- Tout rendu avant la facture : la boutique ne la fera plus, « la boutique vous la remet » ne tenait plus.
    when p_c.facturation is not null and p_c.statut not in ('annulee', 'refusee') and not (p_c.echange_de is not null and p_c.total_millimes = 0)
         and (p_c.facture_remise_le is not null or x.numero is not null or not private.tout_rendu(p_c)) then
      jsonb_build_object('societe', p_c.facturation ->> 'raison_sociale', 'remise_le', p_c.facture_remise_le,
        'numero', x.numero) end
    from (select (select e.reponse #>> '{facture,numero}' from public.skanfact_envois e
                   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.genre = 'facture' and e.etat = 'fait' limit 1) as numero) x left join d on true;
$$;

-- « À remettre » : seulement celle qu'une société a demandée. Tout rendu et l'avoir fait, il n'y en a plus : le rappel
-- restait au tableau du jour, sans bouton pour l'éteindre.
create or replace function private.facture_a_remettre(p_c public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_c.statut = 'livree' and p_c.facturation is not null and p_c.facture_remise_le is null and p_c.livree_at > now() - interval '60 days' and private.facture_pour_acheteur(p_c) is not null
     and (private.facture_en_cours(p_c.boutique_id, p_c.id) is not null or not private.tout_rendu(p_c)
          or exists (select 1 from public.skanfact_envois e where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.genre = 'facture' and e.etat = 'fait'));
$$;

-- Le suivi sans compte (numéro et téléphone) dit la facture, jamais son lien : elle porte une adresse et un matricule.
create function private.sans_lien_de_facture(p_commande jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_commande #> '{facture,documents}') = 'array'
              then jsonb_set(p_commande, '{facture,documents}', (select coalesce(jsonb_agg(d.x - 'jeton'), '[]'::jsonb) from jsonb_array_elements(p_commande #> '{facture,documents}') d(x)))
              else p_commande end;
$$;
revoke execute on function private.sans_lien_de_facture(jsonb) from public, anon, authenticated, service_role;
select pg_temp.retouche('public.suivre_commande(uuid, text, text)',
  $a$return private.commande_pour_acheteur(p_boutique_id, v_id);$a$,
  $b$return private.sans_lien_de_facture(private.commande_pour_acheteur(p_boutique_id, v_id));$b$);

-- ---------------------------------------------------------------------
-- 7. Une commande facturée ne bouge plus ; et jamais deux factures
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.change_telephone(public.commandes, text, boolean)',
  $a$exists (select 1 from public.skanfact_envois s
                        where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null))$a$,
  $b$private.deja_facturee(p_c.boutique_id, p_c.id)$b$);
select pg_temp.retouche('private.commande_incorrigeable(public.commandes)',
  $a$exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id
                  and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null))$a$,
  $b$private.deja_facturee(p_c.boutique_id, p_c.id)$b$);
select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint)',
  $a$exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null))$a$,
  $b$private.deja_facturee(p_boutique_id, v_c.id)$b$);
select pg_temp.retouche('public.gestion_modifier_contact(uuid, text, jsonb)',
  $a$exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
       and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null))$a$,
  $b$private.deja_facturee(p_boutique_id, v_c.id)$b$);
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
  $a$exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null))$a$,
  $b$private.deja_facturee(p_boutique_id, v_c.id)$b$);
select pg_temp.retouche('private.vente_a_garder(public.commandes)',
  $a$      or exists (select 1 from public.skanfact_envois e$a$,
  $b$      or exists (select 1 from public.factures f where f.boutique_id = c.boutique_id and f.commande_id = c.id)
      or exists (select 1 from public.skanfact_envois e$b$);
-- Une pièce reçue en échange : ce qui est rendu se partage dans l'ordre entre l'échange et les ventes d'avant. Défaire un
-- retour déplace la part de ceux qui le suivent : si l'un d'eux a son avoir, il aurait deux avoirs pour le même argent, ou
-- un bout sans avoir. On compare les parts avec et sans lui, sur toute la chaîne ; si aucune ne bouge, rien ne l'empêche.
-- p_skanfact : aussi les avoirs mis en file là-bas, quand le reste du même argent se porte ici.
create function private.avoir_fait_apres(p_boutique_id uuid, p_commande_id uuid, p_remboursement_id uuid, p_skanfact boolean default true)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with faits as (
    select f.commande_id, f.remboursement_id from private.chaine_d_echange(p_boutique_id, p_commande_id) k
      join public.factures f on f.boutique_id = p_boutique_id and f.commande_id = k.commande_id and f.genre = 'avoir' and f.remboursement_id is not null
    union
    select s.commande_id, s.remboursement_id from private.chaine_d_echange(p_boutique_id, p_commande_id) k
      join public.skanfact_envois s on s.boutique_id = p_boutique_id and s.commande_id = k.commande_id and s.genre = 'retour' and s.etat <> 'annule'
      join public.commande_remboursements r on r.boutique_id = p_boutique_id and r.id = s.remboursement_id
     where p_skanfact and private.porte_chez_skanfact(p_boutique_id, r.id) < r.montant_millimes
  )
  select exists (select 1 from faits f where f.remboursement_id <> p_remboursement_id
     and coalesce((select x.part from private.parts_rendues(p_boutique_id, f.commande_id) x where x.remboursement_id = f.remboursement_id), 0)
         <> coalesce((select x.part from private.parts_rendues(p_boutique_id, f.commande_id, p_remboursement_id) x where x.remboursement_id = f.remboursement_id), 0));
$$;
revoke execute on function private.avoir_fait_apres(uuid, uuid, uuid, boolean) from public, anon, authenticated, service_role;
select pg_temp.retouche('private.retour_a_annuler(uuid, public.commandes)',
  $a$  elsif r.code_promo_id is not null and exists ($a$,
  $b$  elsif exists (select 1 from public.factures f where f.boutique_id = p_boutique_id and f.remboursement_id = r.id) then
    v_raison := 'Son avoir est déjà fait sur la facture.';
  elsif private.avoir_fait_apres(p_boutique_id, p_commande.id, r.id) then
    v_raison := 'Un avoir est déjà fait pour de l''argent rendu après ce retour : l''annuler changerait sa part.';
  -- La pièce est revenue avec un échange, annulé depuis : sans ce retour, le client l'aurait de nouveau, l'écart déjà rendu.
  elsif exists (select 1 from public.commande_retours t where t.boutique_id = p_boutique_id and t.remboursement_id = r.id and t.created_at < r.created_at) then
    v_raison := 'Il vient d''un échange annulé.';
  elsif r.code_promo_id is not null and exists ($b$);
-- Facturée, elle est confirmée ; et une facture faite après la livraison dit « livrée le », « payée » : ces gestes ne se
-- défont qu'une fois la facture annulée.
select pg_temp.retouche('private.geste_a_defaire(uuid, public.commandes)',
  $a$  elsif p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then$a$,
  $b$  elsif e.statut_apres in ('confirmee', 'livree') and exists (
          select 1 from public.factures f where f.boutique_id = p_boutique_id and f.commande_id = p_commande.id and f.genre = 'facture'
             and f.annulee_par is null and (e.statut_apres = 'confirmee' or f.contenu #>> '{commande,livree_le}' is not null)) then
    v_raison := 'Sa facture est faite : annulez-la d''abord par un avoir.';
  elsif e.statut_apres = 'livree' and exists (
          select 1 from public.commande_remboursements x join public.factures f on f.boutique_id = x.boutique_id and f.remboursement_id = x.id
           where x.boutique_id = p_boutique_id and x.echange_id = p_commande.id) then
    v_raison := 'L''avoir de l''écart rendu est déjà fait sur la facture d''origine.';
  elsif e.statut_apres = 'livree' and exists (
          select 1 from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.echange_id = p_commande.id and x.montant_millimes > 0
             and private.avoir_fait_apres(p_boutique_id, p_commande.echange_de, x.id)) then
    v_raison := 'Un avoir est déjà fait pour de l''argent rendu après cet échange.';
  elsif p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then$b$);
select pg_temp.retouche('private.echange_efface(public.commandes)',
  $a$    return 'L''avoir de l''écart rendu est déjà parti chez SkanFact.';
  end if;$a$,
  $b$    return 'L''avoir de l''écart rendu est déjà parti chez SkanFact.';
  end if;
  if exists (select 1 from public.commande_remboursements x join public.factures f on f.boutique_id = x.boutique_id and f.remboursement_id = x.id
              where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id) then
    return 'L''avoir de l''écart rendu est déjà fait sur la facture.';
  end if;
  -- (jamais remis : ses suivants n'ont pas d'avoir ici, private.part_en_suspens ; et l'argent n'est pas sorti, il s'efface)
  if exists (select 1 from public.commande_remboursements x where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id and x.montant_millimes > 0
                and private.avoir_fait_apres(p_e.boutique_id, p_e.echange_de, x.id, p_e.livree_at is not null)) then
    return 'Un avoir est déjà fait pour de l''argent rendu après cet échange.';
  end if;$b$);
select pg_temp.retouche('public.gestion_regler_facturation(uuid, text, jsonb)',
  $a$  v_f := case when$a$,
  $b$  if private.facture_en_cours(p_boutique_id, v_commande.id) is not null then
    raise exception 'La facture % est faite : annulez-la par un avoir, puis refaites-la au bon nom', private.facture_en_cours(p_boutique_id, v_commande.id)
      using errcode = 'check_violation', hint = 'facturee';
  end if;
  v_f := case when$b$);
select pg_temp.retouche('public.vitrine_demander_facture(uuid, text, text, jsonb)',
  $a$     and c.facturation is null and$a$,
  $b$     and c.facturation is null and private.facture_en_cours(c.boutique_id, c.id) is null and$b$);
-- Faite ici, elle ne part pas en plus chez SkanFact (la boutique l'a relié depuis) ; ses paiements et ses avoirs non plus.
select pg_temp.retouche('private.skanfact_mettre(uuid, uuid, text, text, uuid, text)',
  $a$   where c.boutique_id = p_boutique_id$a$,
  $b$   where c.boutique_id = p_boutique_id and private.facture_en_cours(p_boutique_id, p_commande_id) is null$b$);
-- Un refus défait remettait en file la facture qu'il avait annulée, même faite ici depuis.
select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$and s.genre = 'facture' and s.etat = 'annule' and s.fait_le is null$a$,
  $b$and s.genre = 'facture' and s.etat = 'annule' and s.fait_le is null and private.facture_en_cours(p_boutique_id, v_c.id) is null$b$);
-- Et à la porte de sortie : rien ne part pour une commande facturée ici.
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$and e.prochain_essai <= now() and (p_numero is null or k.numero = p_numero)$a$,
  $b$and e.prochain_essai <= now() and (p_numero is null or k.numero = p_numero) and private.facture_en_cours(e.boutique_id, e.commande_id) is null$b$,
  -- Un avoir qui n'est pas le prix de ses pièces (l'écart d'un échange, un geste) : aux taux de la TVA du mois.
  $a$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,$a$,
  $b$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,
                                   'taux', (select jsonb_agg(jsonb_build_object('tva', t.taux::text, 'montant', t.ttc) order by t.taux desc)
                                              from private.rendus_de(e.boutique_id, e.commande_id) t where t.remboursement_id = r.id),$b$);
-- L'échange facturé là-bas, la vente d'origine ici : la part de celle-ci a son avoir ici, elle ne part pas en plus.
select pg_temp.retouche('private.skanfact_avoir_client(public.commandes, uuid, bigint, text)',
  -- La part d'un échange : la même qu'ici et que dans la TVA du mois (la pièce rapportée seule ne rend pas la livraison).
  $a$        v_part := least(v_reste, greatest(0, k.total_millimes - coalesce((
          select sum(coalesce(s.montant_millimes, r.montant_millimes)) from public.skanfact_envois s
            join public.commande_remboursements r on r.boutique_id = s.boutique_id and r.id = s.remboursement_id
           where s.boutique_id = k.boutique_id and s.commande_id = k.id and s.genre = 'retour' and s.etat <> 'annule'), 0)));$a$,
  -- Tout ce qui lui revient jusqu'ici, moins ce que les autres retours y ont déjà porté : l'un d'eux, noté avant que
  -- l'échange ait sa facture, est allé en entier sur la vente d'origine.
  $b$        v_part := least(v_reste, greatest(0, coalesce((
          select sum(y.part) from private.parts_rendues(k.boutique_id, k.id) x
            join private.parts_rendues(k.boutique_id, k.id) y on (y.le, y.remboursement_id) <= (x.le, x.remboursement_id)
           where x.remboursement_id = p_remboursement_id), 0) - coalesce((
          select sum(coalesce(s.montant_millimes, r.montant_millimes)) from public.skanfact_envois s
            join public.commande_remboursements r on r.boutique_id = s.boutique_id and r.id = s.remboursement_id
           where s.boutique_id = k.boutique_id and s.commande_id = k.id and s.genre = 'retour' and s.etat <> 'annule' and r.id <> p_remboursement_id), 0)));$b$,
  $a$    if k.echange_de is null then exit; end if;$a$,
  $b$    if private.facture_en_cours(k.boutique_id, k.id) is not null then
      v_reste := greatest(v_reste - coalesce((select sum(x.part) from private.parts_rendues(k.boutique_id, k.id) x where x.remboursement_id = p_remboursement_id), 0), 0);
    end if;
    if k.echange_de is null then exit; end if;$b$);
select pg_temp.retouche('public.gestion_skanfact_facturer(uuid, text)',
  $a$  if v_k.echange_de is not null and$a$,
  $b$  if private.facture_en_cours(p_boutique_id, v_k.id) is not null then
    raise exception 'La facture % de cette commande est déjà faite ici', private.facture_en_cours(p_boutique_id, v_k.id) using errcode = 'check_violation', hint = 'facturee';
  end if;
  if private.tout_rendu(v_k) then
    raise exception '%', private.dit_facture_empechee('rembourse') using errcode = 'check_violation', hint = 'rembourse';
  end if;
  if v_k.echange_de is not null and$b$,
  $a$    raise exception 'Un échange sans écart de prix ne se facture pas : la facture d''origine tient' using$a$,
  $b$    raise exception '%', private.dit_facture_empechee('echange') using$b$,
  -- Reliée à une autre entreprise SkanFact, ses avoirs et ses paiements jamais partis étaient « annulés » : leur clé restait
  -- prise, ils ne repartaient pas avec la facture. Retirés, ils se remettent en file juste après.
  $a$  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'facture', v_k.numero);$a$,
  $b$  delete from public.skanfact_envois e
   where e.boutique_id = p_boutique_id and e.commande_id = v_k.id and e.etat = 'annule' and e.fait_le is null
     and ((e.genre = 'retour' and e.remboursement_id is not null) or (e.genre = 'paiement' and (e.cle = 'avoir' or e.cle like 'reglement-%')));
  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'facture', v_k.numero);$b$,
  -- L'argent déjà rendu part avec elle, en avoirs : SkanFact gardait la vente entière. Sauf ce qu'un avoir y porte déjà,
  -- sur la vente d'origine ou sur l'échange : le même argent n'en a pas deux.
  $a$  perform private.skanfact_reglements(p_boutique_id, v_k.id);$a$,
  $b$  perform private.skanfact_reglements(p_boutique_id, v_k.id);
  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'retour', 'retour-' || x.remboursement_id::text, null, 'Remboursé avant la facture')
     from private.parts_rendues(p_boutique_id, v_k.id) x join public.commande_remboursements r on r.boutique_id = p_boutique_id and r.id = x.remboursement_id
    where least(x.part, r.montant_millimes - private.porte_chez_skanfact(p_boutique_id, r.id, v_k.id)) > 0;
  update public.skanfact_envois s set remboursement_id = r.id, montant_millimes = case when y.part <> r.montant_millimes then y.part end
    from private.parts_rendues(p_boutique_id, v_k.id) x join public.commande_remboursements r on r.boutique_id = p_boutique_id and r.id = x.remboursement_id
    cross join lateral (select least(x.part, r.montant_millimes - private.porte_chez_skanfact(p_boutique_id, r.id, v_k.id)) as part) y
   where s.boutique_id = p_boutique_id and s.commande_id = v_k.id and s.genre = 'retour' and s.cle = 'retour-' || r.id::text and s.remboursement_id is null;$b$);
-- Dans son compte, « Demander une facture » : plus quand tout lui a été rendu, la boutique ne peut plus la faire.
select pg_temp.retouche('private.compte_de_commande(public.commandes)',
  $a$'code_promo', p_c.code_promo,$a$,
  $b$'code_promo', p_c.code_promo, 'tout_rendu', private.tout_rendu(p_c),$b$);
-- « Avant la connexion, pas facturées » : ni celles faites ici, ni celles toutes rendues, ni un échange sans écart.
select pg_temp.retouche('public.gestion_skanfact(uuid)',
  $a$                                    and e.genre = 'facture' and e.etat <> 'annule')$a$,
  $b$                                    and e.genre = 'facture' and e.etat <> 'annule')
                   and private.facture_en_cours(k.boutique_id, k.id) is null
                   and k.total_millimes + private.regle_par_avoir(k) > 0 and not private.tout_rendu(k)$b$);

-- ---------------------------------------------------------------------
-- 8. L'export de la boutique, et son départ
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.export_tables()', $a$commande_reprises,$a$, $b$commande_reprises,factures,$b$);
select pg_temp.retouche('private.export_ecarte()', $a$compteurs_commandes,$a$, $b$compteurs_commandes,compteurs_factures,$b$);
select pg_temp.retouche('public.console_effacer_boutique(uuid, uuid, text, text, boolean)',
  $a$           (select e.reponse #>> '{facture,numero}' from public.skanfact_envois e
             where e.boutique_id = c.boutique_id and e.commande_id = c.id and e.genre = 'facture' and e.etat = 'fait' order by e.fait_le desc limit 1),$a$,
  $b$           coalesce((select string_agg(f.numero, ', ' order by f.emise_le, f.rang) from public.factures f where f.boutique_id = c.boutique_id and f.commande_id = c.id),
             (select e.reponse #>> '{facture,numero}' from public.skanfact_envois e
               where e.boutique_id = c.boutique_id and e.commande_id = c.id and e.genre = 'facture' and e.etat = 'fait' order by e.fait_le desc limit 1)),$b$);

-- ---------------------------------------------------------------------
-- 9. Une boutique copiée, une démonstration rafraîchie
-- ---------------------------------------------------------------------
-- La mention d'une boutique (son RIB, son régime fiscal) ne passe pas à celle qu'on crée à partir d'elle.
select pg_temp.retouche('public.console_cloner_configuration(uuid, uuid, uuid)',
  $a$'^(legal|contact|pub|retrait|paiement)\.'$a$, $b$'^(legal|contact|pub|retrait|paiement|facture)\.'$b$);
-- Une démonstration avance ses commandes chaque nuit : une facture faite pour la montrer finissait datée d'avant sa vente.
select pg_temp.retouche('private.demonstration_avancer(uuid, integer)',
  $a$    execute format('update public.%I set %s where boutique_id = $3', t.tab, t.regles) using d, auj, p_boutique_id;
  end loop;$a$,
  $b$    execute format('update public.%I set %s where boutique_id = $3', t.tab, t.regles) using d, auj, p_boutique_id;
  end loop;
  -- Les factures : leur date, et celles qu'elles portent. (le numéro reste)
  perform set_config('skanecom.demonstration_avance', 'on', true);
  update public.factures f set emise_le = least(f.emise_le + d, now()), envoyee_le = least(f.envoyee_le + d, now()),
         contenu = (select f.contenu || coalesce(jsonb_object_agg(x.cle, x.v), '{}') from (
                      select g.cle, (f.contenu -> g.cle) || jsonb_object_agg(g.date, least((f.contenu -> g.cle ->> g.date)::timestamptz + d, now())) as v
                        from (values ('commande', 'cree_le'), ('commande', 'livree_le'), ('facture', 'emise_le'), ('rendu', 'le')) g(cle, date)
                       where jsonb_typeof(f.contenu -> g.cle -> g.date) = 'string' group by g.cle) x)
                   -- Ce qui est prévu avance tout simplement, comme sur la commande.
                   || case when f.contenu #>> '{paiement,reglement,echeance_le}' is null then '{}'
                           else jsonb_build_object('paiement', jsonb_set(f.contenu -> 'paiement', '{reglement,echeance_le}', to_jsonb((f.contenu #>> '{paiement,reglement,echeance_le}')::date + p_jours))) end
   where f.boutique_id = p_boutique_id;
  perform set_config('skanecom.demonstration_avance', '', true);$b$);
