-- =====================================================================
-- Un numéro pour prévenir (alpha, Mourad N104). Vendu au comptoir à un
-- client de passage, sans nom ni numéro ; il revient échanger, et la nouvelle
-- pièce est « à retirer au magasin ». L'échange passait, puis la fiche disait
-- « Prévenir Client : sa commande est prête », avec un bouton « Appeler »
-- qui n'appelait personne.
--
-- L'échange demande maintenant un nom et un numéro quand la commande n'en a
-- pas et que la pièce ne part pas tout de suite. Le client peut refuser d'en
-- laisser un : on le dit (« sans_numero »), et personne n'est plus chargé de
-- le prévenir. L'application d'avant n'envoie ni l'un ni l'autre : son
-- échange passe comme avant.
--
-- Sur la fiche, qui saisit les commandes peut AJOUTER le numéro qui manque
-- (le vendeur du magasin est celui qui a le client devant lui) ; corriger un
-- numéro déjà donné reste à qui confirme les commandes.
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

select pg_temp.retouche((select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'gestion_echanger'),
  $a$  v_quoi    text;
begin$a$, $b$  v_quoi    text;
  v_nom     text;
  v_tel     text;
begin$b$,
  $a$  if v_paye_par not in ('especes', 'carte', 'cheque', 'virement') or char_length(v_paye_ref) > 80 then$a$,
  $b$  -- Vendue au comptoir sans numéro, et la nouvelle pièce attend le client : comment le prévenir ? (Mourad N104)
  -- (l'application d'avant n'envoie pas « telephone » : rien ne lui est demandé)
  if v_mode <> 'place' and v_c.contact_telephone = '' and v_remise ? 'telephone' and not coalesce((v_remise ->> 'sans_numero')::boolean, false) then
    v_tel := private.telephone_tunisien(v_remise ->> 'telephone');
    v_nom := nullif(btrim(regexp_replace(coalesce(v_remise ->> 'nom', ''), '\s+', ' ', 'g')), '');
    if v_nom is null or char_length(v_nom) not between 2 and 80 then
      raise exception 'Dites à quel nom garder la pièce' using errcode = 'check_violation', hint = 'nom';
    end if;
    if v_tel is null then
      raise exception 'Numéro de téléphone tunisien attendu (8 chiffres)' using errcode = 'check_violation', hint = 'telephone';
    end if;
  end if;
  if v_paye_par not in ('especes', 'carte', 'cheque', 'virement') or char_length(v_paye_ref) > 80 then$b$,
  $a$         v_c.contact_nom, v_c.contact_telephone, v_c.contact_email,$a$,
  $b$         coalesce(v_nom, v_c.contact_nom), coalesce(v_tel, v_c.contact_telephone), v_c.contact_email,$b$);

-- Le numéro qui manque : qui a le client devant lui l'ajoute.
select pg_temp.retouche('public.gestion_modifier_contact(uuid,text,jsonb)',
  $a$  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then$a$,
  $b$  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}')
     and not (private.est_membre(p_boutique_id, private.saisie_roles())
              and exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and c.contact_telephone = '')) then$b$,
  -- Un numéro ajouté n'est pas une commande changée : rien à annoncer au client.
  $a$'Contact corrigé : ' || private.contact_lisible(v_c)$a$, $b$case when v_c.contact_telephone = '' then 'Numéro ajouté : ' else 'Contact corrigé : ' end || private.contact_lisible(v_c)$b$,
  $a$          jsonb_build_object('quoi', 'contact', 'avant',$a$, $b$          case when v_c.contact_telephone <> '' then jsonb_build_object('quoi', 'contact', 'avant',$b$,
  $a$'apres', private.contact_lisible(v_ap)));$a$, $b$'apres', private.contact_lisible(v_ap)) end);$b$);

-- Ni numéro ni e-mail : personne ne peut le prévenir, Aujourd'hui et la liste ne le demandent plus.
select pg_temp.retouche('private.reste_a_prevenir(public.commandes,text)',
  $a$  select exists ($a$, $b$  select (p_c.contact_telephone <> '' or private.courriel_du_client(p_c) is not null) and exists ($b$);

-- La réponse par SMS ou WhatsApp ne part pas à un numéro qu'on n'a pas.
select pg_temp.retouche('private.reponse_au_telephone(public.commandes)',
  $a$  if p_c.sur_place or v_canal$a$, $b$  if p_c.sur_place or p_c.contact_telephone = '' or v_canal$b$);
