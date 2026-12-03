-- =====================================================================
-- SkanEcom · une boutique fermée laisse suivre ses commandes
--             (revue de Luna, doc. 6, S3, 03/12)
-- =====================================================================
-- Une boutique suspendue ou fermée répondait « Boutique fermée » partout,
-- /suivi et /compte compris : un client qui attend son colis payé à la
-- livraison ne savait plus où il en était, ni qui appeler.
--   · public.boutique_non_servie : pour la page « fermée », le nom, le
--     statut, le téléphone, le WhatsApp et l'e-mail de la boutique (ceux que
--     sa vitrine affichait), et s'il reste des commandes en cours ;
--   · suivre_commande répond aussi pour une boutique suspendue ou fermée
--     (le numéro et le téléphone de la commande, la même limite d'essais).
-- =====================================================================

create function public.boutique_non_servie(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut::text,
    'telephone', nullif(btrim(coalesce(private.reglage(b.id, 'contact.telephone') #>> '{}', '')), ''),
    'whatsapp', nullif(btrim(coalesce(private.reglage(b.id, 'contact.whatsapp') #>> '{}', '')), ''),
    'email', nullif(btrim(coalesce(private.reglage(b.id, 'legal.email') #>> '{}', '')), ''),
    'en_cours', exists (select 1 from public.commandes c
                          where c.boutique_id = b.id and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')))
    from plateforme.boutiques b
   where b.slug = lower(btrim(p_slug)) and b.statut in ('suspendue', 'fermee');
$$;

comment on function public.boutique_non_servie(text) is
  'La page d''une boutique suspendue ou fermée : de quoi la joindre, et s''il reste des commandes à suivre.';
revoke execute on function public.boutique_non_servie(text) from public;
grant  execute on function public.boutique_non_servie(text) to anon, authenticated, service_role;

create or replace function public.suivre_commande(p_boutique_id uuid, p_numero text, p_telephone text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_saisi  text := upper(regexp_replace(coalesce(p_numero, ''), '[^A-Za-z0-9]', '', 'g'));
  v_tel    text := private.telephone_tunisien(p_telephone);
  v_depuis timestamptz := now() - interval '1 hour';
  v_id     uuid;
begin
  -- Ouverte, suspendue ou fermée : une commande passée se suit toujours (revue de Luna, doc. 6, S3).
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut in ('active', 'suspendue', 'fermee')) then
    raise exception 'Boutique introuvable' using errcode = 'check_violation', hint = 'boutique';
  end if;
  if v_saisi = '' or char_length(v_saisi) > 40 or v_tel is null then
    raise exception 'Le numéro de la commande et le téléphone qui l''a passée sont attendus' using errcode = 'check_violation', hint = 'saisie';
  end if;
  if (select count(*) from private.essais_suivi e
       where e.boutique_id = p_boutique_id and e.cle = 'numero:' || v_saisi and e.le > v_depuis) >= 5
     or (select count(*) from private.essais_suivi e
          where e.boutique_id = p_boutique_id and e.cle = 'tel:' || v_tel and e.le > v_depuis) >= 10 then
    raise exception 'Trop d''essais : réessayez dans une heure, ou appelez la boutique' using errcode = 'check_violation', hint = 'essais';
  end if;

  select c.id into v_id
    from public.commandes c
   where c.boutique_id = p_boutique_id
     and c.contact_telephone = v_tel
     and (upper(regexp_replace(c.numero, '[^A-Za-z0-9]', '', 'g')) = v_saisi
          or (v_saisi ~ '^[0-9]{1,6}$' and ltrim(split_part(c.numero, '-', 3), '0') = ltrim(v_saisi, '0')))
   order by c.created_at desc
   limit 1;

  if v_id is null then
    delete from private.essais_suivi e where e.le < now() - interval '1 day';
    insert into private.essais_suivi (boutique_id, cle)
    values (p_boutique_id, 'numero:' || v_saisi), (p_boutique_id, 'tel:' || v_tel);
    return null;
  end if;
  return private.commande_pour_acheteur(p_boutique_id, v_id);
end;
$$;
