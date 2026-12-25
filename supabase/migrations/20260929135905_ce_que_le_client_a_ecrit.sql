-- =====================================================================
-- Ce que le client a écrit lui revient, et le SAV demande ce qu'il souhaite
--
-- « Sonnez au portail vert » : la précision écrite à la commande arrivait bien
-- à la boutique, mais ne reparaissait nulle part pour le client. Deux d'entre
-- eux ont cru qu'elle était perdue (alpha, clients N078). La page « merci »
-- la recevait déjà ; son compte la reçoit ici. Le suivi par numéro et
-- téléphone ne la montre pas : ce mot peut dire un étage, un code, un absent.
--
-- Et une demande de service après-vente disait ce qui ne va pas, jamais ce que
-- le client attend : la boutique l'apprenait au téléphone. Il peut maintenant
-- le dire, s'il le sait. C'est un souhait : rien n'est décidé, la boutique
-- clôt la demande comme elle l'entend.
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

alter table public.sav_demandes
  add column souhait text,
  add constraint sav_demandes_souhait_check check (souhait in ('reparation', 'echange', 'remboursement'));
comment on column public.sav_demandes.souhait is 'Ce que le client souhaite, s''il l''a dit ; ce qui a été fait est dans issue.';

-- Un paramètre de plus : la version d'avant s'efface (deux fonctions du même nom, et l'API ne saurait plus laquelle appeler).
select pg_temp.retouche('public.sav_demander(uuid, text, uuid, text, text, integer)',
$a$p_quantite integer DEFAULT 1)$a$,
$b$p_quantite integer DEFAULT 1, p_souhait text DEFAULT NULL::text)$b$,
$a$  if char_length(v_serie) > 60 then$a$,
$b$  if p_souhait is not null and p_souhait not in ('reparation', 'echange', 'remboursement') then
    raise exception 'Choisissez une réparation, un échange ou un remboursement, ou laissez sans réponse' using errcode = 'check_violation', hint = 'souhait';
  end if;
  if char_length(v_serie) > 60 then$b$,
$a$sku, numero_serie, description, quantite)$a$,
$b$sku, numero_serie, description, quantite, souhait)$b$,
$a$v_serie, v_description, p_quantite)$a$,
$b$v_serie, v_description, p_quantite, p_souhait)$b$);
drop function public.sav_demander(uuid, text, uuid, text, text, integer);
revoke execute on function public.sav_demander(uuid, text, uuid, text, text, integer, text) from public, anon;
grant execute on function public.sav_demander(uuid, text, uuid, text, text, integer, text) to authenticated, service_role;

select pg_temp.retouche('public.mes_sav(uuid)',
$a$'numero', s.numero, 'statut', s.statut, 'issue', s.issue,$a$,
$b$'numero', s.numero, 'statut', s.statut, 'issue', s.issue, 'souhait', s.souhait,$b$);
select pg_temp.retouche('public.gestion_sav(uuid, text)',
$a$'numero_serie', v_s.numero_serie, 'description', v_s.description,$a$,
$b$'numero_serie', v_s.numero_serie, 'description', v_s.description, 'souhait', v_s.souhait,$b$);
select pg_temp.retouche('public.gestion_liste_sav(uuid, text, integer, integer)',
$a$'description', left(s.description, 140),$a$,
$b$'description', left(s.description, 140), 'souhait', s.souhait,$b$);
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
$a$'numero_serie', s.numero_serie, 'description', s.description, 'cloturee_le', s.cloturee_at)$a$,
$b$'numero_serie', s.numero_serie, 'description', s.description, 'souhait', s.souhait, 'cloturee_le', s.cloturee_at)$b$);
select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
$a$'commande', k.numero, 'photos', cardinality(s.photos),$a$,
$b$'commande', k.numero, 'photos', cardinality(s.photos), 'souhait', s.souhait,$b$);

-- Dans son compte seulement, comme l'adresse.
select pg_temp.retouche('public.mes_commandes(uuid, integer)',
$a$jsonb_build_object('adresse', x.adresse, 'changements', x.changements)$a$,
$b$jsonb_build_object('adresse', x.adresse, 'changements', x.changements, 'note_client', x.note_client)$b$,
$a$           private.compte_de_commande(c) as compte$a$,
$b$           nullif(btrim(c.note_client), '') as note_client,
           private.compte_de_commande(c) as compte$b$);
