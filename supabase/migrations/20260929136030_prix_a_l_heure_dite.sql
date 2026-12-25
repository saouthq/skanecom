-- =====================================================================
-- LE PRIX BARRÉ S'ARRÊTE À L'HEURE DITE, à la caisse aussi
-- (alpha, Nadia N111).
--
-- « La promotion devait finir à minuit ; elle dit terminée le 1er févr. à
-- 03:00 » : c'est l'heure où la tâche est passée. À la vitrine, le panier et
-- la commande rendent les prix d'eux-mêmes si la tâche tarde (…_prix_barres_fin).
-- Mais pas ce que l'équipe vend : la caisse, une commande au téléphone, un
-- article ajouté à une commande, la pièce d'un échange se vendaient encore au
-- prix barré jusqu'au passage de la tâche. Les quatre rendent maintenant les
-- prix échus avant de chiffrer. Un total déjà lu à l'écran avant minuit est
-- refusé après (« le montant a changé ») : on le relit.
--
-- Et les ventes d'une opération s'arrêtent à son heure à elle, pas à celle de
-- la tâche.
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

select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid, text, jsonb, jsonb, jsonb)',
  $a$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
$a$, $b$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  -- Des prix barrés dont l'heure est passée : rendus avant de chiffrer (…_prix_a_l_heure_dite).
  perform private.soldes_echues(p_boutique_id);
$b$);
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
$a$, $b$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  perform private.soldes_echues(p_boutique_id);
$b$);
select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
$a$, $b$  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  perform private.soldes_echues(p_boutique_id);
$b$);
select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb)',
  $a$  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee($a$,
  $b$  perform private.soldes_echues(p_boutique_id);
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee($b$);

select pg_temp.retouche('public.gestion_soldes(uuid)',
  $a$(s.terminees_le is null or o.created_at < s.terminees_le)$a$,
  $b$o.created_at < coalesce(least(s.terminees_le, s.fin), 'infinity')$b$);
