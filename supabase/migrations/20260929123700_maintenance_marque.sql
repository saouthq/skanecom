-- =====================================================================
-- SkanEcom · Migration : LA PAGE D'ATTENTE AUX COULEURS DE LA BOUTIQUE
-- =====================================================================
-- La page de maintenance était neutre (gris, une initiale) : un client qui
-- tombait dessus ne reconnaissait plus sa boutique, et n'avait aucun moyen
-- de la joindre. Le proxy lit maintenant, avec l'état, la marque de chaque
-- boutique fermée : ses couleurs (fond, encre, accent), son logo, et ses
-- moyens de contact (WhatsApp, téléphone, Instagram). Rien de plus : c'est
-- ce que sa vitrine montre déjà à tout le monde.
-- =====================================================================

-- La marque d'une boutique pour sa page d'attente.
create function private.marque_attente(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'fond',   coalesce(t.couleurs ->> 'fond',   case when t.code in ('technique', 'commerce') then '#F3F3F1' else '#FAF8F5' end),
    'encre',  coalesce(t.couleurs ->> 'encre',  case when t.code in ('technique', 'commerce') then '#111214' else '#141414' end),
    'accent', coalesce(t.couleurs ->> 'accent', case when t.code in ('technique', 'commerce') then '#FFB800' else '#7A5A3A' end),
    'logo', t.logo_chemin,
    'logo_mode', t.logo_mode,
    'logo_ratio', t.logo_ratio,
    'whatsapp',  (select r.valeur #>> '{}' from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'contact.whatsapp'),
    'telephone', (select r.valeur #>> '{}' from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'contact.telephone'),
    'instagram', (select r.valeur #>> '{}' from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'contact.instagram')))
    from (select 1) un
    left join public.themes t on t.boutique_id = p_boutique_id
$$;
revoke execute on function private.marque_attente(uuid) from public, anon, authenticated;

create or replace function public.maintenance_etat()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'plateforme', (select case when m is null then null else jsonb_build_object('message', m ->> 'message', 'depuis', m ->> 'depuis') end
                     from private.maintenance_plateforme() m),
    'boutiques', coalesce((select jsonb_object_agg(b.slug, jsonb_build_object('nom', b.nom, 'message', x.message, 'depuis', x.depuis,
                                                                              'marque', private.marque_attente(b.id)))
                             from plateforme.maintenances x join plateforme.boutiques b on b.id = x.boutique_id), '{}'::jsonb))
  -- Toute la plateforme en pause : le nom et la marque de chaque boutique ouverte, pour sa page d'attente.
  || case when private.maintenance_plateforme() is null then '{}'::jsonb
          else jsonb_build_object(
            'noms', coalesce((select jsonb_object_agg(b.slug, b.nom) from plateforme.boutiques b where b.statut = 'active'), '{}'::jsonb),
            'marques', coalesce((select jsonb_object_agg(b.slug, private.marque_attente(b.id)) from plateforme.boutiques b where b.statut = 'active'), '{}'::jsonb)) end
$$;
