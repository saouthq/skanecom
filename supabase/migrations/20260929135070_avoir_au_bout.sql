-- =====================================================================
-- SkanEcom — L'AVOIR, JUSQU'AU BOUT
-- (testeurs du 4/01 : nadia N081 N082, mourad N070 N072, clients N059)
-- =====================================================================
--
-- « Reçu 516,000 » quand la commerçante avait 446,500 en main : l'avoir qu'une cliente dépensait
-- comptait comme de l'argent reçu. Et cet avoir, il fallait le dicter : ni message, ni e-mail, rien
-- dans « Mon compte », rien sur la fiche du client.
--
--   · Où est l'argent livré : ce qui est payé en avoir, rendu en avoir ou déduit d'une dette se
--     compte à part de l'argent reçu et de l'argent rendu.
--   · Le client reçoit son avoir par e-mail (réglage commande.courriels_client, comme les autres), et
--     le retrouve dans son compte. L'avoir retiré avant l'envoi : le message ne part pas.
--   · La fiche du client montre ses avoirs encore à dépenser.
--   · « avoir 9eeff9b1bf », tapé avec une espace, sans tiret : c'est le même code.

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
-- Le code, comme on le tape
-- ---------------------------------------------------------------------
create or replace function private.code_saisi(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g')), '^AVOIR[-–—_:]*([0-9A-F]{10})$', 'AVOIR-\1'), '')
$$;

-- ---------------------------------------------------------------------
-- Où est l'argent livré
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  '           coalesce(sum(l.du), 0) as du
      from livrees l',
  $n$           coalesce(sum(l.du), 0) as du,
           coalesce(sum(l.par_avoir), 0) as par_avoir,
           -- Rendu sans qu'un dinar sorte : en avoir, ou déduit de ce que le client doit encore.
           coalesce((select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'avoir'), 0) as rendu_avoir,
           coalesce((select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'deduit'), 0) as deduit
      from livrees l$n$,
  '           ''rembourse_millimes'', t.rembourse)',
  '           ''rembourse_millimes'', t.rembourse,
           ''par_avoir_millimes'', t.par_avoir,
           ''rendu_avoir_millimes'', t.rendu_avoir,
           ''deduit_millimes'', t.deduit)');

-- ---------------------------------------------------------------------
-- La fiche du client, et son compte
-- ---------------------------------------------------------------------
create function private.avoirs_du_client(p_boutique_id uuid, p_client_id uuid, p_telephone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.v - 'genre' order by x.n), '[]'::jsonb)
    from jsonb_array_elements(private.codes_du_client(p_boutique_id, p_client_id, p_telephone)) with ordinality as x(v, n)
   where x.v ->> 'genre' = 'avoir';
$$;
comment on function private.avoirs_du_client(uuid, uuid, text) is
  'Les avoirs qu''un client peut encore dépenser : code, solde, fin, et la commande d''où ils viennent.';
revoke execute on function private.avoirs_du_client(uuid, uuid, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_client(uuid, text)',
  '    ''adresses'', coalesce((',
  '    ''avoirs'', private.avoirs_du_client(p_boutique_id, v_cl.id, v_cl.telephone),
    ''adresses'', coalesce((');

-- Dans son compte seulement (son numéro ou son adresse vérifiés) : le code vaut de l'argent, le suivi par numéro ne le montre pas.
create function public.mes_avoirs(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct a.v), '[]'::jsonb)
    from public.clients cl
    join plateforme.boutiques b on b.id = cl.boutique_id and b.statut = 'active'
    -- (par son compte : une commande passée sans compte sous ce numéro n'en ouvre pas l'avoir)
    cross join lateral jsonb_array_elements(private.avoirs_du_client(p_boutique_id, cl.id, null)) as a(v)
   where auth.uid() is not null and cl.boutique_id = p_boutique_id and cl.user_id = auth.uid();
$$;
comment on function public.mes_avoirs(uuid) is
  'Les avoirs du client connecté, encore à dépenser dans cette boutique : code, solde, fin, commande d''origine.';
revoke execute on function public.mes_avoirs(uuid) from public, anon;
grant  execute on function public.mes_avoirs(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- L'e-mail : « Votre avoir »
-- ---------------------------------------------------------------------
alter table public.courriels_commandes drop constraint if exists courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'avoir', 'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande'));

create function private.avoir_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_p public.codes_promo;
begin
  if new.code_promo_id is null or new.mode <> 'avoir' then return null; end if;
  select * into v_c from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  select * into v_p from public.codes_promo p where p.boutique_id = new.boutique_id and p.id = new.code_promo_id and p.avoir;
  if v_p.id is null then return null; end if;
  if coalesce((private.reglage(new.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) and private.courriel_du_client(v_c) is not null then
    perform private.courriel_commande(new.boutique_id, new.commande_id, 'avoir',
      jsonb_build_object('code', v_p.code, 'montant_millimes', new.montant_millimes, 'fin', v_p.fin));
  end if;
  return null;
end;
$$;
revoke execute on function private.avoir_previent() from public, anon, authenticated, service_role;
create trigger commande_remboursements_avoir_previent after insert on public.commande_remboursements
  for each row execute function private.avoir_previent();

-- Le retour annulé avant l'envoi : l'avoir n'existe plus, l'e-mail ne le donne plus (et ne part pas s'il ne disait que lui).
-- (Avant l'effacement : private.avoir_retirer supprime le code juste après.)
create function private.avoir_retire_courriel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := (select p.code from public.codes_promo p where p.boutique_id = old.boutique_id and p.id = old.code_promo_id);
begin
  update public.courriels_commandes e
     set detail = coalesce((select jsonb_agg(d.v order by d.n) from jsonb_array_elements(e.detail) with ordinality as d(v, n) where d.v ->> 'code' is distinct from v_code), '[]'::jsonb)
   where e.boutique_id = old.boutique_id and e.commande_id = old.commande_id and e.evenement = 'avoir' and e.etat = 'a_envoyer';
  delete from public.courriels_commandes e
   where e.boutique_id = old.boutique_id and e.commande_id = old.commande_id and e.evenement = 'avoir' and e.etat = 'a_envoyer' and e.detail = '[]'::jsonb;
  return old;
end;
$$;
revoke execute on function private.avoir_retire_courriel() from public, anon, authenticated, service_role;
create trigger commande_remboursements_avoir_retire_courriel before delete on public.commande_remboursements
  for each row when (old.code_promo_id is not null) execute function private.avoir_retire_courriel();
