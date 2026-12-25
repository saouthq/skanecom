-- =====================================================================
-- LE MAGASIN RÉPOND AU CLIENT (alpha, Mourad N078)
--   « Le client vous écrit », sur une commande de son magasin : le vendeur le
--   lisait sans pouvoir répondre ni dire « c'est vu », alors qu'il peut faire
--   l'échange demandé. Il répond désormais aux commandes de son magasin, et à
--   elles seules (private.a_ma_portee, déjà là) ; les messages du formulaire
--   de contact et le fichier clients lui restent fermés.
--   Corriger ou annuler, demandé au suivi sans compte (…_suivi_sans_compte),
--   reste à ceux qui confirment : les classer, c'est décider à leur place.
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
  $a$'{proprietaire,admin,confirmateur}'$a$, $b$'{proprietaire,admin,confirmateur,vendeur}'$b$,
  $a$  if v_d.traitee_le is not null then
$a$,
  $b$  if v_d.genre in ('a_corriger', 'a_annuler') then
    perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  end if;
  if v_d.traitee_le is not null then
$b$);
select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
  $a$  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
$a$, $b$  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,vendeur}');
$b$,
  $a$v_c.numero, '{proprietaire,admin,confirmateur}', null);
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
$a$,
  $b$v_c.numero, '{proprietaire,admin,confirmateur,vendeur}', null);
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
  if v_d.genre in ('a_corriger', 'a_annuler') then
    perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  end if;
$b$);
-- Son téléphone le lui dit, comme pour une commande : push_file s'en tient déjà à son magasin.
select pg_temp.retouche('private.roles_prevenus(text)',
  $a$when 'demande'    then '{proprietaire,admin,confirmateur}'::text[]$a$, $b$when 'demande'    then '{proprietaire,admin,confirmateur,vendeur}'::text[]$b$);
