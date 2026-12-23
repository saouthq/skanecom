-- =====================================================================
-- COMMENT PAYER SA FACTURE SKANECOM (alpha, console N073, mourad N066)
-- =====================================================================
-- Le 1er janvier, SkanFact a émis la première facture de deux commerçants.
-- Personne ne le leur a dit, et rien n'indiquait où payer : pas de RIB, ni
-- dans leur Abonnement, ni dans la console, qui n'avait pas de case pour lui.
--
--   · la console règle le compte de SkanEcom (Revenus → Factures) : titulaire,
--     banque, RIB, sa clé vérifiée. Vide : rien n'est montré ;
--   · l'Abonnement du commerçant le montre avec ses factures à payer ;
--   · chaque facture émise lui est écrite une fois, par e-mail, avec ce RIB.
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

-- ---------------------------------------------------------------------
-- Le compte de SkanEcom
-- ---------------------------------------------------------------------

-- Un RIB tunisien : vingt chiffres (banque 2, agence 3, compte 13, clé 2), la clé étant 97 moins le reste des
-- dix-huit premiers, suivis de deux zéros, divisés par 97. Un chiffre mal recopié enverrait l'argent ailleurs.
create function private.rib_valide(p_rib text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when p_rib ~ '^[0-9]{20}$'
              then 97 - mod((left(p_rib, 18) || '00')::numeric, 97) = right(p_rib, 2)::numeric
              else false end
$$;
revoke execute on function private.rib_valide(text) from public;

create function public.paiement_skanecom()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when v.rib is not null then jsonb_build_object('titulaire', v.titulaire, 'banque', v.banque, 'rib', v.rib) end
    from (select max(nullif(r.valeur #>> '{}', '')) filter (where r.cle = 'paiement.titulaire') as titulaire,
                 max(nullif(r.valeur #>> '{}', '')) filter (where r.cle = 'paiement.banque')    as banque,
                 max(nullif(r.valeur #>> '{}', '')) filter (where r.cle = 'paiement.rib')       as rib
            from plateforme.reglages_plateforme r) v
$$;
comment on function public.paiement_skanecom() is
  'Le compte où les commerçants paient leur facture SkanEcom (titulaire, banque, RIB) ; null tant que la console ne l''a pas réglé.';
revoke execute on function public.paiement_skanecom() from public, anon, authenticated;
grant  execute on function public.paiement_skanecom() to service_role;

create function public.console_regler_paiement(p_acteur uuid, p_titulaire text, p_banque text, p_rib text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_titulaire text := nullif(btrim(regexp_replace(coalesce(p_titulaire, ''), '\s+', ' ', 'g')), '');
  v_banque    text := nullif(btrim(regexp_replace(coalesce(p_banque, ''), '\s+', ' ', 'g')), '');
  v_rib       text := nullif(regexp_replace(regexp_replace(coalesce(p_rib, ''), '^\s*rib\s*:?', '', 'i'), '[\s.\-]', '', 'g'), '');
  v_avant     jsonb := coalesce(public.paiement_skanecom(), '{}'::jsonb);
  v_apres     jsonb;
  v_ligne     record;
begin
  perform private.console_exige_super_admin(p_acteur);
  if v_rib is null and (v_titulaire is not null or v_banque is not null) then
    raise exception 'Écrivez le RIB : sans lui, personne ne peut payer' using errcode = 'check_violation', hint = 'rib';
  end if;
  if v_rib is not null then
    if v_rib !~ '^[0-9]{20}$' then
      raise exception 'Un RIB tunisien compte vingt chiffres' using errcode = 'check_violation', hint = 'rib';
    end if;
    if not private.rib_valide(v_rib) then
      raise exception 'Ce RIB est faux : ses deux derniers chiffres (la clé) ne vont pas avec les autres' using errcode = 'check_violation', hint = 'rib';
    end if;
    if v_titulaire is null or char_length(v_titulaire) not between 3 and 120 then
      raise exception 'Écrivez le nom du titulaire du compte, comme sur le RIB' using errcode = 'check_violation', hint = 'titulaire';
    end if;
    if char_length(v_banque) > 80 then
      raise exception 'Le nom de la banque est trop long' using errcode = 'check_violation', hint = 'banque';
    end if;
  end if;
  v_apres := case when v_rib is null then '{}'::jsonb else jsonb_build_object('titulaire', v_titulaire, 'banque', v_banque, 'rib', v_rib) end;
  if v_avant = v_apres then
    return false;
  end if;
  for v_ligne in select k as cle, v_apres -> k as valeur from unnest(array['titulaire', 'banque', 'rib']) k loop
    if v_ligne.valeur is null or jsonb_typeof(v_ligne.valeur) = 'null' then
      delete from plateforme.reglages_plateforme r where r.cle = 'paiement.' || v_ligne.cle;
    else
      insert into plateforme.reglages_plateforme (cle, valeur, modifie_par) values ('paiement.' || v_ligne.cle, v_ligne.valeur, p_acteur)
      on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
    end if;
  end loop;
  -- Qui change le compte où va l'argent, et quand : au journal, avec l'ancien et le nouveau.
  perform private.console_trace(p_acteur, null, 'plateforme.paiement', null, v_avant, v_apres);
  return true;
end;
$$;
comment on function public.console_regler_paiement(uuid, text, text, text) is
  'Le compte bancaire de SkanEcom, montré aux commerçants pour payer leur facture (super-administrateur, clé du RIB vérifiée, tracé ; vide : retiré).';
revoke execute on function public.console_regler_paiement(uuid, text, text, text) from public, anon, authenticated;
grant  execute on function public.console_regler_paiement(uuid, text, text, text) to service_role;

select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$    'droits', coalesce(($a$,
  $b$    -- Où payer ses factures SkanEcom (null : pas réglé).
    'payer', case when not b.demonstration then public.paiement_skanecom() end,
    'droits', coalesce(($b$);

-- ---------------------------------------------------------------------
-- Chaque facture émise, écrite une fois
-- ---------------------------------------------------------------------

create table plateforme.factures_annoncees (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  piece       text not null check (char_length(piece) between 1 and 100),
  numero      text,
  annoncee_le timestamptz not null default now(),
  primary key (boutique_id, piece)
);
comment on table plateforme.factures_annoncees is
  'Les factures SkanEcom déjà écrites par e-mail à leur commerçant : jamais deux fois la même.';
alter table plateforme.factures_annoncees enable row level security;
revoke all on plateforme.factures_annoncees from public, anon, authenticated;
grant all on plateforme.factures_annoncees to service_role;

-- Prend (et marque) les factures à écrire : lues dans SkanFact, encore dues, émises depuis moins de dix jours et depuis
-- que la boutique est reliée. Relier un client ne lui réécrit donc pas ses vieilles factures. Un envoi raté les rend.
create function public.factures_a_annoncer(p_boutique_id uuid default null, p_limite integer default 10)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_prises jsonb;
begin
  with dues as (
    select b.id as boutique_id, b.slug, b.nom, x.f
      from plateforme.facturation_situations s
      join plateforme.facturation_liens l on l.boutique_id = s.boutique_id
      join plateforme.boutiques b on b.id = s.boutique_id and not b.demonstration
      cross join lateral jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then s.factures else '[]'::jsonb end) x(f)
     where (p_boutique_id is null or s.boutique_id = p_boutique_id)
       and x.f ->> 'id' is not null and x.f ->> 'numero' is not null and x.f ->> 'datePiece' ~ '^\d{4}-\d{2}-\d{2}$'
       and (x.f ->> 'datePiece')::date >= greatest((l.lie_le at time zone 'Africa/Tunis')::date, private.jour_tunis() - 10)
       and not exists (select 1 from plateforme.factures_annoncees a where a.boutique_id = s.boutique_id and a.piece = x.f ->> 'id')
     order by x.f ->> 'datePiece', b.id
     limit greatest(1, least(coalesce(p_limite, 10), 50))
  ), prises as (
    insert into plateforme.factures_annoncees (boutique_id, piece, numero)
    select d.boutique_id, d.f ->> 'id', d.f ->> 'numero' from dues d
    on conflict do nothing
    returning boutique_id, piece
  )
  select jsonb_agg(jsonb_build_object(
           'boutique_id', d.boutique_id, 'slug', d.slug, 'nom', d.nom, 'piece', p.piece,
           'numero', d.f ->> 'numero', 'date', d.f ->> 'datePiece', 'echeance', d.f ->> 'echeance', 'devise', d.f ->> 'devise',
           'net', d.f ->> 'netAPayer', 'reste', d.f ->> 'reste', 'objet', d.f ->> 'objet',
           'courriels', to_jsonb(private.courriels_proprietaires(d.boutique_id))))
    into v_prises
    from prises p join dues d on d.boutique_id = p.boutique_id and d.f ->> 'id' = p.piece;
  return coalesce(v_prises, '[]'::jsonb);
end;
$$;
comment on function public.factures_a_annoncer(uuid, integer) is
  'Les factures SkanEcom à écrire par e-mail à leur commerçant, marquées en les prenant ; public.facture_non_annoncee les rend si l''envoi rate.';
revoke execute on function public.factures_a_annoncer(uuid, integer) from public, anon, authenticated;
grant  execute on function public.factures_a_annoncer(uuid, integer) to service_role;

create function public.facture_non_annoncee(p_boutique_id uuid, p_piece text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from plateforme.factures_annoncees a where a.boutique_id = p_boutique_id and a.piece = p_piece $$;
revoke execute on function public.facture_non_annoncee(uuid, text) from public, anon, authenticated;
grant  execute on function public.facture_non_annoncee(uuid, text) to service_role;
