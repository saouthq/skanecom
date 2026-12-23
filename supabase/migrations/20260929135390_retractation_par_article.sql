-- =====================================================================
-- SE RÉTRACTER POUR UN ARTICLE (bêta, Hajer H031)
-- =====================================================================
-- Deux articles, un seul à rendre : la demande ne le disait que dans un mot
-- facultatif. Le client choisit maintenant lesquels, et combien ; la
-- boutique le lit sur la commande, dans son e-mail, et le formulaire de
-- retour s'ouvre déjà rempli. Sans choix (une page d'avant), tout revient.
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

alter table public.commandes add column retractation_lignes jsonb
  constraint commandes_retractation_lignes check (jsonb_typeof(retractation_lignes) = 'array' and jsonb_array_length(retractation_lignes) between 1 and 100);
comment on column public.commandes.retractation_lignes is 'Les articles que le client rend en se rétractant : [{ligne_id, quantite}] ; null : toute la commande.';

-- « 1 × Plaid en laine · Écru, 2 × Bocal » : ce que le client rend.
create function private.retractation_articles(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'nom', l.produit_nom, 'libelle', nullif(l.variante_libelle, ''), 'quantite', (x ->> 'quantite')::integer) order by l.created_at, l.produit_nom)
    from jsonb_array_elements(p_c.retractation_lignes) x
    join public.commande_lignes l on l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id and l.id = (x ->> 'ligne_id')::uuid;
$$;
revoke execute on function private.retractation_articles(public.commandes) from public, anon, authenticated, service_role;

drop function public.demander_retractation(uuid, text, text);
create function public.demander_retractation(p_boutique_id uuid, p_numero text, p_message text default null, p_lignes jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c      public.commandes;
  v_mot    text := nullif(btrim(coalesce(p_message, '')), '');
  v_lignes jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_c.retractation_demandee_le is not null then return jsonb_build_object('ok', true, 'deja', true); end if;
  if v_c.statut <> 'livree' or v_c.sur_place or v_c.livree_at is null then
    return jsonb_build_object('ok', false, 'raison', 'pas_livree');
  end if;
  -- Le délai de la boutique (legal.retractation_jours, jours ouvrables : ni dimanche ni jour férié
  -- fixe), plus la marge que la vitrine montre (trois jours), comme « Mon compte » le calcule.
  if now() > private.fin_retractation(p_boutique_id, v_c.livree_at) then return jsonb_build_object('ok', false, 'raison', 'delai'); end if;
  if p_lignes is not null then
    if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) not between 1 and 100 then return jsonb_build_object('ok', false, 'raison', 'articles'); end if;
    -- Ses lignes à lui, une fois chacune, et pas plus de pièces qu'il n'en a encore.
    select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', x.quantite) order by l.created_at, l.produit_nom) into v_lignes
      from (select distinct on (y ->> 'ligne_id') y ->> 'ligne_id' as ligne_id, case when y ->> 'quantite' ~ '^[0-9]{1,4}$' then (y ->> 'quantite')::integer else 0 end as quantite
              from jsonb_array_elements(p_lignes) y) x
      join public.commande_lignes l on l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.id::text = x.ligne_id
     where x.quantite between 1 and l.quantite - coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0);
    if coalesce(jsonb_array_length(v_lignes), 0) <> jsonb_array_length(p_lignes) then return jsonb_build_object('ok', false, 'raison', 'articles'); end if;
  end if;
  update public.commandes set retractation_demandee_le = now(), retractation_message = left(v_mot, 500), retractation_lignes = v_lignes
   where boutique_id = p_boutique_id and id = v_c.id;
  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.demander_retractation(uuid, text, text, jsonb) is
  'Le client connecté se rétracte, dans son délai : un mot facultatif, et les articles qu''il rend ([{ligne_id, quantite}] ; null : tous).';
revoke execute on function public.demander_retractation(uuid, text, text, jsonb) from public, anon;
grant execute on function public.demander_retractation(uuid, text, text, jsonb) to authenticated, service_role;

-- Dans son compte : ce qu'il a demandé de rendre, et le mot qu'il a écrit ; combien de pièces de chaque ligne sont déjà revenues.
select pg_temp.retouche('private.compte_de_commande(public.commandes)',
$a$    'code_promo', p_c.code_promo,$a$, $b$    'retractation_articles', private.retractation_articles(p_c), 'retractation_message', p_c.retractation_message,
    'revenues', coalesce((select jsonb_object_agg(t.ligne_id, t.n) from (select r.ligne_id, sum(r.quantite) as n from public.commande_retours r
                  where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id and r.ligne_id is not null group by r.ligne_id) t), '{}'::jsonb),
    'code_promo', p_c.code_promo,$b$);

-- L'e-mail à l'équipe dit ce qui revient.
select pg_temp.retouche('private.retractation_previent()',
$a$jsonb_build_object('genre', 'retractation', 'message', new.retractation_message)$a$,
$b$jsonb_strip_nulls(jsonb_build_object('genre', 'retractation', 'message', new.retractation_message,
      'piece', (select string_agg(concat(x ->> 'quantite', ' × ', x ->> 'nom', ' · ' || (x ->> 'libelle')), ', ') from jsonb_array_elements(private.retractation_articles(new)) x)))$b$);
