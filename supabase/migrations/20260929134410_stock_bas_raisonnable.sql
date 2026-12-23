-- =====================================================================
-- « Stock bas » veut dire quelque chose
--
-- Alpha, 23/12 : une commerçante entre ses seize premiers articles, deux
-- ou trois pièces par taille, comme toujours. Le soir même, « 34 sous le
-- seuil d'alerte », le catalogue tout en orange, « préparez la commande
-- fournisseur ». L'alerte, à 2 pièces pour tout le monde, ne voulait plus
-- rien dire le jour où une taille se viderait vraiment.
--
-- · Le seuil devient un réglage de la boutique (stock.seuil_alerte, 2 par
--   défaut : rien ne change pour celles qui existent). Une version neuve
--   le prend ; le changer entraîne celles qui l'avaient gardé, pas celles
--   qu'on a réglées à la main.
-- · Une version dont le stock de DÉPART est déjà au seuil ne s'alerte pas
--   de sa propre entrée : deux pièces reçues, l'alerte se pose à une. Elle
--   parlera à la première vente, quand il en restera une.
-- La vitrine lit la même colonne (« Plus que 2 ») : elle ne crie plus, non
-- plus, sur un article qui vient d'arriver.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('stock.seuil_alerte', 'entier', null, '2', 'commande', null, false,
     'Alerte de stock bas',
     'À partir de ce nombre de pièces, une version (une taille, une couleur) passe en « stock bas » et se propose au réassort. Chaque version peut avoir le sien, sur sa fiche. 0 = seulement quand il n''y en a plus.', 43);

create function private.seuil_de_la_boutique(p_boutique_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select least(greatest(coalesce((private.reglage(p_boutique_id, 'stock.seuil_alerte') #>> '{}')::integer, 2), 0), 10000)
$$;
revoke all on function private.seuil_de_la_boutique(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Une version neuve prend le seuil de sa boutique
-- ---------------------------------------------------------------------
create function private.variante_prend_son_seuil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.seuil_alerte_stock is null then
    new.seuil_alerte_stock := private.seuil_de_la_boutique(new.boutique_id);
    -- Née avec son stock (un import) : pas d'alerte sur sa propre entrée. Un jeu de démonstration, semé
    -- hors de toute session, garde les siennes : elles sont là pour être montrées.
    if auth.role() is not null and new.stock between 1 and new.seuil_alerte_stock then
      new.seuil_alerte_stock := new.stock - 1;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.variante_prend_son_seuil() from public, anon, authenticated;

alter table public.variantes alter column seuil_alerte_stock drop default;
create trigger variantes_seuil
  before insert on public.variantes
  for each row execute function private.variante_prend_son_seuil();

-- ---------------------------------------------------------------------
-- Le premier stock reçu ne déclenche pas l'alerte
-- ---------------------------------------------------------------------
create function private.premier_stock_sans_alerte()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Le tout premier mouvement d'une version, et son seuil celui de la boutique : personne ne l'a réglé pour elle.
  if new.delta > 0 and new.motif in ('reception', 'correction') and new.stock_apres = new.delta
     and not exists (select 1 from public.stock_mouvements m
                      where m.boutique_id = new.boutique_id and m.variante_id = new.variante_id and m.id <> new.id) then
    update public.variantes v
       set seuil_alerte_stock = new.stock_apres - 1
     where v.boutique_id = new.boutique_id and v.id = new.variante_id
       and v.seuil_alerte_stock >= new.stock_apres
       and v.seuil_alerte_stock = private.seuil_de_la_boutique(new.boutique_id);
  end if;
  return null;
end;
$$;
revoke all on function private.premier_stock_sans_alerte() from public, anon, authenticated;

create trigger stock_mouvements_premier_stock
  after insert on public.stock_mouvements
  for each row when (new.delta > 0 and new.commentaire is distinct from 'Stock initial')
  execute function private.premier_stock_sans_alerte();

-- ---------------------------------------------------------------------
-- Le réglage change : celles qui l'avaient gardé suivent
-- ---------------------------------------------------------------------
create function private.seuil_de_la_boutique_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_defaut   jsonb := (select c.defaut from plateforme.reglages_catalogue c where c.cle = 'stock.seuil_alerte');
  v_avant    integer;
  v_apres    integer;
  v_boutique uuid := coalesce(new.boutique_id, old.boutique_id);
begin
  v_avant := ((case when tg_op = 'INSERT' then v_defaut else old.valeur end) #>> '{}')::integer;
  v_apres := ((case when tg_op = 'DELETE' then v_defaut else new.valeur end) #>> '{}')::integer;
  if v_apres not between 0 and 1000 then
    raise exception 'L''alerte de stock va de 0 à 1 000 pièces' using errcode = 'check_violation', hint = 'limite';
  end if;
  if v_avant is distinct from v_apres then
    update public.variantes v set seuil_alerte_stock = v_apres
     where v.boutique_id = v_boutique and v.seuil_alerte_stock = v_avant;
  end if;
  return null;
end;
$$;
revoke all on function private.seuil_de_la_boutique_change() from public, anon, authenticated;

create trigger reglages_seuil_stock
  after insert or update of valeur on public.reglages
  for each row when (new.cle = 'stock.seuil_alerte') execute function private.seuil_de_la_boutique_change();
create trigger reglages_seuil_stock_retire
  after delete on public.reglages
  for each row when (old.cle = 'stock.seuil_alerte') execute function private.seuil_de_la_boutique_change();

-- ---------------------------------------------------------------------
-- L'import d'un fichier (…134220) posait 2 à chaque version neuve : le
-- lendemain d'un import de petites quantités, tout le catalogue était en
-- « stock bas ». Sans colonne « Alerte sous », il laisse la règle d'ici.
-- ---------------------------------------------------------------------
do $$
declare
  v_def  text := pg_catalog.pg_get_functiondef('private.import_appliquer(uuid, uuid, jsonb)'::regprocedure);
  v_neuf text := replace(v_def, 'coalesce(l.seuil, 2)', 'l.seuil');
begin
  if v_neuf = v_def then
    raise exception 'private.import_appliquer : le seuil par défaut est introuvable';
  end if;
  execute v_neuf;
end;
$$;
