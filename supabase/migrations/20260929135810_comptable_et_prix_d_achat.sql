-- =====================================================================
-- La comptabilité et les prix d'achat : la boutique choisit (alpha, Mourad N084)
-- =====================================================================
-- Le rôle Comptabilité s'annonce « sans voir ni les prix d'achat, ni les
-- marges ». Mais « Stock à une date » et son tableur les lui donnaient tous,
-- article par article. L'inventaire de fin d'année au prix d'achat est pourtant
-- ce que demande un comptable : c'est à la direction de l'ouvrir.
--
-- Un réglage, éteint d'office. Éteint, la comptabilité a les pièces et leur prix
-- de vente, et l'écran lui dit à qui demander. Allumé, elle lit les prix d'achat
-- et les marges partout où ils se lisent sans rien changer : le stock à une date,
-- le mois en argent, la marge d'une commande, l'écran Marges. Les prix d'achat du
-- catalogue, eux, ne se saisissent toujours que par la direction.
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

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('equipe.comptable_achats', 'booleen', null, 'false', 'commande', null, false, 'La comptabilité voit les prix d''achat et les marges',
   'Oui = le rôle Comptabilité lit la valeur du stock au prix d''achat (Stock à une date, et son tableur), les achats du mois et les marges, sans pouvoir les changer. Non = ils restent à la direction ; la comptabilité a les pièces et leur prix de vente.', 48);

create function private.comptable_lit_achats(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.reglage(p_boutique_id, 'equipe.comptable_achats') #>> '{}')::boolean, false);
$$;
revoke execute on function private.comptable_lit_achats(uuid) from public, anon, authenticated, service_role;

-- Qui lit les prix d'achat et les marges, quand la boutique les suit : la direction, et la comptabilité si c'est réglé.
create function private.achats_lisibles(p_boutique_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.achats_actif(p_boutique_id)
     and (private.est_membre(p_boutique_id, '{proprietaire,admin}')
          or (private.est_membre(p_boutique_id, '{comptable}') and private.comptable_lit_achats(p_boutique_id)));
end;
$$;
revoke execute on function private.achats_lisibles(uuid) from public, anon, authenticated, service_role;

-- La lecture seule de ce que private.achats_exige ouvre à la direction ; le refus, c'est elle qui le dit.
create function private.achats_lus_exige(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.achats_lisibles(p_boutique_id) then perform private.achats_exige(p_boutique_id); end if;
end;
$$;
revoke execute on function private.achats_lus_exige(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_achats_etat(uuid)',
  $a$private.achats_actif(p_boutique_id) and private.est_membre(p_boutique_id, '{proprietaire,admin}'))$a$, $b$private.achats_lisibles(p_boutique_id))$b$);
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$v_achats := private.achats_actif(p_boutique_id) and private.est_membre(p_boutique_id, '{proprietaire,admin}');$a$, $b$v_achats := private.achats_lisibles(p_boutique_id);$b$);
select pg_temp.retouche('public.gestion_marges(uuid)', $a$perform private.achats_exige(p_boutique_id);$a$, $b$perform private.achats_lus_exige(p_boutique_id);$b$);
select pg_temp.retouche('public.gestion_marge_commande(uuid, text)', $a$perform private.achats_exige(p_boutique_id);$a$, $b$perform private.achats_lus_exige(p_boutique_id);$b$);
select pg_temp.retouche('public.gestion_stock_au(uuid, date, uuid)',
  $a$v_achats := private.achats_actif(p_boutique_id);$a$, $b$v_achats := private.achats_lisibles(p_boutique_id);$b$,
  -- (suivis, mais pas pour ce rôle : l'écran le dit)
  $a$'le', p_le, 'achats', v_achats,$a$, $b$'le', p_le, 'achats', v_achats, 'achats_reserves', not v_achats and private.achats_actif(p_boutique_id),$b$);
select pg_temp.retouche('public.gestion_export_stock_au(uuid, date, uuid)',
  $a$v_achats := private.achats_actif(p_boutique_id);$a$, $b$v_achats := private.achats_lisibles(p_boutique_id);$b$);

-- Le menu d'une comptabilité qui lit les marges les lui montre.
drop function public.mes_acces();
create function public.mes_acces()
returns table (boutique_id uuid, slug text, nom text, statut text, role text, support_jusqu_a timestamptz, support_motif text, demonstration boolean, restreint boolean, plusieurs_lieux boolean, lieu_id uuid, lieu text, lit_achats boolean)
language sql
stable
security definer
set search_path = ''
as $$
  -- restreint : la préparation d'une boutique qui l'a limitée aux commandes, au catalogue et au stock.
  -- plusieurs_lieux : son stock est rangé en deux lieux au moins (les rôles de magasin s'y proposent).
  -- lieu : le seul où travaille cette personne (null : tous).
  -- lit_achats : la comptabilité d'une boutique qui lui a ouvert les prix d'achat et les marges.
  select b.id, b.slug, b.nom, b.statut::text, m.role::text, null::timestamptz, null::text, b.demonstration,
         m.role = 'preparateur' and private.preparation_restreinte(b.id), private.choix_lieux(b.id) is not null,
         l.id, l.nom, m.role = 'comptable' and private.comptable_lit_achats(b.id) and private.achats_actif(b.id)
  from plateforme.membres m
  join plateforme.boutiques b on b.id = m.boutique_id
  left join public.lieux_stock l on l.boutique_id = b.id and l.id = m.lieu_id and m.role::text = any (private.roles_dexecution()) and private.lieux_actifs(b.id)
  where m.user_id = auth.uid() and m.actif
  union all
  select b.id, b.slug, b.nom, b.statut::text, s.role::text, s.expire_le, s.motif, b.demonstration, false, private.choix_lieux(b.id) is not null, null, null, false
  from plateforme.acces_support s
  join plateforme.boutiques b on b.id = s.boutique_id
  where s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()
    and exists (select 1 from plateforme.administrateurs a where a.user_id = s.user_id)
    and not exists (select 1 from plateforme.membres m
                     where m.boutique_id = s.boutique_id and m.user_id = s.user_id and m.actif)
  order by 3;
$$;
revoke execute on function public.mes_acces() from public, anon;
grant execute on function public.mes_acces() to authenticated, service_role;
