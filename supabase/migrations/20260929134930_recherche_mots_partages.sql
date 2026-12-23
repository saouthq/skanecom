-- =====================================================================
-- « PULL VERT » (alpha, clients N052) : le Pull en laine col V existe en
-- « Vert olive », et la vitrine répondait « Rien pour pull vert : 2 pièces
-- pour pull ». « Robe noire » ne trouvait aucune robe : la boutique écrit
-- « Noir ». « Robbe noire » non plus : une lettre de trop.
--
-- Depuis « chaussure 38 » (134520), les mots cherchés peuvent se partager
-- entre l'article et une de ses versions, mais seulement quand son rayon en
-- porte un. Maintenant :
--   1. le nom, la marque ou une caractéristique ouvrent aussi le partage :
--      chaque mot est porté par l'article, ou par UNE même version ;
--   2. un mot cherché au féminin ou au pluriel trouve le masculin singulier
--      (« noires », « blanche » : Noir, Blanc) ;
--   3. une lettre doublée ou oubliée (« robbe », « balerine ») et une faute
--      dans un mot de cinq lettres passent, au milieu de mots justes. Un
--      nombre, jamais : 38 n'est pas 39.
--
-- Chaque mot devient UN motif, écrit une fois par recherche : un catalogue
-- de 3 000 articles se relit à chaque lettre tapée dans la barre.
-- =====================================================================
create or replace function public.motif_de_mot(p_mot text)
 returns text
 language sql
 immutable
 set search_path = ''
as $$
  select case
    -- Un nombre est entier : « 23 » ne trouve ni 230, ni 1.23 (comme public.mots_portes).
    when p_mot ~ '^[0-9]+([.][0-9]+)?$' then
      '(^|[^0-9.])' || replace(p_mot, '.', '[.]') || '($|[^0-9.]|[.]($|[^0-9]))'
    else
      '(^|[^[:alnum:]])(' || (
        select string_agg(
                 -- Chaque lettre, une fois ou plusieurs : « robbe » et « robe » sont le même mot.
                 regexp_replace(regexp_replace(f.forme, '([^[:alnum:]])', '\\\1', 'g'), '([[:alpha:]])\1*', '\1+', 'g')
                 -- Un début de mot suffit (« perc » pour perceuse) dès trois lettres ; une forme ramenée au masculin est entière.
                 || case when f.debut then '' else '($|[^[:alnum:]])' end, '|')
          from (select p_mot as forme, char_length(p_mot) >= 3 as debut
                union
                select x.forme, false
                  from (values (case when p_mot ~ '^[[:alpha:]]{4,}[sx]$' then left(p_mot, -1) end),
                               (case when p_mot ~ '^[[:alpha:]]{3,}e$' then left(p_mot, -1) end),
                               (case when p_mot ~ '^[[:alpha:]]{3,}es$' then left(p_mot, -2) end),
                               (case when p_mot ~ '^[[:alpha:]]{3,}ches?$' then regexp_replace(p_mot, 'hes?$', '') end),
                               (case when p_mot ~ '^[[:alpha:]]{3,}gues?$' then regexp_replace(p_mot, 'ues?$', '') end)) x(forme)
                 where x.forme is not null) f) || ')'
    end;
$$;

comment on function public.motif_de_mot(text) is
  'Le motif d''un mot cherché : son début, ou ses formes au singulier et au masculin ; une lettre doublée ou oubliée passe ; un nombre reste entier.';

-- La recherche reprend sa définition en base : d'autres chantiers la font évoluer, seuls les endroits marqués changent.
do $do$
declare
  v_def text := pg_get_functiondef('public.liste_produits(uuid,jsonb,text,integer,integer)'::regprocedure);
  v_avant text;
begin
  v_avant := v_def;
  v_def := replace(v_def, $a$  v_approche boolean := $a$, $b$  -- Les mots qui disent quelque chose (« pull en laine » : pull, laine), leurs motifs, et le nom de chaque rayon.
  v_mots     text[]  := '{}';
  v_motifs   text[]  := '{}';
  v_noms     jsonb   := '{}';
  v_approche boolean := $b$);
  if v_def = v_avant then raise exception 'liste_produits : la déclaration a changé, reprendre la migration'; end if;

  v_avant := v_def;
  v_def := replace(v_def, $a$    select coalesce(array_agg(k.id), '{}') into v_rayons from chemin k where public.mots_portes(k.noms, v_qa) > 0;
$a$, $b$    select coalesce(array_agg(k.id) filter (where public.mots_portes(k.noms, v_qa) > 0), '{}'), coalesce(jsonb_object_agg(k.id, k.noms), '{}')
      into v_rayons, v_noms from chemin k;
    select coalesce(array_agg(x.mot order by x.mot), '{}'), coalesce(array_agg(public.motif_de_mot(x.mot) order by x.mot), '{}') into v_mots, v_motifs
      from (select distinct regexp_replace(m.mot, '^(l|d|qu)[''’]', '') as mot
              from regexp_split_to_table(regexp_replace(v_qa, '([0-9]),([0-9])', '\1.\2', 'g'), '[[:space:],;:!?()«»"]+') m(mot)) x
     -- « l » seul n'est pas un article : c'est la taille L.
     where x.mot <> '' and x.mot <> all ('{de,du,des,en,et,ou,a,au,aux,la,le,les,un,une,avec,pour,par,sur}'::text[]);
$b$);
  if v_def = v_avant then raise exception 'liste_produits : la lecture des rayons a changé, reprendre la migration'; end if;

  v_avant := v_def;
  v_def := replace(v_def, $a$            -- Rien d'autre n'a répondu (filtre « approche »$a$, $b$            -- Les mots se partagent entre l'article et UNE de ses versions : « pull vert » trouve le pull qui existe
            -- en Vert olive. L'article en porte au moins un : « jupe noire » ne ramène pas tout ce qui est noir.
            or (cardinality(v_mots) > 0 and exists (
                  select 1
                    from (select coalesce(array_agg(m.n) filter (where not (t.texte ~ m.motif
                                   or (m.mot ~ '^[[:alpha:]]{5,}$' and extensions.word_similarity(m.mot, t.texte) > 0.6))), '{}') as manquants
                            from (select translate(public.sans_accents(
                                           coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, '') || ' '
                                           || coalesce(v_noms ->> p.categorie_id::text, '') || ' '
                                           || coalesce((select string_agg(c.value, ' ') from jsonb_each_text(p.caracteristiques) c), '')), ',', '.') as texte
                                  offset 0) t
                           cross join unnest(v_mots, v_motifs) with ordinality m(mot, motif, n)) k
                   where cardinality(k.manquants) < cardinality(v_mots)
                     and (cardinality(k.manquants) = 0 or exists (
                           select 1 from public.variantes v
                            cross join lateral (select translate(public.sans_accents(string_agg(o.value, ' ')), ',', '.') as texte
                                                  from jsonb_each_text(v.options) o) t
                            where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                              and not exists (select 1 from unnest(k.manquants) n
                                               where not coalesce(t.texte ~ v_motifs[n]
                                                     or (v_mots[n] ~ '^[[:alpha:]]{5,}$' and extensions.word_similarity(v_mots[n], t.texte) > 0.6), false))))))
            -- Rien d'autre n'a répondu (filtre « approche »$b$);
  if v_def = v_avant then raise exception 'liste_produits : la recherche approchée a changé, reprendre la migration'; end if;

  execute v_def;
end;
$do$;
