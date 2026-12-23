-- =====================================================================
-- L'ARGENT QU'UN ÉCHANGE REND : LE LIVREUR LE SAIT, SON COMPTE AUSSI
-- =====================================================================
-- Bêta (Slim S023, Hajer H025) : deux housses à 99 échangées contre deux
-- à 79. L'écran de l'échange disait bien « 20 à rendre, en espèces » ; le
-- bordereau, la tournée, les e-mails et le compte de la cliente disaient
-- « même prix ». Personne ne lui rendait ses 20 dinars, et si le livreur
-- le faisait, il les devait encore à la boutique.
--
--   · private.a_remettre : ce que le livreur remet au client en lui
--     portant l'échange (rendu en espèces, livré à domicile) ;
--   · Encaissements et les versements comptent le net : ce qu'il a pris,
--     moins ce qu'il a rendu ;
--   · le client lit ce qu'on lui rend, combien, et comment.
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

create function private.a_remettre(p_c public.commandes)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.echange_de is null or p_c.mode_livraison <> 'domicile' then 0 else coalesce((
    select sum(x.montant_millimes) from public.commande_remboursements x
     where x.boutique_id = p_c.boutique_id and x.echange_id = p_c.id and x.mode = 'especes'), 0)::bigint end;
$$;
comment on function private.a_remettre(public.commandes) is 'Un échange livré à domicile contre un article moins cher, l''écart rendu en espèces : ce que le livreur remet au client. Zéro partout ailleurs.';
revoke execute on function private.a_remettre(public.commandes) from public, anon, authenticated, service_role;

-- Le client : ce qu'on lui rend, et ce qu'il avait déjà payé avec la pièce rendue.
select pg_temp.retouche('private.echange_pour_acheteur(public.commandes)',
  $a$    'echanges', (select$a$,
  $b$    'rendu', case when p_c.echange_de is not null then (
       select jsonb_build_object('montant_millimes', x.montant_millimes, 'mode', x.mode, 'code', cp.code)
         from public.commande_remboursements x left join public.codes_promo cp on cp.boutique_id = x.boutique_id and cp.id = x.code_promo_id
        where x.boutique_id = p_c.boutique_id and x.echange_id = p_c.id and x.montant_millimes > 0 limit 1) end,
    'echanges', (select$b$);
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$        'a_rendre', private.echange_pour_acheteur(v_c) -> 'a_rendre',$a$,
  $b$        'a_rendre', private.echange_pour_acheteur(v_c) -> 'a_rendre',
        'rendu', private.echange_pour_acheteur(v_c) -> 'rendu',$b$);

-- Le compte du livreur : le net. Un échange qui a rendu de l'argent y est, en moins.
alter table public.versement_commandes drop constraint versement_commandes_montant_millimes_check;
comment on column public.versement_commandes.montant_millimes is 'Ce que ce colis devait rapporter : encaissé, moins ce que le livreur a rendu au client (un échange contre un article moins cher : négatif).';
select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$sum(c.total_millimes)::bigint as total_millimes,$a$, $b$sum(c.total_millimes - private.a_remettre(c))::bigint as total_millimes,$b$,
  $a$                 'total_millimes', c.total_millimes, 'livree_le', c.livree_at,$a$,
  $b$                 'total_millimes', c.total_millimes - private.a_remettre(c), 'rendu_millimes', nullif(private.a_remettre(c), 0), 'livree_le', c.livree_at,$b$,
  $a$and (c.echange_de is null or c.total_millimes > 0)$a$, $b$and (c.echange_de is null or c.total_millimes > 0 or private.a_remettre(c) > 0)$b$);
select pg_temp.retouche('public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text)',
  $a$c.transporteur, c.total_millimes
      from public.commandes c$a$, $b$c.transporteur, c.total_millimes - private.a_remettre(c) as total_millimes
      from public.commandes c$b$,
  $a$  insert into public.versements (boutique_id,$a$,
  $b$  if v_attendu < 0 then
    raise exception 'Ces colis ont rendu au client plus qu''ils n''ont rapporté : cochez-les avec les prochains colis de ce livreur, l''argent rendu s''en déduit'
      using errcode = 'check_violation', hint = 'negatif';
  end if;
  insert into public.versements (boutique_id,$b$,
  $a$  select p_boutique_id, v_id, c.id, c.total_millimes
$a$, $b$  select p_boutique_id, v_id, c.id, c.total_millimes - private.a_remettre(c)
$b$);
select pg_temp.retouche('private.argent_livre(uuid, timestamp with time zone, timestamp with time zone, uuid)',
  $a$    select c.id, c.total_millimes, c.rembourse_millimes,$a$, $b$    select c.id, c.total_millimes, c.rembourse_millimes, private.a_remettre(c) as remis,$b$,
  $a$coalesce(sum(l.total_millimes) filter (where l.par_livreur and l.versee is null), 0) as chez_livreurs,$a$,
  $b$-- Il a rendu de l'argent au client : il en doit d'autant moins.
           coalesce(sum(l.total_millimes - l.remis) filter (where l.par_livreur and l.versee is null), 0) as chez_livreurs,$b$);
select pg_temp.retouche('private.part_du_lieu(uuid, text[], bigint, bigint, uuid)',
  $a$coalesce(vc.montant_millimes, c.total_millimes)$a$, $b$coalesce(vc.montant_millimes, c.total_millimes - private.a_remettre(c))$b$);
