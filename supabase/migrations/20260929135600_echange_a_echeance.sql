-- =====================================================================
-- SkanEcom · Migration : UN ÉCHANGE SUR UNE VENTE PAS ENCORE RÉGLÉE
-- =====================================================================
-- Un client qui règle plus tard échange contre une pièce moins chère :
-- l'écran disait « À rendre au client » et la base laissait sortir les
-- espèces, à quelqu'un qui n'avait encore rien payé (relecture de la
-- facture simple). Annuler l'échange en gardant la pièce faisait de même,
-- pour la pièce entière. La règle du retour (gestion_retour_client) vaut
-- maintenant pour les trois : on déduit de ce qu'il doit, on ne rend que
-- de l'argent reçu. La pièce reçue en échange d'une vente jamais réglée,
-- rapportée à son tour, ne se rembourse pas non plus.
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

-- Il règle plus tard : ce qu'il doit encore sur cette commande.
create function private.doit_encore(p_c public.commandes)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_c.mode_paiement = 'echeance' then greatest(p_c.total_millimes - p_c.rembourse_millimes - p_c.regle_millimes, 0) else 0 end::bigint;
$$;
revoke execute on function private.doit_encore(public.commandes) from public, anon, authenticated, service_role;

-- Ce qu'on rend, et comment : déduit d'abord de ce qu'il doit ; en argent, seulement ce qui a été reçu.
create function private.controle_rendu(p_c public.commandes, p_mode text, p_montant bigint)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k       public.commandes := p_c;
  v_recu  bigint := 0;
  v_pas   integer := 0;
begin
  if p_mode = 'deduit' and (p_c.mode_paiement <> 'echeance' or p_montant > p_c.total_millimes - p_c.rembourse_millimes - p_c.regle_millimes) then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %', private.montant_lisible(private.doit_encore(p_c))
      using errcode = 'check_violation', hint = 'montant';
  end if;
  -- (la part réglée avec un avoir, elle, est déjà réglée : elle peut redevenir un avoir, et rien de plus)
  if p_c.mode_paiement = 'echeance' and p_c.regle_millimes = 0 and p_mode = 'avoir' and private.regle_par_avoir(p_c) > 0 then
    if p_montant > private.regle_par_avoir(p_c) then
      raise exception 'Il n''a encore réglé que %, avec un avoir : rendez cette somme au plus, le reste n''est plus dû',
        private.montant_lisible(private.regle_par_avoir(p_c)) using errcode = 'check_violation', hint = 'montant';
    end if;
  elsif p_c.mode_paiement = 'echeance' and p_c.regle_millimes = 0 and p_mode in ('especes', 'virement', 'avoir') then
    raise exception 'Il n''a encore rien réglé : déduisez-le de ce qu''il doit' using errcode = 'check_violation', hint = 'mode';
  end if;
  -- Une pièce reçue en échange : ce que le client a donné pour elle est resté à la vente d'origine. Y a-t-il été payé ?
  if p_c.echange_de is not null and p_mode in ('especes', 'virement', 'avoir') then
    while k.echange_de is not null and v_pas < 20 loop
      v_pas := v_pas + 1;
      v_recu := v_recu + k.total_millimes + private.regle_par_avoir(k)
                - coalesce((select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = k.boutique_id and r.commande_id = k.id and r.mode <> 'deduit'), 0);
      select * into k from public.commandes c where c.boutique_id = p_c.boutique_id and c.id = k.echange_de;
    end loop;
    if k.mode_paiement = 'echeance' and k.regle_millimes = 0 and p_montant > v_recu + private.regle_par_avoir(k) then
      raise exception 'La commande d''origine, %, n''est pas encore réglée. Notez-y d''abord % de règlement, puis rendez-les ici : les deux s''annulent',
        k.numero, private.montant_lisible(least(p_montant, greatest(private.doit_encore(k), 0))) using errcode = 'check_violation', hint = 'mode';
    end if;
  end if;
end;
$$;
revoke execute on function private.controle_rendu(public.commandes, text, bigint) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$  -- Il règle plus tard : on déduit d'abord de ce qu'il doit ; on ne rend que de l'argent reçu.
  if v_mode = 'deduit' and (v_c.mode_paiement <> 'echeance' or v_rendu > v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes) then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %',
      private.montant_lisible(case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end)
      using errcode = 'check_violation', hint = 'montant';
  end if;
  -- (la part réglée avec un avoir, elle, est déjà réglée : elle peut redevenir un avoir, et rien de plus)
  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode = 'avoir' and private.regle_par_avoir(v_c) > 0 then
    if v_rendu > private.regle_par_avoir(v_c) then
      raise exception 'Il n''a encore réglé que %, avec un avoir : rendez cette somme au plus, le reste n''est plus dû',
        private.montant_lisible(private.regle_par_avoir(v_c)) using errcode = 'check_violation', hint = 'montant';
    end if;
  elsif v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then
    raise exception 'Il n''a encore rien réglé : déduisez-le de ce qu''il doit' using errcode = 'check_violation', hint = 'mode';
  end if;$a$,
  $b$  -- Il règle plus tard : on déduit d'abord de ce qu'il doit ; on ne rend que de l'argent reçu.
  perform private.controle_rendu(v_c, v_mode, v_rendu);$b$);

select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun')) then
    raise exception 'Dites comment l''écart est rendu au client' using errcode = 'check_violation', hint = 'mode';
  end if;$a$,
  $b$v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit')) then
    raise exception 'Dites comment l''écart est rendu au client' using errcode = 'check_violation', hint = 'mode';
  end if;
  if (v_ch ->> 'a_rendre_millimes')::bigint > 0 then
    perform private.controle_rendu(v_c, v_rendre_mode, (v_ch ->> 'a_rendre_millimes')::bigint);
  end if;$b$);

select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$p_mode not in ('especes', 'virement', 'avoir', 'aucun') or$a$,
  $b$p_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit') or$b$,
  $a$    select * into v_ancien from public.commande_remboursements x where$a$,
  $b$    perform private.controle_rendu(v_c, p_mode, coalesce(p_montant, 0));
    select * into v_ancien from public.commande_remboursements x where$b$,
  $a$' rendus ' || case p_mode when 'especes' then 'en espèces' when 'virement' then 'par virement' else 'en avoir' end else$a$,
  $b$case p_mode when 'deduit' then ' déduits de ce qu''il doit' when 'especes' then ' rendus en espèces' when 'virement' then ' rendus par virement' else ' rendus en avoir' end else$b$);

-- L'écran d'un échange : ce que le client doit encore sur la vente d'origine, et s'il y a réglé quelque chose.
select pg_temp.retouche('private.echange_lu(public.commandes)',
  $a$    'annulable', case when$a$,
  $b$    'doit', (select jsonb_build_object('du_millimes', private.doit_encore(o), 'regle_millimes', o.regle_millimes, 'par_avoir_millimes', private.regle_par_avoir(o))
                from public.commandes o where o.boutique_id = p_e.boutique_id and o.id = p_e.echange_de and o.mode_paiement = 'echeance'),
    'annulable', case when$b$);
