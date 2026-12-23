-- =====================================================================
-- SES MESSAGES À LA BOUTIQUE, DANS SON COMPTE (bêta, Hajer H034)
-- =====================================================================
-- Écrit par la page Contact, un message ne se relisait nulle part : ni lui,
-- ni la réponse. Le compte les montre maintenant à qui a prouvé l'adresse
-- ou le numéro laissé dans le formulaire (le code reçu), et à personne
-- d'autre. La note de l'équipe n'y est pas : elle reste à l'équipe.
create function public.mes_messages(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'numero', x.numero, 'le', x.created_at, 'sujet', x.sujet, 'produit', x.produit_nom, 'message', x.message,
           'traitee', x.statut = 'traitee',
           'reponses', (select coalesce(jsonb_agg(jsonb_build_object('le', r ->> 'le', 'texte', r ->> 'texte') order by r ->> 'le'), '[]'::jsonb)
                          from jsonb_array_elements(x.reponses) r))
         order by x.created_at desc), '[]'::jsonb)
  from (
    select d.*
      from auth.users moi
      join plateforme.boutiques b on b.id = p_boutique_id and b.statut = 'active'
      join public.demandes_contact d on d.boutique_id = b.id
       and ((moi.email_confirmed_at is not null and d.email = lower(moi.email))
         or (moi.phone_confirmed_at is not null and d.telephone = private.telephone_tunisien(moi.phone)))
     where moi.id = auth.uid()
     order by d.created_at desc
     limit 20
  ) x;
$$;
revoke execute on function public.mes_messages(uuid) from public, anon;
grant  execute on function public.mes_messages(uuid) to authenticated, service_role;
