-- =====================================================================
-- L'IA QUI ÉCRIT (lot du 08/12, chantier du référencement) — le module
-- « redaction » passe à Claude (l'API d'Anthropic) et apprend à écrire pour
-- Google.
--
-- Skander vend « la visibilité sur Google et les IA », et beaucoup de
-- commerçants n'écrivent pas leurs fiches. Au backoffice, sur une fiche :
-- « Proposer avec l'IA » pour le titre et la description « pour Google »,
-- et pour la description de la fiche elle-même. En lot, depuis « Vos
-- fiches, vues par Google » : une vingtaine de fiches sans description pour
-- Google à la fois, et un écran de relecture. RIEN n'est enregistré sans le
-- geste du commerçant : accepter passe par l'enregistrement de la fiche,
-- comme avant (gestion_enregistrer_produit,
-- gestion_enregistrer_referencement_produit : mêmes droits).
--
-- Le modèle ne reçoit que les données de la fiche ; la règle d'or (rien
-- d'inventé) est dans sa consigne et revérifiée par l'application
-- (application/src/lib/gestion/redaction.ts). La base tient ce qui doit
-- survivre à une requête :
--   · le COMPTE de chaque boutique et de chaque jour (heure de Tunis) : les
--     propositions demandées, celles que la vérification a refusées, les
--     jetons et le coût estimé ;
--   · la LIMITE par boutique et par jour, réglage de la plateforme
--     (redaction.par_jour, 100 par défaut ; 0 suspend la rédaction partout),
--     réglée dans la console (État technique) : la plateforme paie l'API ;
--   · les propositions faites EN LOT, le temps que le commerçant les relise
--     (sept jours).
-- Le module reste coupé par défaut (ouvert par la console, ou la formule
-- « complète ») ; sans la clé ANTHROPIC_API_KEY du Worker, les boutons ne
-- paraissent pas (l'application le sait, pas la base).
-- =====================================================================

update plateforme.modules
   set description_fr = 'Le titre et la description pour Google, et la description de la fiche, proposés par l''IA (Claude) à partir de la seule fiche du produit : le commerçant relit, retouche ou écarte ; rien n''est enregistré sans lui.'
 where code = 'redaction';
update plateforme.droits d
   set description_fr = m.description_fr
  from plateforme.modules m
 where d.code = 'module.redaction' and m.code = 'redaction';


-- ---------------------------------------------------------------------
-- Le jour et la limite
-- ---------------------------------------------------------------------
-- Le jour du compte : celui de Tunis (la limite se renouvelle à minuit, heure des boutiques).
create function private.redaction_jour()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Africa/Tunis')::date
$$;

-- Les propositions permises par boutique et par jour (réglage de la plateforme ; 0 : suspendue partout).
create function private.redaction_limite()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (r.valeur #>> '{}')::integer from plateforme.reglages_plateforme r where r.cle = 'redaction.par_jour'), 100)
$$;

revoke execute on function private.redaction_jour() from public, anon, authenticated;
revoke execute on function private.redaction_limite() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Le compte : une ligne par boutique et par jour
-- ---------------------------------------------------------------------
create table private.redaction_usage (
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  jour           date not null,
  -- Les propositions demandées (chacune compte, même refusée : l'appel est payé).
  propositions   integer not null default 0 check (propositions >= 0),
  -- Celles que la vérification (ou le modèle) a refusées.
  refusees       integer not null default 0 check (refusees >= 0),
  jetons_entree  bigint not null default 0 check (jetons_entree >= 0),
  jetons_sortie  bigint not null default 0 check (jetons_sortie >= 0),
  -- Les jetons de la consigne relus depuis le cache (facturés au dixième, ou moins).
  jetons_cache   bigint not null default 0 check (jetons_cache >= 0),
  -- Le coût estimé, en millionièmes de dollar (le tarif du modèle, application/src/lib/gestion/claude.ts).
  cout_micro_usd bigint not null default 0 check (cout_micro_usd >= 0),
  modele         text check (modele is null or modele ~ '^[A-Za-z0-9._:@/-]{1,80}$'),
  derniere_le    timestamptz,
  primary key (boutique_id, jour)
);
revoke all on private.redaction_usage from public, anon, authenticated;
comment on table private.redaction_usage is
  'La rédaction par l''IA, comptée par boutique et par jour (heure de Tunis) : propositions demandées, refusées, jetons, coût estimé. La limite du jour se lit ici.';


-- ---------------------------------------------------------------------
-- Les propositions faites en lot, en attendant la relecture
-- ---------------------------------------------------------------------
create table private.redaction_propositions (
  id          bigint generated always as identity primary key,
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  produit_id  uuid not null,
  titre       text not null check (char_length(titre) between 1 and 70),
  description text not null check (char_length(description) between 1 and 200),
  conseil     text check (conseil is null or char_length(conseil) <= 300),
  cree_le     timestamptz not null default now(),
  cree_par    uuid references auth.users (id) on delete set null,
  decision    text check (decision in ('acceptee', 'retouchee', 'ecartee')),
  decide_le   timestamptz,
  decide_par  uuid references auth.users (id) on delete set null,
  foreign key (boutique_id, produit_id) references public.produits (boutique_id, id) on delete cascade
);
-- Une seule proposition en attente par fiche : la nouvelle remplace l'ancienne.
create unique index redaction_propositions_attente_idx on private.redaction_propositions (boutique_id, produit_id) where decision is null;
create index redaction_propositions_boutique_idx on private.redaction_propositions (boutique_id, cree_le desc);
revoke all on private.redaction_propositions from public, anon, authenticated;
comment on table private.redaction_propositions is
  'Les titres et descriptions pour Google proposés en lot par l''IA, en attente de relecture (sept jours), puis la décision du commerçant (acceptée, retouchée, écartée), gardée 90 jours pour la console.';


-- ---------------------------------------------------------------------
-- Pour l'équipe : l'état du module, ce qu'il reste aujourd'hui
-- ---------------------------------------------------------------------
create or replace function public.gestion_redaction_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := private.redaction_limite();
  v_faites integer;
begin
  perform private.catalogue_exige(p_boutique_id);
  select coalesce((select u.propositions from private.redaction_usage u
                    where u.boutique_id = p_boutique_id and u.jour = private.redaction_jour()), 0) into v_faites;
  return jsonb_build_object(
    'actif', private.redaction_active(p_boutique_id),
    'limite', v_limite,
    'faites', v_faites,
    'restantes', greatest(v_limite - v_faites, 0),
    -- Les fiches en vente sans description pour Google (ou une trop courte : moins de 70 caractères).
    'a_completer', (select count(*) from public.produits p
                     where p.boutique_id = p_boutique_id and p.publie
                       and char_length(btrim(coalesce(p.meta_description_fr, ''))) < 70),
    -- Les propositions faites en lot qui attendent la relecture.
    'a_relire', (select count(*) from private.redaction_propositions r
                  where r.boutique_id = p_boutique_id and r.decision is null and r.cree_le > now() - interval '7 days'));
end;
$$;

comment on function public.gestion_redaction_etat(uuid) is
  'La rédaction par l''IA pour la boutique : module ouvert ou non, la limite du jour et ce qu''il en reste, les fiches sans description pour Google, les propositions à relire. Toute l''équipe lit.';


-- ---------------------------------------------------------------------
-- Avant chaque appel : réserver les propositions (la limite du jour)
-- ---------------------------------------------------------------------
-- Rend le nombre accordé (moins que demandé si la limite approche). Deux
-- demandes simultanées passent l'une après l'autre (verrou de la ligne).
create function public.gestion_redaction_reserver(p_boutique_id uuid, p_nombre integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limite    integer := private.redaction_limite();
  v_jour      date := private.redaction_jour();
  v_faites    integer;
  v_accordees integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.redaction_active(p_boutique_id) then
    raise exception 'La rédaction n''est pas ouverte pour votre boutique' using errcode = 'check_violation', hint = 'redaction_module';
  end if;
  if p_nombre is null or p_nombre < 1 or p_nombre > 25 then
    raise exception 'De 1 à 25 propositions à la fois' using errcode = 'check_violation', hint = 'redaction_nombre';
  end if;
  if v_limite <= 0 then
    raise exception 'La rédaction par l''IA est suspendue pour le moment. Réessayez plus tard.' using errcode = 'check_violation', hint = 'redaction_limite';
  end if;
  insert into private.redaction_usage (boutique_id, jour) values (p_boutique_id, v_jour) on conflict do nothing;
  select u.propositions into v_faites from private.redaction_usage u
   where u.boutique_id = p_boutique_id and u.jour = v_jour for update;
  v_accordees := least(p_nombre, v_limite - v_faites);
  if v_accordees <= 0 then
    raise exception 'Limite du jour atteinte : % propositions par boutique et par jour. Elle se renouvelle à minuit.', v_limite
      using errcode = 'check_violation', hint = 'redaction_limite';
  end if;
  update private.redaction_usage u set propositions = u.propositions + v_accordees, derniere_le = now()
   where u.boutique_id = p_boutique_id and u.jour = v_jour;
  return v_accordees;
end;
$$;

-- Après l'appel : ce qu'il a coûté (jetons, coût estimé), et combien de propositions la vérification a refusées.
-- On n'ajoute que des valeurs bornées, jamais on ne retranche : une réservation faite reste comptée.
create function public.gestion_redaction_noter(p_boutique_id uuid, p_usage jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_jour   date := private.redaction_jour();
  v_u      jsonb := case when jsonb_typeof(p_usage) = 'object' then p_usage else '{}'::jsonb end;
  v_borne  constant bigint := 10000000;
  v_n      bigint;
  v_cle    text;
  v_modele text := nullif(btrim(coalesce(v_u ->> 'modele', '')), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  foreach v_cle in array array['refusees', 'jetons_entree', 'jetons_sortie', 'jetons_cache', 'cout_micro_usd'] loop
    if v_u ? v_cle then
      begin
        v_n := (v_u ->> v_cle)::bigint;
      exception when others then
        v_n := -1;
      end;
      if v_n is null or v_n < 0 or v_n > v_borne then
        raise exception 'Compte illisible : %', v_cle using errcode = 'check_violation', hint = 'redaction_usage';
      end if;
    end if;
  end loop;
  if v_modele is not null and v_modele !~ '^[A-Za-z0-9._:@/-]{1,80}$' then
    raise exception 'Modèle illisible' using errcode = 'check_violation', hint = 'redaction_usage';
  end if;
  update private.redaction_usage u set
    -- Jamais plus de refus que de propositions demandées.
    refusees       = least(u.refusees + coalesce((v_u ->> 'refusees')::integer, 0), u.propositions),
    jetons_entree  = u.jetons_entree + coalesce((v_u ->> 'jetons_entree')::bigint, 0),
    jetons_sortie  = u.jetons_sortie + coalesce((v_u ->> 'jetons_sortie')::bigint, 0),
    jetons_cache   = u.jetons_cache + coalesce((v_u ->> 'jetons_cache')::bigint, 0),
    cout_micro_usd = u.cout_micro_usd + coalesce((v_u ->> 'cout_micro_usd')::bigint, 0),
    modele         = coalesce(v_modele, u.modele),
    derniere_le    = now()
   where u.boutique_id = p_boutique_id and u.jour = v_jour;
  if not found then
    raise exception 'Aucune proposition demandée aujourd''hui' using errcode = 'check_violation', hint = 'redaction_usage';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- Les données d'une fiche, telles que le modèle les reçoit
-- ---------------------------------------------------------------------
-- Rien d'autre que la fiche : le nom, la marque, le rayon (son chemin), la
-- description, la fiche technique remplie, les déclinaisons en vente (leurs
-- valeurs), les prix des déclinaisons en vente ; et, pour l'écran, le titre
-- et la description pour Google déjà écrits. L'ordre des produits demandés
-- est gardé.
create function public.gestion_redaction_fiches(p_boutique_id uuid, p_produits uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if cardinality(p_produits) > 25 then
    raise exception 'Vingt-cinq fiches à la fois au plus' using errcode = 'check_violation', hint = 'redaction_nombre';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'slug', p.slug,
             'nom', coalesce(p.nom_fr, p.nom_ar),
             'marque', nullif(btrim(coalesce(p.marque, '')), ''),
             'rayon', nullif(private.chemin_rayon(p.boutique_id, p.categorie_id), ''),
             'description', nullif(btrim(coalesce(p.description_fr, '')), ''),
             'meta_titre', p.meta_titre_fr,
             'meta_description', p.meta_description_fr,
             'caracteristiques', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'libelle', a.label_fr,
                        -- Un nombre s'écrit à la française (« 3,2 »), comme sur la fiche.
                        'valeur', case when a.type = 'nombre' then replace(btrim(p.caracteristiques ->> a.cle), '.', ',')
                                       else btrim(p.caracteristiques ->> a.cle) end,
                        'unite', a.unite) order by a.position, a.label_fr)
                 from public.attributs a
                where a.boutique_id = p.boutique_id and nullif(btrim(coalesce(p.caracteristiques ->> a.cle, '')), '') is not null), '[]'::jsonb),
             'declinaisons', coalesce((
               select jsonb_agg(jsonb_build_object('axe', coalesce(nullif(btrim(o.label_fr), ''), o.cle), 'valeurs', x.valeurs) order by o.position, o.cle)
                 from public.produit_options o
                 cross join lateral (
                   select coalesce(jsonb_agg(w.valeur order by w.rang, w.valeur), '[]'::jsonb) as valeurs
                     from (select v.options ->> o.cle as valeur, min(v.position) as rang
                             from public.variantes v
                            where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                              and nullif(btrim(coalesce(v.options ->> o.cle, '')), '') is not null
                            group by 1) w) x
                where o.boutique_id = p.boutique_id and o.produit_id = p.id and jsonb_array_length(x.valeurs) > 0), '[]'::jsonb),
             'prix', (select case when count(*) > 0 then jsonb_build_object('min', min(v.prix_millimes), 'max', max(v.prix_millimes)) end
                        from public.variantes v
                       where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0)
           ) order by array_position(p_produits, p.id))
      from public.produits p
     where p.boutique_id = p_boutique_id and p.id = any(p_produits)), '[]'::jsonb);
end;
$$;

-- Les fiches en vente sans description pour Google (ou une de moins de 70
-- caractères), qui n'ont pas déjà une proposition en attente : les premières
-- dans l'ordre du catalogue, et combien il y en a en tout.
create function public.gestion_redaction_candidats(p_boutique_id uuid, p_limite integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 20), 0), 25);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return (
    with candidats as (
      select p.id, row_number() over (order by p.position, coalesce(p.nom_fr, p.nom_ar), p.id) as n
        from public.produits p
       where p.boutique_id = p_boutique_id and p.publie
         and char_length(btrim(coalesce(p.meta_description_fr, ''))) < 70
         and not exists (select 1 from private.redaction_propositions r
                          where r.boutique_id = p.boutique_id and r.produit_id = p.id
                            and r.decision is null and r.cree_le > now() - interval '7 days')
    )
    select jsonb_build_object(
             'total', (select count(*) from candidats),
             'ids', coalesce((select jsonb_agg(c.id order by c.n) from candidats c where c.n <= v_limite), '[]'::jsonb)));
end;
$$;


-- ---------------------------------------------------------------------
-- Le lot : garder les propositions, les relire, décider
-- ---------------------------------------------------------------------
create function public.gestion_redaction_proposer(p_boutique_id uuid, p_propositions jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e         jsonb;
  v_produit uuid;
  v_titre   text;
  v_desc    text;
  v_conseil text;
  n         integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.redaction_active(p_boutique_id) then
    raise exception 'La rédaction n''est pas ouverte pour votre boutique' using errcode = 'check_violation', hint = 'redaction_module';
  end if;
  if jsonb_typeof(p_propositions) is distinct from 'array' or jsonb_array_length(p_propositions) > 25 then
    raise exception 'De 0 à 25 propositions à la fois' using errcode = 'check_violation', hint = 'redaction_nombre';
  end if;
  -- Le ménage : une proposition pas relue en sept jours part ; une décision, au bout de 90 jours.
  delete from private.redaction_propositions r
   where r.boutique_id = p_boutique_id
     and ((r.decision is null and r.cree_le < now() - interval '7 days') or r.decide_le < now() - interval '90 days');
  for e in select * from jsonb_array_elements(p_propositions) loop
    v_produit := case when (e ->> 'produit_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (e ->> 'produit_id')::uuid end;
    v_titre := nullif(btrim(regexp_replace(coalesce(e ->> 'titre', ''), '\s+', ' ', 'g')), '');
    v_desc := nullif(btrim(regexp_replace(coalesce(e ->> 'description', ''), '\s+', ' ', 'g')), '');
    v_conseil := nullif(btrim(coalesce(e ->> 'conseil', '')), '');
    if v_produit is null or not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = v_produit) then
      raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
    end if;
    if v_titre is null or char_length(v_titre) > 70 or v_desc is null or char_length(v_desc) > 200 or char_length(v_conseil) > 300 then
      raise exception 'Proposition hors limites : un titre de 70 caractères au plus, une description de 200' using errcode = 'check_violation', hint = 'redaction_longueur';
    end if;
    delete from private.redaction_propositions r
     where r.boutique_id = p_boutique_id and r.produit_id = v_produit and r.decision is null;
    insert into private.redaction_propositions (boutique_id, produit_id, titre, description, conseil, cree_par)
    values (p_boutique_id, v_produit, v_titre, v_desc, v_conseil, auth.uid());
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Les propositions à relire (les plus anciennes d'abord), avec ce que Google montre aujourd'hui.
create function public.gestion_redaction_propositions(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'produit_id', p.id, 'slug', p.slug, 'nom', coalesce(p.nom_fr, p.nom_ar), 'publie', p.publie,
             'actuel_titre', p.meta_titre_fr, 'actuel_description', p.meta_description_fr,
             'titre', r.titre, 'description', r.description, 'conseil', r.conseil, 'cree_le', r.cree_le)
           order by r.cree_le, r.id)
      from private.redaction_propositions r
      join public.produits p on p.boutique_id = r.boutique_id and p.id = r.produit_id
     where r.boutique_id = p_boutique_id and r.decision is null and r.cree_le > now() - interval '7 days'), '[]'::jsonb);
end;
$$;

-- La décision du commerçant sur une proposition. L'enregistrement de ce qu'il
-- accepte passe AVANT, par gestion_enregistrer_referencement_produit (le même
-- que sur la fiche) : ici, on ne fait que noter la décision.
create function public.gestion_redaction_decider(p_boutique_id uuid, p_id bigint, p_decision text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_produit uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_decision is null or p_decision not in ('acceptee', 'retouchee', 'ecartee') then
    raise exception 'Décision inconnue : %', p_decision using errcode = 'check_violation', hint = 'redaction_decision';
  end if;
  update private.redaction_propositions r set decision = p_decision, decide_le = now(), decide_par = auth.uid()
   where r.boutique_id = p_boutique_id and r.id = p_id and r.decision is null
  returning r.produit_id into v_produit;
  if v_produit is null then
    raise exception 'Proposition introuvable, ou déjà décidée' using errcode = 'no_data_found', hint = 'redaction_proposition';
  end if;
  return v_produit;
end;
$$;


-- ---------------------------------------------------------------------
-- Pour la console : l'usage, le coût, la limite
-- ---------------------------------------------------------------------
create function public.console_redaction(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jour date := private.redaction_jour();
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'limite', private.redaction_limite(),
    'jour', v_jour,
    'boutiques_ouvertes', (select count(*) from plateforme.modules_actifs ma where ma.module = 'redaction' and ma.actif),
    'aujourdhui', (select jsonb_build_object(
                     'propositions', coalesce(sum(u.propositions), 0), 'refusees', coalesce(sum(u.refusees), 0),
                     'jetons_entree', coalesce(sum(u.jetons_entree), 0), 'jetons_sortie', coalesce(sum(u.jetons_sortie), 0),
                     'jetons_cache', coalesce(sum(u.jetons_cache), 0), 'cout_micro_usd', coalesce(sum(u.cout_micro_usd), 0))
                     from private.redaction_usage u where u.jour = v_jour),
    'trente_jours', (select jsonb_build_object(
                       'propositions', coalesce(sum(u.propositions), 0), 'refusees', coalesce(sum(u.refusees), 0),
                       'jetons_entree', coalesce(sum(u.jetons_entree), 0), 'jetons_sortie', coalesce(sum(u.jetons_sortie), 0),
                       'jetons_cache', coalesce(sum(u.jetons_cache), 0), 'cout_micro_usd', coalesce(sum(u.cout_micro_usd), 0))
                       from private.redaction_usage u where u.jour > v_jour - 30),
    'relues', (select jsonb_build_object(
                 'acceptees', count(*) filter (where r.decision = 'acceptee'),
                 'retouchees', count(*) filter (where r.decision = 'retouchee'),
                 'ecartees', count(*) filter (where r.decision = 'ecartee'),
                 'en_attente', count(*) filter (where r.decision is null and r.cree_le > now() - interval '7 days'))
                 from private.redaction_propositions r where r.cree_le > now() - interval '30 days'),
    'modele', (select u.modele from private.redaction_usage u where u.modele is not null
                order by u.derniere_le desc nulls last limit 1),
    'boutiques', coalesce((
      select jsonb_agg(x.b order by x.propositions desc, x.nom)
        from (select b.nom, sum(u.propositions) as propositions,
                     jsonb_build_object('slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration,
                                        'aujourdhui', coalesce(sum(u.propositions) filter (where u.jour = v_jour), 0),
                                        'propositions', sum(u.propositions), 'refusees', sum(u.refusees),
                                        'cout_micro_usd', sum(u.cout_micro_usd)) as b
                from private.redaction_usage u
                join plateforme.boutiques b on b.id = u.boutique_id
               where u.jour > v_jour - 30 and u.propositions > 0
               group by b.id, b.slug, b.nom, b.demonstration
               order by sum(u.propositions) desc, b.nom
               limit 10) x), '[]'::jsonb));
end;
$$;

-- La limite par boutique et par jour (super-administrateur, au journal) ; 0 suspend la rédaction partout.
create function public.console_regler_redaction(p_acteur uuid, p_par_jour integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant integer := private.redaction_limite();
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_par_jour is null or p_par_jour < 0 or p_par_jour > 1000 then
    raise exception 'De 0 (suspendue) à 1 000 propositions par boutique et par jour' using errcode = 'check_violation', hint = 'redaction_limite';
  end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par)
  values ('redaction.par_jour', to_jsonb(p_par_jour), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  perform private.console_trace(p_acteur, null, 'plateforme.redaction', null,
    jsonb_build_object('par_jour', v_avant), jsonb_build_object('par_jour', p_par_jour));
  return p_par_jour;
end;
$$;


-- ---------------------------------------------------------------------
-- Les droits
-- ---------------------------------------------------------------------
revoke execute on function public.gestion_redaction_reserver(uuid, integer),
  public.gestion_redaction_noter(uuid, jsonb),
  public.gestion_redaction_fiches(uuid, uuid[]),
  public.gestion_redaction_candidats(uuid, integer),
  public.gestion_redaction_proposer(uuid, jsonb),
  public.gestion_redaction_propositions(uuid),
  public.gestion_redaction_decider(uuid, bigint, text) from public, anon;
grant execute on function public.gestion_redaction_reserver(uuid, integer),
  public.gestion_redaction_noter(uuid, jsonb),
  public.gestion_redaction_fiches(uuid, uuid[]),
  public.gestion_redaction_candidats(uuid, integer),
  public.gestion_redaction_proposer(uuid, jsonb),
  public.gestion_redaction_propositions(uuid),
  public.gestion_redaction_decider(uuid, bigint, text) to authenticated;

revoke execute on function public.console_redaction(uuid), public.console_regler_redaction(uuid, integer) from public, anon, authenticated;
grant  execute on function public.console_redaction(uuid), public.console_regler_redaction(uuid, integer) to service_role;

notify pgrst, 'reload schema';
