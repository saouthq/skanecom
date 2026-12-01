-- ============================================================================
-- LE RÉFÉRENCEMENT, BOUTIQUE PAR BOUTIQUE — chacune selon ce qu'elle est
--
-- Suite de …_referencement (Skander, 01/12 : « modulable pour chacun et
-- optimisé pour tout le monde »). Ce qui sert un gros catalogue de marques
-- (une page par marque) ne sert pas une boutique à sa marque ou à produit
-- unique : la plateforme décide d'après les produits, la boutique peut
-- toujours dire non.
--
--   · seo.titre, seo.description : comment la boutique se présente dans
--     Google — écrits par le commerçant (jusqu'ici, seule la console le
--     pouvait). Vides : ceux de la marque, puis une phrase composée.
--   · seo.pages_filtres : « auto » = une liste filtrée par UN critère (une
--     marque, une couleur…) qui réunit assez de produits devient une page à
--     part entière pour Google (« Perceuses STANLEY ») ; en dessous du
--     seuil, ou « non », elle reste hors de l'index, comme avant. Une
--     boutique d'une seule marque n'a donc aucune page de marque.
--   · avis.invitation : le message de livraison (e-mail, SMS, WhatsApp)
--     invite le client à donner son avis. Coupé par défaut.
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('seo.titre', 'texte', null, '""', 'vitrine', null, true,
     'Titre de la boutique dans Google',
     'Ce que Google affiche en bleu pour l''accueil de la boutique (60 caractères conseillés). Vide : celui de la marque, sinon le nom de la boutique.', 64),
  ('seo.description', 'texte', null, '""', 'vitrine', null, true,
     'Description de la boutique dans Google',
     'La phrase sous le titre, dans Google et quand un lien de la boutique est partagé (150 caractères conseillés). Vide : celle de la marque, sinon une phrase composée.', 65),
  ('seo.pages_filtres', 'choix', '["auto", "non"]', '"auto"', 'vitrine', null, true,
     'Pages par marque et par critère',
     'auto = une liste filtrée par un seul critère (une marque, une couleur…) qui réunit assez de produits est proposée à Google comme une page (« Perceuses STANLEY »). non = aucune liste filtrée n''est référencée.', 66),
  ('avis.invitation', 'booleen', null, 'false', 'avis', 'avis', false,
     'Inviter à donner son avis',
     'Oui = le message de livraison (e-mail, SMS ou WhatsApp, selon ce que la boutique envoie) invite le client à donner son avis sur ce qu''il a reçu. Non = il le fait de lui-même, depuis son compte.', 30);

create or replace function private.valide_reglages_seo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := btrim(coalesce(new.valeur #>> '{}', ''));
begin
  if jsonb_typeof(new.valeur) <> 'string' or v = '' then
    return new;
  end if;
  if new.cle = 'seo.google_verification' and v !~ '^[A-Za-z0-9_-]{20,120}$' then
    raise exception 'Code de validation Google illisible : collez le contenu de la balise (lettres, chiffres, tirets)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.bing_verification' and v !~ '^[A-Fa-f0-9]{20,64}$' then
    raise exception 'Code de validation Bing illisible : collez le contenu de la balise (chiffres et lettres de A à F)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.titre' and char_length(v) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.description' and char_length(v) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo';
  end if;
  return new;
end;
$$;

drop trigger reglages_valide_seo on public.reglages;
create trigger reglages_valide_seo
  before insert or update on public.reglages
  for each row when (new.cle in ('seo.google_verification', 'seo.bing_verification', 'seo.titre', 'seo.description'))
  execute function private.valide_reglages_seo();

-- Les pages de marque du plan du site : chaque marque qui réunit assez de
-- produits, dans tout le catalogue (rayon null) et dans chaque rayon (ses
-- sous-rayons compris) — aux mêmes conditions que le filtre « marque » de la
-- vitrine (…_filtre_marque) : au moins deux marques, et pas de
-- caractéristique « marque » propre à la boutique.
create function public.vitrine_plan_marques(p_boutique_id uuid, p_seuil integer default 4)
returns table (rayon text, marque text, produits integer)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive fiches as (
    select p.id, p.categorie_id, btrim(p.marque) as marque
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie and nullif(btrim(p.marque), '') is not null
  ), lignee as (
    select f.id, f.marque, c.slug, c.parent_id
      from fiches f
      join public.categories c on c.boutique_id = p_boutique_id and c.id = f.categorie_id and c.actif
    union all
    select l.id, l.marque, c.slug, c.parent_id
      from lignee l
      join public.categories c on c.boutique_id = p_boutique_id and c.id = l.parent_id and c.actif
  ), comptes as (
    select l.slug as rayon, l.marque, count(distinct l.id)::integer as n from lignee l group by l.slug, l.marque
    union all
    select null::text, f.marque, count(*)::integer from fiches f group by f.marque
  )
  select c.rayon, c.marque, c.n
    from comptes c
   where p_boutique_id in (select private.boutiques_visibles())
     and coalesce(private.reglage(p_boutique_id, 'seo.pages_filtres') #>> '{}', 'auto') = 'auto'
     and not exists (select 1 from public.attributs a where a.boutique_id = p_boutique_id and a.cle = 'marque')
     and (select count(*) from comptes t where t.rayon is null) >= 2
     and (select count(*) from comptes d where d.rayon is not distinct from c.rayon) >= 2
     and c.n >= greatest(coalesce(p_seuil, 4), 2)
   order by c.rayon nulls first, c.n desc, c.marque
   limit 500;
$$;
revoke execute on function public.vitrine_plan_marques(uuid, integer) from public;
grant execute on function public.vitrine_plan_marques(uuid, integer) to anon, authenticated;

-- Le message de livraison invite-t-il à donner son avis ? (module avis et réglage) —
-- pour l'application seule, quand elle écrit l'e-mail ou le SMS.
create function public.avis_invitation(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from plateforme.modules_actifs m where m.boutique_id = p_boutique_id and m.module = 'avis')
     and coalesce((private.reglage(p_boutique_id, 'avis.invitation'))::text::boolean, false);
$$;
revoke execute on function public.avis_invitation(uuid) from public, anon, authenticated;
grant execute on function public.avis_invitation(uuid) to service_role;
