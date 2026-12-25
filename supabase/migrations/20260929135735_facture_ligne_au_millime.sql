-- =====================================================================
-- Chaque ligne d'une facture au bon millime (alpha, clients N068). Sur
-- FA-2027-0001, 445,000 à 19 % donnait 373,949 hors taxe, et 13,000 donnait
-- 10,925 : le total était juste, deux lignes décalées d'un millime. Refaites à
-- la calculette, 373,950 et 10,924.
--
-- · Le hors taxe de chaque ligne s'arrondit seul. S'il manque un millime pour
--   faire le total du taux, il va sur la ligne la plus forte, jamais ailleurs.
-- · Les totaux, eux, ne changent pas : ce sont ceux de la TVA du mois. Une
--   facture déjà faite garde son contenu : il est rangé avec elle.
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
select pg_temp.retouche('private.lignes_de_facture(public.commandes)',
  $a$      from t left join public.commande_lignes l on l.boutique_id = p_c.boutique_id and l.id = t.ligne_id
  )
$a$,
  $b$      from t left join public.commande_lignes l on l.boutique_id = p_c.boutique_id and l.id = t.ligne_id
  ), h as (
    select r.*, round(r.ttc * 100.0 / (100 + r.taux)) as seul, round(sum(r.ttc) over p * 100.0 / (100 + r.taux)) as du_taux,
           row_number() over (partition by r.taux order by r.ttc desc, r.rang) as force
      from r window p as (partition by r.taux)
  )
$b$,
  $a$         case when r.taux is null then r.ttc
              else (round(sum(r.ttc) over w * 100.0 / (100 + r.taux)) - round((sum(r.ttc) over w - r.ttc) * 100.0 / (100 + r.taux)))::bigint end, r.ttc
    from r window w as (partition by r.taux order by r.rang);
$a$,
  $b$         -- Chaque ligne s'arrondit seule ; ce qui manque au total du taux va sur la plus forte.
         case when r.taux is null then r.ttc
              else (r.seul + case when r.force = 1 then r.du_taux - sum(r.seul) over (partition by r.taux) else 0 end)::bigint end, r.ttc
    from h r;
$b$);
