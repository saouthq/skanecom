-- =====================================================================
-- SkanEcom · Migration : LES CONSEILS DANS LA RECHERCHE DE LA VITRINE
-- =====================================================================
-- « comment choisir une valise cabine » ne trouvait que des produits, ou rien, quand la boutique
-- avait écrit exactement ce conseil. La recherche lit maintenant aussi les conseils publiés :
--   · chaque mot utile de la question (les mots creux et les mots de question ne comptent pas) est
--     cherché dans le titre, le chapô et le texte, sans accents, au singulier comme au pluriel
--     (la racine française), et par son début (« vali » pendant la frappe) ;
--   · une faute de frappe se rattrape sur le titre (« valize »), comme pour les produits ;
--   · un conseil est montré s'il répond à la moitié des mots au moins, dont un dans son titre ou
--     son chapô, ou à tous : un mot perdu dans un long texte ne suffit pas.
-- =====================================================================

-- La carte d'un conseil : la liste et la recherche rendent la même.
create function private.carte_conseil(c public.conseils)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', c.slug, 'titre_fr', c.titre_fr, 'titre_ar', c.titre_ar, 'chapo_fr', c.chapo_fr, 'chapo_ar', c.chapo_ar,
    'couverture', c.couverture, 'couverture_alt_fr', c.couverture_alt_fr, 'auteur', c.auteur,
    'publie_le', c.publie_le, 'modifie_le', c.contenu_le, 'mots', private.mots(c.corps_fr));
$$;

create or replace function public.conseils_publics(p_boutique_id uuid, p_produit text default null, p_rayon text default null, p_limite integer default 60)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.carte order by x.publie_le desc, x.slug), '[]'::jsonb)
    from (select c.publie_le, c.slug, private.carte_conseil(c) as carte
            from public.conseils c
            join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
           where c.boutique_id = p_boutique_id and c.publie
             and (p_produit is null or exists (select 1 from public.produits p
                                                where p.boutique_id = c.boutique_id and p.slug = p_produit and p.id = any (c.produits)))
             and (p_rayon is null or exists (select 1 from public.categories k
                                              where k.boutique_id = c.boutique_id and k.slug = p_rayon and k.id = any (c.rayons)))
           order by c.publie_le desc, c.slug
           limit least(greatest(coalesce(p_limite, 60), 1), 500)) x;
$$;

-- Ce qui se cherche d'un conseil : ses mots tels quels et leur racine française, sans accents ;
-- A le titre, B le chapô, D le texte. Tenu par la base à chaque enregistrement.
create function private.index_conseil(p_titre_fr text, p_titre_ar text, p_chapo_fr text, p_chapo_ar text, p_corps_fr text, p_corps_ar text)
returns tsvector
language sql
immutable
set search_path = ''
as $$
  select setweight(to_tsvector('pg_catalog.simple', t.titre) || to_tsvector('pg_catalog.french', t.titre), 'A')
      || setweight(to_tsvector('pg_catalog.simple', t.chapo) || to_tsvector('pg_catalog.french', t.chapo), 'B')
      || setweight(to_tsvector('pg_catalog.simple', t.corps) || to_tsvector('pg_catalog.french', t.corps), 'D')
    from (select public.sans_accents(coalesce(p_titre_fr, '') || ' ' || coalesce(p_titre_ar, '')) as titre,
                 public.sans_accents(coalesce(p_chapo_fr, '') || ' ' || coalesce(p_chapo_ar, '')) as chapo,
                 public.sans_accents(coalesce(p_corps_fr, '') || ' ' || coalesce(p_corps_ar, '')) as corps) t;
$$;

alter table public.conseils add column recherche tsvector
  generated always as (private.index_conseil(titre_fr, titre_ar, chapo_fr, chapo_ar, corps_fr, corps_ar)) stored;
comment on column public.conseils.recherche is
  'Ce qui se cherche du conseil publié (public.chercher_conseils) : ses mots et leurs racines, sans accents ; A le titre, B le chapô, D le texte.';

-- Les mots utiles d'une question : deux lettres au moins, ni creux (« de », « ma »), ni mots de
-- question (« comment », « quelle »), douze au plus ; leur racine, et la requête qui les trouve.
create function private.mots_de_question(p_q text)
returns table (mot text, cherche text)
language sql
immutable
set search_path = ''
as $$
  select m.mot, concat_ws(' | ', quote_literal(m.racine), quote_literal(m.mot) || case when char_length(m.mot) >= 3 then ':*' else '' end)
    from (select distinct on (d.mot) d.mot, d.rang, (tsvector_to_array(to_tsvector('pg_catalog.french', d.mot)))[1] as racine
            from regexp_split_to_table(public.sans_accents(left(coalesce(p_q, ''), 80)), '[^[:alnum:]]+') with ordinality d(mot, rang)
           where char_length(d.mot) >= 2
             and d.mot <> all (array['comment', 'quel', 'quelle', 'quels', 'quelles', 'quoi', 'pourquoi', 'combien', 'quand', 'faut',
                                     'faire', 'est', 'sont', 'plus', 'pas', 'cher', 'chere', 'chers', 'cheres', 'prix', 'bien', 'mieux', 'meilleur',
                                     'meilleure', 'avoir', 'peut', 'sans', 'tout', 'acheter', 'achat', 'trouver', 'tunisie'])
           order by d.mot, d.rang) m
   where m.racine is not null
   order by m.rang
   limit 12;
$$;

create function public.chercher_conseils(p_boutique_id uuid, p_q text, p_limite integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mots as materialized (select m.mot, m.cherche from private.mots_de_question(p_q) m),
  notes as (
    select c.id, c.publie_le, c.slug,
           count(*) as mots, count(*) filter (where n.note > 0) as trouves, max(n.note) as mieux, sum(n.note) as total
      from public.conseils c
      join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
      cross join mots m
      cross join lateral (
        select case when c.recherche @@ m.cherche::tsquery then
                      case when ts_filter(c.recherche, '{a}') @@ m.cherche::tsquery then 1.0
                           when ts_filter(c.recherche, '{b}') @@ m.cherche::tsquery then 0.6
                           else 0.2 end
                    when char_length(m.mot) >= 5
                     and extensions.word_similarity(m.mot, public.sans_accents(c.titre_fr)) >= 0.5 then 0.7
                    else 0 end::numeric as note) n
     where c.boutique_id = p_boutique_id and c.publie
     group by c.id, c.publie_le, c.slug
  )
  select coalesce(jsonb_agg(private.carte_conseil(c) order by x.total desc, x.publie_le desc, x.slug), '[]'::jsonb)
    from (select n.* from notes n
           where n.trouves = n.mots or (n.trouves * 2 >= n.mots and n.mieux >= 0.6)
           order by n.total desc, n.publie_le desc, n.slug
           limit least(greatest(coalesce(p_limite, 3), 1), 12)) x
    join public.conseils c on c.id = x.id;
$$;
comment on function public.chercher_conseils(uuid, text, integer) is
  'Les conseils publiés d''une boutique ouverte qui répondent à une recherche, les plus proches d''abord : la moitié des mots utiles au moins, dont un dans le titre ou le chapô (ou tous) ; accents, pluriels, début de mot et fautes du titre compris.';

revoke execute on function private.carte_conseil(public.conseils), private.index_conseil(text, text, text, text, text, text),
  private.mots_de_question(text) from public, anon, authenticated;
revoke execute on function public.chercher_conseils(uuid, text, integer) from public;
grant  execute on function public.chercher_conseils(uuid, text, integer) to anon, authenticated, service_role;
