-- =====================================================================
-- SkanEcom · Migration : SIMULER L'ACTIVITÉ SANS VIDER LES RAYONS
-- =====================================================================
-- 1. « Simuler l'activité » déstocke comme en vrai : deux cents pièces
--    vendues sur un catalogue qui en compte dix par article, et la vitrine
--    de la démonstration se retrouvait en rupture. Un arrivage d'avant la
--    première commande fournit maintenant ce qui s'est vendu : l'histoire du
--    stock est complète, et chaque article finit avec le stock qu'on lui
--    avait donné.
-- 2. Une démonstration qui n'a que quelques commandes (celles de ses avis,
--    un essai devant un prospect) ne pouvait plus être remplie. Refusé
--    seulement si l'activité est déjà là : plus de vingt commandes en trois
--    mois, ou l'arrivage d'une simulation (console N085).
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

select pg_temp.retouche('private.simuler_activite(uuid, integer)',
  'if exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id) then',
  'if (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.created_at > now() - interval ''90 days'') > 20 then',
  'ne se simule qu''''une fois, sur une boutique neuve.', 'ne se simule qu''''une fois.');

create function private.simuler_activite_complete(p_boutique_id uuid, p_jours integer default 75)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_marge constant integer := 60;
  v_avant jsonb;
  v_resultat jsonb;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_quand timestamptz := now() - make_interval(days => least(greatest(coalesce(p_jours, 75), 7), 90) + 1);
  v_debut timestamptz;
  v record;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration) then
    -- Le refus de simuler_activite, avec sa phrase : rien n'a encore bougé.
    return private.simuler_activite(p_boutique_id, p_jours);
  end if;

  if exists (select 1 from public.stock_mouvements m where m.boutique_id = p_boutique_id and m.commentaire = 'Arrivage (activité simulée)') then
    raise exception 'La boutique a déjà des commandes : l''activité ne se simule qu''une fois.' using errcode = 'check_violation', hint = 'demonstration';
  end if;

  -- L'arrivage : large d'abord, ramené ensuite à ce qui s'est vraiment vendu.
  select jsonb_object_agg(x.id, x.stock) into v_avant
    from public.variantes x join public.produits p on p.boutique_id = x.boutique_id and p.id = x.produit_id
   where x.boutique_id = p_boutique_id and x.actif and p.publie and x.stock > 0;
  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.variantes x set stock = x.stock + c_marge where x.boutique_id = p_boutique_id and v_avant ? x.id::text;
  insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire, created_at)
  select p_boutique_id, x.id, c_marge, x.stock, 'reception', 'Arrivage (activité simulée)', v_quand
    from public.variantes x where x.boutique_id = p_boutique_id and v_avant ? x.id::text;
  perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);

  v_debut := clock_timestamp();
  v_resultat := private.simuler_activite(p_boutique_id, p_jours);

  perform set_config('skanecom.ecriture_stock', 'on', true);
  for v in
    select x.id, x.stock - (v_avant ->> x.id::text)::integer as surplus
      from public.variantes x where x.boutique_id = p_boutique_id and v_avant ? x.id::text
  loop
    continue when v.surplus = 0;
    update public.variantes x set stock = x.stock - v.surplus where x.boutique_id = p_boutique_id and x.id = v.id;
    if v.surplus = c_marge then
      delete from public.stock_mouvements m where m.boutique_id = p_boutique_id and m.variante_id = v.id and m.commentaire = 'Arrivage (activité simulée)';
    else
      update public.stock_mouvements m set delta = c_marge - v.surplus
       where m.boutique_id = p_boutique_id and m.variante_id = v.id and m.commentaire = 'Arrivage (activité simulée)';
    end if;
    update public.stock_mouvements m set stock_apres = m.stock_apres - v.surplus
     where m.boutique_id = p_boutique_id and m.variante_id = v.id and (m.created_at >= v_debut or m.commentaire = 'Arrivage (activité simulée)');
  end loop;
  perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);

  return v_resultat || private.simuler_suites(p_boutique_id);
end;
$$;
revoke execute on function private.simuler_activite_complete(uuid, integer) from public;

select pg_temp.retouche('public.console_simuler_activite(uuid, uuid, integer)',
  '  v_resultat := private.simuler_activite(p_boutique_id, p_jours);
  v_resultat := v_resultat || private.simuler_suites(p_boutique_id);',
  '  v_resultat := private.simuler_activite_complete(p_boutique_id, p_jours);');
