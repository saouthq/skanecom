-- =====================================================================
-- SkanEcom — UN SAV « REMBOURSÉ » REND L'ARGENT DANS LE MÊME GESTE
-- =====================================================================
--
-- Clore une demande « Remboursé » disait au client « remboursé » sans rien inscrire sur sa commande :
-- la fiche proposait d'aller l'y noter, une seule fois, juste après le geste. Oublié, le tableau de
-- bord, les marges et le registre de la TVA comptaient encore la vente entière. Et noté d'abord sur la
-- commande, puis clos au SAV, le remboursement partait deux fois chez SkanFact.
--
--   · Clore « Remboursé » demande combien, comment, et si la pièce se revend : c'est le retour de la
--     commande (gestion_retour_client), avec toutes ses règles, écrit d'un seul geste.
--   · Déjà noté sur la commande : on le dit, la demande se clôt sans rien rendre une seconde fois.
--   · Un seul chemin vers SkanFact : le retour de la commande. Le SAV n'envoie plus son propre avoir.
--   · La fiche du SAV montre ce qui a été rendu ou échangé pour cet article, et le dit tant que rien
--     n'est inscrit.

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
-- L'argent rendu au SAV : le retour de la commande, et lui seul
-- ---------------------------------------------------------------------

-- Ce que cette ligne a déjà vu revenir contre de l'argent (un échange n'en rend pas).
create function private.sav_deja_rendu(p_boutique_id uuid, p_ligne_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.commande_retours rt
                   join public.commande_remboursements r on r.boutique_id = rt.boutique_id and r.id = rt.remboursement_id
                  where rt.boutique_id = p_boutique_id and rt.ligne_id = p_ligne_id and r.montant_millimes > 0 and r.echange_id is null);
$$;
revoke all on function private.sav_deja_rendu(uuid, uuid) from public, anon, authenticated;

-- p_remboursement : { mode: especes | virement | avoir | deduit | deja, montant_millimes, quantite, remettre }.
create function private.sav_rembourser(p_s public.sav_demandes, p_remboursement jsonb, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode   text := nullif(btrim(coalesce(p_remboursement ->> 'mode', '')), '');
  v_numero text;
  v_achete integer;
  v_reste  integer;
begin
  select c.numero into v_numero from public.commandes c where c.boutique_id = p_s.boutique_id and c.id = p_s.commande_id for update;
  select l.quantite, l.quantite - coalesce((select sum(rt.quantite) from public.commande_retours rt where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0)
    into v_achete, v_reste
    from public.commande_lignes l where l.boutique_id = p_s.boutique_id and l.id = p_s.ligne_id;

  -- Rendu avant, sur la commande (ou la demande rouverte puis reclose) : rien ne sort une seconde fois.
  if v_mode = 'deja' or (v_mode is null and v_reste <= 0) then
    if not private.sav_deja_rendu(p_s.boutique_id, p_s.ligne_id) then
      raise exception 'Aucun remboursement de cet article n''est noté sur la commande % : dites ce que vous rendez au client', v_numero
        using errcode = 'check_violation', hint = 'rembourse';
    end if;
    return;
  end if;
  if v_mode is null or v_mode not in ('especes', 'virement', 'avoir', 'deduit') then
    raise exception 'Dites comment le client est remboursé, et de combien' using errcode = 'check_violation', hint = 'rembourse';
  end if;
  if v_reste <= 0 then
    raise exception 'Cet article est déjà revenu en entier sur la commande % : choisissez « Déjà remboursé »', v_numero
      using errcode = 'check_violation', hint = 'rembourse';
  end if;

  perform public.gestion_retour_client(
    p_s.boutique_id, v_numero,
    jsonb_build_array(jsonb_build_object(
      'ligne_id', p_s.ligne_id,
      'quantite', coalesce((p_remboursement ->> 'quantite')::integer, least(p_s.quantite, v_reste)),
      'remettre', coalesce((p_remboursement ->> 'remettre')::boolean, false))),
    'defaut', left(concat_ws(' : ', p_s.numero, p_note), 300),
    coalesce((p_remboursement ->> 'montant_millimes')::bigint, 0), v_mode);
end;
$$;
revoke all on function private.sav_rembourser(public.sav_demandes, jsonb, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Clore la demande : « Remboursé » passe par là
-- ---------------------------------------------------------------------
drop function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text);

create function public.gestion_avancer_sav(p_boutique_id uuid, p_numero text, p_statut_affiche public.statut_sav, p_vers public.statut_sav,
                                           p_issue text default null, p_note text default null, p_remboursement jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s    public.sav_demandes;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur}');
  select * into v_s from public.sav_demandes s where s.boutique_id = p_boutique_id and s.numero = p_numero and private.sav_a_ma_portee(s.boutique_id, s.commande_id) for update;
  if not found then
    raise exception 'Demande introuvable' using errcode = 'check_violation', hint = 'demande';
  end if;
  if v_s.statut <> p_statut_affiche then
    raise exception 'La demande a changé entre-temps : relisez-la avant d''agir' using errcode = 'check_violation', hint = 'etape';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Note trop longue (1 000 caractères au plus)' using errcode = 'check_violation', hint = 'note';
  end if;

  if p_vers = v_s.statut then
    -- Une note, sans changer d'étape.
    if v_note is null then
      raise exception 'Écrivez la note' using errcode = 'check_violation', hint = 'note';
    end if;
  elsif not ((v_s.statut = 'nouvelle' and p_vers in ('en_cours', 'resolue', 'refusee'))
          or (v_s.statut = 'en_cours' and p_vers in ('resolue', 'refusee'))
          or (v_s.statut in ('resolue', 'refusee') and p_vers = 'en_cours')) then
    raise exception 'Geste impossible depuis cette étape' using errcode = 'check_violation', hint = 'etape';
  end if;

  if p_vers = 'resolue' and p_vers <> v_s.statut and (p_issue is null or p_issue <> all (array['reparation', 'echange', 'remboursement', 'conseil', 'autre'])) then
    raise exception 'Dites comment la demande a été résolue' using errcode = 'check_violation', hint = 'issue';
  end if;
  if p_vers = 'refusee' and p_vers <> v_s.statut and (p_issue is null or p_issue <> all (array['hors_garantie', 'mauvaise_utilisation', 'non_constate', 'autre'])) then
    raise exception 'Dites pourquoi la demande est refusée' using errcode = 'check_violation', hint = 'issue';
  end if;
  if p_vers in ('resolue', 'refusee') and p_vers <> v_s.statut and p_issue = 'autre' and v_note is null then
    raise exception 'Précisez en une note' using errcode = 'check_violation', hint = 'note';
  end if;

  if p_vers <> v_s.statut then
    -- L'argent d'abord : refusé (un montant de trop, une pièce déjà revenue), la demande reste ouverte.
    if p_vers = 'resolue' and p_issue = 'remboursement' then
      perform private.sav_rembourser(v_s, p_remboursement, v_note);
    end if;
    update public.sav_demandes s
       set statut = p_vers,
           issue = case when p_vers in ('resolue', 'refusee') then p_issue end,
           cloturee_at = case when p_vers in ('resolue', 'refusee') then now() end
     where s.boutique_id = p_boutique_id and s.id = v_s.id;
  end if;
  insert into public.sav_evenements (boutique_id, sav_id, statut_avant, statut_apres, issue, note, auteur_id)
  values (p_boutique_id, v_s.id, v_s.statut, p_vers, case when p_vers in ('resolue', 'refusee') and p_vers <> v_s.statut then p_issue end,
          v_note, auth.uid());

  return jsonb_build_object('numero', v_s.numero, 'statut', p_vers);
end;
$$;
revoke execute on function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb) from public, anon;
grant  execute on function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb) to authenticated;


-- ---------------------------------------------------------------------
-- SkanFact : un seul avoir, celui du retour
-- ---------------------------------------------------------------------
drop trigger sav_skanfact on public.sav_demandes;
drop function private.skanfact_suivre_sav();

-- (Un avoir mis en file par un SAV d'avant cette migration couvre son article, pas toute la commande.)
select pg_temp.retouche('private.skanfact_avoir_client(public.commandes, uuid, bigint, text)',
  $a$  -- (un SAV résolu « Remboursé » a déjà mis son avoir en file pour cette commande : il porte
  --  l'argent rendu ; un second avoir le compterait deux fois chez SkanFact.)$a$,
  $b$  -- (avant …_sav_rembourse, un SAV « Remboursé » mettait lui-même l'avoir de son article en file :
  --  noter ensuite le retour de cet article ne l'envoie pas une seconde fois.)$b$,
  $a$and s.genre = 'retour' and s.cle like 'sav-%' and s.etat <> 'annule') then return; end if;$a$,
  $b$and s.genre = 'retour' and s.cle like 'sav-%' and s.etat <> 'annule'
                and exists (select 1 from public.sav_demandes d
                              join public.commande_retours rt on rt.boutique_id = d.boutique_id and rt.ligne_id = d.ligne_id
                             where d.boutique_id = s.boutique_id and d.id = s.sav_id and rt.remboursement_id = p_remboursement_id)) then return; end if;$b$);


-- « 196.000 TND au plus » : les montants se lisent avec une virgule, partout.
select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$    raise exception 'On ne rend pas plus que la commande : % TND au plus',
      to_char((v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')$a$,
  $b$    raise exception 'On ne rend pas plus que la commande : % au plus',
      private.montant_lisible(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes)$b$);


-- ---------------------------------------------------------------------
-- La fiche : ce qui reste à rendre, et ce qui l'a déjà été
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$    'commande', jsonb_build_object('numero', v_c.numero,$a$,
  $b$    'retour', (select jsonb_build_object(
                 'possible', v_c.statut = 'livree',
                 'reste', greatest(l.quantite - coalesce((select sum(rt.quantite) from public.commande_retours rt where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0), 0)::int,
                 -- Les mêmes montants que le retour sur la commande (gestion_retours_commande).
                 'prix_millimes', case when l.quantite > 0 then round(l.total_ligne_millimes::numeric / l.quantite * private.part_payee(v_c))::bigint else 0 end,
                 'max_millimes', greatest(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes, 0),
                 'du_millimes', case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end,
                 'regle_millimes', v_c.regle_millimes,
                 'par_avoir_millimes', private.regle_par_avoir(v_c),
                 'en_catalogue', l.variante_id is not null,
                 'faits', coalesce((
                   select jsonb_agg(jsonb_build_object('quantite', rt.quantite, 'remis_en_stock', rt.remis_en_stock, 'mode', r.mode,
                                                       'montant_millimes', r.montant_millimes, 'le', rt.created_at,
                                                       -- (un retour de plusieurs articles rend une seule somme)
                                                       'autres', exists (select 1 from public.commande_retours x where x.boutique_id = rt.boutique_id
                                                                            and x.remboursement_id = r.id and x.ligne_id <> rt.ligne_id))
                          || coalesce((select jsonb_build_object('avoir', jsonb_build_object('code', p.code, 'fin', p.fin, 'solde_millimes', private.avoir_solde(p.boutique_id, p.id)))
                                         from public.codes_promo p where p.boutique_id = r.boutique_id and p.id = r.code_promo_id), '{}'::jsonb)
                          || coalesce((select jsonb_build_object('echange', e.numero) from public.commandes e where e.boutique_id = r.boutique_id and e.id = r.echange_id), '{}'::jsonb)
                          order by rt.created_at, rt.id)
                     from public.commande_retours rt
                     join public.commande_remboursements r on r.boutique_id = rt.boutique_id and r.id = rt.remboursement_id
                    where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), '[]'::jsonb))
                from public.commande_lignes l where l.boutique_id = p_boutique_id and l.id = v_s.ligne_id),
    'commande', jsonb_build_object('numero', v_c.numero,$b$);
