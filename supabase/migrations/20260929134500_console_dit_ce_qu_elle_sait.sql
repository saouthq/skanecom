-- =====================================================================
-- LA CONSOLE DIT CE QU'ELLE SAIT (constats de l'alpha, console N004, N015,
-- N025, N026, N028, N047) :
--  · le journal porte le nom que chacun s'est donné (Mon compte), à côté de
--    son adresse ;
--  · la recherche retrouve un numéro de commande, une référence ou un
--    code-barres, un matricule, le client SkanFact d'une boutique ;
--  · la mise en place compte les articles en vitrine sans description ;
--  · l'export des boutiques sait à qui téléphoner et ce que chacune paie ;
--  · un prospect du site n'est plus « il ».
-- =====================================================================


-- 1. Le journal : le nom de chacun.
create or replace function public.console_journal(p_acteur uuid, p_boutique_id uuid DEFAULT NULL::uuid, p_genre text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0, p_du date DEFAULT NULL::date, p_au date DEFAULT NULL::date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  -- 5 000 au plus : l'export ; l'écran en demande 50.
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 5000);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
  v_genre    text := nullif(btrim(coalesce(p_genre, '')), '');
  -- Les jours de Tunis.
  v_de       timestamptz := case when p_du is null then null else p_du::timestamp at time zone 'Africa/Tunis' end;
  v_a        timestamptz := case when p_au is null then null else (p_au + 1)::timestamp at time zone 'Africa/Tunis' end;
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'total', (select count(*) from plateforme.journal_audit j
               where (p_boutique_id is null or j.boutique_id = p_boutique_id)
                 and (v_genre is null or split_part(j.action, '.', 1) = v_genre)
                 and (v_de is null or j.at >= v_de) and (v_a is null or j.at < v_a)),
    'lignes', coalesce((
      select jsonb_agg(x order by (x ->> 'id')::bigint desc) from (
        select jsonb_build_object(
                 'id', j.id, 'at', j.at, 'action', j.action, 'cible', j.cible, 'avant', j.avant, 'apres', j.apres,
                 'ip', host(j.ip),
                 'acteur', (select u.email from auth.users u where u.id = j.acteur),
                 -- Le nom qu'il s'est donné (Mon compte) ; l'adresse reste à côté.
                 'acteur_nom', (select p.nom from plateforme.profils p where p.user_id = j.acteur),
                 'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = j.boutique_id)) as x
          from plateforme.journal_audit j
         where (p_boutique_id is null or j.boutique_id = p_boutique_id)
           and (v_genre is null or split_part(j.action, '.', 1) = v_genre)
           and (v_de is null or j.at >= v_de) and (v_a is null or j.at < v_a)
         order by j.id desc
         limit v_limite offset v_decalage) t), '[]'::jsonb)
  );
end;
$$;


-- Le journal de la fiche d'une boutique, et le menu : le même nom.
create or replace function public.console_boutique(p_slug text)
 returns jsonb
 language sql
 stable security definer
 set search_path = ''
as $$
  select jsonb_build_object(
    'boutique', jsonb_build_object(
      'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut,
      'langue_defaut', b.langue_defaut, 'langues_actives', b.langues_actives, 'created_at', b.created_at,
      'demonstration', b.demonstration),
    'domaines', coalesce((select jsonb_agg(jsonb_build_object('hote', d.hote, 'type', d.type, 'principal', d.principal,
                                                              'statut_certificat', d.statut_certificat)
                                           order by d.principal desc, d.hote)
                            from plateforme.domaines d where d.boutique_id = b.id), '[]'::jsonb),
    'theme', (select to_jsonb(t) - 'boutique_id' from public.themes t where t.boutique_id = b.id),
    'compteurs', jsonb_build_object(
      'produits',   (select count(*) from public.produits p where p.boutique_id = b.id),
      'publies',    (select count(*) from public.produits p where p.boutique_id = b.id and p.publie),
      'variantes',  (select count(*) from public.variantes v where v.boutique_id = b.id),
      'categories', (select count(*) from public.categories c where c.boutique_id = b.id)),
    'journal', coalesce((select jsonb_agg(j order by j.at desc)
                           from (select ja.at, ja.action, ja.cible, ja.avant, ja.apres, u.email as acteur, pr.nom as acteur_nom
                                   from plateforme.journal_audit ja
                                   left join auth.users u on u.id = ja.acteur
                                   left join plateforme.profils pr on pr.user_id = ja.acteur
                                  where ja.boutique_id = b.id
                                  order by ja.at desc
                                  limit 20) j), '[]'::jsonb)
  )
  from plateforme.boutiques b
  where b.slug = p_slug;
$$;

create or replace function public.console_tickets_etat(p_acteur uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (
    -- (le nom que l'on s'est donné, pour le menu : lu ici plutôt que par un appel de plus)
    select jsonb_strip_nulls(jsonb_build_object(
      'nom', (select p.nom from plateforme.profils p where p.user_id = p_acteur),
      'a_traiter', count(*) filter (where t.etat in ('ouvert', 'en_cours')),
      'bloquants', count(*) filter (where t.etat in ('ouvert', 'en_cours') and t.bloquant)))
      from plateforme.tickets t);
end;
$$;


-- 2. La recherche : une commande, une référence, un matricule, un client SkanFact.
create or replace function public.console_recherche(p_acteur uuid, p_q text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  v_q        text := btrim(coalesce(p_q, ''));
  v_motif    text;
  v_chiffres text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  -- Un numéro de commande, une référence : sans « # » ni espace, en majuscules.
  v_code     text := upper(regexp_replace(coalesce(p_q, ''), '[#\s]', '', 'g'));
  -- Un matricule : ses lettres et ses chiffres seuls (les barres se mettent où l'on veut).
  v_matricule text := upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  perform private.console_exige_admin(p_acteur);
  if char_length(v_q) < 2 then
    return '[]'::jsonb;
  end if;
  v_motif := '%' || replace(replace(replace(public.sans_accents(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  -- Un numéro : les chiffres seuls (« 20 123 456 » retrouve « +21620123456 »).
  if char_length(v_chiffres) < 4 then
    v_chiffres := null;
  end if;

  return coalesce((select jsonb_agg(x) from (
    -- Un numéro de commande, entier : de quelle boutique, où elle en est (rien de l'acheteur).
    (select jsonb_build_object('genre', 'commande', 'slug', b.slug, 'titre', c.numero, 'boutique', b.nom,
              'statut', c.statut, 'le', c.created_at) as x
       from plateforme.boutiques b join public.commandes c on c.boutique_id = b.id and c.numero = v_code
      where char_length(v_code) >= 4
      order by c.created_at desc
      limit 4)
    union all
    (select jsonb_build_object('genre', 'boutique', 'slug', b.slug, 'titre', b.nom,
              'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id order by d.principal desc, d.created_at limit 1),
              'statut', b.statut, 'demonstration', b.demonstration) as x
       from plateforme.boutiques b
      where public.sans_accents(b.nom) like v_motif or b.slug like v_motif
         or exists (select 1 from plateforme.domaines d where d.boutique_id = b.id and d.hote like v_motif)
      order by (public.sans_accents(b.nom) like public.sans_accents(v_q) || '%') desc, b.nom
      limit 6)
    union all
    -- Une référence ou un code-barres, entiers : l'article, et sa boutique.
    (select jsonb_build_object('genre', 'reference', 'slug', b.slug, 'titre', p.nom_fr, 'boutique', b.nom,
              'code', case when v.code_barres = v_code then v.code_barres else v.sku end) as x
       from plateforme.boutiques b
       join public.variantes v on v.boutique_id = b.id and (v.sku = v_code or v.code_barres = v_code)
       join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
      where char_length(v_code) >= 4
      order by b.nom, p.nom_fr
      limit 4)
    union all
    (select jsonb_build_object('genre', 'client', 'slug', b.slug, 'titre', coalesce(c.nom, b.nom),
              'boutique', b.nom, 'telephone', c.telephone, 'email', c.email) as x
       from plateforme.contacts_boutiques c join plateforme.boutiques b on b.id = c.boutique_id
      where public.sans_accents(coalesce(c.nom, '')) like v_motif or lower(coalesce(c.email, '')) like v_motif
         or (v_chiffres is not null and c.telephone like '%' || v_chiffres || '%')
         or (v_chiffres is not null and c.whatsapp like '%' || v_chiffres || '%')
         or (char_length(v_matricule) >= 7 and upper(regexp_replace(coalesce(c.matricule, ''), '[^0-9A-Za-z]', '', 'g')) like v_matricule || '%')
      order by b.nom
      limit 4)
    union all
    -- Son client dans SkanFact : la raison sociale, l'identifiant, une facture qui reste à payer.
    (select jsonb_build_object('genre', 'facturation', 'slug', b.slug, 'titre', l.raison_sociale, 'boutique', b.nom,
              'facture', (select fa ->> 'numero' from jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then s.factures else '[]'::jsonb end) fa
                           where upper(fa ->> 'numero') = v_code limit 1)) as x
       from plateforme.facturation_liens l
       join plateforme.boutiques b on b.id = l.boutique_id
       left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
      where public.sans_accents(l.raison_sociale) like v_motif
         or (char_length(v_matricule) >= 7 and upper(regexp_replace(coalesce(l.identifiant, ''), '[^0-9A-Za-z]', '', 'g')) like v_matricule || '%')
         or (char_length(v_code) >= 4 and exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then s.factures else '[]'::jsonb end) fa
               where upper(fa ->> 'numero') = v_code))
      order by b.nom
      limit 3)
    union all
    (select jsonb_build_object('genre', 'prospect', 'id', p.id, 'titre', p.nom,
              'contact', p.contact_nom, 'telephone', p.telephone, 'ville', p.ville, 'etape', p.etape) as x
       from plateforme.prospects p
      where public.sans_accents(p.nom) like v_motif or public.sans_accents(coalesce(p.contact_nom, '')) like v_motif or lower(coalesce(p.email, '')) like v_motif
         or (v_chiffres is not null and p.telephone like '%' || v_chiffres || '%')
      order by (p.etape in ('gagne', 'perdu')), p.modifie_le desc
      limit 4)
    union all
    (select jsonb_build_object('genre', 'membre', 'slug', b.slug, 'titre', u.email,
              'boutique', b.nom, 'role', m.role, 'actif', m.actif) as x
       from plateforme.membres m
       join plateforme.boutiques b on b.id = m.boutique_id
       join auth.users u on u.id = m.user_id
      where lower(u.email) like v_motif
      order by u.email, b.nom
      limit 4)
    union all
    (select jsonb_build_object('genre', 'administrateur', 'titre', u.email, 'role', a.role) as x
       from plateforme.administrateurs a join auth.users u on u.id = a.user_id
      where lower(u.email) like v_motif
      order by u.email
      limit 3)
  ) t), '[]'::jsonb);
end;
$$;


-- 3. La mise en place : les articles en vitrine sans description, comptés comme ceux sans photo.
create or replace function public.console_mise_en_place(p_boutique_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  b             plateforme.boutiques;
  t             public.themes;
  v_manuelles   jsonb;
  v_produits    integer;
  v_publies     integer;
  v_sans_photo  integer;
  v_sans_texte  integer;
  v_premier     timestamptz;
  v_domaine     plateforme.domaines;
  v_transp      text;
  v_whatsapp    text;
  v_branche_le  timestamptz;
  v_legal_manque text[];
  v_legal_le    timestamptz;
  v_membres     integer;
  v_proprio_le  timestamptz;
  v_commandes   integer;
  v_livrees     integer;
  v_refusees    integer;
  v_ouverte_le  timestamptz;
  v_conditions  integer := private.conditions_en_vigueur();
  v_accord      plateforme.conditions_acceptations;
begin
  select * into b from plateforme.boutiques pb where pb.id = p_boutique_id;
  if not found then
    return null;
  end if;
  select * into t from public.themes th where th.boutique_id = p_boutique_id;

  select coalesce(jsonb_object_agg(m.etape, jsonb_build_object('le', m.faite_le, 'par', u.email)), '{}'::jsonb)
    into v_manuelles
    from plateforme.mise_en_place m
    left join auth.users u on u.id = m.faite_par
   where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where p.publie),
         count(*) filter (where p.publie and not exists (
           select 1 from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id)),
         count(*) filter (where p.publie and nullif(btrim(coalesce(p.description_fr, '')), '') is null),
         min(p.created_at) filter (where p.publie)
    into v_produits, v_publies, v_sans_photo, v_sans_texte, v_premier
    from public.produits p where p.boutique_id = p_boutique_id;

  select * into v_domaine from plateforme.domaines d
   where d.boutique_id = p_boutique_id and d.type = 'personnalise'
   order by d.principal desc, d.created_at
   limit 1;

  v_transp   := nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '');
  v_whatsapp := nullif(btrim(private.reglage(p_boutique_id, 'contact.whatsapp') #>> '{}'), '');
  select max(r.updated_at) into v_branche_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle in ('livraison.transporteur', 'contact.whatsapp');

  select coalesce(array_agg(c order by c) filter (where nullif(btrim(private.reglage(p_boutique_id, c) #>> '{}'), '') is null), '{}')
    into v_legal_manque
    from unnest(array['legal.raison_sociale', 'legal.adresse', 'legal.identifiant_rne', 'legal.matricule_fiscal', 'legal.email']) c;
  select max(r.updated_at) into v_legal_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle like 'legal.%';

  select count(*) filter (where m.actif), min(m.created_at) filter (where m.actif and m.role = 'proprietaire')
    into v_membres, v_proprio_le
    from plateforme.membres m where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where c.statut = 'livree'), count(*) filter (where c.statut = 'refusee')
    into v_commandes, v_livrees, v_refusees
    from public.commandes c where c.boutique_id = p_boutique_id;

  select max(j.at) into v_ouverte_le from plateforme.journal_audit j
   where j.boutique_id = p_boutique_id and j.action = 'boutique.statut' and j.cible = 'active';

  select * into v_accord from plateforme.conditions_acceptations a
   where a.boutique_id = p_boutique_id order by a.version desc limit 1;

  return jsonb_build_object(
    'creee_le', b.created_at,
    'etapes', jsonb_build_array(
      jsonb_build_object('cle', 'recueil', 'manuelle', true, 'fait', v_manuelles ? 'recueil',
        'le', v_manuelles -> 'recueil' -> 'le', 'par', v_manuelles -> 'recueil' -> 'par'),
      jsonb_build_object('cle', 'marque', 'manuelle', false,
        'fait', coalesce(t.version > 1 or t.logo_chemin is not null, false),
        'le', case when t.version > 1 or t.logo_chemin is not null then t.updated_at end,
        'detail', jsonb_build_object('gabarit', t.code, 'logo', t.logo_chemin is not null)),
      jsonb_build_object('cle', 'catalogue', 'manuelle', false, 'fait', v_publies > 0, 'le', v_premier,
        'detail', jsonb_build_object('produits', v_produits, 'publies', v_publies, 'sans_photo', v_sans_photo, 'sans_description', v_sans_texte)),
      jsonb_build_object('cle', 'domaine', 'manuelle', false, 'fait', v_domaine.hote is not null, 'le', v_domaine.created_at,
        'detail', jsonb_build_object('hote', v_domaine.hote, 'certificat', v_domaine.statut_certificat)),
      jsonb_build_object('cle', 'branchements', 'manuelle', false, 'fait', v_transp is not null and v_whatsapp is not null,
        'le', case when v_transp is not null and v_whatsapp is not null then v_branche_le end,
        'detail', jsonb_build_object('transporteur', v_transp, 'whatsapp', v_whatsapp is not null,
          -- L'état réel du paiement en ligne (revue de Luna n° 2, G9) : le module
          -- allumé ne suffit pas à le dire « actif ».
          'konnect', case
            when not exists (select 1 from plateforme.modules_actifs ma
                              where ma.boutique_id = p_boutique_id and ma.module = 'paiement_en_ligne' and ma.actif) then null
            when not exists (select 1 from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) then 'a_brancher'
            when coalesce((select r.valeur = 'true'::jsonb from public.reglages r
                            where r.boutique_id = p_boutique_id and r.cle = 'paiement.konnect_actif'), false)
              then case when (select kc.mode from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) = 'essai'
                        then 'actif_essai' else 'actif' end
            else 'eteint' end)),
      jsonb_build_object('cle', 'legal', 'manuelle', false, 'fait', cardinality(v_legal_manque) = 0,
        'le', case when cardinality(v_legal_manque) = 0 then v_legal_le end,
        'detail', jsonb_build_object('manquants', to_jsonb(v_legal_manque))),
      -- Les conditions de service : la version en vigueur, acceptée par le propriétaire.
      jsonb_build_object('cle', 'conditions', 'manuelle', false,
        'fait', v_conditions is not null and v_accord.version = v_conditions,
        'le', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.accepte_le end,
        'par', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.qui end,
        'detail', jsonb_build_object('en_vigueur', v_conditions, 'acceptee', v_accord.version)),
      jsonb_build_object('cle', 'equipe', 'manuelle', false, 'fait', v_proprio_le is not null, 'le', v_proprio_le,
        'detail', jsonb_build_object('membres', v_membres)),
      jsonb_build_object('cle', 'commande_test', 'manuelle', true, 'fait', v_manuelles ? 'commande_test',
        'le', v_manuelles -> 'commande_test' -> 'le', 'par', v_manuelles -> 'commande_test' -> 'par',
        'detail', jsonb_build_object('commandes', v_commandes, 'livrees', v_livrees, 'refusees', v_refusees)),
      jsonb_build_object('cle', 'formation', 'manuelle', true, 'fait', v_manuelles ? 'formation',
        'le', v_manuelles -> 'formation' -> 'le', 'par', v_manuelles -> 'formation' -> 'par'),
      jsonb_build_object('cle', 'mise_en_ligne', 'manuelle', false, 'fait', b.statut = 'active',
        'le', case when b.statut = 'active' then v_ouverte_le end)
    ));
end;
$$;


-- 4. Un prospect du site : « à rappeler », sans supposer qui il est.
create or replace function public.site_demander(p_commerce text, p_contact text, p_telephone text, p_email text, p_metier text, p_ville text, p_message text, p_modele text, p_empreinte text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_commerce  text := nullif(regexp_replace(btrim(coalesce(p_commerce, '')), '\s+', ' ', 'g'), '');
  v_contact   text := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '\s+', ' ', 'g'), '');
  v_tel       text := private.telephone_contact(p_telephone);
  v_email     text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_metier    text := (select m.code from plateforme.metiers m where m.code = nullif(btrim(coalesce(p_metier, '')), ''));
  v_ville     text := nullif(regexp_replace(btrim(coalesce(p_ville, '')), '\s+', ' ', 'g'), '');
  v_message   text := nullif(btrim(coalesce(p_message, '')), '');
  v_modele    text := nullif(regexp_replace(btrim(coalesce(p_modele, '')), '\s+', ' ', 'g'), '');
  v_empreinte bytea := case when nullif(btrim(coalesce(p_empreinte, '')), '') is not null
                            then sha256(convert_to('site' || p_empreinte, 'UTF8')) end;
  v_note      text;
  v_id        uuid;
  v_nouveau   boolean := false;
begin
  if v_commerce is null or char_length(v_commerce) < 2 then
    raise exception 'Le nom de votre commerce est demandé' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if char_length(v_commerce) > 120 then
    raise exception 'Un nom de 120 caractères au plus' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if char_length(coalesce(v_contact, '')) > 120 then
    raise exception 'Un nom de 120 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;
  if v_tel is null then
    raise exception 'Numéro illisible : huit chiffres, ou l''indicatif du pays' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200) then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;
  if char_length(coalesce(v_ville, '')) > 80 then
    raise exception 'Une ville de 80 caractères au plus' using errcode = 'check_violation', hint = 'ville';
  end if;
  if char_length(coalesce(v_message, '')) > 1000 then
    raise exception 'Un message de 1 000 caractères au plus' using errcode = 'check_violation', hint = 'message';
  end if;

  delete from private.demandes_site d where d.cree_le < now() - interval '2 days';
  if v_empreinte is not null and (select count(*) from private.demandes_site d
       where d.empreinte = v_empreinte and d.cree_le > now() - interval '1 hour') >= 5 then
    raise exception 'Votre demande est déjà partie : nous vous rappelons' using errcode = 'check_violation', hint = 'essais';
  end if;
  if (select count(*) from private.demandes_site d where d.cree_le > now() - interval '1 hour') >= 40 then
    raise exception 'Beaucoup de demandes en ce moment : réessayez dans une heure' using errcode = 'check_violation', hint = 'essais';
  end if;
  insert into private.demandes_site (empreinte) values (v_empreinte);

  v_note := left(concat_ws(E'\n',
    'Demande laissée sur le site de SkanEcom.',
    case when v_modele is not null then 'Le modèle qui lui plaît : ' || left(v_modele, 120) || '.' end,
    case when v_message is not null then 'Son message : « ' || v_message || ' »' end), 2000);

  -- Le même numéro, déjà noté aujourd'hui et pas encore rappelé : un seul prospect, complété.
  select p.id into v_id from plateforme.prospects p
   where p.telephone = v_tel and p.source = 'site' and p.etape = 'a_contacter' and p.cree_le > now() - interval '1 day'
   order by p.cree_le desc limit 1;
  if v_id is null then
    insert into plateforme.prospects (nom, contact_nom, telephone, email, ville, metier, source, etape, prochaine_action, prochaine_le, note)
    values (v_commerce, v_contact, v_tel, v_email, v_ville, v_metier, 'site', 'a_contacter', 'À rappeler : une boutique demandée',
            (now() at time zone 'Africa/Tunis')::date, v_note)
    returning id into v_id;
    v_nouveau := true;
  else
    update plateforme.prospects p
       set email = coalesce(p.email, v_email), ville = coalesce(p.ville, v_ville), metier = coalesce(p.metier, v_metier),
           contact_nom = coalesce(p.contact_nom, v_contact),
           note = left(concat_ws(E'\n\n', p.note, v_note), 2000), modifie_le = now()
     where p.id = v_id;
  end if;

  return jsonb_build_object(
    'prospect', v_id,
    'nouveau', v_nouveau,
    'equipe', coalesce((
      select jsonb_agg(distinct u.email)
        from plateforme.administrateurs a join auth.users u on u.id = a.user_id
       where u.email is not null), '[]'::jsonb));
end;
$$;


create or replace function public.demonstration_demander(p_boutique_id uuid, p_commerce text, p_contact text, p_telephone text, p_empreinte text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_boutique  text;
  v_commerce  text := nullif(regexp_replace(btrim(coalesce(p_commerce, '')), '\s+', ' ', 'g'), '');
  v_contact   text := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '\s+', ' ', 'g'), '');
  v_tel       text := private.telephone_contact(p_telephone);
  v_empreinte bytea := case when nullif(btrim(coalesce(p_empreinte, '')), '') is not null
                            then sha256(convert_to('demonstration' || p_empreinte, 'UTF8')) end;
  v_id        uuid;
begin
  select b.nom into v_boutique from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration;
  if v_boutique is null then
    raise exception 'Cette boutique n''est pas une démonstration' using errcode = 'check_violation', hint = 'reglage';
  end if;
  if v_commerce is null or char_length(v_commerce) < 2 then
    raise exception 'Le nom de votre commerce est demandé' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if char_length(v_commerce) > 120 or char_length(coalesce(v_contact, '')) > 120 then
    raise exception 'Un nom de 120 caractères au plus' using errcode = 'check_violation', hint = 'commerce';
  end if;
  if v_tel is null then
    raise exception 'Numéro illisible : huit chiffres, ou l''indicatif du pays' using errcode = 'check_violation', hint = 'telephone';
  end if;

  delete from private.demandes_demonstration d where d.cree_le < now() - interval '2 days';
  if v_empreinte is not null and (select count(*) from private.demandes_demonstration d
       where d.empreinte = v_empreinte and d.cree_le > now() - interval '1 hour') >= 5 then
    raise exception 'Votre demande est déjà partie : nous vous rappelons' using errcode = 'check_violation', hint = 'essais';
  end if;
  if (select count(*) from private.demandes_demonstration d where d.cree_le > now() - interval '1 hour') >= 40 then
    raise exception 'Beaucoup de demandes en ce moment : réessayez dans une heure' using errcode = 'check_violation', hint = 'essais';
  end if;
  insert into private.demandes_demonstration (empreinte) values (v_empreinte);

  -- Le même numéro, déjà noté aujourd'hui et pas encore rappelé : un seul prospect.
  select p.id into v_id from plateforme.prospects p
   where p.telephone = v_tel and p.source = 'site' and p.etape = 'a_contacter' and p.cree_le > now() - interval '1 day'
   order by p.cree_le desc limit 1;
  if v_id is null then
    insert into plateforme.prospects (nom, contact_nom, telephone, source, etape, prochaine_action, prochaine_le, note)
    values (v_commerce, v_contact, v_tel, 'site', 'a_contacter', 'À rappeler : une boutique demandée',
            (now() at time zone 'Africa/Tunis')::date,
            'Demande laissée sur la démonstration « ' || v_boutique || ' » (« Vous voulez la même ? »).')
    returning id into v_id;
  end if;

  return jsonb_build_object(
    'prospect', v_id,
    'demonstration', v_boutique,
    'equipe', coalesce((
      select jsonb_agg(distinct u.email)
        from plateforme.administrateurs a join auth.users u on u.id = a.user_id
       where u.email is not null), '[]'::jsonb));
end;
$$;


-- 5. La fiche du client dit qui l'a mise à jour, par son nom.
create or replace function public.console_contact(p_acteur uuid, p_boutique_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (
    select jsonb_build_object(
             'nom', c.nom, 'telephone', c.telephone, 'whatsapp', c.whatsapp, 'email', c.email,
             'matricule', c.matricule, 'adresse', c.adresse, 'note', c.note,
             'modifie_le', c.modifie_le, 'par', private.nom_affiche(c.modifie_par))
      from plateforme.contacts_boutiques c
     where c.boutique_id = p_boutique_id);
end;
$$;


-- 6. Les contacts et ce que chaque boutique paie, pour l'export de l'accueil.
create function public.console_contacts(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'nom', c.nom, 'telephone', c.telephone, 'whatsapp', c.whatsapp, 'email', c.email,
             'matricule', coalesce(c.matricule, nullif(btrim(private.reglage(b.id, 'legal.matricule_fiscal') #>> '{}'), '')),
             'prix', coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes),
             'reste', (select sum((x ->> 'reste')::numeric)::text from jsonb_array_elements(
                         case when jsonb_typeof(s.situation -> 'soldes') = 'array' then s.situation -> 'soldes' else '[]'::jsonb end) x
                        where x ->> 'devise' = 'TND')) order by b.nom)
      from plateforme.boutiques b
      left join plateforme.contacts_boutiques c on c.boutique_id = b.id
      left join plateforme.formules f on f.code = b.formule
      left join plateforme.facturation_situations s on s.boutique_id = b.id), '[]'::jsonb);
end;
$$;
comment on function public.console_contacts(uuid) is
  'Console : le contact, le matricule, le prix mensuel et le reste dû de chaque boutique (l''export de l''accueil).';
revoke execute on function public.console_contacts(uuid) from public, anon, authenticated;
grant  execute on function public.console_contacts(uuid) to service_role;
