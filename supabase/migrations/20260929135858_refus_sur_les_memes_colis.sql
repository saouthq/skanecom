-- =====================================================================
-- UN TAUX DE REFUS QUI SE COMPTE PAREIL DES DEUX CÔTÉS (console, N103)
-- =====================================================================
-- Refus d'une démonstration : 11 % dans la console, 12 % dans son propre
-- tableau de bord. Deux causes :
--   - la console comptait parmi les colis livrés les ventes remises au
--     comptoir, où rien ne peut être refusé, et les échanges, qui ne sont
--     pas des ventes de plus : une boutique qui vend beaucoup au magasin
--     paraissait saine alors qu'un colis sur quatre lui revenait. Même
--     erreur dans l'alerte « un refus sur quatre ». Corrigé ici ;
--   - la console prend les colis TERMINÉS dans la période, la boutique les
--     commandes REÇUES dans la période. Les deux se défendent : chaque
--     écran écrit désormais sous le chiffre sur quoi il porte.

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

select pg_temp.retouche('public.console_tableau(uuid,integer)',
  $a$and c.statut <> 'annulee'
                       and c.created_at >= v_d and c.created_at < v_f),$a$,
  $b$and c.statut <> 'annulee' and c.echange_de is null
                       and c.created_at >= v_d and c.created_at < v_f),$b$,
  $a$          'livrees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'
$a$, $b$          -- Les colis qu'un client pouvait refuser : ni une vente au comptoir, ni un échange (le taux de refus porte sur eux).
          'livres_colis', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree' and not c.sur_place and c.echange_de is null
                        and coalesce(c.livree_at, c.cloturee_at) >= v_d and coalesce(c.livree_at, c.cloturee_at) < v_f),
          'livrees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree' and c.echange_de is null
$b$,
  $a$          'refusees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee'
$a$, $b$          'refusees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee' and c.echange_de is null
$b$,
  $a$and c.statut <> 'annulee'
                         and c.created_at >= v_pd$a$, $b$and c.statut <> 'annulee' and c.echange_de is null
                         and c.created_at >= v_pd$b$,
  $a$where not b.demonstration and c.statut <> 'annulee' and c.created_at >= v_d$a$,
  $b$where not b.demonstration and c.statut <> 'annulee' and c.echange_de is null and c.created_at >= v_d$b$);

select pg_temp.retouche('public.console_sante(uuid)',
  $a$'livrees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'$a$,
  $b$'livrees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree' and not c.sur_place and c.echange_de is null$b$,
  $a$'refusees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee'$a$,
  $b$'refusees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee' and c.echange_de is null$b$);
