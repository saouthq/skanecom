-- =====================================================================
-- LE SITE DE SKANECOM S'HABILLE COMME SES DÉMONSTRATIONS (23/12)
-- =====================================================================
-- Sa page montrait les boutiques dans de petits cadres ; elle en montre
-- maintenant les photos en grand : qui choisit « Valises » voit l'ouverture
-- prendre la photo et la lettre de cette démonstration.
--
-- public.site_contenu rend donc, par démonstration, son « apparence » : ce que
-- sa vitrine publie déjà (polices, titre et résumé pour les moteurs) et ses
-- trois premières photos d'accueil. Rien d'autre du thème.

do $m$
declare
  v_avant text := pg_get_functiondef('public.site_contenu()'::regprocedure);
  v_apres text := replace(v_avant, $a$'hote', dp.hote, 'structure', t.code)$a$,
    $b$'hote', dp.hote, 'structure', t.code, 'apparence', private.apparence_demonstration(b.id))$b$);
begin
  if v_apres = v_avant then raise exception 'site_contenu : la lecture des démonstrations a changé, reprendre la migration'; end if;

  create function private.apparence_demonstration(p_boutique uuid)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
  as $f$
    select jsonb_build_object(
      'code', t.code, 'polices', t.polices,
      'textes', jsonb_strip_nulls(jsonb_build_object('seo_titre_fr', t.textes ->> 'seo_titre_fr', 'resume_fr', t.textes ->> 'resume_fr')),
      'photos', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('chemin', p.chemin, 'portrait', p.portrait, 'alt', p.alt)) order by p.ordre)
          from (select s.ordre, s.valeur -> 'image' ->> 'chemin' as chemin, s.valeur -> 'image' ->> 'chemin_portrait' as portrait,
                       s.valeur -> 'textes' ->> 'image_alt_fr' as alt
                  from jsonb_array_elements(case when jsonb_typeof(t.sections) = 'array' then t.sections else '[]'::jsonb end) with ordinality s(valeur, ordre)
                 where s.valeur -> 'image' ->> 'chemin' is not null
                 order by s.ordre
                 limit 3) p), '[]'::jsonb))
      from public.themes t
     where t.boutique_id = p_boutique
  $f$;
  revoke execute on function private.apparence_demonstration(uuid) from public, anon, authenticated;
  comment on function private.apparence_demonstration(uuid) is
    'Ce que le site de SkanEcom reprend d''une démonstration : polices, titre et résumé, trois photos d''accueil.';

  execute v_apres;
end;
$m$;
comment on function public.site_contenu() is
  'Le site public de SkanEcom : les formules (fonctions ; le prix seulement si « site.prix » est allumé), les démonstrations que la console y met (et leur apparence), les métiers. Lu par le serveur seul.';
