-- =====================================================================
-- UNE DEMANDE DE SAV PAR E-MAIL, ET LE JOUR DE L'OUVERTURE (bêta, Slim S011, S006)
-- =====================================================================
-- 1. « Aussi par e-mail » (commande.courriel_equipe) prévenait d'une
--    commande, d'un devis, d'un compte pro, d'un colis en retard, mais pas
--    d'une assiette arrivée cassée : le message le plus urgent de tous.
--    La demande de SAV entre dans la même file.
-- 2. Une boutique s'ouvrait au public sans que personne ne le dise à son
--    propriétaire. La base retient quand : `ouverte_le`, la première fois
--    que tout le monde la voit (ouverte, sans page d'attente).
--    « Aujourd'hui » le fête ; l'e-mail, c'est la console qui l'envoie.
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
-- 1. La demande de SAV
-- ---------------------------------------------------------------------
alter table public.courriels_equipe drop constraint courriels_equipe_genre_check;
alter table public.courriels_equipe add constraint courriels_equipe_genre_check
  check (genre in ('compte_pro', 'devis', 'devis_reponse', 'sav'));
create trigger sav_demandes_previent_equipe after insert on public.sav_demandes
  for each row when (new.statut = 'nouvelle') execute function private.previent_equipe('sav');

select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
$a$       where d.id = v_e.cible and d.statut = 'refuse';
    else$a$,
$b$       where d.id = v_e.cible and d.statut = 'refuse';
    elsif v_e.genre = 'sav' then
      -- Déjà prise en charge : quelqu'un l'a vue.
      select jsonb_build_object('numero', s.numero, 'message', s.description, 'client_id', s.client_id,
                                'nom', coalesce(private.nom_du_client(c), k.contact_nom), 'telephone', coalesce(k.contact_telephone, c.telephone),
                                'commande', k.numero, 'photos', cardinality(s.photos),
                                'lignes', jsonb_build_array(jsonb_build_object('nom', s.produit_nom, 'detail', s.variante_libelle, 'quantite', s.quantite)))
        into v_d
        from public.sav_demandes s
        join public.clients c on c.id = s.client_id
        join public.commandes k on k.boutique_id = s.boutique_id and k.id = s.commande_id
       where s.id = v_e.cible and s.statut = 'nouvelle';
    else$b$);

-- ---------------------------------------------------------------------
-- 2. Le jour où elle ouvre au public
-- ---------------------------------------------------------------------
alter table plateforme.boutiques add column ouverte_le timestamptz;
comment on column plateforme.boutiques.ouverte_le is 'La première fois que tout le monde l''a vue : ouverte, sans page d''attente. Ne bouge plus ensuite.';
-- Celles d'avant : ouvertes depuis longtemps, sans jour exact ; rien à fêter.
update plateforme.boutiques b set ouverte_le = b.created_at
 where b.statut <> 'en_preparation' and not exists (select 1 from plateforme.maintenances m where m.boutique_id = b.id);

create function private.boutique_ouvre()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'maintenances' then
    -- Sa page d'attente se lève.
    update plateforme.boutiques b set ouverte_le = now()
     where b.id = old.boutique_id and b.statut = 'active' and b.ouverte_le is null;
    return null;
  end if;
  if new.statut = 'active' and new.ouverte_le is null
     and not exists (select 1 from plateforme.maintenances m where m.boutique_id = new.id) then
    -- Née ouverte (une démonstration, un jeu d'essai) : pas d'ouverture à fêter.
    new.ouverte_le := case when tg_op = 'INSERT' then new.created_at else now() end;
  end if;
  return new;
end;
$$;
revoke execute on function private.boutique_ouvre() from public;
create trigger boutiques_ouvre before insert or update of statut on plateforme.boutiques
  for each row execute function private.boutique_ouvre();
create trigger maintenances_boutique_ouvre after delete on plateforme.maintenances
  for each row execute function private.boutique_ouvre();

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
$a$    'jour', v_jour,
    'direction', v_direction,$a$,
$b$    'jour', v_jour,
    'direction', v_direction,
    -- Ouverte au public depuis peu : la page le fête (null : pas encore, ou il y a longtemps).
    'ouverte_le', (select b.ouverte_le from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active' and b.ouverte_le > b.created_at and b.ouverte_le > now() - interval '3 days'),$b$);
