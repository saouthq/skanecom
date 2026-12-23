-- =====================================================================
-- SkanEcom — PAYER AVEC UN AVOIR, C'EST PAYER
-- =====================================================================
--
-- Un client rend une pièce de 100 TND et repart avec un avoir. Il s'en sert sur une commande
-- de 150 et paie 50. La TVA du mois le savait (…_tva_du_mois) ; le reste, pas encore :
--   · s'il rapportait cette seconde commande, on ne lui proposait que les 50 : ses 100 d'avoir
--     disparaissaient ;
--   · s'il la refusait à la porte, l'avoir restait « utilisé » : il n'avait ni la pièce, ni
--     l'argent, ni l'avoir ;
--   · les chiffres comptaient 50 pour cette vente, alors que l'avoir avait déjà été retiré du
--     livré le jour du retour : la même somme sortait deux fois ;
--   · au magasin, un retour rendu en avoir baissait l'argent reçu, alors que rien n'en sort.
--
-- LA RÈGLE, partout la même : ce que vaut une commande pour le client, c'est ce qu'il a payé,
-- avoir compris (private.regle_par_avoir).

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
-- Rapporter une pièce payée, en tout ou partie, avec un avoir
-- ---------------------------------------------------------------------
create or replace function private.part_payee(p_c public.commandes)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.sous_total_millimes > 0
              then least(1, greatest(0, (p_c.total_millimes - p_c.frais_livraison_millimes + p_c.echange_credit_millimes + private.regle_par_avoir(p_c))::numeric / p_c.sous_total_millimes))
              else 1 end;
$$;
comment on function private.part_payee(public.commandes) is
  'La part du prix des articles que le client a payée : l''argent, ce qu''il a rendu en échange, et l''avoir dont il s''est servi.';

select pg_temp.retouche('public.gestion_retours_commande(uuid, text)',
  $a$    -- Ce que valent ses articles pour le client : l'argent, plus les pièces qu'il a rendues contre (un échange).
    'valeur_millimes', v_c.total_millimes + v_c.echange_credit_millimes,$a$,
  $b$    -- Ce que valent ses articles pour le client : l'argent, plus les pièces qu'il a rendues contre (un échange), plus l'avoir dont il s'est servi.
    'valeur_millimes', v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c),
    'par_avoir_millimes', private.regle_par_avoir(v_c),$b$);

select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then$a$,
  $b$  -- (la part réglée avec un avoir, elle, est déjà réglée : elle peut redevenir un avoir, et rien de plus)
  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode = 'avoir' and private.regle_par_avoir(v_c) > 0 then
    if v_rendu > private.regle_par_avoir(v_c) then
      raise exception 'Il n''a encore réglé que %, avec un avoir : rendez cette somme au plus, le reste n''est plus dû',
        private.montant_lisible(private.regle_par_avoir(v_c)) using errcode = 'check_violation', hint = 'montant';
    end if;
  elsif v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then$b$,
  $a$  -- (une pièce reçue en échange vaut ce que le client avait rendu contre elle)
  if v_rendu > v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes then$a$,
  $b$  -- (une pièce reçue en échange vaut ce que le client avait rendu contre elle ; un avoir dépensé vaut de l'argent)
  if v_rendu > v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes then$b$,
  $a$      to_char((v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')$a$,
  $b$      to_char((v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')$b$);

select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$    v_max := v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes;$a$,
  $b$    v_max := v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes;$b$);


-- ---------------------------------------------------------------------
-- Une commande refusée à la porte rend son avoir au client
-- ---------------------------------------------------------------------
create or replace function private.avoir_solde(p_boutique_id uuid, p_code_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, p.valeur - coalesce((select sum(o.remise_millimes) from public.commandes o
                                            where o.boutique_id = p.boutique_id and o.code_promo_id = p.id and o.statut not in ('annulee', 'refusee')), 0))::bigint
    from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = p_code_id and p.avoir;
$$;

-- Le refus ne se défait plus quand l'avoir rendu a servi ailleurs : il compterait deux fois.
select pg_temp.retouche('private.geste_a_defaire(uuid, public.commandes)',
  $a$  elsif e.statut_apres = 'refusee' and exists (
          select 1 from (select m.variante_id, sum(m.delta) as q from public.stock_mouvements m$a$,
  $b$  elsif e.statut_apres = 'refusee' and private.regle_par_avoir(p_commande) > private.avoir_solde(p_boutique_id, p_commande.code_promo_id) then
    v_raison := 'L''avoir qu''elle utilisait est revenu au client, et il a servi depuis.';
  elsif e.statut_apres = 'refusee' and exists (
          select 1 from (select m.variante_id, sum(m.delta) as q from public.stock_mouvements m$b$);


-- ---------------------------------------------------------------------
-- Les chiffres : une vente réglée avec un avoir compte en entier
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$    select c.id, c.total_millimes, c.rembourse_millimes,$a$,
  $b$    -- L'avoir dépensé a déjà été retiré du livré, le jour du retour : la vente qu'il règle compte en entier.
    select c.id, c.total_millimes, c.rembourse_millimes, case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end as par_avoir,$b$,
  $a$sum(l.total_millimes - l.rembourse_millimes), 0) as livre,$a$, $b$sum(l.total_millimes + l.par_avoir - l.rembourse_millimes), 0) as livre,$b$);

select pg_temp.retouche('private.livre_du_mois(uuid, date)',
  $a$sum(c.total_millimes - c.rembourse_millimes)$a$,
  $b$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes)$b$);

select pg_temp.retouche('private.fidelite_cumul(uuid, uuid)',
  $a$sum(c.total_millimes - c.rembourse_millimes)$a$,
  $b$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes)$b$);

select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer, uuid)',
  $a$      select c.*, case when c.created_at >= v_debut$a$,
  $b$      select c.*, case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end as par_avoir, case when c.created_at >= v_debut$b$,
  $a$sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0)  as encaisse,$a$,
  $b$sum(p.total_millimes + p.par_avoir - p.rembourse_millimes) filter (where p.statut = 'livree'), 0)  as encaisse,$b$,
  $a$round(avg(p.total_millimes) filter$a$, $b$round(avg(p.total_millimes + p.par_avoir) filter$b$,
  $a$sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as encaisse$a$,
  $b$sum(p.total_millimes + p.par_avoir - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as encaisse$b$,
  $a$sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as e
$a$,
  $b$sum(p.total_millimes + p.par_avoir - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as e
$b$);

select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date, uuid)',
  $a$sum(c.total_millimes - c.rembourse_millimes)$a$,
  $b$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes)$b$,
  $a$round(avg(c.total_millimes) filter$a$,
  $b$round(avg(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end) filter$b$);

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes))$a$,
  $b$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes) + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end)$b$);

select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes))$a$,
  $b$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes) + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end)$b$);

select pg_temp.retouche('public.gestion_liste_clients(uuid, text, text, integer, integer)',
  $a$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes))$a$,
  $b$sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes) + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end)$b$);

select pg_temp.retouche('public.console_pilotage()',
  $a$sum(c.total_millimes - c.rembourse_millimes)$a$,
  $b$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes)$b$);

select pg_temp.retouche('public.console_tableau(uuid, integer)',
  $a$
          'chiffre', (select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)$a$,
  $b$
          'chiffre', (select coalesce(sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes), 0)$b$,
  $a$
            'chiffre', (select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)$a$,
  $b$
            'chiffre', (select coalesce(sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes), 0)$b$,
  $a$sum(c.total_millimes - c.rembourse_millimes) as s$a$,
  $b$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes) as s$b$);

-- Au magasin : rendre un avoir ne sort rien de la caisse.
select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$                 coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where (c.livree_at$a$,
  $b$                 coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir) filter (where (c.livree_at$b$,
  $a$                 coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)::bigint as trente
            from public.commandes c
$a$,
  $b$                 coalesce(sum(c.total_millimes - c.rembourse_millimes + a.en_avoir), 0)::bigint as trente
            from public.commandes c
           cross join lateral (select coalesce(sum(x.montant_millimes), 0) as en_avoir from public.commande_remboursements x
                                where c.rembourse_millimes > 0 and x.boutique_id = c.boutique_id and x.commande_id = c.id and x.mode = 'avoir') a
$b$);

-- L'export des commandes : la part réglée avec un avoir a sa colonne, et « ce qui reste » en tient compte.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$'code_promo', c.code_promo, 'total', c.total_millimes,$a$,
  $b$'code_promo', c.code_promo, 'par_avoir', nullif(private.regle_par_avoir(c), 0), 'total', c.total_millimes,$b$,
  $a$case when c.rembourse_millimes > 0 then c.total_millimes - c.rembourse_millimes end,$a$,
  $b$case when c.rembourse_millimes > 0 then c.total_millimes + private.regle_par_avoir(c) - c.rembourse_millimes end,$b$);
