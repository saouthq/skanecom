-- =====================================================================
-- L'OUVERTURE DEMANDÉE SE VOIT, ET LE MATRICULE DONNÉ PAR LA BOUTIQUE
-- EST REPRIS (console, N098)
-- =====================================================================
-- Le jour où Dar Rim a demandé l'ouverture de sa boutique, sa fiche
-- disait « Rien à faire maintenant, la boutique tourne » : la demande
-- n'était qu'un ticket parmi les autres. La même fiche disait
-- « Matricule fiscal : à noter », alors que la commerçante l'avait rempli
-- dans ses informations légales et que la page Facturation le connaissait.
--
-- 1. console_pilotage rend la demande d'ouverture encore à traiter
--    (son numéro, sa date) : l'accueil et la fiche la disent en premier.
-- 2. console_contact rend aussi le matricule des informations légales.
--    Celui-là passe devant celui que la console a noté : la facture le
--    prend déjà ainsi, et console_contacts faisait l'inverse.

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

-- Le sujet est celui du bouton « Demander l'ouverture » (SUJET_OUVERTURE,
-- src/lib/console/ouverture.ts) ; un test unitaire garde les deux pareils.
-- « En attente » ne compte pas : SkanEcom a répondu, c'est à la boutique.
create or replace function private.ouverture_demandee(p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  return (select jsonb_build_object('numero', t.numero, 'le', t.ouvert_le)
            from plateforme.tickets t
           where t.boutique_id = p_boutique_id and t.origine = 'boutique'
             and t.sujet = 'Ouvrir ma boutique au public'
             and t.etat in ('ouvert', 'en_cours')
           order by t.ouvert_le
           limit 1);
end;
$$;
revoke execute on function private.ouverture_demandee(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.console_pilotage()',
  $a$        -- Un accès support ouvert (C7), le plus lointain s'il y en a deux.
$a$, $b$        -- Elle attend qu'on l'ouvre au public.
        'ouverture_demandee', private.ouverture_demandee(b.id),

        -- Un accès support ouvert (C7), le plus lointain s'il y en a deux.
$b$);

create or replace function public.console_contact(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_declare text := nullif(btrim(private.reglage(p_boutique_id, 'legal.matricule_fiscal') #>> '{}'), '');
begin
  perform private.console_exige_admin(p_acteur);
  return (
    select jsonb_build_object(
             'nom', c.nom, 'telephone', c.telephone, 'whatsapp', c.whatsapp, 'email', c.email,
             'matricule', c.matricule, 'matricule_boutique', v_declare, 'adresse', c.adresse, 'note', c.note,
             'modifie_le', c.modifie_le, 'par', private.nom_affiche(c.modifie_par))
      from plateforme.boutiques b
      left join plateforme.contacts_boutiques c on c.boutique_id = b.id
     where b.id = p_boutique_id and (c.boutique_id is not null or v_declare is not null));
end;
$$;

select pg_temp.retouche('public.console_contacts(uuid)',
  $a$coalesce(c.matricule, nullif(btrim(private.reglage(b.id, 'legal.matricule_fiscal') #>> '{}'), ''))$a$,
  $b$coalesce(nullif(btrim(private.reglage(b.id, 'legal.matricule_fiscal') #>> '{}'), ''), c.matricule)$b$);
