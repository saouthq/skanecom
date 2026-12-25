-- =====================================================================
-- Les horaires du ramadan, de l'été, d'une semaine d'inventaire
--
-- Ils s'écrivaient en trois endroits (Contact, Retrait en magasin, chaque
-- lieu), et rien ne le disait : la page Contact de Mourad montrait « 8 h à
-- 15 h, puis 20 h à 22 h » et, dessous, « 7 h 30 à 18 h » pour Sfax et
-- « 8 h à 17 h 30 » pour Gabès (alpha, Mourad N095, clients N078). Et rien
-- n'aurait remis les anciens après l'Aïd.
--
-- Une période s'écrit UNE fois pour la boutique : du…, au…, les horaires.
-- Entre ces deux jours (compris, heure de Tunis), elle remplace les horaires
-- partout où la vitrine en montre ; après, les horaires habituels, qui n'ont
-- pas bougé, reviennent seuls. Un magasin peut avoir les siens pour cette
-- période-là ; ils ne valent pas pour la suivante (`horaires_periode_jusquau`).
-- Sans période, rien ne change.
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
  ('contact.periode_du', 'texte', null, '""', 'vitrine', null, true, 'Horaires d''une période : premier jour',
   'Le premier jour où vos horaires changent (ramadan, été, inventaire), AAAA-MM-JJ.', 43),
  ('contact.periode_au', 'texte', null, '""', 'vitrine', null, true, 'Horaires d''une période : dernier jour',
   'Le dernier jour, compris. Le lendemain, vos horaires habituels reviennent seuls.', 43),
  ('contact.periode_horaires', 'texte', null, '""', 'vitrine', null, true, 'Horaires d''une période',
   'Entre ces deux jours, ces horaires remplacent les autres partout : la page Contact, le pied de page, le retrait en magasin, les messages d''une commande à retirer.', 43);

create function private.valide_reglages_periode()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v text := btrim(coalesce(new.valeur #>> '{}', ''));
begin
  if v = '' then return new; end if;
  if new.cle in ('contact.periode_du', 'contact.periode_au') and private.jour_ecrit(v) is null then
    raise exception 'Horaires d''une période : choisissez un jour du calendrier' using errcode = 'check_violation', hint = 'periode';
  end if;
  if new.cle = 'contact.periode_horaires' and char_length(v) not between 2 and 160 then
    raise exception 'Horaires d''une période : de 2 à 160 caractères' using errcode = 'check_violation', hint = 'limite';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_periode() from public, anon, authenticated, service_role;

create trigger reglages_periode_horaires
  before insert or update on public.reglages
  for each row when (new.cle in ('contact.periode_du', 'contact.periode_au', 'contact.periode_horaires'))
  execute function private.valide_reglages_periode();

-- Ce que ce magasin fait pendant la période en cours ; il ne vaut que pour elle (son dernier jour au moment de l'écrire).
alter table public.lieux_stock
  add column horaires_periode text,
  add column horaires_periode_jusquau date,
  add constraint lieux_stock_horaires_periode check (char_length(horaires_periode) between 2 and 160),
  add constraint lieux_stock_periode_datee check ((horaires_periode is null) = (horaires_periode_jusquau is null));
comment on column public.lieux_stock.horaires_periode is
  'Les horaires de ce magasin pendant la période posée dans les réglages (contact.periode_*), s''ils diffèrent de ceux de la boutique.';

-- La période que la boutique a posée, passée, en cours ou à venir ; null si elle n'en a pas, ou à moitié.
create function private.periode_horaires(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_du    date := private.jour_ecrit(private.reglage(p_boutique_id, 'contact.periode_du') #>> '{}');
  v_au    date := private.jour_ecrit(private.reglage(p_boutique_id, 'contact.periode_au') #>> '{}');
  v_texte text := nullif(btrim(private.reglage(p_boutique_id, 'contact.periode_horaires') #>> '{}'), '');
begin
  if v_du is null or v_au is null or v_au < v_du or v_texte is null then return null; end if;
  return jsonb_build_object('du', v_du, 'au', v_au, 'texte', v_texte);
end;
$$;
revoke execute on function private.periode_horaires(uuid) from public, anon, authenticated, service_role;

-- Les horaires à montrer aujourd'hui : ceux de la période (ceux du magasin d'abord), avec leur dernier jour ; sinon les
-- habituels. La même phrase que src/lib/horaires.ts.
create function private.horaires_du_jour(p_boutique_id uuid, p_habituels text, p_du_lieu text default null, p_du_lieu_jusquau date default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_periode jsonb := private.periode_horaires(p_boutique_id);
  v_jour    date := (now() at time zone 'Africa/Tunis')::date;
  v_au      date := (v_periode ->> 'au')::date;
begin
  if v_periode is null or v_jour not between (v_periode ->> 'du')::date and v_au then
    return p_habituels;
  end if;
  return case when p_du_lieu_jusquau >= (v_periode ->> 'du')::date then p_du_lieu else v_periode ->> 'texte' end
      || ', jusqu''au ' || case extract(day from v_au) when 1 then '1er' else extract(day from v_au)::text end || ' '
      || ('{janvier,février,mars,avril,mai,juin,juillet,août,septembre,octobre,novembre,décembre}'::text[])[extract(month from v_au)::integer];
end;
$$;
revoke execute on function private.horaires_du_jour(uuid, text, text, date) from public, anon, authenticated, service_role;

-- Un magasin tel qu'on le montre aujourd'hui.
select pg_temp.retouche('private.magasin_du_lieu(public.lieux_stock)',
  $a$'horaires', p_l.horaires,$a$,
  $b$'horaires', private.horaires_du_jour(p_l.boutique_id, p_l.horaires, p_l.horaires_periode, p_l.horaires_periode_jusquau),$b$);

-- Celui des réglages : `private.magasin` reste ce qui est écrit (on le recopie dans un lieu) ; ici, ce que le client lit.
create function private.magasin_du_jour(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m jsonb := private.magasin(p_boutique_id);
begin
  return v_m || jsonb_build_object('horaires', private.horaires_du_jour(p_boutique_id, v_m ->> 'horaires'));
end;
$$;
revoke execute on function private.magasin_du_jour(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.retrait_propose(uuid)',
  $a$private.magasin(p_boutique_id)) end$a$, $b$private.magasin_du_jour(p_boutique_id)) end$b$);
select pg_temp.retouche('private.magasin_de_commande(public.commandes)',
  $a$return private.magasin(p_c.boutique_id); end if;$a$, $b$return private.magasin_du_jour(p_c.boutique_id); end if;$b$);

-- La commande garde une copie de son magasin, pour le jour où ce lieu n'existerait plus : ses horaires habituels, pas
-- ceux d'une période finie depuis.
select pg_temp.retouche('private.commande_note_magasin()',
  $a$(select private.magasin_du_lieu(x) from public.lieux_stock x$a$,
  $b$(select private.magasin_du_lieu(x) || jsonb_build_object('horaires', x.horaires) from public.lieux_stock x$b$);

-- Le backoffice écrit les horaires d'un magasin pendant la période.
select pg_temp.retouche('public.gestion_regler_retrait_lieu(uuid, uuid, boolean, jsonb)',
  $a$  v_delai     text := nullif(btrim(coalesce(v_r ->> 'delai_heures', '')), '');$a$,
  $b$  v_delai     text := nullif(btrim(coalesce(v_r ->> 'delai_heures', '')), '');
  v_periode   jsonb := private.periode_horaires(p_boutique_id);
  v_pendant   text := nullif(btrim(coalesce(v_r ->> 'horaires_periode', '')), '');$b$,
  $a$  if coalesce(v_delai, '1') !~ $a$,
  $b$  if char_length(coalesce(v_pendant, '12')) not between 2 and 160 then
    raise exception 'Les horaires de la période comptent de 2 à 160 caractères' using errcode = 'check_violation', hint = 'horaires_periode';
  end if;
  if coalesce(v_delai, '1') !~ $b$,
  $a$    delai_heures = v_ici, delai_transfert_heures = v_venir
$a$,
  $b$    delai_heures = v_ici, delai_transfert_heures = v_venir,
    -- (un écran qui ne montre pas ce champ n'y touche pas)
    horaires_periode = case when v_r ? 'horaires_periode' and v_periode is not null then v_pendant else v_l.horaires_periode end,
    horaires_periode_jusquau = case when v_r ? 'horaires_periode' and v_periode is not null
                                    then case when v_pendant is not null then (v_periode ->> 'au')::date end else v_l.horaires_periode_jusquau end
$b$,
  $a$'ville', v_ville, 'horaires', v_horaires));$a$,
  $b$'ville', v_ville, 'horaires', v_horaires)
      || case when v_pendant is not null then jsonb_build_object('horaires_periode', v_pendant) else '{}'::jsonb end);$b$);

select pg_temp.retouche('public.gestion_lieux(uuid)',
  $a$    'retrait_reglages', private.magasin(p_boutique_id),$a$,
  $b$    'retrait_reglages', private.magasin(p_boutique_id),
    -- La période posée dans les réglages (ramadan, été), et ce que chaque magasin fait pendant elle.
    'periode', private.periode_horaires(p_boutique_id),$b$,
  $a$'horaires', x.horaires, 'delai_heures'$a$,
  $b$'horaires', x.horaires,
               'horaires_periode', case when x.horaires_periode_jusquau >= (private.periode_horaires(p_boutique_id) ->> 'du')::date then x.horaires_periode end,
               'delai_heures'$b$);

-- Minuit : une période qui commence aujourd'hui, ou qui a fini hier, change ce que la vitrine montre (…_vitrines_du_jour).
select pg_temp.retouche('public.vitrines_du_jour(timestamptz)',
  $a$r.cle = 'vitrine.annonce_jusquau' and r.valeur = to_jsonb(v_hier)))$a$,
  $b$(r.cle in ('vitrine.annonce_jusquau', 'contact.periode_au') and r.valeur = to_jsonb(v_hier)
                          or r.cle = 'contact.periode_du' and r.valeur = to_jsonb(v_ici::date::text))))$b$);
