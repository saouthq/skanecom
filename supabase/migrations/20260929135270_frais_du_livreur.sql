-- =====================================================================
-- SkanEcom · ce que le livreur garde par colis, et ce qu'il doit encore
-- (bêta, Slim S013, S019 et S025)
-- =====================================================================
-- Le livreur garde 7 dinars par colis : chaque samedi, l'écran disait
-- « Écart −84,000, retenu (frais, colis manquants) ». Le jour où il a
-- manqué 30 dinars de plus, il a dit « −114,000 » et « tout est reversé » :
-- frais normaux et argent perdu dans la même ligne.
--
--   · le versement retient ce que le livreur garde par colis ; le suivant
--     le propose déjà : on le dit une fois, livreur par livreur ;
--   · l'écart se compte une fois ces frais retirés ; s'il manque de
--     l'argent, le versement le dit et attend le complément ;
--   · le complément s'ajoute au versement, à sa date, sans l'annuler ; ou
--     bien on ne l'attend plus, et il reste au journal ;
--   · le retenu se répartit colis par colis sans perdre un millime :
--     « Encaissements » et le tableau de bord disent le même chiffre.
--
-- Un versement d'avant, sans frais dits, garde son écart tel quel.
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

alter table public.versements
  add column frais_colis_millimes bigint check (frais_colis_millimes between 0 and 1000000),
  add column frais_millimes bigint not null default 0 check (frais_millimes >= 0),
  add column complements jsonb not null default '[]'::jsonb check (jsonb_typeof(complements) = 'array'),
  add column solde_le timestamptz,
  add column solde_par uuid references auth.users (id) on delete set null;
create index versements_solde_par_idx on public.versements (solde_par) where solde_par is not null;
comment on column public.versements.frais_colis_millimes is 'Ce que le livreur garde par colis, dit à ce versement ; null : pas dit (l''écart mêle alors frais et manque).';
comment on column public.versements.complements is 'L''argent arrivé après coup, déjà compté dans recu_millimes : [{montant, le, auteur, cree_le}].';
comment on column public.versements.solde_le is 'Ce qui manque n''est plus attendu, depuis cette date.';

-- Le dernier « il garde tant par colis » dit pour ce livreur.
create function private.frais_du_livreur(p_boutique_id uuid, p_cle text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select v.frais_colis_millimes from public.versements v
   where v.boutique_id = p_boutique_id and v.annule_le is null and v.frais_colis_millimes is not null
     and private.cle_transporteur(v.transporteur) = p_cle
   order by v.created_at desc limit 1;
$$;
revoke execute on function private.frais_du_livreur(uuid, text) from public, anon, authenticated, service_role;

-- Ce qu'il doit encore sur un versement : seulement si l'on sait ce qu'il garde, et qu'on l'attend toujours.
create function private.manque_versement(p_v public.versements)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when p_v.annule_le is null and p_v.solde_le is null and p_v.frais_colis_millimes is not null
              then greatest(p_v.attendu_millimes - p_v.frais_millimes - p_v.recu_millimes, 0) else 0 end;
$$;
revoke execute on function private.manque_versement(public.versements) from public, anon, authenticated, service_role;

-- Un argument de plus : l'ancienne signature s'en va (l'application d'avant l'appelle encore sans lui).
do $$
declare
  v_corps text := pg_get_functiondef('public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text)'::regprocedure);
  v_neuf  text;
begin
  drop function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text);
  v_neuf := replace(v_corps, 'p_note text DEFAULT NULL::text)', 'p_note text DEFAULT NULL::text, p_frais_colis_millimes bigint DEFAULT NULL::bigint)');
  if v_neuf = v_corps then raise exception 'signature inattendue'; end if;
  execute v_neuf;
end $$;
revoke execute on function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint) from public, anon;
grant execute on function public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint) to authenticated;

select pg_temp.retouche('public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint)',
  $a$  v_id        uuid;
begin$a$,
  $b$  v_id        uuid;
  v_frais     bigint;
begin$b$,
  $a$  if p_recu_le is null or p_recu_le > v_aujourd$a$,
  $b$  if p_frais_colis_millimes < 0 or p_frais_colis_millimes > 1000000 then
    raise exception 'Ce que le livreur garde par colis est invalide' using errcode = 'check_violation', hint = 'frais';
  end if;
  if p_recu_le is null or p_recu_le > v_aujourd$b$,
  $a$  insert into public.versements (boutique_id, transporteur, recu_le, attendu_millimes, recu_millimes, reference, note, numeros, auteur_id)$a$,
  $b$  -- Ses frais, sans jamais dépasser ce qu'il a encaissé.
  v_frais := least(coalesce(p_frais_colis_millimes, 0) * cardinality(v_numeros), v_attendu);
  insert into public.versements (boutique_id, transporteur, recu_le, attendu_millimes, recu_millimes, reference, note, numeros, auteur_id, frais_colis_millimes, frais_millimes)$b$,
  $a$nullif(btrim(p_note), ''), v_numeros, auth.uid())$a$,
  $b$nullif(btrim(p_note), ''), v_numeros, auth.uid(), p_frais_colis_millimes, v_frais)$b$,
  $a$'recu_millimes', p_recu_millimes, 'ecart_millimes', p_recu_millimes - v_attendu);$a$,
  $b$'recu_millimes', p_recu_millimes, 'frais_millimes', v_frais, 'ecart_millimes', p_recu_millimes - v_attendu + v_frais);$b$);

-- « Je te les donne lundi » : ce qui arrive s'ajoute au versement.
create function public.gestion_completer_versement(p_boutique_id uuid, p_versement_id uuid, p_montant_millimes bigint, p_recu_le date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v       public.versements;
  v_reste bigint;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select * into v from public.versements x where x.boutique_id = p_boutique_id and x.id = p_versement_id for update;
  v_reste := private.manque_versement(v);
  if v.id is null or v_reste = 0 then
    raise exception 'Rien ne manque plus sur ce versement' using errcode = 'check_violation', hint = 'complet';
  end if;
  if p_montant_millimes is null or p_montant_millimes <= 0 or p_montant_millimes > v_reste then
    raise exception 'Il ne manque que % millimes sur ce versement', v_reste using errcode = 'check_violation', hint = 'complement';
  end if;
  if p_recu_le is null or p_recu_le < v.recu_le or p_recu_le > (now() at time zone 'Africa/Tunis')::date then
    raise exception 'La date va du jour du versement à aujourd''hui' using errcode = 'check_violation', hint = 'date_complement';
  end if;
  update public.versements x
     set recu_millimes = x.recu_millimes + p_montant_millimes,
         complements = x.complements || jsonb_build_object('montant', p_montant_millimes, 'le', p_recu_le, 'auteur', auth.uid(), 'cree_le', now())
   where x.boutique_id = p_boutique_id and x.id = v.id;
  return jsonb_build_object('id', v.id, 'montant_millimes', p_montant_millimes, 'reste_millimes', v_reste - p_montant_millimes);
end;
$$;
revoke execute on function public.gestion_completer_versement(uuid, uuid, bigint, date) from public, anon;
grant execute on function public.gestion_completer_versement(uuid, uuid, bigint, date) to authenticated;
comment on function public.gestion_completer_versement(uuid, uuid, bigint, date) is
  'Ajoute à un versement incomplet l''argent arrivé après coup, sans dépasser ce qui manque. Propriétaire, administrateur, comptabilité.';

-- Il ne viendra plus : on cesse de l'attendre, le versement garde son écart.
create function public.gestion_solder_versement(p_boutique_id uuid, p_versement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.versements;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select * into v from public.versements x where x.boutique_id = p_boutique_id and x.id = p_versement_id for update;
  if v.id is null or private.manque_versement(v) = 0 then
    raise exception 'Rien ne manque plus sur ce versement' using errcode = 'check_violation', hint = 'complet';
  end if;
  update public.versements x set solde_le = clock_timestamp(), solde_par = auth.uid() where x.boutique_id = p_boutique_id and x.id = v.id;
end;
$$;
revoke execute on function public.gestion_solder_versement(uuid, uuid) from public, anon;
grant execute on function public.gestion_solder_versement(uuid, uuid) to authenticated;
comment on function public.gestion_solder_versement(uuid, uuid) is
  'Cesse d''attendre ce qui manque sur un versement : il garde son écart, au journal. Propriétaire, administrateur, comptabilité.';

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$select jsonb_agg(g order by g.plus_ancienne) from ($a$,
  $b$select jsonb_agg(to_jsonb(g) - 'cle' || jsonb_build_object('frais_colis_millimes', private.frais_du_livreur(p_boutique_id, g.cle)) order by g.plus_ancienne) from ($b$,
  $a$               count(*)::int as nombre,
$a$,
  $b$               private.cle_transporteur(c.transporteur) as cle,
               count(*)::int as nombre,
$b$,
  $a$'ecart_millimes', v.recu_millimes - v.attendu_millimes,$a$,
  $b$-- Une fois retiré ce que le livreur garde ; ce qui manque encore est attendu, ou ne l'est plus.
               'ecart_millimes', v.recu_millimes - v.attendu_millimes + v.frais_millimes,
               'frais_colis_millimes', v.frais_colis_millimes, 'frais_millimes', v.frais_millimes,
               'manque_millimes', private.manque_versement(v), 'solde_le', v.solde_le,
               'complements', (select coalesce(jsonb_agg(k.x - 'auteur' || jsonb_build_object('auteur', (select u.email from auth.users u where u.id = (k.x ->> 'auteur')::uuid)) order by k.n), '[]'::jsonb)
                                 from jsonb_array_elements(v.complements) with ordinality k(x, n)),$b$,
  $a$'ecart_millimes', coalesce(sum(x.recu - x.attendu), 0)::bigint)$a$,
  $b$'frais_millimes', coalesce(sum(f.frais), 0)::bigint,
                                'ecart_millimes', coalesce(sum(x.recu - x.attendu + f.frais), 0)::bigint)$b$,
  $a$v.recu_millimes, p_lieu) x
       where v.boutique_id = p_boutique_id and v.annule_le is null$a$,
  $b$v.recu_millimes, p_lieu) x
        cross join lateral (select case when p_lieu is null then v.frais_millimes else round(v.frais_millimes * x.attendu::numeric / nullif(v.attendu_millimes, 0)) end as frais) f
       where v.boutique_id = p_boutique_id and v.annule_le is null$b$,
  $a$    'lieux', private.choix_lieux(p_boutique_id),
$a$,
  $b$    -- Ce que les livreurs doivent encore sur des versements incomplets, si anciens soient-ils.
    'manque', (select jsonb_build_object('nombre', count(*)::int, 'millimes', coalesce(sum(private.manque_versement(v)), 0)::bigint)
                 from public.versements v
                where v.boutique_id = p_boutique_id and private.manque_versement(v) > 0
                  and (p_lieu is null or exists (select 1 from public.commandes c where c.boutique_id = v.boutique_id and c.numero = any (v.numeros) and c.lieu_id = p_lieu))),
    'lieux', private.choix_lieux(p_boutique_id),
$b$);

-- Le retenu, colis par colis : chaque arrondi reprend où le précédent s'est arrêté, la somme fait le versement.
create function private.part_versement(p_somme bigint, p_attendu bigint, p_avant bigint, p_montant bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when p_attendu > 0 then (round(p_somme::numeric * (p_avant + p_montant) / p_attendu) - round(p_somme::numeric * p_avant / p_attendu))::bigint end;
$$;
revoke execute on function private.part_versement(bigint, bigint, bigint, bigint) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$           v.versee, v.retenu,
$a$,
  $b$           v.versee, v.retenu, v.frais,
$b$,
  $a$               vc.montant_millimes - round(vc.montant_millimes * vs.recu_millimes::numeric / nullif(vs.attendu_millimes, 0))::bigint as retenu
$a$,
  $b$               vc.montant_millimes - private.part_versement(vs.recu_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) as retenu,
               private.part_versement(vs.frais_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) as frais
$b$,
  $a$and vs.annule_le is null
$a$,
  $b$and vs.annule_le is null
         cross join lateral (select coalesce(sum(x.montant_millimes), 0)::bigint as avant from public.versement_commandes x
                              where x.boutique_id = vc.boutique_id and x.versement_id = vc.versement_id and x.commande_id < vc.commande_id) k
$b$,
  $a$           coalesce(sum(l.rembourse_millimes), 0) as rembourse,
$a$,
  $b$           -- Parmi le retenu : ce que le livreur garde d'habitude, le reste manque.
           coalesce(sum(coalesce(l.frais, 0)) filter (where l.par_livreur and l.versee), 0) as frais,
           coalesce(sum(l.rembourse_millimes), 0) as rembourse,
$b$,
  $a$           'retenu_millimes', t.retenu,
$a$,
  $b$           'retenu_millimes', t.retenu,
           'dont_frais_millimes', t.frais,
$b$);

select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$'ecart', v.recu_millimes - v.attendu_millimes,$a$,
  $b$'frais', v.frais_millimes, 'ecart', v.recu_millimes - v.attendu_millimes + v.frais_millimes,$b$);
