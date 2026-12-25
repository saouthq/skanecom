-- =====================================================================
-- Relecture du suivi : deux choses que la première écriture laissait passer.
--
-- 1. Les lignes d'une facture (alpha, clients N068). L'écart entre le total du
--    taux et ses lignes allait tout entier sur UNE ligne. Il vaut un millime
--    avec deux ou trois lignes, plusieurs avec dix : dix articles à 2,000 à
--    19 % donnaient neuf fois 1,681 et une fois 1,678, pour le même prix.
--    · L'écart se répartit un millime par ligne, la plus forte d'abord, et
--      seulement sur celles que l'arrondi a poussées du mauvais côté (il y en a
--      toujours assez). Aucune ligne n'est donc à un millime ou plus de la
--      calculette. Les totaux ne bougent pas : ceux de la TVA du mois.
--
-- 2. Appliquer une demande du suivi, ou la classer, verrouillait la demande puis
--    la commande ; annuler ou confirmer fait l'inverse (la commande, puis ses
--    demandes par déclencheur). Deux collègues au même instant se bloquaient,
--    et l'un des deux recevait une erreur. La commande d'abord, comme partout
--    (private.commande_a_gerer, qui verrouille aussi ses échanges).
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
-- 1. Un millime par ligne, jamais plus
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.lignes_de_facture(public.commandes)',
  $a$  ), h as (
    select r.*, round(r.ttc * 100.0 / (100 + r.taux)) as seul, round(sum(r.ttc) over p * 100.0 / (100 + r.taux)) as du_taux,
           row_number() over (partition by r.taux order by r.ttc desc, r.rang) as force
      from r window p as (partition by r.taux)
  )
$a$,
  $b$  ), s as (
    select r.*, r.ttc * 100.0 / (100 + r.taux) as exact, round(r.ttc * 100.0 / (100 + r.taux)) as seul from r
  ), e as (
    select s.*, round(sum(s.ttc) over p * 100.0 / (100 + s.taux)) - sum(s.seul) over p as ecart from s window p as (partition by s.taux)
  ), h as (
    select e.*, row_number() over (partition by e.taux order by (e.exact - e.seul) * sign(e.ecart) > 0 desc, e.ttc desc, e.rang) as tour from e
  )
$b$,
  $a$         -- Chaque ligne s'arrondit seule ; ce qui manque au total du taux va sur la plus forte.
$a$,
  $b$         -- Chaque ligne s'arrondit seule ; ce qui manque au total du taux se répartit, un millime par ligne : les plus fortes, parmi celles que l'arrondi a poussées du mauvais côté.
$b$,
  $a$              else (r.seul + case when r.force = 1 then r.du_taux - sum(r.seul) over (partition by r.taux) else 0 end)::bigint end, r.ttc
$a$,
  $b$              else (r.seul + case when r.tour <= abs(r.ecart) then sign(r.ecart) else 0 end)::bigint end, r.ttc
$b$);

-- ---------------------------------------------------------------------
-- 2. La commande d'abord, la demande ensuite
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_appliquer_demande(uuid, uuid, timestamptz, bigint)',
  $a$  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id and d.genre in ('a_corriger', 'a_annuler') for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id for update;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
$a$,
  $b$  select c.* into v_c from public.commande_demandes d join public.commandes c on c.boutique_id = d.boutique_id and c.id = d.commande_id
   where d.boutique_id = p_boutique_id and d.id = p_demande_id and d.genre in ('a_corriger', 'a_annuler');
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  -- La commande d'abord (comme annuler ou confirmer, qui closent ses demandes ensuite), puis la demande, relue.
  v_c := private.commande_a_gerer(p_boutique_id, v_c.numero, '{proprietaire,admin,confirmateur}', null);
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
$b$);
select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
  $a$  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id for update;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
$a$,
  $b$  select c.* into v_c from public.commande_demandes d join public.commandes c on c.boutique_id = d.boutique_id and c.id = d.commande_id
   where d.boutique_id = p_boutique_id and d.id = p_demande_id;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  v_c := private.commande_a_gerer(p_boutique_id, v_c.numero, '{proprietaire,admin,confirmateur}', null);
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
$b$);
