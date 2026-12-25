-- =====================================================================
-- « Reçu » : seulement ce qui est entré (alpha, Mourad R5 et R6)
-- =====================================================================
-- Mongi a remis une traite de 3 250,000 à encaisser le 3 février. Le tableau
-- de bord, le 18 janvier, la comptait déjà dans « Reçu » : sur 5 322,900
-- affichés, 2 072,900 étaient vraiment entrés. Encaissements, lui, la range
-- « À porter à la banque ». Le tableau la dit maintenant à part, jusqu'au jour
-- où elle est portée ; le total livré ne change pas.
--
-- Et « ce qui a manqué, en dehors de leurs frais » accusait le livreur de
-- 33,000 : c'étaient ses frais, sur trois anciens versements où personne ne les
-- avait notés. La base le savait (frais_colis_millimes vide : pas dit) ; elle
-- rend cette part à elle seule, et « manqué » ne parle plus que des versements
-- dont on connaît les frais.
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

select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$           v.versee, v.retenu, v.frais,
$a$, $b$           v.versee, v.retenu, v.frais, v.frais_dits,
           -- Réglé par un chèque ou une traite qui attend sa date : noté, pas encore à la banque.
           least(coalesce((select sum(rc.montant_millimes) from public.reglement_commandes rc join public.reglements g on g.boutique_id = rc.boutique_id and g.id = rc.reglement_id
                            where rc.boutique_id = c.boutique_id and rc.commande_id = c.id and g.annule_le is null and g.a_encaisser_le is not null and g.encaisse_le is null), 0),
                 greatest(c.total_millimes - c.deduit_millimes, 0)) as a_porter,
$b$,
  $a$        select true as versee,
$a$, $b$        select true as versee, vs.frais_colis_millimes is not null as frais_dits,
$b$,
  $a$           coalesce(sum(l.rembourse_millimes), 0) as rembourse,
$a$, $b$           -- Ses frais n'ont pas été notés : ce qu'il a retenu là mêle ses frais et ce qui manque.
           coalesce(sum(coalesce(l.retenu, 0)) filter (where l.par_livreur and l.versee and not l.frais_dits), 0) as sans_frais_dits,
           coalesce(sum(l.a_porter), 0) as a_porter,
           coalesce(sum(l.rembourse_millimes), 0) as rembourse,
$b$,
  $a$           'dont_frais_millimes', t.frais,
$a$, $b$           'dont_frais_millimes', t.frais,
           'retenu_sans_detail_millimes', t.sans_frais_dits,
           'a_porter_millimes', t.a_porter,
$b$);

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$                                'ecart_millimes', coalesce(sum(x.recu - x.attendu + f.frais), 0)::bigint)
$a$, $b$                                'ecart_millimes', coalesce(sum(x.recu - x.attendu + f.frais), 0)::bigint,
                                -- Parmi eux, ceux dont personne n'a noté les frais : leur écart ne dit pas ce qui manque.
                                'sans_frais', count(*) filter (where v.frais_colis_millimes is null)::int,
                                'ecart_sans_frais_millimes', coalesce(sum(x.recu - x.attendu) filter (where v.frais_colis_millimes is null), 0)::bigint)
$b$);
