-- =====================================================================
-- Maymar (aperçu, démonstration de chaussures), quatrième passe : des
-- entrées par occasion sur l'accueil, juste après « En boutique aujourd'hui ».
-- Chacune mène à un rayon qui existe (aucun article n'est classé à la
-- main) et porte une photo portée du catalogue. Rejouable sans effet.
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'maymar');
begin
  if b is null or not exists (select 1 from public.categories where boutique_id = b and slug = 'escarpins') then
    return;
  end if;
  update public.themes t
     set sections = (
       select jsonb_agg(x.v order by x.o)
         from (select e.v, e.o * 10 as o
                 from jsonb_array_elements(t.sections) with ordinality e(v, o)
                where e.v ->> 'type' <> 'entrees'
               union all
               select $e${"type": "entrees",
                 "textes": {"etiquette_fr": "Par occasion", "titre_fr": "Pour quelle occasion ?"},
                 "diapos": [
                   {"image": {"chemin": "maymar/chaussures/sandales-a-talon-maxine-schutz-noir-2-1200.webp"},
                    "textes": {"titre_fr": "Une soirée, un mariage", "cta_fr": "Les sandales à talon"},
                    "lien": "/categorie/sandales-a-talons"},
                   {"image": {"chemin": "maymar/chaussures/escarpins-victoria-nude-finsbury-3-1200.webp"},
                    "textes": {"titre_fr": "Au bureau", "cta_fr": "Les escarpins"},
                    "lien": "/categorie/escarpins"},
                   {"image": {"chemin": "maymar/chaussures/babies-compensees-kaia-cuir-verni-noir-carel-3-1200.webp"},
                    "textes": {"titre_fr": "Le week-end", "cta_fr": "Ballerines et babies"},
                    "lien": "/categorie/ballerines-et-babies"},
                   {"image": {"chemin": "maymar/chaussures/derby-arthuro-gris-fonce-finsbury-3-1200.webp"},
                    "textes": {"titre_fr": "Avec un costume", "cta_fr": "Richelieus et derbies"},
                    "lien": "/categorie/homme"}
                 ]}$e$::jsonb,
                      (select e.o * 10 + 5 from jsonb_array_elements(t.sections) with ordinality e(v, o)
                        where e.v ->> 'type' = 'selection' order by e.o limit 1)) x),
         version = t.version + 1
   where t.boutique_id = b
     and exists (select 1 from jsonb_array_elements(t.sections) e where e ->> 'type' = 'selection');
end
$$;
