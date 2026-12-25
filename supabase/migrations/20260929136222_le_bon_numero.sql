-- =====================================================================
-- Le bon numéro à appeler (alpha, Nadia N097). Ines a un compte, et une
-- faute de frappe dans son numéro : Nadia le corrige sur sa commande, au
-- téléphone. La fiche de la cliente montre bien les deux numéros, mais
-- « Appeler » et « WhatsApp » prennent toujours le faux : le prochain
-- message part chez un inconnu. La boutique ne peut pas corriger la fiche
-- elle-même (c'est avec ce numéro qu'Ines se connecte), donc il restait
-- faux partout où l'on part de la cliente : sa fiche, le SAV, ses devis,
-- ce qu'elle doit, son compte professionnel.
--
-- Un seul endroit décide : private.telephone_a_appeler. Le bon numéro est
-- le dernier donné. Celui d'une commande, ou celui de la fiche si elle a
-- changé depuis. Une commande précise, elle, garde le sien : le livreur
-- appelle le numéro laissé pour ce colis.
--
-- Là où le numéro ne sert qu'à joindre le client, la même clé porte
-- maintenant le bon. Sur sa fiche et dans la liste des clients, où l'on
-- lit aussi le numéro de la fiche, une clé de plus : telephone_appel.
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
-- 1 · Quand chaque numéro a été donné
-- ---------------------------------------------------------------------
alter table public.clients add column telephone_le timestamptz;
comment on column public.clients.telephone_le is 'Depuis quand la fiche porte ce numéro : vide, depuis sa création.';
alter table public.commandes add column contact_telephone_le timestamptz;
comment on column public.commandes.contact_telephone_le is 'Quand le numéro de cette commande a été corrigé : vide, il date de la commande.';

create function private.date_le_numero()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.telephone_le := now();
  return new;
end;
$$;
revoke all on function private.date_le_numero() from public, anon, authenticated;
create trigger clients_date_le_numero before update of telephone on public.clients
  for each row when (old.telephone is distinct from new.telephone) execute function private.date_le_numero();

-- Les fiches que la boutique a corrigées avant ce jour : le journal dit quand.
update public.clients cl set telephone_le = j.le
  from (select ja.boutique_id, ja.apres ->> 'telephone' as telephone, max(ja.at) as le
          from plateforme.journal_audit ja
         where ja.action = 'client.modifier' and ja.apres ->> 'telephone' is distinct from ja.avant ->> 'telephone'
         group by 1, 2) j
 where j.boutique_id = cl.boutique_id and j.telephone = cl.telephone;

select pg_temp.retouche('private.change_telephone(public.commandes, text, boolean)',
  $a$update public.commandes set contact_telephone = p_telephone where$a$, $b$update public.commandes set contact_telephone = p_telephone, contact_telephone_le = now() where$b$);

-- ---------------------------------------------------------------------
-- 2 · Le numéro à appeler
-- ---------------------------------------------------------------------
create function private.telephone_a_appeler(p_client public.clients)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select d.telephone
       from (select c.contact_telephone as telephone, coalesce(c.contact_telephone_le, c.created_at) as le
               from public.commandes c
              where c.boutique_id = (p_client).boutique_id and c.client_id = (p_client).id and nullif(c.contact_telephone, '') is not null
                -- (un échange recopie le numéro de sa commande : il ne donne rien de neuf, sauf corrigé depuis)
                and (c.echange_de is null or c.contact_telephone_le is not null)
              order by 2 desc limit 1) d
      where d.le >= coalesce((p_client).telephone_le, (p_client).created_at)),
    (p_client).telephone);
$$;
comment on function private.telephone_a_appeler(public.clients) is
  'Le numéro où joindre un client : le dernier donné, sur une commande ou sur sa fiche. Le seul endroit qui en décide.';
revoke all on function private.telephone_a_appeler(public.clients) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3 · Sa fiche, la liste des clients, une nouvelle commande : une clé de plus
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$'telephone', v_cl.telephone, 'email', v_cl.email,$a$, $b$'telephone', v_cl.telephone, 'telephone_appel', private.telephone_a_appeler(v_cl), 'email', v_cl.email,$b$);
select pg_temp.retouche('public.gestion_liste_clients(uuid, text, text, integer, integer)',
  $a$'telephone', f.telephone, 'autre_telephone',$a$,
  $b$'telephone', f.telephone, 'telephone_appel', (select private.telephone_a_appeler(x) from public.clients x where x.boutique_id = f.boutique_id and x.id = f.id), 'autre_telephone',$b$);
select pg_temp.retouche('public.gestion_saisie_client(uuid, text)',
  $a$'telephone', v_tel, 'email', v_client.email,$a$, $b$'telephone', v_tel, 'telephone_appel', private.telephone_a_appeler(v_client), 'email', v_client.email,$b$);

-- ---------------------------------------------------------------------
-- 4 · Partout où le numéro ne sert qu'à le joindre : le bon, tout de suite
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$'telephone', cl.telephone,$a$, $b$'telephone', private.telephone_a_appeler(cl),$b$);
select pg_temp.retouche('public.gestion_liste_sav(uuid, text, integer, integer)',
  $a$coalesce(cl.telephone, c.contact_telephone)$a$, $b$coalesce(private.telephone_a_appeler(cl), c.contact_telephone)$b$);
select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $a$coalesce(max(cl.telephone), max(d.contact_telephone))$a$, $b$coalesce(max(private.telephone_a_appeler(cl)), max(d.contact_telephone))$b$);
select pg_temp.retouche('public.gestion_devis(uuid, text)',
  $a$'telephone', cl.telephone, 'commandes', cl.nb_commandes$a$, $b$'telephone', private.telephone_a_appeler(cl), 'commandes', cl.nb_commandes$b$);
-- (la commande faite depuis un devis reprend ce numéro : elle ne recopie plus la faute de frappe)
select pg_temp.retouche('public.devis_par_lien(uuid, text)',
  $a$'telephone', cl.telephone, 'email', cl.email)$a$, $b$'telephone', private.telephone_a_appeler(cl), 'email', cl.email)$b$);
select pg_temp.retouche('public.devis_courriel(uuid, text)',
  $a$'telephone', cl.telephone,$a$, $b$'telephone', private.telephone_a_appeler(cl),$b$);
select pg_temp.retouche('public.gestion_liste_devis(uuid, text, integer, integer)',
  $a$'telephone', cl.telephone)$a$, $b$'telephone', private.telephone_a_appeler(cl))$b$);
select pg_temp.retouche('public.gestion_liste_avis(uuid, text, integer, integer)',
  $a$'telephone', cl.telephone)$a$, $b$'telephone', private.telephone_a_appeler(cl))$b$);
select pg_temp.retouche('public.gestion_comptes_pro(uuid, text, integer, integer)',
  $a$'telephone', cl.telephone,$a$, $b$'telephone', private.telephone_a_appeler(cl),$b$);
select pg_temp.retouche('public.gestion_ouvrir_compte_pro(uuid, jsonb, text)',
  $a$'telephone', v_c.telephone, 'email'$a$, $b$'telephone', private.telephone_a_appeler(v_c), 'email'$b$);
select pg_temp.retouche('public.compte_pro_reponse(uuid, uuid)',
  $a$'sms' then cl.telephone end$a$, $b$'sms' then private.telephone_a_appeler(cl) end$b$);
select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
  $a$'telephone', c.telephone,
$a$, $b$'telephone', private.telephone_a_appeler(c),
$b$,
  $a$'telephone', c.telephone)$a$, $b$'telephone', private.telephone_a_appeler(c))$b$,
  $a$coalesce(k.contact_telephone, c.telephone)$a$, $b$coalesce(private.telephone_a_appeler(c), k.contact_telephone)$b$,
  $a$'contact', c.nom, 'telephone', c.telephone,$a$, $b$'contact', c.nom, 'telephone', private.telephone_a_appeler(c),$b$);
