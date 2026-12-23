-- =====================================================================
-- LA RECHERCHE DU COMMERÇANT, MOT PAR MOT
-- =====================================================================
-- « robes » ne trouvait pas « Robe à bretelles », ni « Trabelsi Amel » la
-- cliente Amel Trabelsi : le texte tapé devait se lire tel quel dans le nom
-- (vu en réglant alpha, Nadia N083). Maintenant chaque mot tapé doit y être,
-- dans n'importe quel ordre, le pluriel laissé de côté — comme sur la vitrine.
create function private.dit(p_texte text, p_q text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_texte text := public.sans_accents(p_texte);
  v_mot   text;
begin
  if v_texte is null then return false; end if;
  foreach v_mot in array regexp_split_to_array(btrim(public.sans_accents(p_q)), '\s+') loop
    if strpos(v_texte, case when length(v_mot) > 3 then regexp_replace(v_mot, '[sx]$', '') else v_mot end) = 0 then return false; end if;
  end loop;
  return true;
end;
$$;
comment on function private.dit(text, text) is
  'Le texte contient chaque mot cherché, sans accents, le pluriel (s, x) laissé de côté : « robes noires » trouve « Robe midi noire ».';
revoke execute on function private.dit(text, text) from public;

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

-- Les articles : le catalogue, l'état du stock, les grilles des professionnels.
select pg_temp.retouche('private.grille_articles(uuid,text,text,text)',
$a$public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, '')) ilike '%' || public.sans_accents(btrim(p_recherche)) || '%'$a$,
$b$private.dit(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, ''), p_recherche)$b$);

select pg_temp.retouche('public.gestion_etat_stock(uuid,text,uuid,text,integer,integer,uuid)',
$a$public.sans_accents(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, '')) ilike '%' || public.sans_accents(v_q) || '%'$a$,
$b$private.dit(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, ''), v_q)$b$);

select pg_temp.retouche('public.gestion_liste_produits(uuid,text,text,integer,integer,text,text,text)',
$a$public.sans_accents(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, '')) ilike '%' || public.sans_accents(v_q) || '%'$a$,
$b$private.dit(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, ''), v_q)$b$);

-- Les clients, et le nom porté par une commande.
select pg_temp.retouche('public.gestion_chercher_client(uuid,text)',
$a$public.sans_accents(c.nom) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(c.nom, v_q)$b$,
$a$public.sans_accents(private.raison_du_client(c)) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(private.raison_du_client(c), v_q)$b$);

select pg_temp.retouche('public.gestion_liste_clients(uuid,text,text,integer,integer)',
$a$public.sans_accents(cl.nom) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(cl.nom, v_q)$b$,
$a$public.sans_accents(private.raison_du_client(cl)) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(private.raison_du_client(cl), v_q)$b$);

select pg_temp.retouche('public.gestion_liste_commandes(uuid,text,text,integer,integer,boolean,uuid)',
$a$public.sans_accents(c.contact_nom) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(c.contact_nom, v_q)$b$,
$a$public.sans_accents(c.livraison_nom) ilike '%' || public.sans_accents(v_q) || '%'$a$, $b$private.dit(c.livraison_nom, v_q)$b$);
