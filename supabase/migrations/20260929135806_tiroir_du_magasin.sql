-- =====================================================================
-- Le tiroir : quand l'argent en sort, et celui qui le tient le lit
-- (alpha, Mourad N071 et N082)
-- =====================================================================
-- Mourad note le 4 janvier 15,000 rendus à Walid, et les lui donne le 18. La
-- caisse du 4 les comptait en moins, celle du 18 non : il manquait 15 dinars
-- au tiroir. Un remboursement en espèces a maintenant son jour de sortie,
-- celui du remboursement tant qu'on n'en dit pas un autre. Seule la caisse le
-- lit : la TVA et les marges d'un mois clos ne bougent pas.
--
-- Et Tarek tient la caisse de Gabès sans pouvoir lire ce qu'elle doit contenir :
-- ce chiffre n'existait que dans Encaissements, fermé à son rôle. Le vendeur et
-- le préparateur ont « Votre caisse ce soir » dans Aujourd'hui : ce qu'ils ont
-- encaissé et rendu eux-mêmes, dans leur magasin. Un réglage, éteint d'office,
-- leur ouvre toute la caisse de ce magasin, collègues compris. Encaissements
-- leur reste fermé.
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

alter table public.commande_remboursements add column sortie_le date,
  add constraint commande_remboursements_sortie check (sortie_le is null or de_la_caisse);
comment on column public.commande_remboursements.sortie_le is 'Le jour où ces espèces ont quitté la caisse, quand ce n''est pas celui du remboursement (null). Lu par la caisse du jour seule : la TVA et les marges restent à la date du remboursement.';

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('equipe.caisse_du_magasin', 'booleen', null, 'false', 'commande', null, false, 'Le magasin voit toute sa caisse du soir',
   'Dans Aujourd''hui, les rôles Magasin et Préparation lisent ce qu''ils ont encaissé eux-mêmes dans la journée. Oui = ils lisent aussi toute la caisse de leur magasin, ce que leurs collègues ont encaissé compris. Non = la direction et la comptabilité la lisent dans Encaissements.', 47);

-- Qui a encaissé une vente au magasin : celui qui l'a remise au client.
create function private.encaissee_par(p_boutique_id uuid, p_commande_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select e.auteur_id from public.commande_evenements e
           where e.boutique_id = p_boutique_id and e.commande_id = p_commande_id and e.statut_apres = 'livree' and e.statut_avant is distinct from 'livree'
           order by e.created_at desc, e.id desc limit 1);
end;
$$;
revoke execute on function private.encaissee_par(uuid, uuid) from public, anon, authenticated, service_role;

-- La caisse d'un jour, tout entière (p_auteur null), ou ce qu'une personne y a mis et en a sorti.
create function private.caisse_tenue_par(p_boutique_id uuid, p_lieu uuid, p_jour date, p_auteur uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with entrees as (
    select coalesce(c.paye_par, 'especes') as par, sum(c.total_millimes)::bigint as m
      from public.commandes c
     where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)
       and c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod'
       and (c.livree_at at time zone 'Africa/Tunis')::date = p_jour
       and case when p_auteur is null then true else private.encaissee_par(c.boutique_id, c.id) = p_auteur end
     group by 1
  ), x as (
    select coalesce((select m from entrees where par = 'especes'), 0) as especes,
           coalesce((select m from entrees where par = 'carte'), 0) as carte,
           coalesce((select m from entrees where par = 'cheque'), 0) as cheque,
           coalesce((select m from entrees where par = 'virement'), 0) as virement,
           -- Les espèces d'un client professionnel qui règle plus tard : à la caisse du lieu de sa commande.
           coalesce((select sum(r.montant_millimes) from public.reglements r
                      where r.boutique_id = p_boutique_id and r.moyen = 'especes' and r.annule_le is null and r.recu_le = p_jour and (p_auteur is null or r.auteur_id = p_auteur)
                        and (p_lieu is null or (select c.lieu_id from public.commandes c where c.boutique_id = r.boutique_id and c.numero = r.numeros[1]) = p_lieu)), 0)::bigint as reglements,
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r
                      where r.boutique_id = p_boutique_id and r.de_la_caisse and (p_lieu is null or r.caisse_id = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)
                        and coalesce(r.sortie_le, (r.created_at at time zone 'Africa/Tunis')::date) = p_jour), 0)::bigint as rendu,
           -- Ce qui est revenu sur des cartes : au magasin où l'échange s'est fait, sinon à celui de la vente (…_carte_dans_les_deux_sens).
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r
                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                       left join public.commandes e on e.boutique_id = r.boutique_id and e.id = r.echange_id and e.mode_livraison = 'retrait'
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or coalesce(e.lieu_id, c.lieu_id) = p_lieu)
                        and (p_auteur is null or r.auteur_id = p_auteur)
                        and (r.created_at at time zone 'Africa/Tunis')::date = p_jour), 0)::bigint as carte_rendue
  )
  select jsonb_build_object('especes', x.especes, 'carte', x.carte, 'cheque', x.cheque, 'virement', x.virement,
                            'reglements', x.reglements, 'rendu', x.rendu, 'dans_la_caisse', x.especes + x.reglements - x.rendu)
         || case when x.carte_rendue > 0 then jsonb_build_object('carte_rendue', x.carte_rendue) else '{}'::jsonb end from x;
$$;
revoke execute on function private.caisse_tenue_par(uuid, uuid, date, uuid) from public, anon, authenticated, service_role;

create or replace function private.caisse_du_jour(p_boutique_id uuid, p_lieu uuid, p_jour date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.caisse_tenue_par(p_boutique_id, p_lieu, p_jour, null);
$$;

-- p_le : le jour où elles ont quitté la caisse, du remboursement à aujourd'hui ; null, on n'y touche pas.
drop function public.gestion_sortie_caisse(uuid, text, boolean, uuid);
create function public.gestion_sortie_caisse(p_boutique_id uuid, p_numero text, p_de_la_caisse boolean, p_lieu uuid default null, p_le date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_r public.commande_remboursements;
  v_caisses jsonb := private.caisses(p_boutique_id);
  v_jour date;
  v_le   date;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', null);
  select * into v_r from public.commande_remboursements r
   where r.boutique_id = p_boutique_id and r.commande_id = v_c.id and r.mode = 'especes'
   order by r.created_at desc, r.id limit 1 for update;
  if not found then
    raise exception 'Rien n''a été rendu en espèces sur cette commande' using errcode = 'no_data_found', hint = 'caisse';
  end if;
  if coalesce(p_de_la_caisse, false) and not exists (select 1 from jsonb_array_elements(coalesce(v_caisses, '[]'::jsonb)) x
                                                      where (x ->> 'id')::uuid is not distinct from p_lieu) then
    raise exception 'Cette caisse n''est pas une des vôtres' using errcode = 'check_violation', hint = 'caisse';
  end if;
  v_jour := private.jour_tunis(v_r.created_at);
  if p_de_la_caisse and p_le is not null and p_le not between v_jour and private.jour_tunis() then
    raise exception 'Le jour où vous les avez rendus : du % à aujourd''hui', to_char(v_jour, 'DD/MM/YYYY') using errcode = 'check_violation', hint = 'date';
  end if;
  v_le := case when p_de_la_caisse then nullif(coalesce(p_le, v_r.sortie_le), v_jour) end;
  update public.commande_remboursements
     set de_la_caisse = coalesce(p_de_la_caisse, false), caisse_id = case when p_de_la_caisse then p_lieu end, sortie_le = v_le
   where boutique_id = p_boutique_id and id = v_r.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.sortie_caisse', v_c.numero, null,
    jsonb_build_object('montant', v_r.montant_millimes - v_r.deduit_millimes, 'de_la_caisse', coalesce(p_de_la_caisse, false),
                       'lieu', (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu), 'le', case when p_de_la_caisse then coalesce(v_le, v_jour) end));
end;
$$;
revoke execute on function public.gestion_sortie_caisse(uuid, text, boolean, uuid, date) from public, anon;
grant execute on function public.gestion_sortie_caisse(uuid, text, boolean, uuid, date) to authenticated;

-- « Votre caisse ce soir » : la sienne, dans son magasin. `d_autres` : des collègues y ont encaissé ou rendu aussi ;
-- leur part ne se dit pas, sauf si la boutique l'a réglé (`magasin`). Null : aucune caisse à tenir.
create function public.gestion_ma_caisse(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lieu  uuid := private.mon_lieu(p_boutique_id);
  v_jour  date := private.jour_tunis();
  v_moi   jsonb;
  v_hier  jsonb;
  v_elle  jsonb;
  -- (à plusieurs magasins sans être d'aucun : il n'y a pas « sa » caisse, seulement ce qu'il a encaissé)
  v_toute boolean := coalesce((private.reglage(p_boutique_id, 'equipe.caisse_du_magasin') #>> '{}')::boolean, false) and (v_lieu is not null or private.choix_lieux(p_boutique_id) is null);
begin
  perform private.catalogue_exige(p_boutique_id, '{vendeur,preparateur}');
  if private.caisses(p_boutique_id) is null then return null; end if;
  v_moi  := private.caisse_tenue_par(p_boutique_id, v_lieu, v_jour, auth.uid());
  v_hier := private.caisse_tenue_par(p_boutique_id, v_lieu, v_jour - 1, auth.uid());
  v_elle := private.caisse_du_jour(p_boutique_id, v_lieu, v_jour);
  -- Un préparateur qui ne tient pas de caisse n'en voit pas une vide.
  if not private.est_membre(p_boutique_id, '{vendeur}') and not exists (
       select 1 from jsonb_each_text(v_moi) x where x.value::bigint <> 0 union all select 1 from jsonb_each_text(v_hier) x where x.value::bigint <> 0
       union all select 1 from jsonb_each_text(v_elle) x where v_toute and x.value::bigint <> 0) then return null; end if;
  return jsonb_build_object('nom', (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu),
                            'caisse', v_moi, 'hier', v_hier, 'd_autres', v_elle <> v_moi, 'magasin', case when v_toute then v_elle end);
end;
$$;
revoke execute on function public.gestion_ma_caisse(uuid) from public, anon;
grant execute on function public.gestion_ma_caisse(uuid) to authenticated;

-- La fiche de la commande dit ce jour-là, et « Changer la caisse » le propose.
select pg_temp.retouche('public.gestion_retours_commande(uuid, text)', $a$'de_la_caisse', r.de_la_caisse,$a$, $b$'de_la_caisse', r.de_la_caisse, 'sortie_le', r.sortie_le,$b$);
