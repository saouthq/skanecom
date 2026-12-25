-- =====================================================================
-- « Rétabli · Dar Rim : les commandes sont de nouveau traitées », écrivait
-- la surveillance à l'équipe de SkanEcom. Rim avait touché une commande,
-- les autres attendaient toujours ; et la librairie, dans le même e-mail,
-- avait simplement fermé. L'incident se clôt au premier geste, ou à la
-- fermeture : c'est juste, mais ce n'est pas « traité » (alpha, console
-- N121 et N126, à côté de l'attente que la console montre).
--
-- Deux clés de plus sur un incident, pour que l'e-mail le dise :
-- · boutique.fermee : la boutique a fermé, il n'y a plus rien à surveiller ;
-- · restent : ce qui attend encore, à confirmer ou à préparer (les
--   commandes en attente d'un arrivage n'en sont pas).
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

select pg_temp.retouche('private.incident_json(plateforme.incidents)',
  $a$'seuil', private.incident_seuil(i.genre),$a$,
  $b$'seuil', private.incident_seuil(i.genre),
    'restent', case when i.genre = 'commandes' then
      (select count(*) from public.commandes c
        where c.boutique_id = i.boutique_id
          and (c.statut in ('a_arbitrer', 'recue') or (c.statut = 'confirmee' and not c.en_attente_arrivage))) end,$b$,
  $a$'slug', b.slug)$a$, $b$'slug', b.slug, 'fermee', b.statut = 'fermee')$b$);
