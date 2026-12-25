-- =====================================================================
-- AVANT DE PARTIR : ce que le client a écrit, et que personne n'a lu
-- (alpha, clients N072).
--
-- Mongi achète en ligne pour la première fois et demande « puis-je ouvrir le
-- paquet avant de payer ? Sinon annulez » : son colis est parti sans que
-- personne ne lise la question. Karim et Zohra avaient demandé à être
-- appelés : expédiés, sans un appel. À la fiche comme en lot, le geste ne
-- disait rien : il fallait remonter la page, ou ouvrir chaque commande.
--
-- `gestion_avant_de_partir` rend, pour les commandes qu'on s'apprête à
-- remettre au livreur (ou à dire prêtes) :
--   · ce que le client a écrit et qui attend encore (ouvert, ni répondu ni vu) ;
--   · ses derniers mots où il demande un appel, et ce qui a été noté depuis :
--     un appel, une réponse écrite, la consigne passée au livreur.
-- Rien n'est bloqué : l'écran le dit au-dessus du bouton, et le bouton reste.
-- =====================================================================

-- Une phrase où l'on demande à être appelé. « Personne n'a appelé » ou « je vous rappelle » n'en est pas une ;
-- « inutile d'appeler », « ne m'appelez pas » non plus. En français, et les mots tunisiens les plus courants.
create function private.demande_un_appel(p_texte text)
returns boolean language plpgsql immutable set search_path = ''
as $$
declare
  v text := lower(translate(coalesce(p_texte, ''), '’', ''''));
begin
  if v = '' then return false; end if;
  -- Ce qui dit le contraire s'ôte d'abord : le reste de la phrase peut encore le demander (« ne sonnez pas, appelez »).
  v := regexp_replace(v, '(\mne\M|\mn''|\msans\M|\minutile\M|\mpas besoin\M|\mpas la peine\M)( de| d'')?( ?m''| me| nous| pas| plus)*\s*(r?appel(ez|er|le)?|t[ée]l[ée]phon(ez|er|e)?)\M', ' ', 'g');
  return v ~ '\m(r?appel(ez|er)|t[ée]l[ée]phon(ez|er))\M'
      or v ~ '\m[êe]tre r?appel[ée]e?s?\M'
      or v ~ '\mcoup de (fil|t[ée]l[ée]phone)\M'
      or v ~ '\m[ck]all?e?m(ni|ouni|ouna)\M'
      or v ~ '(كلم|اتصل|إتصل|عيط)';
end;
$$;
revoke execute on function private.demande_un_appel(text) from public, anon, authenticated, service_role;

create function public.gestion_avant_de_partir(p_boutique_id uuid, p_numeros text[])
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return coalesce((
    with c as (
      select x.id, x.numero, x.contact_nom, x.created_at, x.note_client, x.consigne_livreur
        from public.commandes x
       where x.boutique_id = p_boutique_id and x.numero = any ((coalesce(p_numeros, '{}'))[1:200]) and x.statut = 'confirmee'
         and private.a_ma_portee(x.boutique_id, x.lieu_id)),
    -- Ce qui attend : ouvert, ni répondu, ni « c'est vu ».
    ouvertes as (
      select c.numero, c.contact_nom, d.id::text as cle, d.genre, d.message, d.cree_le as le,
             null::timestamptz as appele_le, null::timestamptz as repondu_le, false as au_livreur
        from c join public.commande_demandes d on d.boutique_id = p_boutique_id and d.commande_id = c.id
       where d.traitee_le is null and d.genre <> 'boutique'),
    -- Ses derniers mots où il demande un appel (la note de sa commande, ou un message déjà classé).
    appels as (
      select c.id, c.numero, c.contact_nom, c.consigne_livreur, m.texte, m.le, m.repondu_le
        from c cross join lateral (
          select z.texte, z.le, z.repondu_le
            from (select c.note_client as texte, c.created_at as le, null::timestamptz as repondu_le
                  union all
                  select d.message, d.cree_le, case when d.reponse is not null then d.traitee_le end
                    from public.commande_demandes d
                   where d.boutique_id = p_boutique_id and d.commande_id = c.id and d.traitee_le is not null
                     and d.genre in ('message', 'relance', 'retard')) z
           where private.demande_un_appel(z.texte) order by z.le desc limit 1) m),
    tout as (
      select * from ouvertes
      union all
      select a.numero, a.contact_nom, 'appel:' || a.numero, 'appel', a.texte, a.le,
             (select max(k.le) from (
                select z.created_at as le from public.confirmations z
                 where z.boutique_id = p_boutique_id and z.commande_id = a.id and z.canal = 'appel' and z.resultat = 'confirmee'
                union all
                select p.le from public.commande_prevenances p where p.boutique_id = p_boutique_id and p.commande_id = a.id and p.canal = 'appel') k
               where k.le >= a.le),
             greatest(a.repondu_le, (select max(d.traitee_le) from public.commande_demandes d
                                      where d.boutique_id = p_boutique_id and d.commande_id = a.id and d.reponse is not null and d.traitee_le >= a.le)),
             coalesce(private.demande_un_appel(a.consigne_livreur), false)
        from appels a)
    select jsonb_agg(jsonb_build_object('numero', t.numero, 'nom', t.contact_nom, 'cle', t.cle, 'genre', t.genre, 'message', t.message, 'le', t.le,
                       'appele_le', t.appele_le, 'repondu_le', t.repondu_le, 'au_livreur', t.au_livreur)
                     order by t.numero, t.genre = 'appel', t.le) from tout t), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_avant_de_partir(uuid, text[]) from public, anon, service_role;
grant execute on function public.gestion_avant_de_partir(uuid, text[]) to authenticated;
