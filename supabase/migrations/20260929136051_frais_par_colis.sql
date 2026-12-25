-- =====================================================================
-- Les frais du livreur : tant par colis, au jour de son versement
-- (alpha, Nadia N105 et N109, Mourad N096).
--
-- N105. Cinquante-cinq dinars de frais étaient partagés selon le prix du
-- colis : l'échange de Salma (−24,900) avait des frais négatifs, comme si
-- le livreur payait pour l'avoir porté. Et comme chaque part suivait le
-- mois de la livraison, noter un versement le 8 février changeait janvier,
-- déjà donné au comptable.
-- · Un livreur prend tant par colis porté : ses frais se partagent à
--   parts égales entre les colis du versement, jamais selon leur prix.
--   Ce qui manque en plus de ses frais, lui, est de l'argent encaissé et
--   pas rendu : il se partage selon ce que chaque colis a rapporté.
-- · Dans « Le mois en argent », ses frais comptent le jour où il verse,
--   pas le jour de la livraison : un mois fini ne bouge plus tout seul.
--   Les colis du mois pas encore reversés se disent à part, avec ce que
--   leurs frais pourraient faire ; ce qu'on a cessé d'attendre compte le
--   jour où on l'a dit.
--
-- N109, N096. Un colis porté sans rien à encaisser (remplacement, déjà
-- payé, compte pro) et un colis refusé coûtent aussi une course : ils se
-- cochent dans le versement, pour 0. « Autres frais », avec sa raison,
-- compte le reste (le retour d'un refus à 8 dinars). Et un ancien écart qui
-- n'était que des frais se dit après coup.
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

-- frais_millimes reste le total de ce qu'il garde : par colis, plus ceci.
alter table public.versements
  add column autres_frais_millimes bigint not null default 0 check (autres_frais_millimes >= 0),
  add column autres_frais_raison text check (char_length(autres_frais_raison) between 1 and 250),
  add constraint versements_autres_frais_dits check ((autres_frais_millimes > 0) = (autres_frais_raison is not null));

-- Ce qu'il garde a-t-il été dit ? Sinon son écart mêle ses frais et ce qui manque.
create function private.frais_dits(p_v public.versements)
returns boolean language sql immutable set search_path = '' as $$ select p_v.frais_colis_millimes is not null or p_v.autres_frais_millimes > 0 $$;
revoke execute on function private.frais_dits(public.versements) from public, anon, authenticated, service_role;

create or replace function private.manque_versement(p_v public.versements)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_v.annule_le is null and p_v.solde_le is null and (p_v.frais_colis_millimes is not null or p_v.autres_frais_millimes > 0)
              then greatest(p_v.attendu_millimes - p_v.frais_millimes - p_v.recu_millimes, 0) else 0 end;
$$;

-- Porté par un livreur, jusqu'à la porte : livré, ou refusé et rapporté. Il en compte la course même sans rien encaisser.
create function private.porte_par_livreur(p_c public.commandes)
returns boolean language sql immutable set search_path = '' as $$
  select p_c.mode_livraison = 'domicile' and not p_c.sur_place
     and (p_c.statut = 'livree' or (p_c.statut = 'refusee' and p_c.expediee_at is not null and p_c.colis_perdu_le is null))
$$;
revoke execute on function private.porte_par_livreur(public.commandes) from public, anon, authenticated, service_role;

-- Ce qu'il en a rapporté : rien d'un colis refusé, déjà payé, ou qui se règle plus tard.
create function private.rapporte_par_livreur(p_c public.commandes)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  return case when p_c.statut = 'livree' then private.du_livreur(p_c) else 0 end;
end;
$$;
revoke execute on function private.rapporte_par_livreur(public.commandes) from public, anon, authenticated, service_role;

-- Un versement, colis par colis : ce qu'il en a rapporté, sa part des frais (la même pour tous), sa part de ce qui manque.
-- Chaque part est une différence de cumuls arrondis : leur somme fait le total, au millime.
create function private.parts_du_versement(p_v public.versements)
returns table (commande_id uuid, lieu_id uuid, montant bigint, frais bigint, manque bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_dits   boolean := private.frais_dits(p_v);
  v_manque numeric := p_v.attendu_millimes - p_v.frais_millimes - p_v.recu_millimes;
begin
  return query
    with colis as (
      select c.id, c.lieu_id as lieu, coalesce(vc.montant_millimes, private.rapporte_par_livreur(c)) as m
        from public.commandes c
        left join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id and vc.versement_id = p_v.id
       where c.boutique_id = p_v.boutique_id and c.numero = any (p_v.numeros)
    ), rangs as (
      select k.*, row_number() over (order by k.id) as rang, count(*) over () as n,
             sum(greatest(k.m, 0)) over () as poids, sum(greatest(k.m, 0)) over (order by k.id) as cumul
        from colis k
    )
    select r.id, r.lieu, r.m::bigint,
           (round(p_v.frais_millimes::numeric * r.rang / r.n) - round(p_v.frais_millimes::numeric * (r.rang - 1) / r.n))::bigint,
           -- Ses frais pas dits, ce qu'il a retenu est surtout ses frais : par colis, aussi.
           (case when v_dits and r.poids > 0 then round(v_manque * r.cumul / r.poids) - round(v_manque * (r.cumul - greatest(r.m, 0)) / r.poids)
                 else round(v_manque * r.rang / r.n) - round(v_manque * (r.rang - 1) / r.n) end)::bigint
      from rangs r;
end;
$$;
revoke execute on function private.parts_du_versement(public.versements) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- L'argent livré d'une période : la même part, par colis
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$  with livrees as ($a$,
  $b$  with vus as materialized (
    select distinct vc.versement_id
      from public.commandes c join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
     where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)
       and case c.statut when 'livree' then c.livree_at when 'refusee' then c.cloturee_at end >= p_depuis
       and (p_jusqua is null or case c.statut when 'livree' then c.livree_at when 'refusee' then c.cloturee_at end < p_jusqua)
  ), parts as materialized (
    select p.commande_id, private.frais_dits(vs) as frais_dits, p.frais + p.manque as retenu, p.frais
      from vus join public.versements vs on vs.boutique_id = p_boutique_id and vs.id = vus.versement_id and vs.annule_le is null
     cross join lateral private.parts_du_versement(vs) p
  ), livrees as ($b$,
  $a$           v.versee, v.retenu, v.frais, v.frais_dits,$a$,
  $b$           v.commande_id is not null as versee, v.retenu, v.frais, v.frais_dits,$b$,
  $a$      left join lateral (
        select true as versee, vs.frais_colis_millimes is not null as frais_dits,
               vc.montant_millimes - private.part_versement(vs.recu_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) as retenu,
               private.part_versement(vs.frais_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) as frais
          from public.versement_commandes vc
          join public.versements vs on vs.boutique_id = vc.boutique_id and vs.id = vc.versement_id and vs.annule_le is null
         cross join lateral (select coalesce(sum(x.montant_millimes), 0)::bigint as avant from public.versement_commandes x
                              where x.boutique_id = vc.boutique_id and x.versement_id = vc.versement_id and x.commande_id < vc.commande_id) k
         where vc.boutique_id = c.boutique_id and vc.commande_id = c.id
         limit 1) v on true
$a$,
  $b$      left join parts v on v.commande_id = c.id
$b$,
  $a$       and c.livree_at >= p_depuis and (p_jusqua is null or c.livree_at < p_jusqua)
  ), t as ($a$,
  $b$       and c.livree_at >= p_depuis and (p_jusqua is null or c.livree_at < p_jusqua)
  ), refusees as (
    -- Refusés à la porte, et comptés par le livreur : leur course sort aussi de ce qu'il rend.
    select v.retenu, v.frais, v.frais_dits from public.commandes c join parts v on v.commande_id = c.id
     where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu) and c.statut = 'refusee'
       and c.cloturee_at >= p_depuis and (p_jusqua is null or c.cloturee_at < p_jusqua)
  ), t as ($b$,
  $a$filter (where l.par_livreur and l.versee is null), 0) as chez_livreurs,$a$,
  $b$filter (where l.par_livreur and not l.versee), 0) as chez_livreurs,$b$,
  $a$           coalesce(sum(coalesce(l.retenu, 0)) filter (where l.par_livreur and l.versee), 0) as retenu,$a$,
  $b$           coalesce(sum(l.retenu), 0) + (select coalesce(sum(x.retenu), 0) from refusees x) as retenu,$b$,
  $a$           coalesce(sum(coalesce(l.frais, 0)) filter (where l.par_livreur and l.versee), 0) as frais,$a$,
  $b$           coalesce(sum(l.frais), 0) + (select coalesce(sum(x.frais), 0) from refusees x) as frais,$b$,
  $a$           coalesce(sum(coalesce(l.retenu, 0)) filter (where l.par_livreur and l.versee and not l.frais_dits), 0) as sans_frais_dits,$a$,
  $b$           coalesce(sum(l.retenu) filter (where not l.frais_dits), 0) + (select coalesce(sum(x.retenu) filter (where not x.frais_dits), 0) from refusees x) as sans_frais_dits,$b$);

-- ---------------------------------------------------------------------
-- Noter le versement
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint)',
  $a$p_frais_colis_millimes bigint DEFAULT NULL::bigint)$a$,
  $b$p_frais_colis_millimes bigint DEFAULT NULL::bigint, p_autres_frais_millimes bigint DEFAULT NULL::bigint, p_autres_frais_raison text DEFAULT NULL::text)$b$,
  $a$  v_frais     bigint;
begin$a$,
  $b$  v_frais     bigint;
  v_autres    bigint := coalesce(p_autres_frais_millimes, 0);
  v_raison    text := nullif(btrim(regexp_replace(coalesce(p_autres_frais_raison, ''), '\s+', ' ', 'g')), '');
begin$b$,
  $a$  if p_recu_le is null or p_recu_le > v_aujourd$a$,
  $b$  if v_autres < 0 or v_autres > 100000000 then
    raise exception 'Les autres frais sont invalides' using errcode = 'check_violation', hint = 'autres_frais';
  end if;
  if v_autres > 0 and (v_raison is null or char_length(v_raison) > 120) then
    raise exception 'Dites à quoi correspondent ces autres frais (120 caractères au plus)' using errcode = 'check_violation', hint = 'raison';
  end if;
  if p_recu_le is null or p_recu_le > v_aujourd$b$,
  $a$c.mode_livraison, c.transporteur, private.du_livreur(c) as total_millimes, private.par_livreur(c) as par_livreur$a$,
  $b$c.mode_livraison, c.transporteur, private.rapporte_par_livreur(c) as total_millimes, private.porte_par_livreur(c) as porte$b$,
  $a$    if v_commande.statut <> 'livree' or not v_commande.par_livreur then
      raise exception 'La commande % n''est pas un colis livré payé au livreur', v_commande.numero$a$,
  $b$    if not v_commande.porte then
      raise exception 'La commande % n''est pas un colis porté par un livreur', v_commande.numero$b$,
  $a$  -- Ses frais, sans jamais dépasser ce qu'il a encaissé.
  v_frais := least(coalesce(p_frais_colis_millimes, 0) * cardinality(v_numeros), v_attendu);
$a$,
  $b$  -- Rien à encaisser sur aucun : le chèque d'un compte pro, ou un virement, se note comme un règlement de sa commande.
  if v_attendu = 0 and p_recu_millimes > 0 then
    raise exception 'Il n''y avait rien à encaisser sur ces colis : ce que le client a réglé se note sur sa commande' using errcode = 'check_violation', hint = 'rien';
  end if;
  -- Tant par colis porté, et le reste. Au-delà de ce qu'il a encaissé, c'est la boutique qui lui doit : ils partent avec ses
  -- prochains colis (les plafonner en silence effaçait une dette).
  v_frais := coalesce(p_frais_colis_millimes, 0) * cardinality(v_numeros) + v_autres;
  if v_frais > v_attendu then
    raise exception 'Ses frais (% millimes) dépassent ce qu''il a encaissé sur ces colis (% millimes) : cochez-les avec ses prochains, ils s''en déduiront', v_frais, v_attendu
      using errcode = 'check_violation', hint = 'frais_trop';
  end if;
$b$,
  $a$frais_colis_millimes, frais_millimes)$a$, $b$frais_colis_millimes, frais_millimes, autres_frais_millimes, autres_frais_raison)$b$,
  $a$p_frais_colis_millimes, v_frais)$a$, $b$p_frais_colis_millimes, v_frais, v_autres, case when v_autres > 0 then v_raison end)$b$,
  $a$  select p_boutique_id, v_id, c.id, private.du_livreur(c)$a$, $b$  select p_boutique_id, v_id, c.id, private.rapporte_par_livreur(c)$b$);
drop function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint);
revoke execute on function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint, bigint, text) from public, anon;
grant execute on function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint, bigint, text) to authenticated, service_role;

-- « Il manque 8,000 » n'était que le retour d'un colis refusé : dit après coup, le compte est bon. Vaut aussi pour un
-- versement qu'on a cessé d'attendre, et pour ceux d'avant, où ses frais n'étaient pas notés.
create function public.gestion_ecart_en_frais(p_boutique_id uuid, p_versement_id uuid, p_montant_millimes bigint, p_raison text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v        public.versements;
  v_ecart  bigint;
  v_raison text := nullif(btrim(regexp_replace(coalesce(p_raison, ''), '\s+', ' ', 'g')), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select * into v from public.versements x where x.boutique_id = p_boutique_id and x.id = p_versement_id for update;
  if v.id is null or v.annule_le is not null then
    raise exception 'Versement introuvable, ou annulé' using errcode = 'no_data_found', hint = 'versement';
  end if;
  v_ecart := v.attendu_millimes - v.frais_millimes - v.recu_millimes;
  if v_ecart <= 0 then
    raise exception 'Rien ne manque sur ce versement' using errcode = 'check_violation', hint = 'complet';
  end if;
  if p_montant_millimes is null or p_montant_millimes <= 0 or p_montant_millimes > v_ecart then
    raise exception 'L''écart de ce versement n''est que de % millimes', v_ecart using errcode = 'check_violation', hint = 'ecart_frais';
  end if;
  if v_raison is null or char_length(v_raison) > 120 then
    raise exception 'Dites à quoi correspondent ces frais (120 caractères au plus)' using errcode = 'check_violation', hint = 'raison';
  end if;
  update public.versements x
     set frais_millimes = x.frais_millimes + p_montant_millimes, autres_frais_millimes = x.autres_frais_millimes + p_montant_millimes,
         autres_frais_raison = left(concat_ws(' ; ', x.autres_frais_raison, v_raison), 250)
   where x.boutique_id = p_boutique_id and x.id = v.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'versement.ecart_en_frais', coalesce(v.transporteur, 'Transporteur non précisé') || ', versement du ' || private.jour_dit(v.recu_le),
    jsonb_build_object('ecart_millimes', -v_ecart), jsonb_build_object('ecart_millimes', p_montant_millimes - v_ecart, 'raison', v_raison));
  return jsonb_build_object('id', v.id, 'montant_millimes', p_montant_millimes, 'reste_millimes', v_ecart - p_montant_millimes);
end;
$$;
revoke execute on function public.gestion_ecart_en_frais(uuid, uuid, bigint, text) from public, anon;
grant execute on function public.gestion_ecart_en_frais(uuid, uuid, bigint, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- L'écran des encaissements
-- ---------------------------------------------------------------------
-- La part d'un lieu dans un versement : ses colis, ce qu'il en attendait, ce qui en est arrivé, sa part des frais.
drop function private.part_du_lieu(uuid, text[], bigint, bigint, uuid);
create function private.part_du_lieu(p_v public.versements, p_lieu uuid, out nombre integer, out attendu bigint, out recu bigint, out frais bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_lieu is null then
    nombre := cardinality(p_v.numeros); attendu := p_v.attendu_millimes; recu := p_v.recu_millimes; frais := p_v.frais_millimes;
    return;
  end if;
  select count(*)::integer, coalesce(sum(p.montant), 0), coalesce(sum(p.montant - p.frais - p.manque), 0), coalesce(sum(p.frais), 0)
    into nombre, attendu, recu, frais
    from private.parts_du_versement(p_v) p where p.lieu_id = p_lieu;
end;
$$;
revoke execute on function private.part_du_lieu(public.versements, uuid) from public, anon, authenticated, service_role;

-- Portés sans rien à encaisser, depuis deux mois, et dans aucun versement : ils se cochent si le livreur en compte la course.
create function private.portes_sans_encaisser(p_boutique_id uuid, p_cle text, p_lieu uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('numero', c.numero, 'client', coalesce(c.livraison_nom, c.contact_nom), 'ville', c.livraison_ville, 'total_millimes', 0,
                       'livree_le', coalesce(c.livree_at, c.cloturee_at), 'suivi', c.numero_suivi,
                       'motif', case when c.statut = 'refusee' then 'refuse' when c.mode_paiement = 'konnect' then 'en_ligne' when c.mode_paiement = 'echeance' then 'echeance' else 'echange' end)
                     order by coalesce(c.livree_at, c.cloturee_at), c.numero)
      from public.commandes c
     where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)
       and c.statut in ('livree', 'refusee') and coalesce(c.livree_at, c.cloturee_at) >= now() - interval '60 days'
       and private.cle_transporteur(c.transporteur) = p_cle and private.porte_par_livreur(c)
       and (c.statut = 'refusee' or not private.par_livreur(c) or (c.echange_de is not null and c.total_millimes = 0 and private.a_remettre(c) = 0))
       and not exists (select 1 from public.versement_commandes vc where vc.boutique_id = c.boutique_id and vc.commande_id = c.id)), '[]'::jsonb);
end;
$$;
revoke execute on function private.portes_sans_encaisser(uuid, text, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$jsonb_build_object('frais_colis_millimes', private.frais_du_livreur(p_boutique_id, g.cle))$a$,
  $b$jsonb_build_object('frais_colis_millimes', private.frais_du_livreur(p_boutique_id, g.cle), 'sans_encaisser', private.portes_sans_encaisser(p_boutique_id, g.cle, p_lieu))$b$,
  $a$'frais_millimes', v.frais_millimes,
               'manque_millimes'$a$,
  $b$'frais_millimes', v.frais_millimes, 'autres_frais_millimes', v.autres_frais_millimes, 'autres_frais_raison', v.autres_frais_raison,
               'manque_millimes'$b$,
  $a$from private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x) end,$a$,
  $b$from private.part_du_lieu(v, p_lieu) x) end,$b$,
  $a$'frais_millimes', coalesce(sum(f.frais), 0)::bigint,$a$, $b$'frais_millimes', coalesce(sum(x.frais), 0)::bigint,$b$,
  $a$coalesce(sum(x.recu - x.attendu + f.frais), 0)$a$, $b$coalesce(sum(x.recu - x.attendu + x.frais), 0)$b$,
  $a$count(*) filter (where v.frais_colis_millimes is null)::int,$a$, $b$count(*) filter (where not private.frais_dits(v))::int,$b$,
  $a$filter (where v.frais_colis_millimes is null), 0)::bigint)$a$, $b$filter (where not private.frais_dits(v)), 0)::bigint)$b$,
  $a$        cross join lateral private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x
        cross join lateral (select case when p_lieu is null then v.frais_millimes else round(v.frais_millimes * x.attendu::numeric / nullif(v.attendu_millimes, 0)) end as frais) f
$a$,
  $b$        cross join lateral private.part_du_lieu(v, p_lieu) x
$b$);

-- ---------------------------------------------------------------------
-- Le mois en argent : les versements du mois, pas ceux de ses colis
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$  v_livreurs record;
begin$a$,
  $b$  v_livreurs record;
  v_reste    record;
begin$b$,
  $a$  -- Les colis du mois payés au livreur : ce qu'il en a gardé, ce qu'il en gardera, ce qui manque.
  select count(*)::integer as colis,
         count(*) filter (where vs.id is null)::integer as a_verser,
         count(*) filter (where vs.id is null and f.frais is null)::integer as sans_frais,
         coalesce(sum(case when vs.id is null then coalesce(f.frais, 0)
                           when vs.frais_colis_millimes is not null then private.part_versement(vs.frais_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes)
                           else vc.montant_millimes - private.part_versement(vs.recu_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as garde,
         coalesce(sum(case when vs.frais_colis_millimes is not null and vs.solde_le is null
                           then private.part_versement(greatest(vs.attendu_millimes - vs.frais_millimes - vs.recu_millimes, 0), vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as manque,
         coalesce(sum(case when vs.frais_colis_millimes is not null and vs.solde_le is not null
                           then private.part_versement(greatest(vs.attendu_millimes - vs.frais_millimes - vs.recu_millimes, 0), vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as perdu
    into v_livreurs
    from public.commandes c
    left join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
    left join public.versements vs on vs.boutique_id = vc.boutique_id and vs.id = vc.versement_id
    left join lateral (select coalesce(sum(x.montant_millimes), 0)::bigint as avant from public.versement_commandes x
                        where x.boutique_id = vc.boutique_id and x.versement_id = vc.versement_id and x.commande_id < vc.commande_id) k on true
    left join lateral (select private.frais_du_livreur(p_boutique_id, private.cle_transporteur(c.transporteur)) as frais where vs.id is null) f on true
   where c.boutique_id = p_boutique_id and c.statut = 'livree' and private.par_livreur(c)
     and c.livree_at >= v_debut and c.livree_at < v_fin
     and (c.echange_de is null or c.total_millimes > 0 or private.a_remettre(c) > 0);
$a$,
  $b$  -- Les versements du mois : ce que les livreurs y ont gardé, ce qui y manque encore. Ce qu'on a cessé d'attendre compte le
  -- mois où on l'a dit. Un mois fini ne bouge donc plus quand on note un versement (alpha, Nadia N105).
  select count(*) filter (where v.recu_le >= v_mois and v.recu_le < v_suivant)::integer as versements,
         coalesce(sum(cardinality(v.numeros)) filter (where v.recu_le >= v_mois and v.recu_le < v_suivant), 0)::integer as colis,
         count(*) filter (where v.recu_le >= v_mois and v.recu_le < v_suivant and not private.frais_dits(v) and v.recu_millimes < v.attendu_millimes)::integer as sans_frais,
         coalesce(sum(case when private.frais_dits(v) then v.frais_millimes else greatest(v.attendu_millimes - v.recu_millimes, 0) end)
                  filter (where v.recu_le >= v_mois and v.recu_le < v_suivant), 0)::bigint as garde,
         coalesce(sum(private.manque_versement(v)) filter (where v.recu_le >= v_mois and v.recu_le < v_suivant), 0)::bigint as manque,
         coalesce(sum(greatest(v.attendu_millimes - v.frais_millimes - v.recu_millimes, 0)) filter (where v.solde_le >= v_debut and v.solde_le < v_fin), 0)::bigint as perdu
    into v_livreurs
    from public.versements v where v.boutique_id = p_boutique_id and v.annule_le is null;
  -- Les colis du mois que ces frais ne comptent pas : pas encore reversés (ce qu'ils pourraient coûter, au tarif connu), et
  -- ceux où il n'y avait rien à encaisser, dans aucun versement.
  select count(*) filter (where x.du)::integer as a_verser, count(*) filter (where x.du and x.tarif is null)::integer as sans_tarif,
         coalesce(sum(x.tarif) filter (where x.du), 0)::bigint as a_venir, count(*) filter (where not x.du)::integer as sans_encaisser
    into v_reste
    from (select private.par_livreur(c) and (c.echange_de is null or c.total_millimes > 0 or private.a_remettre(c) > 0) as du,
                 private.frais_du_livreur(p_boutique_id, private.cle_transporteur(c.transporteur)) as tarif
            from public.commandes c
           where c.boutique_id = p_boutique_id and c.statut = 'livree' and private.porte_par_livreur(c)
             and c.livree_at >= v_debut and c.livree_at < v_fin
             and not exists (select 1 from public.versement_commandes vc where vc.boutique_id = c.boutique_id and vc.commande_id = c.id)) x;
$b$,
  $a$'livreurs', jsonb_build_object('colis', v_livreurs.colis, 'a_verser', v_livreurs.a_verser, 'sans_frais', v_livreurs.sans_frais,
                                   'garde_millimes'$a$,
  $b$'livreurs', jsonb_build_object('versements', v_livreurs.versements, 'colis', v_livreurs.colis, 'sans_frais', v_livreurs.sans_frais,
                                   'a_verser', v_reste.a_verser, 'sans_tarif', v_reste.sans_tarif, 'a_venir_millimes', v_reste.a_venir, 'sans_encaisser', v_reste.sans_encaisser,
                                   'garde_millimes'$b$,
  $a$    'refusees', $a$,
  $b$    -- (parmi les refusés, ceux dont un versement compte déjà la course)
    'refusees_comptees', (select count(*) from public.commandes c join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
                           where c.boutique_id = p_boutique_id and c.statut = 'refusee' and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    'refusees', $b$);

drop function private.part_versement(bigint, bigint, bigint, bigint);

notify pgrst, 'reload schema';
