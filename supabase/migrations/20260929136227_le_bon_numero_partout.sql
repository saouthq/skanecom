-- =====================================================================
-- Le bon numéro, là où il manquait encore (alpha, Nadia N097). Relecture de
-- …_le_bon_numero : on part aussi de la cliente ailleurs.
-- · Les paniers abandonnés : l'écran propose de la relancer par WhatsApp ou
--   de l'appeler, au numéro de sa connexion. C'est le faux, celui que Nadia
--   a corrigé au téléphone : la relance partait chez un inconnu.
-- · Le fichier « Clients » et celui du SAV, qu'on ouvre dans un tableur pour
--   appeler ou écrire. Le numéro de sa connexion, quand ce n'est pas le même,
--   garde sa colonne dans le fichier des clients.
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

select pg_temp.retouche('public.gestion_paniers(uuid, integer, integer)',
  $$'nom', v.nom, 'telephone', v.telephone,$$,
  $$'nom', v.nom,
          -- Le numéro de sa connexion, le même que sur sa fiche : s'il en a donné un autre depuis, c'est cet autre qu'on appelle.
          'telephone', coalesce((select private.telephone_a_appeler(c) from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v.user_id and c.telephone = v.telephone limit 1), v.telephone),$$);

select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $$'telephone', cl.telephone, 'email', cl.email, 'compte', cl.user_id is not null,$$,
  $$'telephone', private.telephone_a_appeler(cl), 'telephone_fiche', nullif(cl.telephone, private.telephone_a_appeler(cl)), 'email', cl.email, 'compte', cl.user_id is not null,$$,
  $$'telephone', coalesce(cl.telephone, c.contact_telephone),$$,
  $$'telephone', coalesce(private.telephone_a_appeler(cl), c.contact_telephone),$$);
