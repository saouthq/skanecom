-- =====================================================================
-- Une seule recherche d'articles dans tout le backoffice (alpha, Mourad
-- N090). « ampoule E27 » se trouvait dans « Saisir une commande », pas dans
-- « Modifier les articles » ni « Échanger » : une employée répondait « on
-- n'en a pas » devant un rayon plein. Les écrans qui cherchent dans la page
-- partagent maintenant lib/gestion/recherche-articles ; ici, les listes que
-- la base filtre suivent la même règle : chaque mot tapé se lit dans le nom,
-- la marque, la référence ou la version, dans n'importe quel ordre.
--
-- Le journal du stock et « Prix en série » cherchaient encore la phrase
-- telle quelle ; le catalogue, l'état du stock et les grilles ne savaient
-- pas croiser un nom et une référence, ni un nom et une taille.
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

create function private.article_dit(p_q text, p_nom_fr text, p_nom_ar text, p_marque text, p_sku text, p_options jsonb, p_code text default null)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_texte text := concat_ws(' ', p_nom_fr, p_nom_ar, p_marque, p_sku);
begin
  if p_code = btrim(p_q) or private.dit(v_texte, p_q) then return true; end if;
  if p_options is null or p_options = '{}'::jsonb then return false; end if;
  return private.dit(v_texte || ' ' || (select string_agg(o.value, ' ') from jsonb_each_text(p_options) o), p_q);
end;
$$;
comment on function private.article_dit(text, text, text, text, text, jsonb, text) is
  'La recherche d''un article : chaque mot se lit dans le nom, la marque, la référence ou la version ; ou c''est son code-barres. La même règle que lib/gestion/recherche-articles.ts.';
revoke execute on function private.article_dit(text, text, text, text, text, jsonb, text) from public, anon, authenticated, service_role;

-- Les grilles (saisie en série, prix pro) et les gestes groupés sur une recherche
select pg_temp.retouche('private.grille_articles(uuid,text,text,text)',
  $a$private.dit(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, ''), p_recherche)
          or v.sku ilike '%' || btrim(p_recherche) || '%'$a$,
  $b$private.article_dit(p_recherche, p.nom_fr, p.nom_ar, p.marque, v.sku, v.options, v.code_barres)$b$);

-- L'état du stock
select pg_temp.retouche('public.gestion_etat_stock(uuid,text,uuid,text,integer,integer,uuid)',
  $a$(x.sku ilike '%' || v_q || '%' or x.code_barres = v_q)$a$,
  $b$private.article_dit(v_q, pr.nom_fr, pr.nom_ar, pr.marque, x.sku, x.options, x.code_barres)$b$);

-- Le catalogue
select pg_temp.retouche('public.gestion_liste_produits(uuid,text,text,integer,integer,text,text,text)',
  $a$v.sku ilike '%' || v_q || '%'$a$,
  $b$private.article_dit(v_q, pr.nom_fr, pr.nom_ar, pr.marque, v.sku, v.options, v.code_barres)$b$);

-- « Prix en série » : l'aperçu et l'application passent par la même fonction, ils touchent donc les mêmes articles.
select pg_temp.retouche('public.gestion_prix_en_serie(uuid,text,uuid,text,uuid[],numeric,text,boolean,boolean)',
  $a$p.nom_fr ilike '%' || btrim(p_recherche) || '%' or v.sku ilike '%' || btrim(p_recherche) || '%'$a$,
  $b$private.article_dit(p_recherche, p.nom_fr, p.nom_ar, p.marque, v.sku, v.options, v.code_barres)$b$);

-- Le journal du stock
select pg_temp.retouche('public.gestion_journal_stock(uuid,text,integer,text,integer)',
  $a$coalesce(p.nom_fr, p.nom_ar) ilike '%' || v_q || '%' or v.sku ilike '%' || v_q || '%'$a$,
  $b$private.article_dit(v_q, p.nom_fr, p.nom_ar, p.marque, v.sku, v.options, v.code_barres)$b$);
