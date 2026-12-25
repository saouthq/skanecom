-- =====================================================================
-- L'AVOIR D'UN ÉCHANGE RACONTE L'ÉCHANGE, et la facture ne traite plus une
-- pièce rendue de « remise » (alpha, Nadia N101).
--
-- Nadia échange des bottes à 92,900 contre des ballerines à 68 et rend 24,900
-- en espèces. L'avoir disait « Remboursement partiel » : juste au millime,
-- muet sur le reste. Un échange écrit deux lignes d'argent : une à zéro, qui
-- porte la pièce rendue, et une pour l'écart, que l'avoir suit. Il cherchait
-- la pièce sur la seconde, et ne l'y trouvait jamais.
--
-- Dans l'autre sens, la facture d'un échange écrivait « remise 68,000 » pour
-- la valeur de la pièce rendue. Or la même ligne peut porter les deux : la
-- direction peut faire cadeau de l'écart, et cela, c'est une remise. On fige
-- donc la part de la pièce rendue à côté de la remise.
--
-- Les montants, les taux et les hors taxe ne changent pas.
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

-- « Échange CMD-1042 : 1 × Bottes · 39, contre 1 × Ballerines · 38 »
create function private.echange_en_clair(p_boutique_id uuid, p_echange_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'Échange ' || e.numero
         || coalesce(' : ' || (select private.pieces_en_clair(jsonb_agg(jsonb_build_object('quantite', x.q, 'nom', x.nom, 'libelle', x.libelle) order by x.le, x.nom))
                                 from (select sum(rt.quantite) as q, l.produit_nom as nom, l.variante_libelle as libelle, l.created_at as le
                                         from public.commande_remboursements r
                                         join public.commande_retours rt on rt.boutique_id = r.boutique_id and rt.remboursement_id = r.id
                                         join public.commande_lignes l on l.boutique_id = rt.boutique_id and l.id = rt.ligne_id
                                        where r.boutique_id = e.boutique_id and r.echange_id = e.id
                                        group by l.id, l.produit_nom, l.variante_libelle, l.created_at) x), '')
         || coalesce(', contre ' || (select private.pieces_en_clair(jsonb_agg(jsonb_build_object('quantite', l.quantite, 'nom', l.produit_nom, 'libelle', l.variante_libelle) order by l.created_at, l.produit_nom))
                                       from public.commande_lignes l where l.boutique_id = e.boutique_id and l.commande_id = e.id), '')
    from public.commandes e
   where e.boutique_id = p_boutique_id and e.id = p_echange_id;
$$;
revoke execute on function private.echange_en_clair(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_faire_avoir(uuid, text, uuid, text, text)',
$a$    v_motif := coalesce(v_motif, case when exists ($a$,
$b$    -- L'écart d'un échange : la pièce rendue est sur l'autre ligne, à zéro (…_avoir_d_un_echange).
    v_echange := private.echange_en_clair(p_boutique_id, v_r.echange_id);
    v_motif := coalesce(v_motif, case when v_echange is not null then 'Échange'
                                      when exists ($b$,
$a$  v_entiere boolean;
$a$,
$b$  v_entiere boolean;
  v_echange text;
$b$,
$a$  if v_montant = v_f.total_millimes then
$a$,
$b$  if v_echange is not null then
    -- Une ligne par taux, chacune sur le même échange, même quand il solde toute la facture.
    select jsonb_agg(jsonb_build_object('genre', 'avoir', 'nom', v_echange, 'taux', t.x -> 'taux', 'ht', t.x -> 'ht', 'ttc', t.x -> 'ttc') order by (t.x ->> 'taux')::integer desc) into v_lignes
      from jsonb_array_elements(v_taux) t(x);
  elsif v_montant = v_f.total_millimes then
$b$);

select pg_temp.retouche('public.gestion_faire_facture(uuid, text, text, text, boolean, boolean)',
$a$'remise_millimes', l.remise_millimes, 'taux', l.taux, 'ht', l.ht, 'ttc', l.ttc) order by l.rang), sum(l.ttc)
    into v_lignes, v_ttc from private.lignes_de_facture(v_c) l;$a$,
$b$'remise_millimes', l.remise_millimes, 'taux', l.taux, 'ht', l.ht, 'ttc', l.ttc)
                   -- La pièce rendue paie les premières lignes ; ce qui reste de la remise en est vraiment une.
                   || case when v_c.echange_de is null then '{}'::jsonb
                           else jsonb_build_object('rendue_millimes', least(l.cumul, v_c.echange_credit_millimes) - least(l.cumul - l.remise_millimes, v_c.echange_credit_millimes)) end order by l.rang), sum(l.ttc)
    into v_lignes, v_ttc from (select x.*, sum(x.remise_millimes) over (order by x.rang) as cumul from private.lignes_de_facture(v_c) x) l;$b$);
