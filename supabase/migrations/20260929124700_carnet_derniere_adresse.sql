-- =====================================================================
-- MON CARNET D'ADRESSES : L'ADRESSE DE MA DERNIÈRE COMMANDE (30/11)
-- =====================================================================
-- Joué à l'écran : une cliente de neuf commandes, « 0 adresse » dans son
-- carnet (ses commandes datent d'avant le carnet, ou d'un achat en
-- invité). Le carnet vide propose l'adresse de sa dernière commande
-- livrée à domicile : « La garder dans mon carnet ».
-- =====================================================================

create or replace function public.mon_profil(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_u   record;
  v_c   public.clients;
begin
  if v_uid is null then
    raise exception 'Connectez-vous d''abord.' using errcode = 'insufficient_privilege';
  end if;
  select u.phone, u.email, u.phone_confirmed_at is not null as par_sms into v_u from auth.users u where u.id = v_uid;
  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  return jsonb_build_object(
    'connexion', case when v_u.par_sms then 'sms' else 'email' end,
    'identifiant', case when v_u.par_sms then private.telephone_tunisien(v_u.phone) else lower(v_u.email) end,
    'client', case when v_c.id is null then null else jsonb_build_object(
      'nom', v_c.nom, 'telephone', v_c.telephone, 'email', v_c.email,
      'nb_commandes', v_c.nb_commandes, 'depuis', v_c.created_at) end,
    'adresses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'nom_destinataire', a.nom_destinataire, 'telephone', a.telephone, 'ligne1', a.ligne1,
               'ligne2', a.ligne2, 'ville', a.ville, 'gouvernorat_code', a.gouvernorat_code,
               'gouvernorat', g.nom_fr, 'code_postal', a.code_postal, 'par_defaut', a.par_defaut)
             order by a.par_defaut desc, a.updated_at desc)
        from public.adresses a left join public.gouvernorats g on g.code = a.gouvernorat_code
       where a.boutique_id = p_boutique_id and a.client_id = v_c.id), '[]'::jsonb),
    -- Carnet vide : l'adresse de la dernière commande livrée à domicile, à garder d'un geste.
    'derniere_adresse', case when v_c.id is not null and not exists (
        select 1 from public.adresses a where a.boutique_id = p_boutique_id and a.client_id = v_c.id) then (
      select jsonb_build_object('nom_destinataire', c.contact_nom, 'telephone', c.contact_telephone,
               'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
               'gouvernorat_code', g.code, 'gouvernorat', g.nom_fr, 'code_postal', c.livraison_code_postal)
        from public.commandes c left join public.gouvernorats g on g.code = c.livraison_gouvernorat or g.nom_fr = c.livraison_gouvernorat
       where c.boutique_id = p_boutique_id and c.client_id = v_c.id and c.mode_livraison = 'domicile' and c.livraison_ligne1 is not null
       order by c.created_at desc limit 1) end);
end;
$$;
