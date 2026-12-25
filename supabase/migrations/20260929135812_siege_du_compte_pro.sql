-- =====================================================================
-- Le siège d'un compte professionnel (alpha, Mourad R1)
-- =====================================================================
-- Un compte professionnel avait un nom et un matricule, pas d'adresse. Sa
-- facture prenait donc celle de la livraison : FA-2027-0004 est partie à
-- « École primaire de Mareth, chantier Bâtiplus », et il a fallu l'annuler par
-- un avoir pour écrire le siège de la société. Trois factures, trois adresses.
--
-- Le siège se donne dans la demande de compte, à l'ouverture du compte par la
-- boutique, ou sur la carte « Compte professionnel » de sa fiche. Toute facture
-- au nom de cette société le porte, d'ici ou de SkanFact, avant l'adresse de
-- livraison ; une adresse de facturation écrite sur la commande passe encore
-- devant. Sans siège connu, la boîte « Faire la facture » prévient qu'elle
-- propose l'adresse de la livraison.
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

alter table public.comptes_pro add column adresse jsonb,
  add constraint comptes_pro_adresse check (adresse is null or (jsonb_typeof(adresse) = 'object' and adresse ->> 'ligne1' is not null and adresse ->> 'ville' is not null));
comment on column public.comptes_pro.adresse is 'Le siège de la société : {ligne1, ville, code_postal}, comme commandes.facturation.adresse. Sur ses factures, avant l''adresse de livraison.';

-- La même règle que l'adresse de facturation (public.facturation_lisible). Rien d'écrit : null.
create function private.siege_lisible(p_adresse jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ligne1 text := btrim(regexp_replace(coalesce(p_adresse ->> 'ligne1', ''), '\s+', ' ', 'g'));
  v_ville  text := btrim(regexp_replace(coalesce(p_adresse ->> 'ville', ''), '\s+', ' ', 'g'));
  v_cp     text := nullif(regexp_replace(coalesce(p_adresse ->> 'code_postal', ''), '\s', '', 'g'), '');
begin
  if v_ligne1 = '' and v_ville = '' and v_cp is null then return null; end if;
  if char_length(v_ligne1) not between 3 and 200 or char_length(v_ville) not between 2 and 80 then
    raise exception 'L''adresse du siège : la rue et la ville' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_cp is not null and v_cp !~ '^[0-9]{4}$' then
    raise exception 'Le code postal du siège : quatre chiffres' using errcode = 'check_violation', hint = 'adresse';
  end if;
  return jsonb_build_object('ligne1', v_ligne1, 'ville', v_ville, 'code_postal', v_cp);
end;
$$;
revoke execute on function private.siege_lisible(jsonb) from public, anon, authenticated, service_role;

-- Le siège de la société au nom de qui se fait cette commande, sur une ligne : celui de son compte professionnel ouvert.
-- (une commande au nom d'une autre société n'a pas le siège de celle-ci : même matricule, sinon même nom)
create function private.siege_connu(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(', ', cp.adresse ->> 'ligne1', concat_ws(' ', cp.adresse ->> 'code_postal', cp.adresse ->> 'ville'))
    from public.comptes_pro cp
   cross join lateral (select substring(regexp_replace(upper(coalesce(cp.matricule_fiscal, '')), '[^A-Z0-9]', '', 'g') from '^0*([0-9]+[A-Z])') as sienne,
                              substring(regexp_replace(upper(coalesce(p_c.facturation ->> 'matricule_fiscal', '')), '[^A-Z0-9]', '', 'g') from '^0*([0-9]+[A-Z])') as dite) m
   where cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.client_id and cp.statut = 'valide' and cp.adresse is not null
     and (p_c.facturation is null
          or case when m.sienne is not null and m.dite is not null then m.sienne = m.dite
                  else lower(regexp_replace(cp.raison_sociale, '\s', '', 'g')) = lower(regexp_replace(coalesce(p_c.facturation ->> 'raison_sociale', ''), '\s', '', 'g')) end);
$$;
revoke execute on function private.siege_connu(public.commandes) from public, anon, authenticated, service_role;

-- La demande du client.
select pg_temp.retouche('public.demander_compte_pro(uuid, text, text, text, text)',
  $a$p_message text DEFAULT NULL::text)$a$, $b$p_message text DEFAULT NULL::text, p_adresse jsonb DEFAULT NULL::jsonb)$b$,
  $a$  v_avant     text;
begin$a$, $b$  v_avant     text;
  v_adresse   jsonb;
begin$b$,
  $a$  -- La fiche client du compte : créée$a$, $b$  v_adresse := private.siege_lisible(p_adresse);

  -- La fiche client du compte : créée$b$,
  $a$(boutique_id, client_id, raison_sociale, matricule_fiscal, metier, message)
  values (p_boutique_id, v_client.id, v_raison, v_matricule, v_metier, v_message)$a$,
  $b$(boutique_id, client_id, raison_sociale, matricule_fiscal, metier, message, adresse)
  values (p_boutique_id, v_client.id, v_raison, v_matricule, v_metier, v_message, v_adresse)$b$,
  $a$        metier = excluded.metier, message = excluded.message,$a$,
  $b$        metier = excluded.metier, message = excluded.message, adresse = case when p_adresse is null then cp.adresse else excluded.adresse end,$b$);
drop function public.demander_compte_pro(uuid, text, text, text, text);
revoke execute on function public.demander_compte_pro(uuid, text, text, text, text, jsonb) from public, anon;
grant execute on function public.demander_compte_pro(uuid, text, text, text, text, jsonb) to authenticated;
select pg_temp.retouche('public.mon_compte_pro(uuid)', $a$'metier', cp.metier, 'message', cp.message,$a$, $b$'metier', cp.metier, 'message', cp.message, 'adresse', cp.adresse,$b$);

-- La boutique : à l'ouverture (p_client.adresse), et sur la carte du compte.
select pg_temp.retouche('public.gestion_compte_pro(uuid, uuid)', $a$'metier', cp.metier, 'message', cp.message,$a$, $b$'metier', cp.metier, 'message', cp.message, 'adresse', cp.adresse,$b$);
select pg_temp.retouche('public.gestion_ouvrir_compte_pro(uuid, jsonb, text)',
  $a$  v_c := private.client_choisi(p_boutique_id, p_client);$a$, $b$  v_adresse := private.siege_lisible(p_client -> 'adresse');
  v_c := private.client_choisi(p_boutique_id, p_client);$b$,
  $a$  v_matricule text;
$a$, $b$  v_matricule text;
  v_adresse   jsonb;
$b$,
  $a$matricule_fiscal, metier, acces_email, decide_le, decide_par)$a$, $b$matricule_fiscal, metier, acces_email, adresse, decide_le, decide_par)$b$,
  $a$v_metier, v_email, now(), auth.uid())$a$, $b$v_metier, v_email, v_adresse, now(), auth.uid())$b$,
  $a$        acces_email = coalesce(excluded.acces_email, cp.acces_email),$a$, $b$        acces_email = coalesce(excluded.acces_email, cp.acces_email), adresse = coalesce(excluded.adresse, cp.adresse),$b$);

create function public.gestion_adresse_pro(p_boutique_id uuid, p_client_id uuid, p_adresse jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cp      public.comptes_pro;
  v_adresse jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_cp from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id for update;
  if v_cp.id is null then
    raise exception 'Ce client n''a pas de compte professionnel' using errcode = 'check_violation', hint = 'pro';
  end if;
  v_adresse := private.siege_lisible(p_adresse);
  if v_adresse is distinct from v_cp.adresse then
    update public.comptes_pro set adresse = v_adresse where boutique_id = p_boutique_id and id = v_cp.id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'clients.siege', p_client_id::text, v_cp.adresse, v_adresse);
  end if;
  return v_adresse;
end;
$$;
revoke execute on function public.gestion_adresse_pro(uuid, uuid, jsonb) from public, anon;
grant execute on function public.gestion_adresse_pro(uuid, uuid, jsonb) to authenticated;

-- Les factures : la société proposée a son siège, et le siège passe avant la livraison.
select pg_temp.retouche('private.societe_connue(public.commandes)', $a$cp.matricule_fiscal as matricule, null::jsonb as adresse$a$, $b$cp.matricule_fiscal as matricule, cp.adresse$b$);
select pg_temp.retouche('private.client_de_facture(public.commandes)',
  $a$                    -- (refaite après un avoir : ce que la première a dit$a$,
  $b$                    when p_c.facturation is not null and s.siege is not null then s.siege
                    -- (refaite après un avoir : ce que la première a dit$b$,
  $a$    from a left join lateral ($a$, $b$    from a cross join lateral (select private.siege_connu(p_c) as siege) s left join lateral ($b$);
select pg_temp.retouche('public.gestion_facture_commande(uuid, text)',
  $a$    'client', private.client_de_facture(v_c),$a$,
  $b$    'client', private.client_de_facture(v_c),
    -- Au nom d'une société, sans adresse de facturation ni siège connu : la boîte propose celle de la livraison, et le dit.
    'siege_inconnu', v_c.facturation is not null and jsonb_typeof(v_c.facturation -> 'adresse') is distinct from 'object' and private.siege_connu(v_c) is null,
    'siege', case when v_c.facturation is not null and jsonb_typeof(v_c.facturation -> 'adresse') is distinct from 'object' then private.siege_connu(v_c) end,$b$);
select pg_temp.retouche('public.gestion_facturation(uuid, text)',
  $a$jsonb_build_object('raison_sociale', cp.raison_sociale, 'matricule_fiscal', cp.matricule_fiscal)$a$, $b$jsonb_build_object('raison_sociale', cp.raison_sociale, 'matricule_fiscal', cp.matricule_fiscal, 'adresse', cp.adresse)$b$);
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$                       else concat_ws(', ', k.livraison_ligne1, k.livraison_ligne2, k.livraison_code_postal, k.livraison_ville, k.livraison_gouvernorat) end,$a$,
  $b$                       else coalesce(private.siege_connu(k), concat_ws(', ', k.livraison_ligne1, k.livraison_ligne2, k.livraison_code_postal, k.livraison_ville, k.livraison_gouvernorat)) end,$b$);
