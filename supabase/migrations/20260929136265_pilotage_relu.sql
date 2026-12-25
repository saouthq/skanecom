-- =====================================================================
-- Le pilotage, relu (console N121, N125, N093, N123, mourad N012)
-- =====================================================================
-- Ce que la relecture a trouvé dans les cinq migrations précédentes :
--
--  · le rappel sur le téléphone partait toutes les heures quand l'e-mail de
--    la veille attendait encore en file : « une fois par jour » ne se lisait
--    que dans la file des e-mails ;
--  · un patron qui a déjà commandé chez lui (il a une fiche de cliente ou de
--    client) ne comptait plus pour l'équipe : sa boutique restait « muette »
--    quoi qu'il fasse ;
--  · un appel noté « Pas de réponse » arrêtait le rappel, mais pas la
--    console, qui disait encore « son équipe n'a traité aucune commande » ;
--  · « Rappel envoyé le 3 janvier » se lisait en mars, d'une autre histoire ;
--  · une facture réglée en partie, puis sortie de SkanFact sans que le reste
--    du règlement ait été vu, se comptait pour sa seule partie vue ;
--  · trois mille factures : la page Revenus demandait seize secondes ;
--  · le reste d'une boutique fermée était dans « Mois par mois » et pas dans
--    « Reste à encaisser », sans un mot ;
--  · le nom qu'une boutique donne à son employé pouvait se lire dans une
--    autre (imports, lettres).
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
-- 1. Le geste de l'équipe : le patron aussi client, et l'appel sans réponse
-- ---------------------------------------------------------------------
-- Un membre de la boutique est de l'équipe, même s'il y a aussi une fiche client.
select pg_temp.retouche('private.commandes_oubliees(uuid, timestamptz)',
$a$                              and not exists (select 1 from public.clients m where m.boutique_id = e.boutique_id and m.user_id = e.auteur_id))) < p_avant as oubliee$a$,
$b$                              and (exists (select 1 from plateforme.membres q where q.boutique_id = e.boutique_id and q.user_id = e.auteur_id)
                                   or not exists (select 1 from public.clients m where m.boutique_id = e.boutique_id and m.user_id = e.auteur_id)))) < p_avant as oubliee$b$);

select pg_temp.retouche('private.commandes_en_attente(uuid)',
$a$    'dernier_geste', (select e.created_at from public.commande_evenements e where e.boutique_id = p_boutique_id and e.auteur_id is not null
                         and not exists (select 1 from public.clients k where k.boutique_id = e.boutique_id and k.user_id = e.auteur_id)
                       order by e.created_at desc limit 1),$a$,
$b$    -- Un appel noté en est un, même sans réponse.
    'dernier_geste', greatest(
      (select e.created_at from public.commande_evenements e where e.boutique_id = p_boutique_id and e.auteur_id is not null
          and (exists (select 1 from plateforme.membres q where q.boutique_id = e.boutique_id and q.user_id = e.auteur_id)
               or not exists (select 1 from public.clients k where k.boutique_id = e.boutique_id and k.user_id = e.auteur_id))
        order by e.created_at desc limit 1),
      (select max(a.created_at) from public.confirmations a where a.boutique_id = p_boutique_id and a.auteur_id is not null)),$b$);

-- ---------------------------------------------------------------------
-- 2. Le rappel : une fois par jour, sur le téléphone aussi
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.commandes_attente_rappeler(timestamptz)',
$a$  v_b    uuid;$a$, $b$  v_b    uuid;
  v_fait boolean;$b$,
$a$on conflict do nothing;
    if exists (select 1 from plateforme.appareils a where a.boutique_id = v_b) then$a$,
$b$on conflict do nothing;
    v_fait := found;
    -- (l'e-mail d'hier peut attendre encore, une panne d'envoi : le téléphone a son propre compte)
    if exists (select 1 from plateforme.appareils a where a.boutique_id = v_b)
       and not exists (select 1 from plateforme.notifications n where n.boutique_id = v_b and n.genre = 'attente' and (n.cree_le at time zone 'Africa/Tunis')::date >= v_jour) then$b$,
$a$      insert into plateforme.notifications (boutique_id, genre, cible) values (v_b, 'attente', v_b);
    end if;
    v_n := v_n + 1;$a$,
$b$      insert into plateforme.notifications (boutique_id, genre, cible, cree_le) values (v_b, 'attente', v_b, p_maintenant);
      v_fait := true;
    end if;
    v_n := v_n + v_fait::integer;$b$);

-- « Rappel envoyé le… » : pour les commandes qui attendent en ce moment, pas pour une histoire finie.
select pg_temp.retouche('private.equipe_joignable(uuid)',
$a$and e.genre = 'attente' and e.etat = 'fait'),$a$,
$b$and e.genre = 'attente' and e.etat = 'fait'
                      and e.fait_le > (select min(c.created_at) from public.commandes c where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue'))),$b$);

-- « Être prévenu sur cet appareil » dit aussi le rappel (s'il est allumé) et les demandes des clients sur leurs commandes.
select pg_temp.retouche('public.gestion_mes_appareils(uuid)',
$a$'{commande,annulation,contact,sav,devis,compte_pro}'$a$, $b$'{commande,attente,annulation,demande,contact,sav,devis,compte_pro}'$b$,
$a$case g when 'sav' then$a$, $b$case g when 'attente' then coalesce(private.reglage(p_boutique_id, 'commande.rappel_equipe_jours') #>> '{}', 'jamais') <> 'jamais' when 'sav' then$b$);

-- ---------------------------------------------------------------------
-- 3. Ce qui restait dû : ne rien deviner, et répondre vite
-- ---------------------------------------------------------------------
-- Aujourd'hui : le reste que donne SkanFact, rien d'autre. Un autre soir : ce reste, et ce qui a été réglé depuis ;
-- s'il manque un règlement jamais vu, on ne sait pas quand il est tombé, et on le dit (du null).
create or replace function private.pieces_dues_le(p_jour date)
returns table (boutique_id uuid, client uuid, numero text, le date, net bigint, du bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  with r as materialized (
    select x.client, x.facture, sum(x.montant) as vus, coalesce(sum(x.montant) filter (where x.le > p_jour), 0) as depuis
      from private.livre_des_reglements() x where x.facture <> '' group by x.client, x.facture)
  select p.boutique_id, p.client, p.numero, p.le, p.net,
         (case when p_jour >= private.jour_tunis() then p.reste
               when p.reste + coalesce(r.vus, 0) < p.net then null
               else least(p.net, p.reste + coalesce(r.depuis, 0)) end)::bigint
    from private.livre_des_pieces() p
    left join r on r.client = p.client and r.facture = p.numero
   where p.le <= p_jour and not p.annulee;
end;
$$;

-- Le reste des boutiques fermées, que « Reste à encaisser » ne compte pas : dit à côté.
select pg_temp.retouche('public.console_revenus(uuid)',
$a$    'a_part', private.factures_a_part(),$a$,
$b$    'a_part', private.factures_a_part(),
    'fermees', (select coalesce(sum(d.du), 0) from private.pieces_dues_le(private.jour_tunis()) d
                 where not exists (select 1 from plateforme.facturation_liens l join plateforme.boutiques b on b.id = l.boutique_id and b.statut <> 'fermee' where l.client = d.client)),$b$);

-- ---------------------------------------------------------------------
-- 4. Le nom donné par une boutique ne se lit que chez elle
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.imports_de(uuid)', $a$private.nom_affiche(coalesce($a$, $b$private.nom_dans_boutique(p_boutique_id, coalesce($b$);
select pg_temp.retouche('public.gestion_lettre_campagnes(uuid)', $a$private.nom_affiche(coalesce($a$, $b$private.nom_dans_boutique(p_boutique_id, coalesce($b$);

notify pgrst, 'reload schema';
