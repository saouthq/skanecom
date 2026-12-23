-- =====================================================================
-- SkanEcom — VOIR PAR MAGASIN (alpha, Mourad, N022 et ses suites)
-- =====================================================================
--
-- « Combien a vendu Gabès ce mois-ci, combien y a-t-on retiré, combien doit-on me
-- reverser pour ses colis ? » Le tableau de bord et les encaissements parlaient de
-- toute la boutique ; le journal du stock exporté ne disait pas dans quel lieu.
--
--   · Tableau de bord : tous les lieux, ou un seul (p_lieu) ; et les lieux côte à
--     côte (commandes, retraits, ventes au comptoir, livré).
--   · Encaissements : l'argent des colis d'un lieu ; et ce qui a été payé au magasin
--     (comptoir et retraits), lieu par lieu, que l'écran ne montrait nulle part.
--     Un versement couvre souvent des colis de plusieurs lieux : vu d'un lieu, il
--     compte pour sa part, au prorata de ce qu'il attendait (comme …_argent_vrai).
--   · Exports : une colonne « Lieu » au journal du stock et aux commandes.
--
-- Sans deux lieux nommés, rien de tout cela ne se montre, et les exports gardent
-- leurs colonnes.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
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
-- Le tableau de bord
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz)',
  'p_jusqua timestamp with time zone)', 'p_jusqua timestamp with time zone, p_lieu uuid)',
  'where c.boutique_id = p_boutique_id and c.statut = ''livree''', 'where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu) and c.statut = ''livree''');
revoke execute on function private.argent_livre(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer)',
  'p_jours integer DEFAULT 30)', 'p_jours integer DEFAULT 30, p_lieu uuid DEFAULT NULL::uuid)',
  'and c.created_at >= v_avant and c.statut <> ''a_arbitrer''', 'and c.created_at >= v_avant and c.statut <> ''a_arbitrer'' and (p_lieu is null or c.lieu_id = p_lieu)',
  'private.argent_livre(p_boutique_id, v_debut, null)', 'private.argent_livre(p_boutique_id, v_debut, null, p_lieu)',
  E'      ''du'', v_aujourd - (v_jours - 1),',
  E'      ''lieux'', private.choix_lieux(p_boutique_id),\n'
  || E'      -- Les lieux côte à côte : seulement vus de toute la boutique, et s''il y en a deux.\n'
  || E'      ''par_lieu'', case when p_lieu is null and private.choix_lieux(p_boutique_id) is not null then (\n'
  || E'        select jsonb_agg(jsonb_build_object(''id'', x.id, ''nom'', x.nom, ''recues'', n.recues, ''livrees'', n.livrees,\n'
  || E'                                            ''retraits'', n.retraits, ''comptoir'', n.comptoir, ''encaisse_millimes'', n.encaisse) order by x.position, x.created_at)\n'
  || E'          from public.lieux_stock x\n'
  || E'          cross join lateral (\n'
  || E'            select count(*) as recues, count(*) filter (where p.statut = ''livree'') as livrees,\n'
  || E'                   count(*) filter (where p.mode_livraison = ''retrait'' and not p.sur_place) as retraits,\n'
  || E'                   count(*) filter (where p.sur_place) as comptoir,\n'
  || E'                   coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = ''livree''), 0) as encaisse\n'
  || E'              from periode p where p.tranche = ''courante'' and p.lieu_id = x.id) n\n'
  || E'         where x.boutique_id = p_boutique_id) end,\n'
  || E'      ''du'', v_aujourd - (v_jours - 1),');
drop function public.gestion_tableau_de_bord(uuid, integer);
revoke execute on function public.gestion_tableau_de_bord(uuid, integer, uuid) from public, anon;
grant  execute on function public.gestion_tableau_de_bord(uuid, integer, uuid) to authenticated, service_role;

select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date)',
  'p_au date)', 'p_au date, p_lieu uuid DEFAULT NULL::uuid)',
  'private.argent_livre(p_boutique_id, v_debut, v_fin)', 'private.argent_livre(p_boutique_id, v_debut, v_fin, p_lieu)',
  'c.created_at < v_fin and c.statut <> ''a_arbitrer''', 'c.created_at < v_fin and c.statut <> ''a_arbitrer'' and (p_lieu is null or c.lieu_id = p_lieu)');
drop function public.gestion_chiffres_periode(uuid, date, date);
revoke execute on function public.gestion_chiffres_periode(uuid, date, date, uuid) from public, anon;
grant  execute on function public.gestion_chiffres_periode(uuid, date, date, uuid) to authenticated, service_role;
drop function private.argent_livre(uuid, timestamptz, timestamptz);


-- ---------------------------------------------------------------------
-- Les encaissements
-- ---------------------------------------------------------------------
-- La part d'un lieu dans un versement : ses colis, ce qu'on en attendait, ce qui en est arrivé.
create function private.part_du_lieu(p_boutique_id uuid, p_numeros text[], p_attendu bigint, p_recu bigint, p_lieu uuid, out nombre integer, out attendu bigint, out recu bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_lieu is null then cardinality(p_numeros) else m.n end,
         case when p_lieu is null then p_attendu else m.somme end,
         case when p_lieu is null then p_recu else round(m.somme * p_recu::numeric / nullif(p_attendu, 0))::bigint end
    from (select count(*)::integer as n, coalesce(sum(coalesce(vc.montant_millimes, c.total_millimes)), 0)::bigint as somme
            from public.commandes c
            left join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
           where p_lieu is not null and c.boutique_id = p_boutique_id and c.numero = any (p_numeros) and c.lieu_id = p_lieu) m;
$$;
revoke execute on function private.part_du_lieu(uuid, text[], bigint, bigint, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_encaissements(uuid)',
  'p_boutique_id uuid)', 'p_boutique_id uuid, p_lieu uuid DEFAULT NULL::uuid)',
  E'         where c.boutique_id = p_boutique_id\n           and c.statut = ''livree''', E'         where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)\n           and c.statut = ''livree''',
  '''numeros'', to_jsonb(v.numeros),', '''numeros'', to_jsonb(v.numeros), ''part'', case when p_lieu is not null then (select to_jsonb(x) from private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x) end,',
  E'from (select * from public.versements v\n               where v.boutique_id = p_boutique_id\n',
  E'from (select * from public.versements v\n               where v.boutique_id = p_boutique_id\n                 and (p_lieu is null or exists (select 1 from public.commandes c where c.boutique_id = v.boutique_id and c.numero = any (v.numeros) and c.lieu_id = p_lieu))\n',
  'coalesce(sum(v.recu_millimes), 0)::bigint', 'coalesce(sum(x.recu), 0)::bigint',
  'coalesce(sum(v.recu_millimes - v.attendu_millimes), 0)::bigint', 'coalesce(sum(x.recu - x.attendu), 0)::bigint',
  E'from public.versements v\n       where v.boutique_id = p_boutique_id and v.annule_le is null and v.recu_le >= v_depuis)',
  E'from public.versements v\n        cross join lateral private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x\n'
  || E'       where v.boutique_id = p_boutique_id and v.annule_le is null and v.recu_le >= v_depuis and x.nombre > 0),\n'
  || E'    ''lieux'', private.choix_lieux(p_boutique_id),\n'
  || E'    -- Payé au magasin, sans livreur : le comptoir et les retraits, lieu par lieu.\n'
  || E'    ''au_magasin'', case when private.choix_lieux(p_boutique_id) is not null then (\n'
  || E'      select jsonb_agg(jsonb_build_object(''id'', l.id, ''nom'', l.nom, ''ventes'', n.ventes, ''retraits'', n.retraits,\n'
  || E'                                          ''jour_millimes'', n.jour, ''trente_millimes'', n.trente) order by l.position, l.created_at)\n'
  || E'        from public.lieux_stock l\n'
  || E'        cross join lateral (\n'
  || E'          select count(*) filter (where c.sur_place)::int as ventes, count(*) filter (where not c.sur_place)::int as retraits,\n'
  || E'                 coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where (c.livree_at at time zone ''Africa/Tunis'')::date = v_depuis + 29), 0)::bigint as jour,\n'
  || E'                 coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)::bigint as trente\n'
  || E'            from public.commandes c\n'
  || E'           where c.boutique_id = l.boutique_id and c.lieu_id = l.id and c.mode_livraison = ''retrait'' and c.statut = ''livree'' and c.mode_paiement = ''cod''\n'
  || E'             and (c.livree_at at time zone ''Africa/Tunis'')::date >= v_depuis) n\n'
  || E'       where l.boutique_id = p_boutique_id and (p_lieu is null or l.id = p_lieu) and (l.retrait or n.ventes + n.retraits > 0)) end');
drop function public.gestion_encaissements(uuid);
revoke execute on function public.gestion_encaissements(uuid, uuid) from public, anon;
grant  execute on function public.gestion_encaissements(uuid, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Les exports : le lieu, s'il y en a deux
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  E'  v_lignes jsonb;\n', E'  v_lignes jsonb;\n  v_lieux  boolean := private.choix_lieux(p_boutique_id) is not null;\n',
  E'''conditions_acceptees_le'', c.conditions_acceptees ->> ''le'')\n',
  E'''conditions_acceptees_le'', c.conditions_acceptees ->> ''le'')\n             || case when v_lieux then jsonb_build_object(''lieu'', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else ''{}''::jsonb end\n',
  E'''auteur'', u.email, ''commentaire'', m.commentaire)\n',
  E'''auteur'', u.email, ''commentaire'', m.commentaire)\n             || case when v_lieux then jsonb_build_object(''lieu'', (\n'
  || E'                  select string_agg(x.nom || case when ml.delta = m.delta then '''' else '' ('' || ml.delta || '')'' end, '', '' order by x.position, x.created_at)\n'
  || E'                    from public.stock_mouvement_lieux ml join public.lieux_stock x on x.boutique_id = ml.boutique_id and x.id = ml.lieu_id\n'
  || E'                   where ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id)) else ''{}''::jsonb end\n');
