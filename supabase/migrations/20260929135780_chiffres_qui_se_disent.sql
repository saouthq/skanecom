-- =====================================================================
-- UN COLIS PERDU N'EST PAS REVENU, et un taux se comprend (alpha, Nadia N095
-- et N102).
--
-- Le livreur a perdu un colis de 156 dinars. La commande est « refusée »,
-- faute d'autre mot, et le tableau de bord comptait « 8 colis revenus » : sept
-- le sont. Le mois en argent parlait de « 8 colis refusés » sans un mot de la
-- perte. On rend le nombre de colis perdus à côté.
--
-- Juste à côté, « 87 % » de confirmation avec « 36 confirmées » sur 40 : les
-- commandes confirmées dès leur arrivée (saisies au téléphone, ou confirmées
-- d'office) n'y comptent pas, exprès, mais rien ne le disait. On rend leur
-- nombre aussi.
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

select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer, uuid)',
$a$             count(*) filter (where p.echange_de is null and p.statut = 'annulee')                    as annulees,$a$,
$b$             count(*) filter (where p.echange_de is null and p.statut = 'refusee' and p.colis_perdu_le is not null) as colis_perdus,
             count(*) filter (where p.echange_de is null and p.statut = 'annulee')                    as annulees,$b$,
$a$'refusees', c.refusees,
               'annulees',$a$,
$b$'refusees', c.refusees,
               -- Perdus par le livreur : ils ne sont pas revenus. Et confirmées à l'arrivée : hors du taux.
               'colis_perdus', c.colis_perdus, 'confirmees_d_emblee', c.d_emblee,
               'annulees',$b$);

select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date, uuid)',
$a$      'annulees',   count(*)$a$,
$b$      'colis_perdus', count(*) filter (where c.echange_de is null and c.statut = 'refusee' and c.colis_perdu_le is not null),
      'annulees',   count(*)$b$);

select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
$a$    'refusees', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),$a$,
$b$    'refusees', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    'colis_perdus', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and c.colis_perdu_le is not null and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),$b$);
