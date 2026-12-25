-- =====================================================================
-- LA NOTE GARDÉE POUR LA BOUTIQUE NE REVIENT PAS AU LIVREUR (alpha, Nadia
-- N106, la relecture).
--
-- « C'est un cadeau pour ma soeur, ne lui dites pas le prix » : l'équipe ôte
-- cette note du colis. Le client écrit ensuite « le portail est bleu », on
-- coche « Le dire aussi au livreur »… et la consigne partait de la note : elle
-- revenait sur l'étiquette, juste sous les yeux de la soeur. La consigne part
-- donc de ce que le livreur lit déjà, et de rien d'autre.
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

select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
  $a$coalesce(btrim(coalesce(v_c.consigne_livreur, v_c.note_client))$a$,
  $b$coalesce(btrim(coalesce(v_c.consigne_livreur, case when v_c.note_au_livreur then v_c.note_client end))$b$,
  $a$case when btrim(coalesce(v_c.consigne_livreur, v_c.note_client)) ~$a$,
  $b$case when btrim(coalesce(v_c.consigne_livreur, case when v_c.note_au_livreur then v_c.note_client end)) ~$b$);
