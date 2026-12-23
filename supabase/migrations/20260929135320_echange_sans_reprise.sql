-- =====================================================================
-- REMPLACER UNE PIÈCE SANS REPRENDRE L'ANCIENNE (bêta, Slim S012, Hajer H024)
-- =====================================================================
-- Une assiette arrive ébréchée. Slim en envoie une neuve ; l'échange
-- l'obligeait à faire reprendre l'ancienne, et le bordereau disait « Sans
-- elle, ne pas remettre le colis » : si la cliente l'avait jetée, le
-- livreur repartait avec la neuve.
--
-- `p_remise.piece` accepte « garde » : le client garde l'ancienne, ou la
-- jette. Elle compte toujours comme échangée (on ne l'échange pas deux
-- fois), mais n'est ni attendue, ni arrivée, ni remise en vente. Et un
-- échange pour un défaut clôt la demande de SAV de cette pièce, sans
-- répondre à la place de la boutique à une demande d'échange d'une autre.
--
-- Côté client, demander un échange dit la différence de prix de chaque
-- version, et combien de pièces il en reste à échanger.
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

alter table public.commande_retours add column gardee boolean not null default false;
alter table public.commande_retours add constraint commande_retours_gardee check (not (gardee and (attendue or remis_en_stock)));
comment on column public.commande_retours.gardee is 'Échangée sans être reprise : le client la garde, ou la jette (une pièce cassée).';

select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$  v_la      boolean;$a$, $b$  v_la      boolean;
  v_garde   boolean;
  v_sav     record;$b$,
  $a$coalesce(v_remise ->> 'piece', 'la') <> 'livreur';$a$, $b$coalesce(v_remise ->> 'piece', 'la') <> 'livreur';
  -- Cassée, il la garde ou la jette : rien à reprendre, donc rien à remettre en vente.
  v_garde := v_mode <> 'place' and coalesce(v_remise ->> 'piece', '') = 'garde';
  if v_garde and jsonb_typeof(p_lignes) = 'array' then
    p_lignes := (select coalesce(jsonb_agg(x || '{"remettre": false}'::jsonb), '[]'::jsonb) from jsonb_array_elements(p_lignes) x);
  end if;$b$,
  $a$remboursement_id, attendue, arrivee_le, mouvement_id)$a$, $b$remboursement_id, attendue, arrivee_le, mouvement_id, gardee)$b$,
  $a$v_remb, not v_la, case when v_la then now() end, v_mvt)$a$, $b$v_remb, not v_la, case when v_la and not v_garde then now() end, v_mvt, v_garde)$b$,
  $a$' (commande ' || v_e.numero || ')' || coalesce$a$, $b$' (commande ' || v_e.numero || ')' || case when v_garde then ', le client garde l''ancienne' else '' end || coalesce$b$,
  $a$'piece_la', v_la,$a$, $b$'piece_la', v_la, 'gardee', v_garde,$b$,
  $a$  return v_ch || jsonb_build_object('ok', true, 'enregistre', true, 'rejoue', false,$a$, $b$  -- Remplacée pour un défaut : la demande de SAV de cette pièce est résolue du même geste.
  if p_raison = 'defaut' then
    for v_sav in
      update public.sav_demandes s set statut = 'resolue', issue = 'echange', cloturee_at = now()
        from (select s0.id, s0.statut from public.sav_demandes s0
                join jsonb_array_elements(v_ch -> 'rendues') x on (x ->> 'ligne_id')::uuid = s0.ligne_id
               where s0.boutique_id = p_boutique_id and s0.commande_id = v_c.id and s0.statut in ('nouvelle', 'en_cours')
                 and (x ->> 'quantite')::integer >= s0.quantite
                 for update of s0) d
       where s.boutique_id = p_boutique_id and s.id = d.id
      returning s.id, d.statut as avant
    loop
      insert into public.sav_evenements (boutique_id, sav_id, statut_avant, statut_apres, issue, note, auteur_id)
      values (p_boutique_id, v_sav.id, v_sav.avant, 'resolue', 'echange', 'Remplacée par la commande ' || v_e.numero, auth.uid());
    end loop;
  end if;
  return v_ch || jsonb_build_object('ok', true, 'enregistre', true, 'rejoue', false,$b$);

-- L'échange répond à la demande de SA pièce, et à elle seule. Le déclencheur
-- répondait à toutes celles de la commande : une assiette remplacée faisait
-- lire « accepté » à qui attendait une autre taille pour la housse. Et la
-- même pièce, neuve, pour un défaut, ne répond pas à « contre une 38 ».
drop trigger commandes_echange_repond on public.commandes;
drop function private.echange_repond();
create function private.echange_repond(p_echange public.commandes, p_choix jsonb, p_raison text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  -- (« C'est d'accord », dit d'avance, puis l'échange enregistré : le client en trouve le numéro.)
  update public.commande_demandes d
     set traitee_par = case when d.traitee_le is null then auth.uid() else d.traitee_par end,
         traitee_le = coalesce(d.traitee_le, now()), issue = 'acceptee', echange_id = p_echange.id
   where d.boutique_id = p_echange.boutique_id and d.commande_id = p_echange.echange_de and d.genre = 'echange'
     and (d.traitee_le is null or (d.issue = 'acceptee' and d.echange_id is null))
     and (d.ligne_id is null or exists (select 1 from jsonb_array_elements(p_choix -> 'rendues') x where (x ->> 'ligne_id')::uuid = d.ligne_id))
     and (p_raison is distinct from 'defaut' or d.variante_id is null
          or exists (select 1 from jsonb_array_elements(p_choix -> 'nouvelles') x where (x ->> 'variante_id')::uuid = d.variante_id));
$$;
revoke execute on function private.echange_repond(public.commandes, jsonb, text) from public, anon, authenticated, service_role;
select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$  -- Remplacée pour un défaut : la demande de SAV$a$, $b$  perform private.echange_repond(v_e, v_ch, p_raison);
  -- Remplacée pour un défaut : la demande de SAV$b$);

-- Le client a gardé sa pièce : un échange refusé ou annulé s'efface seul, et il n'y a pas de pièce à lui payer.
select pg_temp.retouche('private.echange_suit_statut()', $a$and not t.attendue)$a$, $b$and not t.attendue and not t.gardee)$b$);
select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$  if v_e.statut not in ('annulee', 'refusee') then$a$, $b$  -- (avant d'annuler : l'annulation efface l'échange, et il n'y aurait plus rien à vérifier)
  if p_suite = 'rendre' and exists (select 1 from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = v_e.id
                                     where t.boutique_id = p_boutique_id and (t.attendue or t.gardee)) then
    raise exception 'Le client a encore sa pièce : il n''y a rien à lui rendre' using errcode = 'check_violation', hint = 'suite';
  end if;
  if v_e.statut not in ('annulee', 'refusee') then$b$,
  $a$    if exists (select 1 from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = v_e.id
                where t.boutique_id = p_boutique_id and t.attendue) then
      raise exception 'Le client a encore sa pièce : il n''y a rien à lui rendre' using errcode = 'check_violation', hint = 'suite';
    end if;
$a$, '');

-- L'échange n'a pas abouti (annulé, refusé à la porte) : rien n'a été
-- remplacé. La demande de SAV qu'il avait close se rouvre, et dit pourquoi.
create function private.sav_rouvre_sans_echange(p_echange public.commandes)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s record;
begin
  for s in
    update public.sav_demandes d set statut = 'en_cours', issue = null, cloturee_at = null
     where d.boutique_id = p_echange.boutique_id and d.commande_id = p_echange.echange_de and d.statut = 'resolue' and d.issue = 'echange'
       and exists (select 1 from public.sav_evenements e where e.boutique_id = d.boutique_id and e.sav_id = d.id and e.note = 'Remplacée par la commande ' || p_echange.numero)
       and not exists (select 1 from public.sav_demandes a where a.boutique_id = d.boutique_id and a.ligne_id = d.ligne_id and a.statut in ('nouvelle', 'en_cours'))
    returning d.id
  loop
    insert into public.sav_evenements (boutique_id, sav_id, statut_avant, statut_apres, note, auteur_id)
    values (p_echange.boutique_id, s.id, 'resolue', 'en_cours',
            'La commande ' || p_echange.numero || case when p_echange.statut = 'annulee' then ' est annulée' else ' a été refusée à la livraison' end || ' : la pièce n''est pas remplacée', auth.uid());
  end loop;
end;
$$;
revoke execute on function private.sav_rouvre_sans_echange(public.commandes) from public, anon, authenticated, service_role;
select pg_temp.retouche('private.echange_suit_statut()',
  $a$  if exists (select 1 from public.commande_retours t join$a$, $b$  perform private.sav_rouvre_sans_echange(new);
  if exists (select 1 from public.commande_retours t join$b$);

-- Ce que lisent les écrans.
select pg_temp.retouche('private.echange_lu(public.commandes)', $a$'attendue', t.attendue,$a$, $b$'attendue', t.attendue, 'gardee', t.gardee,$b$);
select pg_temp.retouche('public.gestion_retours_commande(uuid, text)', $a$'attendue', rt.attendue)$a$, $b$'attendue', rt.attendue, 'gardee', rt.gardee)$b$);
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$'ligne', (select jsonb_build_object('quantite',$a$, $b$'ligne', (select jsonb_build_object('id', l.id, 'quantite',$b$,
  $a$'remis_en_stock', rt.remis_en_stock, 'mode', r.mode,$a$, $b$'remis_en_stock', rt.remis_en_stock, 'gardee', rt.gardee, 'mode', r.mode,$b$);
select pg_temp.retouche('private.echange_pour_acheteur(public.commandes)',
  $a$    'rendu', case when$a$, $b$    -- Il garde l'ancienne : le livreur n'a rien à reprendre.
    'gardee', p_c.echange_de is not null and exists (
       select 1 from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_c.id
        where t.boutique_id = p_c.boutique_id and t.gardee),
    'rendu', case when$b$);

-- L'échange qu'il demande : la différence de chaque version (celle du chiffrage), et combien il peut en échanger.
select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  $a$coalesce(private.libelle_variante(v.boutique_id, v.produit_id, v.options), v.sku)) order by$a$,
  $b$coalesce(private.libelle_variante(v.boutique_id, v.produit_id, v.options), v.sku),
                                                               'ecart_millimes', private.prix_du_jour(v.boutique_id, v.id) - private.prix_du_jour(a.boutique_id, a.id)) order by$b$,
  $a$private.echange_jusqu_a(p_c) - interval '1 second',$a$, $b$private.echange_jusqu_a(p_c) - interval '1 second',
      'restes', (select coalesce(jsonb_object_agg(l.id, l.quantite - coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0)), '{}'::jsonb)
                   from public.commande_lignes l where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id),$b$);
