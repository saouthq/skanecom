-- =====================================================================
-- SkanEcom — PAYER PAR CHÈQUE OU VIREMENT, À ÉCHÉANCE (alpha, Mourad, N030)
-- =====================================================================
--
-- « La moitié de mes ventes aux entreprises, c'est chèque ou virement, à
-- échéance. » La boutique ne connaissait que l'argent du livreur : une
-- commande à trente jours s'imprimait « à encaisser », et comptait comme
-- encaissée le jour de sa livraison.
--
-- LE RÉGLAGE paiement.echeance (module comptes_pro), ÉTEINT au départ : une
-- boutique existante ne change pas. Allumé, pour un client dont le compte
-- professionnel est ouvert :
--
--   · une commande porte un moyen (espèces, chèque, virement) et une échéance
--     (comptant, 30 ou 60 jours, une date). Elle passe en mode « echeance » :
--     ni le bordereau, ni le livreur, ni « argent des livreurs » ne la
--     réclament. « Espèces, comptant » reste le paiement à la livraison ;
--   · LES CONDITIONS DU CLIENT (sur son compte professionnel) s'appliquent
--     d'office, en ligne comme au téléphone. Les autres, la direction les
--     accorde commande par commande ;
--   · les jours courent DE LA LIVRAISON : rien n'est dû avant. La date se pose
--     toute seule quand la commande est livrée, et s'en va si on défait ;
--   · LES RÈGLEMENTS se notent (moyen, montant, date, numéro du chèque ou du
--     virement) sur une ou plusieurs commandes du même client, en une fois ou
--     en plusieurs. Une commande est payée quand tout est reçu. Un chèque
--     revenu impayé s'annule : la commande est due de nouveau.
--
-- L'argent « encaissé » d'un client et de la journée est celui qui est reçu.
-- SkanFact reçoit chaque règlement avec son moyen, sa date et sa référence ;
-- son contrat n'a pas de date d'échéance : elle ne part pas.

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('paiement.echeance', 'booleen', null, 'false', 'paiement', 'comptes_pro', false, 'Chèque ou virement, à échéance, pour les comptes professionnels',
   'Oui : la commande ou le devis d''un compte professionnel peut se régler par chèque ou virement, comptant, à 30 ou 60 jours, ou à une date. Le livreur n''encaisse alors rien, et Encaissements suit ce qui est dû. Non : tout se paie à la livraison ou en ligne.', 22);

create function private.echeance_active(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.comptes_pro_actif(p_boutique_id) and coalesce((private.reglage(p_boutique_id, 'paiement.echeance') #>> '{}')::boolean, false);
$$;

-- ---------------------------------------------------------------------
-- Ce que portent un compte professionnel et une commande
-- ---------------------------------------------------------------------
alter table public.comptes_pro
  add column reglement_moyen text constraint comptes_pro_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement')),
  add column reglement_delai smallint constraint comptes_pro_reglement_delai check (reglement_delai in (0, 30, 60)),
  add constraint comptes_pro_reglement check ((reglement_moyen is null) = (reglement_delai is null));
comment on column public.comptes_pro.reglement_delai is
  'Les conditions de règlement du client, en jours après la livraison (0 : comptant) ; aucune : il paie à la livraison.';

alter table public.commandes
  add column reglement_moyen text constraint commandes_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement')),
  add column reglement_delai smallint constraint commandes_reglement_delai check (reglement_delai in (0, 30, 60)),
  add column echeance_le     date,
  add column regle_millimes  bigint not null default 0 constraint commandes_regle check (regle_millimes >= 0);
comment on column public.commandes.echeance_le is
  'En mode « echeance » : le jour où elle est due. Un délai court de la livraison (posé par private.commande_reglement) ; une date convenue est là dès le départ.';
comment on column public.commandes.regle_millimes is 'Ce que les règlements en vigueur (public.reglements) ont payé de cette commande.';
create index commandes_a_echeance_idx on public.commandes (boutique_id, echeance_le) where mode_paiement = 'echeance';

-- Ce qu'une commande livrée a vraiment rapporté : à échéance, ce qui est reçu ; sinon son total, moins ce qu'on a rendu.
create function private.encaisse_de(p_mode public.mode_paiement, p_total bigint, p_rembourse bigint, p_regle bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$ select case when p_mode = 'echeance' then least(p_regle, p_total - p_rembourse) else p_total - p_rembourse end $$;

-- « par virement, à 30 jours » : pour l'historique d'une commande.
create function private.reglement_dit(p_moyen text, p_delai smallint, p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_moyen when 'especes' then 'en espèces' when 'cheque' then 'par chèque' else 'par virement' end
      || case when p_delai = 0 then ', comptant' when p_delai is not null then ', à ' || p_delai || ' jours' else ', au ' || to_char(p_date, 'DD/MM/YYYY') end;
$$;

-- Les conditions qu'une commande, un devis ou un écran propose : { "moyen", "delai" } ou { "moyen", "date" }.
-- null : rien de dit (les conditions du client s'appliqueront). « Espèces, comptant » est rendu tel quel : c'est
-- le paiement à la livraison, dit exprès.
create function private.reglement_lisible(p_boutique_id uuid, p_client_id uuid, p_brut jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moyen text := nullif(btrim(p_brut ->> 'moyen'), '');
  v_delai text := nullif(btrim(p_brut ->> 'delai'), '');
  v_date  text := nullif(btrim(p_brut ->> 'date'), '');
  v_jour  date := (now() at time zone 'Africa/Tunis')::date;
begin
  if p_brut is null or jsonb_typeof(p_brut) <> 'object' or v_moyen is null then
    return null;
  end if;
  if v_moyen not in ('especes', 'cheque', 'virement') then
    raise exception 'Dites comment le client règle : espèces, chèque ou virement' using errcode = 'check_violation', hint = 'reglement';
  end if;
  if v_date is not null then
    if v_date !~ '^\d{4}-\d{2}-\d{2}$' or v_date::date < v_jour or v_date::date > v_jour + 366 then
      raise exception 'L''échéance : une date à partir d''aujourd''hui, dans l''année' using errcode = 'check_violation', hint = 'echeance';
    end if;
    v_delai := null;
  elsif coalesce(v_delai, '0') not in ('0', '30', '60') then
    raise exception 'L''échéance : comptant, 30 jours, 60 jours, ou une date' using errcode = 'check_violation', hint = 'echeance';
  end if;
  if v_moyen = 'especes' and v_date is null and coalesce(v_delai, '0') = '0' then
    return '{"moyen": "especes", "delai": 0}'::jsonb;
  end if;
  if not private.echeance_active(p_boutique_id) then
    raise exception 'Le règlement par chèque ou virement, à échéance, est coupé (Réglages, Paiement)' using errcode = 'check_violation', hint = 'reglement_coupe';
  end if;
  if not exists (select 1 from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id and cp.statut = 'valide') then
    raise exception 'Le chèque, le virement et l''échéance sont réservés aux comptes professionnels ouverts' using errcode = 'check_violation', hint = 'reglement_pro';
  end if;
  return case when v_date is not null then jsonb_build_object('moyen', v_moyen, 'date', v_date)
              else jsonb_build_object('moyen', v_moyen, 'delai', coalesce(v_delai, '0')::integer) end;
end;
$$;

-- Les conditions du client, d'office ; null s'il paie à la livraison, ou si la boutique ne fait pas d'échéance.
create function private.reglement_du_client(p_boutique_id uuid, p_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('moyen', cp.reglement_moyen, 'delai', cp.reglement_delai)
    from public.comptes_pro cp
    join public.clients c on c.boutique_id = cp.boutique_id and c.id = cp.client_id
   where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id and cp.statut = 'valide' and cp.reglement_moyen is not null
     and c.niveau_risque <> 'bloque' and private.echeance_active(p_boutique_id);
$$;

-- Qui accorde : la direction. Les autres vendent aux conditions du client, ou contre paiement à la livraison.
create function private.reglement_accorde(p_boutique_id uuid, p_client_id uuid, p_brut jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb := private.reglement_lisible(p_boutique_id, p_client_id, p_brut);
begin
  if v is not null and v <> '{"moyen": "especes", "delai": 0}'::jsonb
     and v is distinct from private.reglement_du_client(p_boutique_id, p_client_id)
     and not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
    raise exception 'Seule la direction accorde un autre règlement que celui du client' using errcode = 'insufficient_privilege', hint = 'reglement_role';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- La commande : son mode, sa date, payée ou non
-- ---------------------------------------------------------------------
-- skanecom.reglement : ce que le geste en cours a dit (une saisie, un devis accepté) ; vide, les conditions du client.
-- Un déclencheur, plutôt que chaque fonction qui crée une commande : le tunnel, la saisie et le devis y passent tous.
create function private.commande_reglement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if tg_op = 'INSERT' and new.mode_paiement = 'cod' then
    v := coalesce(nullif(current_setting('skanecom.reglement', true), '')::jsonb, private.reglement_du_client(new.boutique_id, new.client_id));
    if v is not null and v <> '{"moyen": "especes", "delai": 0}'::jsonb then
      new.mode_paiement := 'echeance';
      new.reglement_moyen := v ->> 'moyen';
      new.reglement_delai := (v ->> 'delai')::smallint;
      new.echeance_le := (v ->> 'date')::date;
    end if;
  elsif tg_op = 'UPDATE' then
    -- Le paiement en ligne n'a pas abouti : elle revient aux conditions qu'elle avait.
    if old.mode_paiement = 'konnect' and new.mode_paiement = 'cod' and new.reglement_moyen is not null then
      new.mode_paiement := 'echeance';
    elsif old.mode_paiement = 'echeance' and new.mode_paiement = 'cod' then
      new.reglement_moyen := null; new.reglement_delai := null; new.echeance_le := null;
    end if;
  end if;
  if new.mode_paiement <> 'echeance' then
    return new;
  end if;
  if new.reglement_delai is not null then
    new.echeance_le := case when new.statut = 'livree'
                            then (coalesce(new.livree_at, now()) at time zone 'Africa/Tunis')::date + new.reglement_delai end;
  end if;
  -- Livrée n'est pas payée : elle l'est quand les règlements y sont (la vente au comptoir et « Livrée » disent « payée »).
  new.statut_paiement := case when new.regle_millimes > 0 and new.regle_millimes >= new.total_millimes - new.rembourse_millimes then 'paye' else 'en_attente' end;
  return new;
end;
$$;
create trigger commandes_reglement
  before insert or update of statut, mode_paiement, statut_paiement, regle_millimes, total_millimes, rembourse_millimes, reglement_moyen, reglement_delai, echeance_le
  on public.commandes for each row execute function private.commande_reglement();

revoke execute on function private.echeance_active(uuid), private.encaisse_de(public.mode_paiement, bigint, bigint, bigint),
  private.reglement_dit(text, smallint, date), private.reglement_lisible(uuid, uuid, jsonb), private.reglement_du_client(uuid, uuid),
  private.reglement_accorde(uuid, uuid, jsonb), private.commande_reglement() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Les règlements reçus
-- ---------------------------------------------------------------------
create table public.reglements (
  id               uuid primary key default gen_random_uuid(),
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  client_id        uuid,
  moyen            text not null check (moyen in ('especes', 'cheque', 'virement')),
  montant_millimes bigint not null check (montant_millimes > 0),
  recu_le          date not null,
  reference        text check (char_length(reference) <= 80),
  note             text check (char_length(note) <= 500),
  -- Les commandes réglées, figées : le journal les garde même après annulation.
  numeros          text[] not null,
  cle              text check (char_length(cle) between 16 and 100),
  auteur_id        uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default clock_timestamp(),
  annule_le        timestamptz,
  annule_par       uuid references auth.users (id) on delete set null,
  annule_motif     text check (annule_motif in ('erreur', 'impaye', 'rendu')),
  unique (boutique_id, id),
  unique (boutique_id, cle),
  foreign key (boutique_id, client_id) references public.clients (boutique_id, id) on delete set null (client_id)
);
comment on table public.reglements is
  'Un chèque, un virement ou des espèces reçus d''un client pour ses commandes à échéance. Écrits par public.gestion_noter_reglement.';
create table public.reglement_commandes (
  id               uuid primary key default gen_random_uuid(),
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  reglement_id     uuid not null,
  commande_id      uuid not null,
  montant_millimes bigint not null check (montant_millimes > 0),
  unique (boutique_id, id),
  unique (boutique_id, reglement_id, commande_id),
  foreign key (boutique_id, reglement_id) references public.reglements (boutique_id, id) on delete cascade,
  foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade
);
comment on table public.reglement_commandes is 'La part d''un règlement qui revient à chaque commande.';
create index reglements_boutique_idx on public.reglements (boutique_id, recu_le desc, created_at desc);
create index reglement_commandes_commande_idx on public.reglement_commandes (boutique_id, commande_id);
create trigger reglements_boutique_immuable before update of boutique_id on public.reglements
  for each row execute function private.boutique_immuable();
create trigger reglement_commandes_boutique_immuable before update of boutique_id on public.reglement_commandes
  for each row execute function private.boutique_immuable();
-- L'argent de la boutique : comme les versements, rien ne se lit ni ne s'écrit par l'API.
alter table public.reglements enable row level security;
alter table public.reglement_commandes enable row level security;
revoke insert, update, delete, truncate on public.reglements, public.reglement_commandes from anon, authenticated;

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
-- SkanFact : chaque règlement est un paiement de la facture
-- ---------------------------------------------------------------------
-- Ceux d'une commande, mis en file ; sa facture d'abord (la file attend). Facturée dans une autre entreprise : rien.
create function private.skanfact_reglements(p_boutique_id uuid, p_commande_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.skanfact_actif(p_boutique_id)
     or exists (select 1 from public.skanfact_envois f
                 where f.boutique_id = p_boutique_id and f.commande_id = p_commande_id and f.genre = 'facture' and f.etat <> 'annule'
                   and not exists (select 1 from plateforme.skanfact_connexions c where c.boutique_id = f.boutique_id and c.entreprise = f.entreprise)) then
    return;
  end if;
  perform private.skanfact_mettre(p_boutique_id, p_commande_id, 'paiement', 'reglement-' || r.id::text)
    from public.reglement_commandes rc
    join public.reglements r on r.boutique_id = rc.boutique_id and r.id = rc.reglement_id and r.annule_le is null
   where rc.boutique_id = p_boutique_id and rc.commande_id = p_commande_id;
end;
$$;
revoke execute on function private.skanfact_reglements(uuid, uuid) from public, anon, authenticated;

select pg_temp.retouche('private.skanfact_suivre_commande()',
  $a$      perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
    elsif$a$, $b$      perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
      if new.regle_millimes > 0 then perform private.skanfact_reglements(new.boutique_id, new.id); end if;
    elsif$b$);
select pg_temp.retouche('public.gestion_skanfact_facturer(uuid, text)',
  $a$  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'facture', v_k.numero);
$a$, $b$  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'facture', v_k.numero);
  perform private.skanfact_reglements(p_boutique_id, v_k.id);
$b$);
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$        'commande', jsonb_build_object(
$a$, $b$        -- Un règlement reçu à échéance : son moyen, son montant, sa date, le numéro du chèque ou du virement.
        'reglement', (select jsonb_build_object('moyen', r.moyen, 'montant', rc.montant_millimes, 'recu_le', r.recu_le, 'reference', r.reference)
                        from public.reglements r
                        join public.reglement_commandes rc on rc.boutique_id = r.boutique_id and rc.reglement_id = r.id and rc.commande_id = e.commande_id
                       where e.genre = 'paiement' and r.boutique_id = e.boutique_id and 'reglement-' || r.id::text = e.cle),
        'commande', jsonb_build_object(
$b$,
  $a$'mode_paiement', k.mode_paiement,$a$, $b$'mode_paiement', k.mode_paiement, 'reglement_moyen', k.reglement_moyen,$b$);

-- ---------------------------------------------------------------------
-- Noter un règlement, l'annuler
-- ---------------------------------------------------------------------
create function public.gestion_noter_reglement(
  p_boutique_id uuid, p_numeros text[], p_moyen text, p_montant_millimes bigint, p_recu_le date,
  p_reference text default null, p_note text default null, p_cle text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_numeros text[] := array(select distinct btrim(n) from unnest(coalesce(p_numeros, '{}')) n where btrim(n) <> '');
  v_jour    date := (now() at time zone 'Africa/Tunis')::date;
  v_r       public.reglements;
  v_c       record;
  v_client  uuid;
  v_du      bigint := 0;
  v_reste   bigint := p_montant_millimes;
  v_part    bigint;
  v_n       integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  -- Un envoi répété (double clic, réseau coupé) : le même règlement.
  if p_cle is not null then
    perform pg_advisory_xact_lock(hashtextextended('reglement:' || p_boutique_id::text || ':' || p_cle, 0));
    select * into v_r from public.reglements r where r.boutique_id = p_boutique_id and r.cle = p_cle;
    if found then
      return jsonb_build_object('id', v_r.id, 'montant_millimes', v_r.montant_millimes, 'nombre', cardinality(v_r.numeros), 'rejoue', true);
    end if;
  end if;
  if cardinality(v_numeros) = 0 or cardinality(v_numeros) > 100 then
    raise exception 'Choisissez les commandes que ce règlement paie (100 au plus)' using errcode = 'check_violation', hint = 'commandes';
  end if;
  if p_moyen is null or p_moyen not in ('especes', 'cheque', 'virement') then
    raise exception 'Dites comment il a réglé : espèces, chèque ou virement' using errcode = 'check_violation', hint = 'moyen';
  end if;
  if p_montant_millimes is null or p_montant_millimes <= 0 or p_montant_millimes > 100000000000 then
    raise exception 'Le montant reçu est illisible' using errcode = 'check_violation', hint = 'montant';
  end if;
  if p_recu_le is null or p_recu_le > v_jour or p_recu_le < v_jour - 366 then
    raise exception 'La date du règlement : ni dans le futur, ni il y a plus d''un an' using errcode = 'check_violation', hint = 'date';
  end if;
  if char_length(coalesce(p_reference, '')) > 80 or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Référence (80 caractères) ou note (500) trop longue' using errcode = 'check_violation', hint = 'texte';
  end if;

  -- Verrouillées dans l'ordre des numéros (deux saisies simultanées ne se croisent pas).
  for v_c in
    select c.id, c.numero, c.client_id, c.mode_paiement, c.statut, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste
      from public.commandes c where c.boutique_id = p_boutique_id and c.numero = any (v_numeros)
     order by c.numero for update
  loop
    if v_c.mode_paiement <> 'echeance' or v_c.statut in ('annulee', 'refusee') then
      raise exception 'La commande % ne se règle pas à échéance', v_c.numero using errcode = 'check_violation', hint = 'commande';
    end if;
    if v_c.reste <= 0 then
      raise exception 'La commande % est déjà réglée', v_c.numero using errcode = 'check_violation', hint = 'deja';
    end if;
    if v_n > 0 and v_c.client_id is distinct from v_client then
      raise exception 'Un règlement vient d''un seul client' using errcode = 'check_violation', hint = 'client';
    end if;
    v_client := v_c.client_id;
    v_du := v_du + v_c.reste;
    v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(v_numeros) then
    raise exception 'Commande introuvable parmi : %', array_to_string(v_numeros, ', ') using errcode = 'no_data_found', hint = 'commande';
  end if;
  if p_montant_millimes > v_du then
    raise exception 'C''est plus qu''il ne doit pour ces commandes : %', private.montant_lisible(v_du) using errcode = 'check_violation', hint = 'trop';
  end if;

  insert into public.reglements (boutique_id, client_id, moyen, montant_millimes, recu_le, reference, note, numeros, cle, auteur_id)
  values (p_boutique_id, v_client, p_moyen, p_montant_millimes, p_recu_le, nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''),
          (select array_agg(x order by x) from unnest(v_numeros) x), p_cle, auth.uid())
  returning * into v_r;
  -- La plus ancienne échéance d'abord ; ce qui manque reste dû sur la dernière.
  for v_c in
    select c.id, c.numero, c.statut, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste
      from public.commandes c where c.boutique_id = p_boutique_id and c.numero = any (v_numeros)
     order by c.echeance_le nulls last, c.created_at, c.numero
  loop
    exit when v_reste <= 0;
    v_part := least(v_reste, v_c.reste);
    v_reste := v_reste - v_part;
    insert into public.reglement_commandes (boutique_id, reglement_id, commande_id, montant_millimes) values (p_boutique_id, v_r.id, v_c.id, v_part);
    update public.commandes set regle_millimes = regle_millimes + v_part where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
            'Règlement reçu : ' || private.montant_lisible(v_part) || ' ' || case p_moyen when 'especes' then 'en espèces' when 'cheque' then 'par chèque' else 'par virement' end
            || coalesce(' (' || v_r.reference || ')', '')
            || case when v_part < v_c.reste then ', reste ' || private.montant_lisible(v_c.reste - v_part) else '' end || '.', private.auteur());
    perform private.skanfact_reglements(p_boutique_id, v_c.id);
  end loop;
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.noter', array_to_string(v_r.numeros, ' '), null,
    jsonb_build_object('montant', p_montant_millimes, 'moyen', p_moyen, 'reference', v_r.reference, 'recu_le', p_recu_le));
  return jsonb_build_object('id', v_r.id, 'montant_millimes', p_montant_millimes, 'nombre', v_n, 'reste_millimes', v_du - p_montant_millimes, 'rejoue', false);
end;
$$;
comment on function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text) is
  'Un règlement reçu pour une ou plusieurs commandes à échéance d''un client, en tout ou partie. Direction et comptabilité.';

create function public.gestion_annuler_reglement(p_boutique_id uuid, p_reglement_id uuid, p_motif text default 'erreur')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r        public.reglements;
  v_c        record;
  v_skanfact boolean := false;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  if p_motif is null or p_motif not in ('erreur', 'impaye', 'rendu') then
    raise exception 'Dites pourquoi : erreur de saisie, revenu impayé, ou rendu au client' using errcode = 'check_violation', hint = 'motif';
  end if;
  update public.reglements r set annule_le = clock_timestamp(), annule_par = auth.uid(), annule_motif = p_motif
   where r.boutique_id = p_boutique_id and r.id = p_reglement_id and r.annule_le is null
  returning * into v_r;
  if not found then
    raise exception 'Règlement introuvable, ou déjà annulé' using errcode = 'no_data_found', hint = 'reglement';
  end if;
  for v_c in
    select c.id, c.statut, rc.montant_millimes as part
      from public.reglement_commandes rc join public.commandes c on c.boutique_id = rc.boutique_id and c.id = rc.commande_id
     where rc.boutique_id = p_boutique_id and rc.reglement_id = v_r.id order by c.numero for update of c
  loop
    update public.commandes set regle_millimes = greatest(regle_millimes - v_c.part, 0) where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
            case p_motif when 'impaye' then case v_r.moyen when 'cheque' then 'Chèque revenu impayé' else 'Règlement revenu impayé' end
                         when 'rendu' then 'Règlement rendu au client' else 'Règlement annulé (erreur de saisie)' end
            || ' : ' || private.montant_lisible(v_c.part) || coalesce(' (' || v_r.reference || ')', '') || '.', private.auteur());
    -- Pas encore parti chez SkanFact : il n'y part pas. Déjà parti : son contrat ne sait pas le reprendre, l'écran le dit.
    delete from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.genre = 'paiement'
       and e.cle = 'reglement-' || v_r.id::text and e.fait_le is null and (e.essais = 0 or e.etat = 'refuse');
    v_skanfact := v_skanfact or exists (select 1 from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id
                                          and e.genre = 'paiement' and e.cle = 'reglement-' || v_r.id::text);
  end loop;
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.annuler', array_to_string(v_r.numeros, ' '),
    jsonb_build_object('montant', v_r.montant_millimes, 'moyen', v_r.moyen, 'reference', v_r.reference), jsonb_build_object('motif', p_motif));
  return jsonb_build_object('montant_millimes', v_r.montant_millimes, 'skanfact', v_skanfact);
end;
$$;

-- ---------------------------------------------------------------------
-- Ce qui est dû : par client, par date, en retard
-- ---------------------------------------------------------------------
create function public.gestion_reglements_dus(p_boutique_id uuid, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jour date := (now() at time zone 'Africa/Tunis')::date;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  return (
    with dues as (
      -- En retard : livrée, et sa date passée. Rien n'est réclamé d'un colis pas encore remis.
      select c.*, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste,
             case when c.statut = 'livree' and c.echeance_le < v_jour then v_jour - c.echeance_le end as retard_jours
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.mode_paiement = 'echeance' and c.statut not in ('annulee', 'refusee')
         and c.total_millimes - c.rembourse_millimes - c.regle_millimes > 0 and (p_lieu is null or c.lieu_id = p_lieu)
    ), par_client as (
      select d.client_id, sum(d.reste)::bigint as du,
             coalesce(sum(d.reste) filter (where d.retard_jours is not null), 0)::bigint as retard,
             min(d.echeance_le) as premiere,
             coalesce(max(private.nom_du_client(cl)), max(d.contact_nom)) as nom,
             max(private.raison_du_client(cl)) as raison, coalesce(max(cl.telephone), max(d.contact_telephone)) as telephone,
             jsonb_agg(jsonb_build_object(
               'numero', d.numero, 'statut', d.statut, 'total_millimes', d.total_millimes, 'regle_millimes', d.regle_millimes,
               'reste_millimes', d.reste, 'moyen', d.reglement_moyen, 'delai', d.reglement_delai, 'echeance_le', d.echeance_le,
               'livree_le', d.livree_at, 'cree_le', d.created_at, 'mode_livraison', d.mode_livraison,
               'retard_jours', d.retard_jours)
             order by d.echeance_le nulls last, d.created_at) as commandes
        from dues d
        left join public.clients cl on cl.boutique_id = d.boutique_id and cl.id = d.client_id
       group by d.client_id, case when d.client_id is null then d.numero end
    )
    select jsonb_build_object(
      'actif', private.echeance_active(p_boutique_id),
      'jour', v_jour,
      'du_millimes', (select coalesce(sum(reste), 0) from dues where statut = 'livree'),
      'retard_millimes', (select coalesce(sum(reste), 0) from dues where retard_jours is not null),
      'a_livrer_millimes', (select coalesce(sum(reste), 0) from dues where statut <> 'livree'),
      'clients', coalesce((select jsonb_agg(jsonb_build_object('client_id', p.client_id, 'nom', p.nom, 'raison_sociale', p.raison, 'telephone', p.telephone,
                                                               'du_millimes', p.du, 'retard_millimes', p.retard, 'commandes', p.commandes)
                                  order by p.premiere nulls last, p.nom) from par_client p), '[]'::jsonb),
      -- Réglées d'avance, puis annulées ou refusées : l'argent attend d'être rendu.
      'a_rendre', coalesce((select jsonb_agg(jsonb_build_object('numero', c.numero, 'client', c.contact_nom, 'montant_millimes', c.regle_millimes, 'statut', c.statut) order by c.created_at)
                              from public.commandes c where c.boutique_id = p_boutique_id and c.mode_paiement = 'echeance' and c.statut in ('annulee', 'refusee')
                               and c.regle_millimes > 0 and (p_lieu is null or c.lieu_id = p_lieu)), '[]'::jsonb),
      'recu_trente_jours', (select coalesce(sum(r.montant_millimes), 0) from public.reglements r
                             where r.boutique_id = p_boutique_id and r.annule_le is null and r.recu_le >= v_jour - 29),
      'reglements', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'client_id', r.client_id, 'client', coalesce(private.nom_du_client(cl), (select max(c.contact_nom) from public.commandes c where c.boutique_id = r.boutique_id and c.numero = any (r.numeros))),
                 'moyen', r.moyen, 'montant_millimes', r.montant_millimes, 'recu_le', r.recu_le, 'reference', r.reference, 'note', r.note,
                 'numeros', to_jsonb(r.numeros), 'auteur', (select u.email from auth.users u where u.id = r.auteur_id), 'cree_le', r.created_at,
                 'annule_le', r.annule_le, 'annule_motif', r.annule_motif, 'annule_par', (select u.email from auth.users u where u.id = r.annule_par))
               order by r.recu_le desc, r.created_at desc)
          from (select * from public.reglements r where r.boutique_id = p_boutique_id
                 and (p_lieu is null or exists (select 1 from public.commandes c where c.boutique_id = r.boutique_id and c.numero = any (r.numeros) and c.lieu_id = p_lieu))
                 order by r.recu_le desc, r.created_at desc limit 50) r
          left join public.clients cl on cl.boutique_id = r.boutique_id and cl.id = r.client_id), '[]'::jsonb)));
end;
$$;

-- Le règlement d'une commande, pour sa fiche : ce qui est convenu, reçu, dû ; et ce que la boutique peut accorder.
create function public.gestion_reglement_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c    public.commandes;
  v_jour date := (now() at time zone 'Africa/Tunis')::date;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'actif', private.echeance_active(p_boutique_id),
    'pro', exists (select 1 from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = v_c.client_id and cp.statut = 'valide'),
    'client', private.reglement_du_client(p_boutique_id, v_c.client_id),
    'a_echeance', v_c.mode_paiement = 'echeance', 'moyen', v_c.reglement_moyen, 'delai', v_c.reglement_delai, 'echeance_le', v_c.echeance_le,
    'total_millimes', v_c.total_millimes, 'rembourse_millimes', v_c.rembourse_millimes, 'regle_millimes', v_c.regle_millimes,
    'reste_millimes', case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) end,
    'retard_jours', case when v_c.mode_paiement = 'echeance' and v_c.statut = 'livree' and v_c.echeance_le < v_jour
                          and v_c.total_millimes - v_c.rembourse_millimes > v_c.regle_millimes then v_jour - v_c.echeance_le end,
    'reglements', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'moyen', r.moyen, 'montant_millimes', rc.montant_millimes, 'entier_millimes', r.montant_millimes,
               'recu_le', r.recu_le, 'reference', r.reference, 'note', r.note, 'auteur', (select u.email from auth.users u where u.id = r.auteur_id),
               'annule_le', r.annule_le, 'annule_motif', r.annule_motif) order by r.recu_le, r.created_at)
        from public.reglement_commandes rc join public.reglements r on r.boutique_id = rc.boutique_id and r.id = rc.reglement_id
       where rc.boutique_id = p_boutique_id and rc.commande_id = v_c.id), '[]'::jsonb));
end;
$$;

-- Accorder (ou retirer) une échéance à une commande déjà passée.
create function public.gestion_regler_commande(p_boutique_id uuid, p_numero text, p_reglement jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c   public.commandes := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin}', null);
  v     jsonb := private.reglement_lisible(p_boutique_id, v_c.client_id, p_reglement);
  v_cod boolean := v = '{"moyen": "especes", "delai": 0}'::jsonb;
begin
  if v is null then
    raise exception 'Dites comment le client règle : espèces, chèque ou virement' using errcode = 'check_violation', hint = 'reglement';
  end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut in ('annulee', 'refusee') or v_c.statut_paiement = 'paye' then
    raise exception 'Cette commande est déjà payée, ou n''est plus en cours : son règlement ne change plus' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_cod and v_c.regle_millimes > 0 then
    raise exception 'Une partie est déjà réglée : la commande reste à échéance' using errcode = 'check_violation', hint = 'change';
  end if;
  -- Le livreur est parti avec un montant à encaisser (ou sans) : son bordereau ne change plus.
  if v_cod <> (v_c.mode_paiement = 'cod') and (v_c.statut = 'livree' or (v_c.statut = 'expediee' and v_c.mode_livraison = 'domicile')) then
    raise exception 'Le colis est parti : le livreur a déjà sa consigne' using errcode = 'check_violation', hint = 'partie';
  end if;
  update public.commandes
     set mode_paiement = case when v_cod then 'cod' else 'echeance' end::public.mode_paiement,
         reglement_moyen = case when not v_cod then v ->> 'moyen' end, reglement_delai = case when not v_cod then (v ->> 'delai')::smallint end,
         echeance_le = case when not v_cod then (v ->> 'date')::date end
   where boutique_id = p_boutique_id and id = v_c.id
  returning * into v_c;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
          'Règlement convenu : ' || case when v_cod then 'à la livraison' else private.reglement_dit(v_c.reglement_moyen, v_c.reglement_delai, v_c.echeance_le) end || '.', private.auteur());
  return jsonb_build_object('a_echeance', not v_cod, 'moyen', v_c.reglement_moyen, 'delai', v_c.reglement_delai, 'echeance_le', v_c.echeance_le);
end;
$$;

-- Les conditions d'un compte professionnel : ses prochaines commandes et ses devis les prennent d'office.
create function public.gestion_regler_conditions_pro(p_boutique_id uuid, p_client_id uuid, p_moyen text, p_delai integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cp public.comptes_pro;
  v    jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_cp from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id for update;
  v := private.reglement_lisible(p_boutique_id, p_client_id, jsonb_build_object('moyen', coalesce(nullif(btrim(p_moyen), ''), 'especes'), 'delai', coalesce(p_delai, 0)));
  if v_cp.id is null then
    raise exception 'Ce client n''a pas de compte professionnel' using errcode = 'check_violation', hint = 'reglement_pro';
  end if;
  if v = '{"moyen": "especes", "delai": 0}'::jsonb then
    v := '{}'::jsonb;
  end if;
  update public.comptes_pro set reglement_moyen = v ->> 'moyen', reglement_delai = (v ->> 'delai')::smallint
   where boutique_id = p_boutique_id and id = v_cp.id;
  if (v_cp.reglement_moyen, v_cp.reglement_delai) is distinct from (v ->> 'moyen', (v ->> 'delai')::smallint) then
    perform private.console_trace(auth.uid(), p_boutique_id, 'clients.conditions', p_client_id::text,
      jsonb_build_object('moyen', v_cp.reglement_moyen, 'delai', v_cp.reglement_delai), jsonb_build_object('moyen', v ->> 'moyen', 'delai', v -> 'delai'));
  end if;
  return v;
end;
$$;

revoke execute on function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text), public.gestion_annuler_reglement(uuid, uuid, text),
  public.gestion_reglements_dus(uuid, uuid), public.gestion_reglement_commande(uuid, text), public.gestion_regler_commande(uuid, text, jsonb),
  public.gestion_regler_conditions_pro(uuid, uuid, text, integer) from public, anon;
grant execute on function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text), public.gestion_annuler_reglement(uuid, uuid, text),
  public.gestion_reglements_dus(uuid, uuid), public.gestion_reglement_commande(uuid, text), public.gestion_regler_commande(uuid, text, jsonb),
  public.gestion_regler_conditions_pro(uuid, uuid, text, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Ce qui s'y branche
-- ---------------------------------------------------------------------
-- La saisie d'une commande : p_ajustements.reglement dit autre chose que les conditions du client.
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  insert into public.commandes (
    boutique_id, cle_idempotence, origine, canal,$a$,
  $b$  perform set_config('skanecom.reglement', coalesce(private.reglement_accorde(p_boutique_id, v_client.id, p_ajustements -> 'reglement')::text, ''), true);
  insert into public.commandes (
    boutique_id, cle_idempotence, origine, canal,$b$,
  $a$    v_note, v_magasin)
  returning * into v_commande;
$a$, $b$    v_note, v_magasin)
  returning * into v_commande;
  perform set_config('skanecom.reglement', '', true);
$b$);
select pg_temp.retouche('public.gestion_saisie_client(uuid, text)',
  $a$    'adresse', (select jsonb_build_object('ligne1'$a$,
  $b$    -- À échéance (réglage paiement.echeance) : ses conditions, et ce qu'il doit déjà.
    'echeance', private.echeance_active(p_boutique_id), 'reglement', private.reglement_du_client(p_boutique_id, v_client.id),
    'du', private.du_par_client(p_boutique_id, v_client.id),
    'adresse', (select jsonb_build_object('ligne1'$b$);

-- Ce qu'un client doit encore, livré : { du, retard } ; null s'il ne doit rien.
create function private.du_par_client(p_boutique_id uuid, p_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when x.du > 0 then jsonb_build_object('du_millimes', x.du, 'retard_millimes', x.retard, 'commandes', x.n) end
    from (select coalesce(sum(r.reste), 0)::bigint as du, coalesce(sum(r.reste) filter (where r.echeance_le < (now() at time zone 'Africa/Tunis')::date), 0)::bigint as retard,
                 count(*)::integer as n
            from (select c.echeance_le, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste
                    from public.commandes c
                   where c.boutique_id = p_boutique_id and c.client_id = p_client_id and c.mode_paiement = 'echeance' and c.statut = 'livree') r
           where r.reste > 0) x;
$$;
revoke execute on function private.du_par_client(uuid, uuid) from public, anon, authenticated;

-- « Encaissé » : ce qui est reçu.
select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$'encaisse', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree'), 0),$a$,
  $b$'encaisse', coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes)) filter (where c.statut = 'livree'), 0),
        'du', private.du_par_client(p_boutique_id, v_cl.id),$b$);
select pg_temp.retouche('public.gestion_liste_clients(uuid, text, text, integer, integer)',
  $a$(select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0) from public.commandes c$a$,
  $b$(select coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes)), 0) from public.commandes c$b$);
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$coalesce(sum(c.total_millimes - c.rembourse_millimes)
                              filter (where c.statut = 'livree' and c.livree_at >= v_debut), 0) end)$a$,
  $b$coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes))
                              filter (where c.statut = 'livree' and c.livree_at >= v_debut), 0) end)$b$);
-- Le tableau de bord : livré, reçu, chez les livreurs, et ce que les clients professionnels doivent encore.
select pg_temp.retouche('private.argent_livre(uuid, timestamp with time zone, timestamp with time zone, uuid)',
  $a$           v.versee, v.retenu
$a$, $b$           v.versee, v.retenu,
           case when c.mode_paiement = 'echeance' then greatest(c.total_millimes - c.rembourse_millimes - c.regle_millimes, 0) else 0 end as du
$b$,
  $a$           coalesce(sum(l.rembourse_millimes), 0) as rembourse
$a$, $b$           coalesce(sum(l.rembourse_millimes), 0) as rembourse,
           coalesce(sum(l.du), 0) as du
$b$,
  $a$t.livre - t.chez_livreurs - t.retenu,$a$, $b$t.livre - t.chez_livreurs - t.retenu - t.du,
           'a_regler_millimes', t.du,$b$);

-- À échéance et rien de reçu : la commande se modifie comme une commande payée à la livraison.
select pg_temp.retouche('public.gestion_commande_modifiable(uuid, text)',
  $a$if v_c.mode_paiement <> 'cod' or v_c.statut_paiement = 'paye' then$a$, $b$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$b$);
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
  $a$if v_c.mode_paiement <> 'cod' or v_c.statut_paiement = 'paye' then$a$, $b$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$b$);
select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint)',
  $a$if v_c.mode_paiement <> 'cod' or v_c.statut_paiement = 'paye' then$a$, $b$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$b$);
select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
  $a$if p_c.mode_paiement <> 'cod' or p_c.statut_paiement = 'paye' then$a$, $b$if p_c.mode_paiement not in ('cod', 'echeance') or p_c.statut_paiement = 'paye' or p_c.regle_millimes > 0 then$b$);
select pg_temp.retouche('public.annuler_ma_commande(uuid, text)',
  $a$if v_c.mode_paiement <> 'cod' and v_c.statut_paiement = 'paye' then$a$, $b$if (v_c.mode_paiement <> 'cod' and v_c.statut_paiement = 'paye') or v_c.regle_millimes > 0 then$b$);

-- Une pièce rapportée alors qu'il n'a pas tout réglé : sa valeur se déduit de ce qu'il doit, rien ne sort de la caisse.
alter table public.commande_remboursements
  drop constraint commande_remboursements_mode_check,
  add constraint commande_remboursements_mode_check check (mode in ('especes', 'virement', 'avoir', 'echange', 'aucun', 'deduit')),
  drop constraint remboursement_coherent,
  add constraint remboursement_coherent check ((mode in ('especes', 'virement', 'avoir', 'deduit')) = (montant_millimes > 0));
select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun') then$a$, $b$v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun', 'deduit') then$b$,
  $a$  if v_mode in ('especes', 'virement', 'avoir') and v_rendu = 0 then$a$,
  $b$  -- Il règle plus tard : on déduit d'abord de ce qu'il doit ; on ne rend que de l'argent reçu.
  if v_mode = 'deduit' and (v_c.mode_paiement <> 'echeance' or v_rendu > v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes) then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %',
      private.montant_lisible(case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end)
      using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then
    raise exception 'Il n''a encore rien réglé : déduisez-le de ce qu''il doit' using errcode = 'check_violation', hint = 'mode';
  end if;
  if v_mode in ('especes', 'virement', 'avoir', 'deduit') and v_rendu = 0 then$b$);
select pg_temp.retouche('public.gestion_annuler_retour(uuid, text, uuid)',
  $a$when 'virement' then 'par virement' else 'en avoir' end$a$, $b$when 'virement' then 'par virement' when 'deduit' then 'sur ce qu''il doit' else 'en avoir' end$b$);

-- Ce qu'une commande à échéance dit d'elle-même, partout où l'on parlait de payer à la livraison ; null sinon.
create function private.reglement_convenu(p_c public.commandes)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when p_c.mode_paiement = 'echeance' then jsonb_build_object(
    'moyen', p_c.reglement_moyen, 'delai', p_c.reglement_delai, 'echeance_le', p_c.echeance_le, 'regle_millimes', p_c.regle_millimes) end;
$$;
revoke execute on function private.reglement_convenu(public.commandes) from public, anon, authenticated;
select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  $a$'paiement', c.mode_paiement,$a$, $b$'paiement', c.mode_paiement, 'reglement', private.reglement_convenu(c),$b$);
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'mode_paiement', c.mode_paiement,$a$, $b$'mode_paiement', c.mode_paiement, 'reglement', private.reglement_convenu(c),$b$);
select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $a$        'payee_en_ligne', p.mode_paiement = 'konnect' and p.statut_paiement = 'paye',
$a$, $b$        'payee_en_ligne', p.mode_paiement = 'konnect' and p.statut_paiement = 'paye',
        'a_echeance', p.mode_paiement = 'echeance',
$b$);
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$'mode_paiement', v_c.mode_paiement,$a$, $b$'mode_paiement', v_c.mode_paiement, 'reglement', private.reglement_convenu(v_c),$b$);
select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$'mode_paiement', v_c.mode_paiement,$a$, $b$'mode_paiement', v_c.mode_paiement, 'reglement', private.reglement_convenu(v_c),$b$);
select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
  $a$    'mode_paiement', c.mode_paiement,
$a$, $b$    'mode_paiement', c.mode_paiement,
    'reglement',     private.reglement_convenu(c),
$b$);
select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  $a$    'payee_en_ligne', c.mode_paiement = 'konnect' and c.statut_paiement = 'paye',
$a$, $b$    'payee_en_ligne', c.mode_paiement = 'konnect' and c.statut_paiement = 'paye',
    'reglement',      private.reglement_convenu(c),
$b$);
-- L'acheteur professionnel sait comment il réglera, avant de commander.
select pg_temp.retouche('public.mon_compte_pro(uuid)',
  $a$'demande_le', cp.demande_le, 'decide_le', cp.decide_le)$a$, $b$'demande_le', cp.demande_le, 'decide_le', cp.decide_le,
           'reglement', private.reglement_du_client(p_boutique_id, cl.id))$b$);
select pg_temp.retouche('public.gestion_compte_pro(uuid, uuid)',
  $a$    'verification', private.reglage(p_boutique_id, 'compte.verification') #>> '{}',
$a$, $b$    'verification', private.reglage(p_boutique_id, 'compte.verification') #>> '{}',
    'echeance', private.echeance_active(p_boutique_id),
$b$,
  $a$'origine', cp.origine, 'acces_email', cp.acces_email,$a$,
  $b$'origine', cp.origine, 'acces_email', cp.acces_email, 'reglement_moyen', cp.reglement_moyen, 'reglement_delai', cp.reglement_delai,$b$);

-- L'export : comment et quand chaque commande se règle ; et les règlements reçus.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$when p_quoi in ('commandes', 'articles', 'versements') then$a$, $b$when p_quoi in ('commandes', 'articles', 'versements', 'reglements') then$b$,
  $a$               'paiement', c.mode_paiement, 'statut_paiement', c.statut_paiement,
$a$, $b$               'paiement', c.mode_paiement, 'statut_paiement', c.statut_paiement,
               'reglement_moyen', c.reglement_moyen, 'echeance_le', c.echeance_le, 'regle', case when c.mode_paiement = 'echeance' then c.regle_millimes end,
$b$,
  $a$    else
      raise exception 'Export inconnu : %'$a$,
  $b$    when 'reglements' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'recu_le', r.recu_le, 'client', coalesce(private.nom_du_client(cl), c.contact_nom), 'raison_sociale', private.raison_du_client(cl),
               'moyen', r.moyen, 'reference', r.reference, 'commande', c.numero, 'montant', rc.montant_millimes, 'recu_en_tout', r.montant_millimes,
               'note', r.note, 'auteur', u.email, 'saisi_le', r.created_at, 'annule_le', r.annule_le, 'annule_motif', r.annule_motif)
             order by r.recu_le, r.created_at, c.numero), '[]'::jsonb) into v_lignes
        from public.reglements r
        join public.reglement_commandes rc on rc.boutique_id = r.boutique_id and rc.reglement_id = r.id
        join public.commandes c on c.boutique_id = rc.boutique_id and c.id = rc.commande_id
        left join public.clients cl on cl.boutique_id = r.boutique_id and cl.id = r.client_id
        left join auth.users u on u.id = r.auteur_id
       where r.boutique_id = p_boutique_id;

    else
      raise exception 'Export inconnu : %'$b$);
