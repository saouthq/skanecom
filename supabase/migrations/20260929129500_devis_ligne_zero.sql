-- =====================================================================
-- Un devis ne part plus avec une ligne à 0 TND (revue de Luna, document 2,
-- V3) : le catalogue refusait un prix à 0, le devis non. Le reste de la
-- fonction est inchangé (20260929103600_devis).
-- =====================================================================

create or replace function public.gestion_chiffrer_devis(
  p_boutique_id     uuid,
  p_numero          text,
  p_prix            jsonb,
  p_frais           bigint,
  p_validite_jours  integer,
  p_note            text,
  p_envoyer         boolean,
  p_version         timestamptz default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_d     public.devis;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_total bigint;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.devis_actif(p_boutique_id) then
    raise exception 'Le module des devis n''est pas actif' using errcode = 'check_violation', hint = 'module';
  end if;
  select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.numero = p_numero for update;
  if not found then
    raise exception 'Devis introuvable' using errcode = 'no_data_found', hint = 'devis';
  end if;
  if p_version is not null and v_d.updated_at <> p_version then
    raise exception 'Le devis a changé entre-temps : il est à jour ci-dessous' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_d.statut not in ('demande', 'envoye') then
    raise exception 'Ce devis n''est plus à chiffrer' using errcode = 'check_violation', hint = 'etat';
  end if;
  if p_prix is null or jsonb_typeof(p_prix) <> 'object'
     or exists (select 1 from jsonb_each(p_prix) e
                 where jsonb_typeof(e.value) not in ('number', 'null')
                    or (jsonb_typeof(e.value) = 'number' and ((e.value)::numeric < 0 or (e.value)::numeric > 100000000000
                                                             or (e.value)::numeric <> trunc((e.value)::numeric)))) then
    raise exception 'Prix illisibles' using errcode = 'check_violation', hint = 'prix';
  end if;
  if exists (select 1 from jsonb_object_keys(p_prix) k
              where k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 or not exists (select 1 from public.devis_lignes l
                                 where l.boutique_id = p_boutique_id and l.devis_id = v_d.id and l.id = k::uuid)) then
    raise exception 'Une ligne n''est pas de ce devis' using errcode = 'check_violation', hint = 'prix';
  end if;
  if p_frais is not null and (p_frais < 0 or p_frais > 100000000) then
    raise exception 'Frais de livraison invalides' using errcode = 'check_violation', hint = 'frais';
  end if;
  if coalesce(p_validite_jours, 15) not between 1 and 90 then
    raise exception 'La validité va de 1 à 90 jours' using errcode = 'check_violation', hint = 'validite';
  end if;
  if char_length(coalesce(v_note, '')) > 1000 then
    raise exception 'Note trop longue (1 000 caractères au plus)' using errcode = 'check_violation', hint = 'note';
  end if;

  update public.devis_lignes l set prix_devis_millimes = (p_prix ->> l.id::text)::bigint
   where l.boutique_id = p_boutique_id and l.devis_id = v_d.id and p_prix ? l.id::text;

  if coalesce(p_envoyer, false) then
    v_total := private.total_devis(p_boutique_id, v_d.id);
    if v_total is null then
      raise exception 'Chiffrez chaque ligne avant d''envoyer' using errcode = 'check_violation', hint = 'incomplet';
    end if;
    if v_total <= 0 then
      raise exception 'Un devis à zéro ne s''envoie pas' using errcode = 'check_violation', hint = 'incomplet';
    end if;
    -- Une ligne à 0 TND ne part pas (revue de Luna, V3) : une faute de
    -- frappe offrait l'article au client, sans un mot.
    if exists (select 1 from public.devis_lignes l
                where l.boutique_id = p_boutique_id and l.devis_id = v_d.id and l.prix_devis_millimes = 0) then
      raise exception 'Une ligne est à 0 TND : donnez-lui un prix avant d''envoyer'
        using errcode = 'check_violation', hint = 'zero';
    end if;
  end if;

  update public.devis set
    frais_livraison_millimes = p_frais, note_boutique = v_note,
    statut = case when coalesce(p_envoyer, false) then 'envoye' else statut end,
    envoye_le = case when coalesce(p_envoyer, false) then now() else envoye_le end,
    envoye_par = case when coalesce(p_envoyer, false) then auth.uid() else envoye_par end,
    valide_jusqu_au = case when coalesce(p_envoyer, false)
                           then (now() at time zone 'Africa/Tunis')::date + coalesce(p_validite_jours, 15) else valide_jusqu_au end
  where boutique_id = p_boutique_id and id = v_d.id;

  if coalesce(p_envoyer, false) then
    perform private.console_trace(auth.uid(), p_boutique_id, 'devis.envoyer', v_d.numero,
      case when v_d.statut = 'envoye' then jsonb_build_object('total', private.total_devis(p_boutique_id, v_d.id)) end,
      jsonb_build_object('total', v_total, 'frais', p_frais, 'validite_jours', coalesce(p_validite_jours, 15)));
  end if;
end;
$$;

