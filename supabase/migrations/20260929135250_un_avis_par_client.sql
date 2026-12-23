-- =====================================================================
-- SkanEcom · un client, un avis par article (bêta, Hajer H017 et H020)
-- =====================================================================
-- L'assiette cassée, remplacée par un échange : deux commandes, donc deux
-- « Donner mon avis » sur le même article. Hajer a donné 4 puis 5 étoiles,
-- et l'accueil annonçait « 4,5 sur 5 · 2 avis vérifiés », tous deux d'elle.
-- L'avis tenait à la ligne de commande ; il tient maintenant à l'article.
--
--   · déjà noté (n'importe laquelle de ses commandes) : le nouvel avis
--     remplace l'ancien. Il suit le réglage de publication, comme le
--     premier ; écarté par la boutique, il repasse toujours par elle ;
--   · sa date devient celle de ce qu'il dit ; les photos et la réponse de
--     la boutique restent ;
--   · rien de changé : rien ne bouge, il ne repart pas en relecture ;
--   · mes_avis dit toutes les lignes que cet avis couvre.
--
-- Les doublons d'avant ne sont pas effacés : rien ne se supprime ici.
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

select pg_temp.retouche('public.donner_avis(uuid, text, uuid, integer, text)',
  $a$  v_id       uuid;
begin$a$,
  $b$  v_id       uuid;
  v_deja     public.avis;
begin$b$,
  $a$  if exists (select 1 from public.avis a where a.boutique_id = p_boutique_id and a.ligne_id = v_ligne.id) then
    raise exception 'Vous avez déjà donné votre avis sur cet article' using errcode = 'check_violation', hint = 'deja';
  end if;

  v_statut := case when private.reglage(p_boutique_id, 'avis.moderation') #>> '{}' = 'automatique' then 'publie' else 'en_attente' end;
$a$,
  $b$  v_statut := case when private.reglage(p_boutique_id, 'avis.moderation') #>> '{}' = 'automatique' then 'publie' else 'en_attente' end;

  -- Un client, un avis par article : celui qu'il a déjà donné, sur cette commande ou une autre, est remplacé.
  perform 1 from public.clients cl where cl.boutique_id = p_boutique_id and cl.id = v_commande.client_id for update;
  select a.* into v_deja from public.avis a
   where a.boutique_id = p_boutique_id and a.client_id = v_commande.client_id and a.produit_id = v_produit
   order by (a.ligne_id = v_ligne.id) desc, a.created_at desc, a.id
   limit 1;
  if found then
    if v_deja.note = p_note and v_deja.texte is not distinct from v_texte then
      return jsonb_build_object('statut', v_deja.statut, 'id', v_deja.id, 'change', false, 'photos', private.avis_photos_actives(p_boutique_id));
    end if;
    -- Écarté par la boutique, un avis réécrit repasse par elle, même en publication automatique.
    v_statut := case when v_deja.statut = 'ecarte' then 'en_attente' else v_statut end;
    update public.avis a
       set note = p_note, texte = v_texte, auteur = private.nom_public(v_commande.contact_nom),
           commande_id = v_commande.id, ligne_id = v_ligne.id, variante_libelle = v_ligne.variante_libelle,
           statut = v_statut, motif = null, modere_le = null, modere_par = null, created_at = now()
     where a.id = v_deja.id;
    return jsonb_build_object('statut', v_statut, 'id', v_deja.id, 'change', true, 'photos', private.avis_photos_actives(p_boutique_id));
  end if;

$b$);

select pg_temp.retouche('public.mes_avis(uuid)',
  $a$           'ligne_id', a.ligne_id, 'commande', c.numero,$a$,
  $b$           'ligne_id', a.ligne_id, 'commande', c.numero,
           -- Le même article dans ses autres commandes : cet avis y vaut aussi (un client, un avis par article).
           'lignes', (select coalesce(jsonb_agg(l.id), '[]'::jsonb)
                        from public.commandes k
                        join public.commande_lignes l on l.boutique_id = k.boutique_id and l.commande_id = k.id
                        join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
                       where k.boutique_id = a.boutique_id and k.client_id = a.client_id and v.produit_id = a.produit_id),$b$);
