-- =====================================================================
-- VENDRE CE QUI N'EST PAS EN VITRINE (bêta, Slim S030)
-- =====================================================================
-- Slim retire son dernier tapis de la vitrine, pour le garder à une
-- cliente du magasin. Elle vient ; au comptoir : « Aucun article ne
-- correspond ». Retirer de la vitrine, c'est le cacher aux visiteurs, pas
-- s'interdire de le vendre.
--
-- L'équipe vend donc tout ce qui est en vente (la version active), en
-- vitrine ou non : commande saisie, vente au comptoir, article ajouté à
-- une commande, échange. Le visiteur, lui, ne commande toujours que ce
-- qu'il voit.
--
-- Et une commande garde ses articles : en changer l'adresse ou les
-- quantités après avoir retiré un article de la vitrine comptait celui-ci
-- pour zéro (la livraison offerte était perdue), ou refusait le geste.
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

-- `skanecom.vente_equipe` : « vitrine » (l'équipe vend aussi ce qui n'est pas en vitrine),
-- « tout » (les articles d'une commande déjà passée, même retirés de la vente depuis).
select pg_temp.retouche('private.chiffre_sans_lots(uuid, jsonb, text, boolean)',
  $a$  v_precommandes boolean := private.precommandes_actif(p_boutique_id);$a$, $b$  v_precommandes boolean := private.precommandes_actif(p_boutique_id);
  v_equipe      text := coalesce(current_setting('skanecom.vente_equipe', true), '');$b$,
  $a$coalesce((v.actif and p.publie) or dl.id is not null, false) as vendable$a$,
  $b$coalesce(((v.actif or v_equipe = 'tout') and (p.publie or v_equipe in ('vitrine', 'tout'))) or dl.id is not null, false) as vendable$b$);

select pg_temp.retouche('private.chiffre_saisie(uuid, uuid, jsonb, jsonb, jsonb)',
  $a$  perform set_config('skanecom.saisie_client', coalesce(p_client_id::text, ''), true);$a$, $b$  perform set_config('skanecom.saisie_client', coalesce(p_client_id::text, ''), true);
  perform set_config('skanecom.vente_equipe', 'vitrine', true);$b$,
  $a$  perform set_config('skanecom.saisie_client', '', true);$a$, $b$  perform set_config('skanecom.saisie_client', '', true);
  perform set_config('skanecom.vente_equipe', '', true);$b$);
select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint)',
  $a$    perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);$a$, $b$    perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
    perform set_config('skanecom.vente_equipe', 'tout', true);$b$,
  $a$    perform set_config('skanecom.saisie_client', '', true);$a$, $b$    perform set_config('skanecom.saisie_client', '', true);
    perform set_config('skanecom.vente_equipe', '', true);$b$);
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
  $a$  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);$a$, $b$  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
  perform set_config('skanecom.vente_equipe', 'tout', true);$b$,
  $a$  perform set_config('skanecom.saisie_client', '', true);$a$, $b$  perform set_config('skanecom.saisie_client', '', true);
  perform set_config('skanecom.vente_equipe', '', true);$b$);

-- La pièce donnée à l'échange, elle aussi.
select pg_temp.retouche('private.chiffre_echange(public.commandes, jsonb, jsonb, boolean, boolean, boolean, boolean)',
  $a$coalesce(v.actif and p.publie, false) as vendable$a$, $b$coalesce(v.actif, false) as vendable$b$);

-- Le catalogue de la saisie : tout ce qui est en vente ; `en_vitrine` dit ce que les visiteurs voient.
select pg_temp.retouche('public.gestion_saisie(uuid)',
  $a$'marque', p.marque,$a$, $b$'marque', p.marque, 'en_vitrine', p.publie,$b$,
  $a$       where p.boutique_id = p_boutique_id and p.publie
         and exists$a$, $b$       where p.boutique_id = p_boutique_id
         and exists$b$);
