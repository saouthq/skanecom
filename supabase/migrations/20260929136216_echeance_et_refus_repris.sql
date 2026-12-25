-- =====================================================================
-- Relecture du lot : quatre gardes qui manquaient.
--
-- 1. Un rappel d'échéance ne part jamais deux fois pour la même date.
--    La file n'a qu'une ligne par commande et par rappel, et elle ne
--    gardait que la dernière date : livrée le 5, corrigée au 6, remise
--    au 5, le client recevait deux fois le rappel du 5. La ligne garde
--    maintenant toutes les dates déjà rappelées, chacune avec le jour où
--    l'e-mail est parti. La fiche les dit toutes. Un rappel devenu faux
--    pendant qu'il attendait se retire seul : les autres restent.
--
-- 2. « Votre échéance est passée » ne part pas à un client qui n'a
--    jamais lu cette date. Corriger « Livrée le », ou noter une
--    livraison en retard, peut donner une échéance déjà passée : l'heure
--    d'après, le client recevait une relance pour une date que personne
--    ne lui avait dite. C'est à la boutique de le prévenir (la fiche le
--    propose). Même règle avant la date : livrée depuis des semaines
--    mais notée aujourd'hui, il vient de lire sa date dans l'e-mail
--    « livrée », on ne la répète pas l'heure d'après.
--
-- 3. Un refus daté d'un jour passé, puis défait, rend au départ et à la
--    confirmation l'heure de leur clic, comme le fait déjà « Livrée ».
--
-- 4. « Corriger un prix » à deux : l'écran envoie tous les prix du bon,
--    même ceux qu'on n'a pas touchés. Ouvert avant la correction d'un
--    collègue, il remettait l'ancien prix sans un mot. Il dit maintenant
--    le prix qu'il montrait : pas touché, il ne change rien ; changé des
--    deux côtés, on le dit. Un envoi sans ce prix marche comme avant.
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
-- 1 et 2. Les rappels d'échéance
-- ---------------------------------------------------------------------

-- Le jour où quelqu'un a noté la livraison, et celui où l'échéance a pris sa date d'aujourd'hui.
create function private.echeance_posee(p_c public.commandes, out notee date, out posee date)
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(private.jour_tunis(p_c.livree_at), private.jour_tunis(max(e.created_at) filter (where e.statut_avant <> 'livree'))),
         greatest(private.jour_tunis(p_c.livree_at), private.jour_tunis(max(e.created_at)))
    from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_apres = 'livree' and (e.statut_avant <> 'livree' or e.detail ? 'echeance');
$$;
revoke execute on function private.echeance_posee(public.commandes) from public, anon, authenticated;

-- Écrire un rappel dans la file : à la suite de ceux déjà partis. Celui qui attendait encore est remplacé.
create function private.echeance_rappel_ecrire(p_c public.commandes, p_evenement text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.courriels_commandes as e (boutique_id, commande_id, evenement, detail)
  values (p_c.boutique_id, p_c.id, p_evenement, jsonb_build_array(jsonb_build_object('echeance', p_c.echeance_le)))
  on conflict (commande_id, evenement) do update
     set detail = case when e.etat = 'a_envoyer' then e.detail - (-1)
                       else (e.detail - (-1)) || jsonb_build_array((e.detail -> -1) || jsonb_build_object('etat', e.etat, 'le', e.fait_le)) end || excluded.detail,
         etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now();
$$;
revoke execute on function private.echeance_rappel_ecrire(public.commandes, text) from public, anon, authenticated;

select pg_temp.retouche('public.commandes_echeances_rappeler(integer, timestamptz)',
  $a$      -- Livrée pour une date plus proche que le rappel : il vient de la lire.
      continue when v_quoi = 'echeance_bientot' and private.jour_tunis(v_c.livree_at) > v_c.echeance_le - v_avant;$a$,
  $b$      select * into v_dit from private.echeance_posee(v_c);
      -- Livrée, ou notée livrée, pour une date plus proche que le rappel : il vient de la lire.
      continue when v_quoi = 'echeance_bientot' and v_dit.notee > v_c.echeance_le - v_avant;
      -- La date était déjà passée le jour où la boutique l'a posée : il ne l'a jamais lue. À elle de le prévenir.
      continue when v_quoi = 'echeance_passee' and v_dit.posee > v_c.echeance_le;$b$,
  $a$e.evenement = v_quoi and e.detail -> -1 ->> 'echeance' = v_c.echeance_le::text);$a$,
  $b$e.evenement = v_quoi and e.detail @> jsonb_build_array(jsonb_build_object('echeance', v_c.echeance_le)));$b$,
  $a$perform private.courriel_commande(v_b, v_c.id, v_quoi, jsonb_build_object('echeance', v_c.echeance_le));$a$,
  $b$perform private.echeance_rappel_ecrire(v_c, v_quoi);$b$,
  $a$  v_quoi  text;$a$,
  $b$  v_quoi  text;
  v_dit   record;$b$);

-- Devenu faux pendant qu'il attendait : il se retire. La ligne revient à son rappel d'avant, s'il y en a un.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$      delete from public.courriels_commandes where id = v_e.id;
      continue;$a$,
  $b$      if jsonb_array_length(v_e.detail) > 1 then
        update public.courriels_commandes
           set detail = (detail - (-1) - (-1)) || jsonb_build_array((detail -> -2) - 'etat' - 'le'), etat = coalesce(detail -> -2 ->> 'etat', 'fait'),
               fait_le = (detail -> -2 ->> 'le')::timestamptz, essais = 0, erreur = null
         where id = v_e.id;
      else
        delete from public.courriels_commandes where id = v_e.id;
      end if;
      continue;$b$);

-- La fiche dit tous ceux qui sont partis, pas seulement le dernier.
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $a$      select jsonb_agg(jsonb_build_object('evenement', e.evenement, 'echeance', e.detail -> -1 ->> 'echeance', 'le', e.fait_le) order by e.fait_le)
        from public.courriels_commandes e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.evenement in ('echeance_bientot', 'echeance_passee') and e.etat = 'fait'), '[]'::jsonb),$a$,
  $b$      select jsonb_agg(jsonb_build_object('evenement', q.evenement, 'echeance', q.x ->> 'echeance', 'le', q.le) order by q.le)
        from (select e.evenement, d.x, case when d.rang < jsonb_array_length(e.detail) then d.x ->> 'etat' else e.etat end as etat,
                     case when d.rang < jsonb_array_length(e.detail) then (d.x ->> 'le')::timestamptz else e.fait_le end as le
                from public.courriels_commandes e cross join lateral jsonb_array_elements(e.detail) with ordinality d(x, rang)
               where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.evenement in ('echeance_bientot', 'echeance_passee')) q
       where q.etat = 'fait'), '[]'::jsonb),$b$);

-- ---------------------------------------------------------------------
-- 3. Le refus défait
-- ---------------------------------------------------------------------
-- L'heure du clic de cette étape, si la fin de la commande (livrée, ou refusée) l'avait fait reculer avec elle.
select pg_temp.retouche('private.clic_de_l_etape(public.commandes, public.statut_commande, timestamptz)',
  'p_quand is distinct from p_c.livree_at', 'p_quand is distinct from coalesce(p_c.livree_at, p_c.cloturee_at)');
select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$confirmee_at = case v_de when 'confirmee' then null when 'livree' then private.clic_de_l_etape(v_c, 'confirmee', v_c.confirmee_at) else k.confirmee_at end$a$,
  $b$confirmee_at = case when v_de = 'confirmee' then null when v_de in ('livree', 'refusee') then private.clic_de_l_etape(v_c, 'confirmee', v_c.confirmee_at) else k.confirmee_at end$b$,
  $a$expediee_at  = case v_de when 'expediee' then null when 'livree' then private.clic_de_l_etape(v_c, 'expediee', v_c.expediee_at) else k.expediee_at end$a$,
  $b$expediee_at  = case when v_de = 'expediee' then null when v_de in ('livree', 'refusee') then private.clic_de_l_etape(v_c, 'expediee', v_c.expediee_at) else k.expediee_at end$b$);

-- ---------------------------------------------------------------------
-- 4. Le prix d'un bon, corrigé à deux
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_corriger_prix_arrivage(uuid, uuid, jsonb)',
  $a$(x ->> 'prix_achat')::bigint as nouveau$a$,
  $b$(x ->> 'prix_achat')::bigint as nouveau,
           x ? 'avant' as montre, case when x ->> 'avant' ~ '^[0-9]{1,10}$' then (x ->> 'avant')::bigint end as avant$b$,
  $a$    continue when v_l.nouveau is not distinct from v_l.ancien;$a$,
  $b$    continue when v_l.nouveau is not distinct from v_l.ancien or (v_l.montre and v_l.nouveau is not distinct from v_l.avant);
    if v_l.montre and v_l.avant is distinct from v_l.ancien then
      raise exception 'Ce prix a changé pendant que vous écriviez : relisez-le avant de le corriger' using errcode = 'check_violation', hint = 'change';
    end if;$b$);
select pg_temp.retouche('private.corrige_prix_recu(uuid, uuid, uuid, bigint, bigint)',
  'Cette déclinaison n''''a pas été reçue avec cet arrivage', 'Cette version n''''a pas été reçue avec cet arrivage');
