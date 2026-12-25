-- =====================================================================
-- RENDRE DE L'ARGENT APRÈS UN ÉCHANGE : JAMAIS PLUS QUE LA VENTE
--
-- Trouvé en tirant des gestes d'argent au hasard, puis refait à la main :
-- deux foulards, 74 dinars payés. L'un s'échange contre un autre du même
-- prix ; l'autre revient, et on tape « 74 » : la base l'accepte, elle qui
-- promet « On ne rend pas plus que la commande ». Le foulard reçu en échange
-- revient à son tour, 34 rendus : 108 dinars sont sortis pour 74 entrés, le
-- bilan du mois compte −34, et la TVA, qui ne reprend que ce qui a été
-- vendu, ne tombe plus d'accord avec lui.
--
-- Le plafond était écrit six fois (retour, échange, échange annulé, reprise
-- par le livreur, service après-vente, private.peut_rendre) et oubliait les
-- six fois que la pièce échangée a emporté sa valeur avec elle, dans la
-- commande d'échange. Il s'écrit une fois, private.plafond_rendu :
--   - ce que vaut encore la commande, sans ce qui est passé dans ses échanges ;
--   - et jamais plus que ce qui reste de la vente et de tous ses échanges
--     ensemble (trop rendu d'abord, puis échangé).
-- Une vente sans échange garde exactement son plafond d'avant.
--
-- L'écran le lit (« plafond_millimes » de gestion_retours_commande) : la
-- somme proposée et « au plus » disent la même chose que la base.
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

-- p_sauf : l'échange qu'on est en train d'annuler (la fiche le montre avant de le faire).
create function private.plafond_rendu(p_c public.commandes, p_sauf uuid default null)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ici   bigint := p_c.total_millimes + p_c.echange_credit_millimes + private.regle_par_avoir(p_c) - p_c.rembourse_millimes;
  v_passe bigint;
  v_tout  bigint;
  k       public.commandes := p_c;
begin
  -- Ce que les pièces échangées ont emporté (un échange annulé ou refusé n'a rien emporté).
  select sum(e.echange_credit_millimes) into v_passe from public.commandes e
   where e.boutique_id = p_c.boutique_id and e.echange_de = p_c.id and e.statut not in ('annulee', 'refusee') and e.id is distinct from p_sauf;
  if v_passe is null and p_c.echange_de is null then return greatest(v_ici, 0); end if;

  -- La vente et tous ses échanges : ce qui est entré, moins tout ce qui en est déjà ressorti.
  for i in 1 .. 20 loop
    exit when k.echange_de is null;
    select * into k from public.commandes c where c.boutique_id = p_c.boutique_id and c.id = k.echange_de;
  end loop;
  with recursive famille as (
    select k.id
    union
    select c.id from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.echange_de = f.id
                                               and c.statut not in ('annulee', 'refusee') and c.id is distinct from p_sauf
  )
  select sum(c.total_millimes + private.regle_par_avoir(c) - c.rembourse_millimes) into v_tout
    from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.id = f.id;
  return greatest(least(v_ici - coalesce(v_passe, 0), v_tout), 0);
end;
$$;
revoke all on function private.plafond_rendu(public.commandes, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$  if v_rendu > v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes then$a$,
  $b$  if v_rendu > private.plafond_rendu(v_c) then$b$,
  $a$      private.montant_lisible(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes)$a$,
  $b$      private.montant_lisible(private.plafond_rendu(v_c))$b$);

select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$    v_max := greatest(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes, 0);$a$,
  $b$    v_max := private.plafond_rendu(v_c);$b$);

select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$    v_max := v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes;$a$,
  $b$    v_max := private.plafond_rendu(v_c);$b$);

select pg_temp.retouche('public.gestion_envoyer_reprendre(uuid, text, jsonb, text, bigint, text)',
  $a$  v_plafond := v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes;$a$,
  $b$  v_plafond := private.plafond_rendu(v_c);$b$);

select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$'max_millimes', greatest(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes, 0),$a$,
  $b$'max_millimes', private.plafond_rendu(v_c),$b$);

select pg_temp.retouche('private.peut_rendre(public.commandes, uuid)',
  $a$'plafond_millimes', greatest(p_c.total_millimes + p_c.echange_credit_millimes + private.regle_par_avoir(p_c) - p_c.rembourse_millimes, 0));$a$,
  $b$'plafond_millimes', private.plafond_rendu(p_c, p_sauf));$b$);

select pg_temp.retouche('public.gestion_retours_commande(uuid, text)',
  $a$    'par_avoir_millimes', private.regle_par_avoir(v_c), 'rendre', private.peut_rendre(v_c),$a$,
  $b$    -- Ce qu'on peut encore lui rendre ici, ses échanges comptés.
    'plafond_millimes', private.plafond_rendu(v_c),
    'par_avoir_millimes', private.regle_par_avoir(v_c), 'rendre', private.peut_rendre(v_c),$b$);
