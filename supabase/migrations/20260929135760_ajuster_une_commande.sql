-- =====================================================================
-- « Je vous offre la livraison », sur une commande déjà passée (alpha, Nadia
-- N099). « Livraison offerte » et « Remise accordée » n'existaient qu'à la
-- saisie : Nadia a dû en saisir une neuve, et annuler celle de sa cliente.
--
-- gestion_modifier_commande reçoit `p_ajustements`, comme la saisie :
--   { "remise_millimes": "10000", "livraison_offerte": true }
-- La direction seule ; ce qui n'est pas dit ne bouge pas. Sans p_ajustements,
-- rien ne change pour personne.
--
-- Et quand seuls la remise ou la livraison changent, les articles gardent leur
-- prix : offrir la livraison d'une robe achetée pendant les soldes ne la fait
-- pas payer au prix d'après. Aucun stock ne bouge non plus.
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

select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint)',
  $a$p_total_attendu bigint DEFAULT NULL::bigint)$a$,
  $b$p_total_attendu bigint DEFAULT NULL::bigint, p_ajustements jsonb DEFAULT NULL::jsonb)$b$,
  $a$  v_detail   text;
begin$a$,
  $b$  v_detail   text;
  -- Ce que la direction change au prix ; null : ne pas y toucher.
  v_ajuste   boolean := coalesce(jsonb_typeof(p_ajustements) = 'object' and p_ajustements ?| array['remise_millimes', 'livraison_offerte'], false);
  v_offerte  boolean;
  v_remise_dite bigint;
  v_neuve    public.commandes;
  v_prix_avant text;
  v_prix_apres text;
begin$b$,
  $a$    return jsonb_build_object('ok', false, 'raison', 'vide');
  end if;
$a$,
  $b$    return jsonb_build_object('ok', false, 'raison', 'vide');
  end if;

  if v_ajuste then
    if not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
      raise exception 'Seule la direction accorde une remise ou offre la livraison' using errcode = 'insufficient_privilege', hint = 'ajustement';
    end if;
    if coalesce(btrim(p_ajustements ->> 'remise_millimes'), '') !~ '^[0-9]{0,12}$' then
      return jsonb_build_object('ok', false, 'raison', 'remise');
    end if;
    if p_ajustements ? 'remise_millimes' then
      v_remise_dite := coalesce(nullif(btrim(p_ajustements ->> 'remise_millimes'), ''), '0')::bigint;
    end if;
    if p_ajustements ? 'livraison_offerte' and v_c.mode_livraison = 'domicile' and not v_c.sur_place then
      v_offerte := p_ajustements -> 'livraison_offerte' = 'true'::jsonb;
    end if;

    -- Les mêmes articles, dans les mêmes quantités : leurs prix restent ceux que le client a vus, seul le reste change.
    if (select jsonb_object_agg(x.variante_id, x.q) from (select l.variante_id, sum(l.quantite) as q from public.commande_lignes l
          where l.boutique_id = p_boutique_id and l.commande_id = v_c.id group by 1) x)
       = (select jsonb_object_agg(d.variante_id, d.quantite) from private.lignes_panier(p_lignes) d) then
      v_neuve := v_c;
      v_neuve.remise_millimes := coalesce(v_remise_dite, v_c.remise_millimes);
      if v_neuve.remise_millimes > v_c.sous_total_millimes then
        return jsonb_build_object('ok', false, 'raison', 'remise');
      end if;
      v_neuve.frais_livraison_millimes := case
        when v_offerte is null or v_offerte = (v_c.frais_livraison_millimes = 0) then v_c.frais_livraison_millimes
        when v_offerte then 0
        else private.frais_a_domicile(v_neuve, v_c.livraison_gouvernorat) end;
      if v_neuve.frais_livraison_millimes is null then
        return jsonb_build_object('ok', false, 'raison', 'hors_zone');
      end if;
      v_total := v_c.sous_total_millimes + v_neuve.frais_livraison_millimes - v_neuve.remise_millimes;
      v_res := jsonb_build_object('ok', true,
        'lignes', (select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', l.quantite,
                     'prix_unitaire_millimes', l.prix_unitaire_millimes, 'total_ligne_millimes', l.total_ligne_millimes) order by l.created_at)
                     from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id),
        'sous_total_millimes', v_c.sous_total_millimes, 'frais_livraison_millimes', v_neuve.frais_livraison_millimes,
        'remise_millimes', v_neuve.remise_millimes, 'total_millimes', v_total, 'total_avant_millimes', v_c.total_millimes);
      if p_simuler or p_total_attendu is distinct from v_total then
        return v_res || jsonb_build_object('enregistree', false, 'total_change', not p_simuler);
      end if;
      v_prix_avant := private.prix_ajuste_en_clair(v_c, v_neuve);
      v_prix_apres := private.prix_ajuste_en_clair(v_neuve, v_c);
      if v_prix_apres is not null then
        update public.commandes set frais_livraison_millimes = v_neuve.frais_livraison_millimes, remise_millimes = v_neuve.remise_millimes, total_millimes = v_total
         where boutique_id = p_boutique_id and id = v_c.id;
        insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
        values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Prix changé : ' || v_prix_avant || ' → ' || v_prix_apres, private.auteur(),
                jsonb_build_object('quoi', 'prix', 'avant', v_prix_avant, 'apres', v_prix_apres, 'total_avant', v_c.total_millimes, 'total_apres', v_total));
      end if;
      return v_res || jsonb_build_object('enregistree', true);
    end if;
  end if;
$b$,
  $a$    v_frais := case when v_c.sur_place or v_c.frais_livraison_millimes = 0 then 0 else (v_devis ->> 'frais_livraison_millimes')::bigint end;
    v_remise := least(v_c.remise_millimes, (v_devis ->> 'sous_total_millimes')::bigint);$a$,
  $b$    v_frais := case when v_c.sur_place or coalesce(v_offerte, v_c.frais_livraison_millimes = 0) then 0 else (v_devis ->> 'frais_livraison_millimes')::bigint end;
    if v_remise_dite > (v_devis ->> 'sous_total_millimes')::bigint then
      raise exception 'remise' using errcode = 'P0001';
    end if;
    v_remise := coalesce(v_remise_dite, least(v_c.remise_millimes, (v_devis ->> 'sous_total_millimes')::bigint));$b$,
  $a$      into v_apres from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;
$a$,
  $b$      into v_apres from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;
    if v_ajuste then
      v_neuve := v_c;
      v_neuve.frais_livraison_millimes := v_frais;
      v_neuve.remise_millimes := v_remise;
      v_avant := concat_ws(' ; ', v_avant, private.prix_ajuste_en_clair(v_c, v_neuve));
      v_apres := concat_ws(' ; ', v_apres, private.prix_ajuste_en_clair(v_neuve, v_c));
    end if;
$b$,
  $a$    elsif v_msg = 'stock' then
$a$,
  $b$    elsif v_msg = 'remise' then
      return jsonb_build_object('ok', false, 'raison', 'remise');
    elsif v_msg = 'stock' then
$b$);

-- L'ancienne signature s'efface : deux fonctions du même nom, et l'API ne saurait laquelle prendre.
drop function public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint);
comment on function public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb) is
  'Change les articles d''une commande pas encore partie, sa remise et la livraison offerte (la direction). Simuler : le nouveau chiffrage, rien n''est écrit.';
revoke execute on function public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb) from public, anon;
grant  execute on function public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb) to authenticated;

-- « livraison 8,000 TND, sans remise » : ce que `p_c` avait, pour ce qui n'est plus pareil chez `p_autre`. La livraison ne
-- se dit qu'offerte ou ne l'étant plus : des articles en plus changent aussi ses frais, sans que personne l'ait voulu.
create function private.prix_ajuste_en_clair(p_c public.commandes, p_autre public.commandes)
returns text language sql stable set search_path = '' as $$
  select nullif(concat_ws(', ',
    case when (p_c.frais_livraison_millimes = 0) <> (p_autre.frais_livraison_millimes = 0) then
      case when p_c.frais_livraison_millimes = 0 then 'livraison offerte' else 'livraison ' || private.montant_lisible(p_c.frais_livraison_millimes) end end,
    case when p_c.remise_millimes <> p_autre.remise_millimes then
      case when p_c.remise_millimes = 0 then 'sans remise' else 'remise de ' || private.montant_lisible(p_c.remise_millimes) end end), '');
$$;
revoke execute on function private.prix_ajuste_en_clair(public.commandes, public.commandes) from public, anon, authenticated, service_role;

-- L'écran préremplit la remise et la livraison telles qu'elles sont : offerte ou non, et si elle se règle ici.
select pg_temp.retouche('public.gestion_commande_modifiable(uuid, text)',
  $a$  return jsonb_build_object('ok', true, 'lignes', coalesce(($a$,
  $b$  return jsonb_build_object('ok', true,
    'ajustements', case when private.est_membre(p_boutique_id, '{proprietaire,admin}') then jsonb_build_object(
      'remise_millimes', v_c.remise_millimes,
      'livraison_offerte', case when v_c.mode_livraison = 'domicile' and not v_c.sur_place then v_c.frais_livraison_millimes = 0 end) end,
    'lignes', coalesce(($b$);
