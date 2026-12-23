-- =====================================================================
-- LE DERNIER JOUR D'UNE PROMOTION, DIT À LA CLIENTE
-- =====================================================================
-- Alpha, Nadia N092, N093 : elle a donné un dernier jour à sa promotion ;
-- la fiche ne montrait que le prix barré. « Jusqu'au 31 janvier », ça fait
-- acheter. Et l'aperçu alignait des prix sans dire de quels articles.
--
--   · public.promo_jusqu_au : le dernier jour où ce produit garde son prix
--     baissé (la vitrine le demande seulement pour un prix barré) ;
--   · l'aperçu d'une opération nomme un article par exemple.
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

create function public.promo_jusqu_au(p_boutique_id uuid, p_produit_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  -- La fin tombe à minuit : le dernier jour est la veille.
  select min((s.fin at time zone 'Africa/Tunis' - interval '1 second')::date)
    from public.soldes s
    join public.soldes_lignes l on l.boutique_id = s.boutique_id and l.solde_id = s.id and l.issue is null
    join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
   where s.boutique_id = p_boutique_id and s.statut = 'en_cours' and s.fin > now()
     and v.produit_id = p_produit_id
     and exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active');
$$;
comment on function public.promo_jusqu_au(uuid, uuid) is
  'Le dernier jour (heure de Tunis) où un produit garde son prix baissé ; null : pas de promotion en cours, ou sans dernier jour.';
revoke execute on function public.promo_jusqu_au(uuid, uuid) from public;
grant execute on function public.promo_jusqu_au(uuid, uuid) to anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_apercu_soldes(uuid, uuid, integer)',
  $a$jsonb_build_object('avant', x.prix_millimes,$a$, $b$jsonb_build_object('nom', x.nom, 'avant', x.prix_millimes,$b$,
  $a$from (select distinct t2.prix_millimes from touchees t2 where not t2.deja order by t2.prix_millimes desc limit 3) x)$a$,
  $b$from (select t2.prix_millimes, min(coalesce(p.nom_fr, p.nom_ar)) as nom
                  from touchees t2 join public.produits p on p.boutique_id = p_boutique_id and p.id = t2.produit_id
                 where not t2.deja group by t2.prix_millimes order by t2.prix_millimes desc limit 3) x)$b$);
