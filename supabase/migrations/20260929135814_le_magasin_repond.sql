-- =====================================================================
-- LE MAGASIN RÉPOND AU CLIENT (alpha, Mourad N078)
--   « Le client vous écrit », sur une commande de son magasin : le vendeur le
--   lisait sans pouvoir répondre ni dire « c'est vu », alors qu'il peut faire
--   l'échange demandé. Il répond désormais aux commandes de son magasin, et à
--   elles seules (private.a_ma_portee, déjà là) ; les messages du formulaire
--   de contact et le fichier clients lui restent fermés.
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

select pg_temp.retouche('public.gestion_repondre_demande(uuid, uuid, text, text)',
  $a$'{proprietaire,admin,confirmateur}'$a$, $b$'{proprietaire,admin,confirmateur,vendeur}'$b$);
select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
  $a$'{proprietaire,admin,confirmateur}'$a$, $b$'{proprietaire,admin,confirmateur,vendeur}'$b$);
-- Son téléphone le lui dit, comme pour une commande : push_file s'en tient déjà à son magasin.
select pg_temp.retouche('private.roles_prevenus(text)',
  $a$when 'demande'    then '{proprietaire,admin,confirmateur}'::text[]$a$, $b$when 'demande'    then '{proprietaire,admin,confirmateur,vendeur}'::text[]$b$);
