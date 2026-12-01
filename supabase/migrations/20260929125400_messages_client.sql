-- ============================================================================
-- LES MESSAGES AU CLIENT — par SMS ou par WhatsApp, à chaque étape
--
-- Joué le 30/11 : le client tunisien lit ses SMS (et WhatsApp), pas ses
-- e-mails. Réglage commande.messages_client : « aucun » (par défaut),
-- « sms » ou « whatsapp ». À chaque étape (reçue, confirmée, expédiée,
-- livrée, annulée), un message court part au numéro de la commande — jamais
-- pour une vente au comptoir.
--
-- Comme les e-mails de commande : un déclencheur met le message dans une
-- file (public.messages_commandes), l'application la vide (clé de service)
-- et écrit le texte au moment de partir. WhatsApp exige des modèles validés
-- par Meta et une clé (secret WHATSAPP_ENVOI) : sans elle, le message reste
-- noté « pas de clé » et l'écran Réglages le dit.
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.messages_client', 'choix', '["aucun", "sms", "whatsapp"]', '"aucun"', 'commande', null, false,
     'Messages au client',
     'aucun = rien ne part (le suivi reste sur la vitrine, et les e-mails si vous les avez allumés). sms = un SMS à chaque étape de la commande. whatsapp = un message WhatsApp (modèles validés par Meta et clé de la boutique nécessaires).', 8);

create table public.messages_commandes (
  id             bigint generated always as identity primary key,
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id    uuid not null,
  evenement      text not null check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee')),
  canal          text not null check (canal in ('sms', 'whatsapp')),
  etat           text not null default 'a_envoyer' check (etat in ('a_envoyer', 'fait', 'refuse', 'sans_numero')),
  essais         integer not null default 0 check (essais >= 0),
  prochain_essai timestamptz not null default now(),
  erreur         text check (char_length(erreur) <= 600),
  cree_le        timestamptz not null default now(),
  fait_le        timestamptz,
  unique (commande_id, evenement),
  unique (boutique_id, id),
  foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade
);
create index messages_commandes_file_idx on public.messages_commandes (etat, prochain_essai);
create trigger messages_commandes_boutique_immuable before update of boutique_id on public.messages_commandes
  for each row execute function private.boutique_immuable();
alter table public.messages_commandes enable row level security;
revoke insert, update, delete, truncate on public.messages_commandes from anon, authenticated;
comment on table public.messages_commandes is
  'Les SMS / messages WhatsApp de commande à envoyer au client (réglage commande.messages_client) : remplie par un déclencheur, vidée par l''application.';

create function private.messages_suivre_commande()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canal text := coalesce(private.reglage(new.boutique_id, 'commande.messages_client') #>> '{}', 'aucun');
  v_evenement text;
begin
  if tg_op = 'UPDATE' and new.statut = old.statut then
    return new;
  end if;
  if new.sur_place or v_canal not in ('sms', 'whatsapp') then
    return new;
  end if;
  v_evenement := case new.statut::text
    when 'recue' then 'recue' when 'a_arbitrer' then 'recue' when 'confirmee' then 'confirmee'
    when 'expediee' then 'expediee' when 'livree' then 'livree' when 'annulee' then 'annulee' end;
  if v_evenement is not null then
    insert into public.messages_commandes (boutique_id, commande_id, evenement, canal)
    values (new.boutique_id, new.id, v_evenement, v_canal)
    on conflict (commande_id, evenement) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function private.messages_suivre_commande() from public, anon, authenticated;
create trigger commandes_messages after insert or update of statut on public.commandes
  for each row execute function private.messages_suivre_commande();

-- Prend jusqu'à p_limite messages dus, les réserve deux minutes, rend de quoi les écrire.
create function public.messages_commandes_file(p_boutique_id uuid default null, p_limite integer default 10)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_m      public.messages_commandes;
  v_c      public.commandes;
  v_sortie jsonb := '[]'::jsonb;
begin
  for v_m in
    select * from public.messages_commandes m
     where m.etat = 'a_envoyer' and m.prochain_essai <= now()
       and (p_boutique_id is null or m.boutique_id = p_boutique_id)
     order by m.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
    select * into v_c from public.commandes c where c.id = v_m.commande_id;
    if coalesce(v_c.contact_telephone, '') !~ '^\+?[0-9 ]{8,16}$' then
      update public.messages_commandes set etat = 'sans_numero', fait_le = now() where id = v_m.id;
      continue;
    end if;
    update public.messages_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_m.id;
    v_sortie := v_sortie || jsonb_build_object(
      'id', v_m.id, 'evenement', v_m.evenement, 'canal', v_m.canal, 'a', v_c.contact_telephone,
      'boutique', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom,
                                             'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal limit 1))
                     from plateforme.boutiques b where b.id = v_m.boutique_id),
      'commande', jsonb_build_object('numero', v_c.numero, 'contact_nom', v_c.contact_nom, 'total_millimes', v_c.total_millimes,
                                     'mode_paiement', v_c.mode_paiement, 'mode_livraison', v_c.mode_livraison,
                                     'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi));
  end loop;
  return v_sortie;
end;
$$;
revoke execute on function public.messages_commandes_file(uuid, integer) from public, anon, authenticated;
grant  execute on function public.messages_commandes_file(uuid, integer) to service_role;

create function public.messages_commandes_noter(p_id bigint, p_ok boolean, p_erreur text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.messages_commandes m
     set etat = case when p_ok then 'fait' when m.essais >= 5 then 'refuse' else 'a_envoyer' end,
         fait_le = case when p_ok or m.essais >= 5 then now() end,
         erreur = case when p_ok then null else left(p_erreur, 600) end,
         prochain_essai = case when p_ok then m.prochain_essai else now() + make_interval(mins => 5 * m.essais) end
   where m.id = p_id;
end;
$$;
revoke execute on function public.messages_commandes_noter(bigint, boolean, text) from public, anon, authenticated;
grant  execute on function public.messages_commandes_noter(bigint, boolean, text) to service_role;

-- Ce que la fiche d'une commande montre : les messages partis (ou pas) au client.
create function public.gestion_messages_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('evenement', m.evenement, 'canal', m.canal, 'etat', m.etat, 'le', coalesce(m.fait_le, m.cree_le),
                                        'erreur', m.erreur) order by m.id)
      from public.messages_commandes m join public.commandes c on c.id = m.commande_id
     where m.boutique_id = p_boutique_id and c.numero = p_numero), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_messages_commande(uuid, text) from public, anon;
grant execute on function public.gestion_messages_commande(uuid, text) to authenticated;
