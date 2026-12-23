-- =====================================================================
-- LA CAISSE DU MAGASIN, ET LA TRAITE DES CLIENTS PROFESSIONNELS
-- (alpha, Mourad N071, N073 et N062)
-- =====================================================================
-- Vécu : 15 TND rendus en espèces à un client ne sortaient d'aucune caisse,
-- et le soir il manquait 15 TND dans le tiroir ; une carte ou un chèque pris
-- au comptoir se retrouvait « en espèces » ; et le chèque daté d'un mois plus
-- tard ne se notait pas.
--
-- 1. Payé au magasin : en espèces (d'office), par carte, par chèque ou par
--    virement, avec sa référence. Dit en vendant, ou après, sur la commande.
-- 2. Des espèces rendues sortent d'une caisse, ou d'ailleurs (le livreur, la
--    poche du patron) : d'office celle du magasin où il a acheté, ou de celui
--    qui rend ; et cela se corrige.
-- 3. Encaissements dit ce qu'il doit y avoir ce soir dans chaque caisse.
-- 4. La traite : depuis février 2025, un chèque se dépose tout de suite (loi
--    n° 41-2024), un client qui paie plus tard signe une traite. Elle a une
--    échéance ; les chèques et les traites restent « à porter à la banque »
--    jusqu'à ce qu'on dise que c'est fait.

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
-- 1. Payé au magasin : comment
-- ---------------------------------------------------------------------
alter table public.commandes
  add column paye_par text check (paye_par in ('especes', 'carte', 'cheque', 'virement')),
  add column paye_reference text check (char_length(paye_reference) between 1 and 80);
comment on column public.commandes.paye_par is 'Vendue ou retirée au magasin : payée en espèces (null aussi), par carte, par chèque ou par virement.';
comment on column public.commandes.paye_reference is 'Le numéro du chèque ou du ticket de carte, facultatif.';

create function private.dit_paye_par(p_par text)
returns text
language sql
immutable
set search_path = ''
as $$ select case p_par when 'carte' then 'par carte' when 'cheque' then 'par chèque' when 'virement' then 'par virement' else 'en espèces' end $$;
revoke execute on function private.dit_paye_par(text) from public, anon, authenticated, service_role;

/** Une commande vendue ou retirée au magasin : comment elle a été payée, ou la correction. */
create function public.gestion_paye_par(p_boutique_id uuid, p_numero text, p_paye_par text, p_reference text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c   public.commandes;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', 'livree');
  if p_paye_par is null or p_paye_par not in ('especes', 'carte', 'cheque', 'virement') then
    raise exception 'Dites comment il a payé : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'paye_par';
  end if;
  if char_length(v_ref) > 80 then
    raise exception 'La référence compte 80 caractères au plus' using errcode = 'check_violation', hint = 'paye_par';
  end if;
  if v_c.mode_livraison <> 'retrait' or v_c.mode_paiement <> 'cod' or v_c.total_millimes = 0 then
    raise exception 'Cette commande n''a pas été payée au magasin' using errcode = 'check_violation', hint = 'paye_par';
  end if;
  if p_paye_par = 'especes' then v_ref := null; end if;
  if coalesce(v_c.paye_par, 'especes') = p_paye_par and v_c.paye_reference is not distinct from v_ref then
    return;
  end if;
  update public.commandes set paye_par = p_paye_par, paye_reference = v_ref where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Payée ' || private.dit_paye_par(p_paye_par) || coalesce(' (' || v_ref || ')', '') || '.', private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.paye_par', v_c.numero,
    jsonb_build_object('paye_par', coalesce(v_c.paye_par, 'especes'), 'reference', v_c.paye_reference), jsonb_build_object('paye_par', p_paye_par, 'reference', v_ref));
end;
$$;
revoke execute on function public.gestion_paye_par(uuid, text, text, text) from public, anon;
grant execute on function public.gestion_paye_par(uuid, text, text, text) to authenticated;

-- Dit en vendant : la facture qui part dans la foulée a le bon moyen.
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  v_code_id   uuid;
begin$a$,
  $b$  v_code_id   uuid;
  v_paye_par  text := case when v_mode = 'comptoir' and jsonb_typeof(p_ajustements) = 'object' then nullif(btrim(p_ajustements ->> 'paye_par'), '') end;
  v_paye_ref  text := case when v_paye_par <> 'especes' then nullif(btrim(p_ajustements ->> 'paye_reference'), '') end;
begin$b$,
  $a$  v_tel := private.telephone_tunisien(v_contact ->> 'telephone');$a$,
  $b$  if v_paye_par not in ('especes', 'carte', 'cheque', 'virement') or char_length(v_paye_ref) > 80 then
    raise exception 'Dites comment il paie : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'paye_par';
  end if;
  v_tel := private.telephone_tunisien(v_contact ->> 'telephone');$b$,
  $a$code_promo_id, code_promo, transporteur, note_interne, lieu_id)
  values ($a$,
  $b$code_promo_id, code_promo, transporteur, note_interne, lieu_id, paye_par, paye_reference)
  values ($b$,
  $a$    v_note, v_magasin)
  returning * into v_commande;$a$,
  $b$    v_note, v_magasin, v_paye_par, v_paye_ref)
  returning * into v_commande;$b$);

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'statut_paiement', c.statut_paiement,$a$,
  $b$'statut_paiement', c.statut_paiement, 'paye_par', c.paye_par, 'paye_reference', c.paye_reference,$b$);

select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$'reglement_moyen', k.reglement_moyen,$a$,
  $b$'reglement_moyen', k.reglement_moyen, 'paye_par', k.paye_par,$b$);

-- ---------------------------------------------------------------------
-- 2. Des espèces rendues : d'où elles sortent
-- ---------------------------------------------------------------------
alter table public.commande_remboursements
  add column de_la_caisse boolean not null default false,
  add column caisse_id uuid,
  add constraint commande_remboursements_caisse_fk foreign key (boutique_id, caisse_id) references public.lieux_stock (boutique_id, id) on delete set null (caisse_id),
  add constraint commande_remboursements_caisse check (not de_la_caisse or mode = 'especes');
comment on column public.commande_remboursements.de_la_caisse is 'Des espèces sorties de la caisse d''un magasin (caisse_id, à plusieurs lieux) ; sinon le livreur, ou ailleurs.';
create index commande_remboursements_caisse_jour on public.commande_remboursements (boutique_id, created_at) where de_la_caisse;

/** D'office : la caisse de celui qui rend, sinon celle du magasin où la commande (ou l'échange) s'est faite. */
create function private.remboursement_de_caisse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lieu uuid := private.mon_lieu(new.boutique_id);
  v_c    public.commandes;
begin
  if v_lieu is null then
    select * into v_c from public.commandes c
     where c.boutique_id = new.boutique_id and c.id in (new.echange_id, new.commande_id) and c.mode_livraison = 'retrait'
     order by (c.id = new.echange_id) desc nulls last limit 1;
    if not found then return new; end if;
    v_lieu := v_c.lieu_id;
  end if;
  new.de_la_caisse := true;
  new.caisse_id := case when private.choix_lieux(new.boutique_id) is not null then v_lieu end;
  return new;
end;
$$;
revoke execute on function private.remboursement_de_caisse() from public, anon, authenticated, service_role;
create trigger commande_remboursements_de_caisse before insert on public.commande_remboursements
  for each row when (new.mode = 'especes' and not new.de_la_caisse) execute function private.remboursement_de_caisse();

/** Les caisses de la boutique : null si elle ne vend ni ne fait retirer au magasin ; un seul lieu : une caisse sans nom. */
create function private.caisses(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait') then null
    when private.choix_lieux(p_boutique_id) is null then '[{"id": null, "nom": null}]'::jsonb
    else (select jsonb_agg(x) from jsonb_array_elements(private.choix_lieux(p_boutique_id)) x
           where private.mon_lieu(p_boutique_id) is null or (x ->> 'id')::uuid = private.mon_lieu(p_boutique_id)) end;
$$;
revoke execute on function private.caisses(uuid) from public, anon, authenticated, service_role;

/** Les dernières espèces rendues sur une commande : de cette caisse, ou d'aucune. */
create function public.gestion_sortie_caisse(p_boutique_id uuid, p_numero text, p_de_la_caisse boolean, p_lieu uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_r public.commande_remboursements;
  v_caisses jsonb := private.caisses(p_boutique_id);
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
  update public.commande_remboursements
     set de_la_caisse = coalesce(p_de_la_caisse, false), caisse_id = case when p_de_la_caisse then p_lieu end
   where boutique_id = p_boutique_id and id = v_r.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.sortie_caisse', v_c.numero, null,
    jsonb_build_object('montant', v_r.montant_millimes, 'de_la_caisse', coalesce(p_de_la_caisse, false),
                       'lieu', (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu)));
end;
$$;
revoke execute on function public.gestion_sortie_caisse(uuid, text, boolean, uuid) from public, anon;
grant execute on function public.gestion_sortie_caisse(uuid, text, boolean, uuid) to authenticated;

select pg_temp.retouche('public.gestion_retours_commande(uuid, text)',
  $a$    'par_avoir_millimes', private.regle_par_avoir(v_c),
    'lignes'$a$,
  $b$    'par_avoir_millimes', private.regle_par_avoir(v_c),
    -- D'où peuvent sortir des espèces rendues, et d'où elles sortent d'office.
    'caisses', private.caisses(p_boutique_id),
    'caisse_d_office', case when private.mon_lieu(p_boutique_id) is not null then private.mon_lieu(p_boutique_id)::text
                            when v_c.mode_livraison = 'retrait' then case when private.choix_lieux(p_boutique_id) is null then 'oui' else v_c.lieu_id::text end end,
    'lignes'$b$,
  $a$jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at,$a$,
  $b$jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at, 'de_la_caisse', r.de_la_caisse,
               'caisse', (select x.nom from public.lieux_stock x where x.boutique_id = r.boutique_id and x.id = r.caisse_id),$b$);

-- ---------------------------------------------------------------------
-- 3. Ce qu'il doit y avoir dans la caisse
-- ---------------------------------------------------------------------
/** Un jour, une caisse (un lieu ; null : la seule) : ce qui est entré, par moyen, et les espèces rendues. */
create function private.caisse_du_jour(p_boutique_id uuid, p_lieu uuid, p_jour date)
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
     group by 1
  ), x as (
    select coalesce((select m from entrees where par = 'especes'), 0) as especes,
           coalesce((select m from entrees where par = 'carte'), 0) as carte,
           coalesce((select m from entrees where par = 'cheque'), 0) as cheque,
           coalesce((select m from entrees where par = 'virement'), 0) as virement,
           -- Les espèces d'un client professionnel qui règle plus tard : à la caisse du lieu de sa commande.
           coalesce((select sum(r.montant_millimes) from public.reglements r
                      where r.boutique_id = p_boutique_id and r.moyen = 'especes' and r.annule_le is null and r.recu_le = p_jour
                        and (p_lieu is null or (select c.lieu_id from public.commandes c where c.boutique_id = r.boutique_id and c.numero = r.numeros[1]) = p_lieu)), 0)::bigint as reglements,
           coalesce((select sum(r.montant_millimes) from public.commande_remboursements r
                      where r.boutique_id = p_boutique_id and r.de_la_caisse and (p_lieu is null or r.caisse_id = p_lieu)
                        and (r.created_at at time zone 'Africa/Tunis')::date = p_jour), 0)::bigint as rendu
  )
  select jsonb_build_object('especes', x.especes, 'carte', x.carte, 'cheque', x.cheque, 'virement', x.virement,
                            'reglements', x.reglements, 'rendu', x.rendu, 'dans_la_caisse', x.especes + x.reglements - x.rendu) from x;
$$;
revoke execute on function private.caisse_du_jour(uuid, uuid, date) from public, anon, authenticated, service_role;

/** Payé au magasin, sans livreur : le comptoir et les retraits, lieu par lieu (une seule ligne à un seul lieu, dès la première vente). */
create function private.au_magasin(p_boutique_id uuid, p_lieu uuid, p_depuis date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with places as (
    select l.id, l.nom, l.retrait, l.position, l.created_at from public.lieux_stock l
     where private.choix_lieux(p_boutique_id) is not null and l.boutique_id = p_boutique_id and (p_lieu is null or l.id = p_lieu)
    union all
    select null, null, false, 0, now() where private.choix_lieux(p_boutique_id) is null
  )
  select jsonb_agg(jsonb_build_object('id', l.id, 'nom', l.nom, 'ventes', n.ventes, 'retraits', n.retraits,
                                      'jour_millimes', n.jour, 'trente_millimes', n.trente,
                                      'caisse', k.aujourdhui, 'hier', k.hier) order by l.position, l.created_at)
    from places l
    cross join lateral (
      select count(*) filter (where c.sur_place and c.echange_de is null)::int as ventes, count(*) filter (where not c.sur_place and c.echange_de is null)::int as retraits,
             coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir) filter (where (c.livree_at at time zone 'Africa/Tunis')::date = p_depuis + 29), 0)::bigint as jour,
             coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir), 0)::bigint as trente
        from public.commandes c
       cross join lateral (select coalesce(sum(x.montant_millimes), 0) as en_avoir from public.commande_remboursements x
                            where c.rembourse_millimes > 0 and x.boutique_id = c.boutique_id and x.commande_id = c.id and x.mode = 'avoir') a
       where c.boutique_id = p_boutique_id and (l.id is null or c.lieu_id = l.id) and c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod'
         and (c.livree_at at time zone 'Africa/Tunis')::date >= p_depuis) n
    cross join lateral (select private.caisse_du_jour(p_boutique_id, l.id, p_depuis + 29) as aujourdhui, private.caisse_du_jour(p_boutique_id, l.id, p_depuis + 28) as hier) k
   where l.retrait or n.ventes + n.retraits > 0 or (k.aujourdhui ->> 'rendu')::bigint + (k.hier ->> 'rendu')::bigint > 0;
$$;
revoke execute on function private.au_magasin(uuid, uuid, date) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$    'au_magasin', case when private.choix_lieux(p_boutique_id) is not null then (
      select jsonb_agg(jsonb_build_object('id', l.id, 'nom', l.nom, 'ventes', n.ventes, 'retraits', n.retraits,
                                          'jour_millimes', n.jour, 'trente_millimes', n.trente) order by l.position, l.created_at)
        from public.lieux_stock l
        cross join lateral (
          select count(*) filter (where c.sur_place and c.echange_de is null)::int as ventes, count(*) filter (where not c.sur_place and c.echange_de is null)::int as retraits,
                 coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir) filter (where (c.livree_at at time zone 'Africa/Tunis')::date = v_depuis + 29), 0)::bigint as jour,
                 coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir), 0)::bigint as trente
            from public.commandes c
           cross join lateral (select coalesce(sum(x.montant_millimes), 0) as en_avoir from public.commande_remboursements x
                                where c.rembourse_millimes > 0 and x.boutique_id = c.boutique_id and x.commande_id = c.id and x.mode = 'avoir') a
           where c.boutique_id = l.boutique_id and c.lieu_id = l.id and c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod'
             and (c.livree_at at time zone 'Africa/Tunis')::date >= v_depuis) n
       where l.boutique_id = p_boutique_id and (p_lieu is null or l.id = p_lieu) and (l.retrait or n.ventes + n.retraits > 0)) end$a$,
  $b$    'au_magasin', private.au_magasin(p_boutique_id, p_lieu, v_depuis)$b$);

-- ---------------------------------------------------------------------
-- 4. La traite, et ce qu'il faut porter à la banque
-- ---------------------------------------------------------------------
alter table public.reglements drop constraint reglements_moyen_check, add constraint reglements_moyen_check check (moyen in ('especes', 'cheque', 'virement', 'traite'));
alter table public.commandes drop constraint commandes_reglement_moyen, add constraint commandes_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement', 'traite'));
alter table public.devis drop constraint devis_reglement_moyen, add constraint devis_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement', 'traite'));
alter table public.comptes_pro drop constraint comptes_pro_reglement_moyen, add constraint comptes_pro_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement', 'traite'));
alter table public.reglements
  add column a_encaisser_le date,
  add column encaisse_le date,
  add constraint reglements_a_encaisser check ((a_encaisser_le is null or moyen in ('cheque', 'traite')) and (encaisse_le is null or a_encaisser_le is not null));
comment on column public.reglements.a_encaisser_le is 'Un chèque : le jour où il a été reçu (il se dépose tout de suite) ; une traite : son échéance.';
comment on column public.reglements.encaisse_le is 'Le jour où il a été porté à la banque ; null : il attend encore.';
create index reglements_a_porter on public.reglements (boutique_id, a_encaisser_le) where a_encaisser_le is not null and encaisse_le is null and annule_le is null;

select pg_temp.retouche('private.reglement_dit(text, smallint, date)',
  $a$when 'cheque' then 'par chèque' else$a$, $b$when 'cheque' then 'par chèque' when 'traite' then 'par traite' else$b$);
select pg_temp.retouche('private.reglement_lisible(uuid, uuid, jsonb)',
  $a$not in ('especes', 'cheque', 'virement') then
    raise exception 'Dites comment le client règle : espèces, chèque ou virement'$a$,
  $b$not in ('especes', 'cheque', 'virement', 'traite') then
    raise exception 'Dites comment le client règle : espèces, chèque, virement ou traite'$b$);
select pg_temp.retouche('public.gestion_annuler_reglement(uuid, uuid, text)',
  $a$when 'cheque' then 'Chèque revenu impayé' else$a$, $b$when 'cheque' then 'Chèque revenu impayé' when 'traite' then 'Traite revenue impayée' else$b$);

-- Un paramètre de plus (l'échéance de la traite) : une autre signature, l'ancienne s'en va.
select pg_temp.retouche('public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text)',
  $a$p_cle text DEFAULT NULL::text)$a$, $b$p_cle text DEFAULT NULL::text, p_a_encaisser_le date DEFAULT NULL::date)$b$,
  $a$  v_n       integer := 0;$a$,
  $b$  v_n       integer := 0;
  v_porter  date := case p_moyen when 'cheque' then p_recu_le when 'traite' then p_a_encaisser_le end;$b$,
  $a$not in ('especes', 'cheque', 'virement') then
    raise exception 'Dites comment il a réglé : espèces, chèque ou virement'$a$,
  $b$not in ('especes', 'cheque', 'virement', 'traite') then
    raise exception 'Dites comment il a réglé : espèces, chèque, virement ou traite'$b$,
  $a$  if char_length(coalesce(p_reference, '')) > 80$a$,
  $b$  if p_moyen = 'traite' and (v_porter is null or v_porter < p_recu_le or v_porter > v_jour + 366) then
    raise exception 'L''échéance de la traite : une date après sa réception, dans l''année' using errcode = 'check_violation', hint = 'traite';
  end if;
  if char_length(coalesce(p_reference, '')) > 80$b$,
  $a$recu_le, reference, note, numeros, cle, auteur_id)$a$, $b$recu_le, reference, note, numeros, cle, auteur_id, a_encaisser_le)$b$,
  $a$unnest(v_numeros) x), p_cle, auth.uid())$a$, $b$unnest(v_numeros) x), p_cle, auth.uid(), v_porter)$b$,
  $a$when 'cheque' then 'par chèque' else 'par virement' end$a$,
  $b$when 'cheque' then 'par chèque' when 'traite' then 'par traite au ' || to_char(v_porter, 'DD/MM/YYYY') else 'par virement' end$b$);
drop function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text);
revoke execute on function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text, date) from public, anon;
grant execute on function public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text, date) to authenticated;

/** Un chèque ou une traite porté à la banque ; ou, coché trop vite, remis dans la liste. */
create function public.gestion_porter_en_banque(p_boutique_id uuid, p_reglement_id uuid, p_fait boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.reglements;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  update public.reglements r
     set encaisse_le = case when p_fait then (now() at time zone 'Africa/Tunis')::date end
   where r.boutique_id = p_boutique_id and r.id = p_reglement_id and r.annule_le is null and r.a_encaisser_le is not null
     and (r.encaisse_le is null) = coalesce(p_fait, false)
  returning * into v_r;
  if not found then
    raise exception 'Ce chèque ou cette traite n''est plus dans la liste' using errcode = 'no_data_found', hint = 'banque';
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.porter', array_to_string(v_r.numeros, ' '), null,
    jsonb_build_object('montant', v_r.montant_millimes, 'moyen', v_r.moyen, 'reference', v_r.reference, 'fait', p_fait));
end;
$$;
revoke execute on function public.gestion_porter_en_banque(uuid, uuid, boolean) from public, anon;
grant execute on function public.gestion_porter_en_banque(uuid, uuid, boolean) to authenticated;

select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $a$      'recu_trente_jours',$a$,
  $b$      -- Les chèques et les traites pas encore portés à la banque, le plus pressé d'abord.
      'a_porter', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'moyen', r.moyen, 'montant_millimes', r.montant_millimes, 'reference', r.reference,
                                               'recu_le', r.recu_le, 'a_encaisser_le', r.a_encaisser_le, 'numeros', to_jsonb(r.numeros),
                                               'client', coalesce(private.nom_du_client(cl), (select max(c.contact_nom) from public.commandes c where c.boutique_id = r.boutique_id and c.numero = any (r.numeros))))
                                             order by r.a_encaisser_le, r.created_at)
                              from public.reglements r left join public.clients cl on cl.boutique_id = r.boutique_id and cl.id = r.client_id
                             where r.boutique_id = p_boutique_id and r.a_encaisser_le is not null and r.encaisse_le is null and r.annule_le is null
                               and (p_lieu is null or exists (select 1 from public.commandes c where c.boutique_id = r.boutique_id and c.numero = any (r.numeros) and c.lieu_id = p_lieu))), '[]'::jsonb),
      'recu_trente_jours',$b$,
  $a$'reference', r.reference, 'note', r.note,
                 'numeros'$a$,
  $b$'reference', r.reference, 'note', r.note, 'a_encaisser_le', r.a_encaisser_le, 'encaisse_le', r.encaisse_le,
                 'numeros'$b$);
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $a$'recu_le', r.recu_le, 'reference', r.reference, 'note', r.note,$a$,
  $b$'recu_le', r.recu_le, 'reference', r.reference, 'note', r.note, 'a_encaisser_le', r.a_encaisser_le, 'encaisse_le', r.encaisse_le,$b$);

-- Dans les exports : comment une vente du magasin a été payée ; l'échéance d'une traite, et le jour où elle est partie à la banque.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$'conditions_acceptees_le', c.conditions_acceptees ->> 'le')$a$,
  $b$'conditions_acceptees_le', c.conditions_acceptees ->> 'le')
             || jsonb_build_object('paye_par', case when c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod' then coalesce(c.paye_par, 'especes') end, 'paye_reference', c.paye_reference)$b$,
  $a$'moyen', r.moyen, 'reference', r.reference,$a$, $b$'moyen', r.moyen, 'reference', r.reference, 'a_encaisser_le', r.a_encaisser_le, 'encaisse_le', r.encaisse_le,$b$);
