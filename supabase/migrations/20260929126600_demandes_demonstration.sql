-- =====================================================================
-- LES DÉMONSTRATIONS QUI VENDENT — « Vous voulez la même ? »
--
-- Une boutique de démonstration se montre à un commerçant pour lui dire
-- « voilà le site que SkanEcom peut vous créer ». Jusqu'ici rien, sur la
-- démonstration, ne le ramenait vers SkanEcom. Désormais sa vitrine porte
-- un ruban « Boutique de démonstration — vous voulez la même ? » ; le
-- commerçant y laisse le nom de son commerce et son numéro, et la demande
-- arrive dans les prospects de la console (source « site », à contacter,
-- à rappeler aujourd'hui).
--
-- Le serveur seul écrit (public.demonstration_demander) : la boutique doit
-- être une démonstration ; contre les robots, un compte des demandes d'un
-- même visiteur (une empreinte de son adresse, jamais l'adresse) et un
-- plafond à l'heure. Un même numéro qui redemande dans la journée ne crée
-- pas un second prospect.
-- =====================================================================

create table private.demandes_demonstration (
  id        bigint generated always as identity primary key,
  empreinte bytea,
  cree_le   timestamptz not null default now()
);
create index demandes_demonstration_cree_le on private.demandes_demonstration (cree_le);
comment on table private.demandes_demonstration is
  'Le compte des demandes « Vous voulez la même ? » (une ligne par demande, deux jours) : il borne les envois, il ne garde rien de la personne.';

create function public.demonstration_demander(
  p_boutique_id uuid,
  p_commerce    text,
  p_contact     text,
  p_telephone   text,
  p_empreinte   text
)
returns jsonb
language plpgsql
volatile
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
    values (v_commerce, v_contact, v_tel, 'site', 'a_contacter', 'Le rappeler : il a demandé sa boutique',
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

revoke execute on function public.demonstration_demander(uuid, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.demonstration_demander(uuid, text, text, text, text) to service_role;


-- ---------------------------------------------------------------------
-- Le backoffice d'une démonstration le dit : ses commandes sont fictives
-- ---------------------------------------------------------------------
-- public.mes_acces rend aussi « demonstration » : le bandeau du backoffice
-- (« les commandes, les clients et les chiffres sont fictifs ») s'en sert,
-- sans lecture de plus.
drop function public.mes_acces();
create function public.mes_acces()
returns table (boutique_id uuid, slug text, nom text, statut text, role text,
               support_jusqu_a timestamptz, support_motif text, demonstration boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.slug, b.nom, b.statut::text, m.role::text, null::timestamptz, null::text, b.demonstration
  from plateforme.membres m
  join plateforme.boutiques b on b.id = m.boutique_id
  where m.user_id = auth.uid() and m.actif
  union all
  select b.id, b.slug, b.nom, b.statut::text, s.role::text, s.expire_le, s.motif, b.demonstration
  from plateforme.acces_support s
  join plateforme.boutiques b on b.id = s.boutique_id
  where s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()
    and exists (select 1 from plateforme.administrateurs a where a.user_id = s.user_id)
    and not exists (select 1 from plateforme.membres m
                     where m.boutique_id = s.boutique_id and m.user_id = s.user_id and m.actif)
  order by 3;
$$;

comment on function public.mes_acces() is
  'Boutiques du backoffice de l''utilisateur connecté, avec son rôle dans chacune ; un accès support ouvert y figure avec son échéance et son motif. « demonstration » : ses commandes sont fictives, le backoffice le dit.';

revoke execute on function public.mes_acces() from public, anon;
grant  execute on function public.mes_acces() to authenticated, service_role;
