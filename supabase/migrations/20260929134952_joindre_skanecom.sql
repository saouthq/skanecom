-- =====================================================================
-- COMMENT JOINDRE SKANECOM QUAND ON N'ENTRE PLUS (alpha, console N062)
-- =====================================================================
-- « Pas de codes ? Un super-administrateur SkanEcom réinitialise votre double
-- authentification. » L'écran s'arrêtait là : ni téléphone, ni e-mail, ni
-- WhatsApp, et un commerçant enfermé dehors ne peut pas ouvrir de ticket.
--
-- La console règle deux numéros (E-mails → Envoi → « Comment vous joindre »),
-- à côté de l'adresse où vont déjà les réponses des équipes
-- (courriels.reponse_a). Les pages d'entrée du backoffice et les e-mails de
-- SkanEcom les montrent. Rien de réglé : rien n'est montré, et l'accueil de la
-- console le rappelle.
-- =====================================================================

create function public.contact_skanecom()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'email',     (select nullif(btrim(r.valeur #>> '{}'), '') from plateforme.reglages_plateforme r where r.cle = 'courriels.reponse_a'),
    'telephone', (select nullif(btrim(r.valeur #>> '{}'), '') from plateforme.reglages_plateforme r where r.cle = 'contact.telephone'),
    'whatsapp',  (select nullif(btrim(r.valeur #>> '{}'), '') from plateforme.reglages_plateforme r where r.cle = 'contact.whatsapp'))
$$;
comment on function public.contact_skanecom() is
  'Où joindre SkanEcom : son adresse de réponse, son téléphone, son WhatsApp (chacun null tant qu''il n''est pas réglé).';
-- (aussi à un membre connecté : son Abonnement et ses conditions disent où écrire)
revoke execute on function public.contact_skanecom() from public, anon;
grant  execute on function public.contact_skanecom() to authenticated, service_role;

create function public.console_regler_contact(p_acteur uuid, p_telephone text, p_whatsapp text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avant jsonb;
  v_apres jsonb;
  v_ligne record;
begin
  perform private.console_exige_super_admin(p_acteur);
  v_avant := public.contact_skanecom() - 'email';
  v_apres := jsonb_build_object('telephone', private.numero_international(p_telephone), 'whatsapp', private.numero_international(p_whatsapp));
  if v_avant = v_apres then
    return false;
  end if;
  for v_ligne in select 'contact.' || x.key as cle, x.value as valeur from jsonb_each(v_apres) x loop
    if jsonb_typeof(v_ligne.valeur) = 'null' then
      delete from plateforme.reglages_plateforme r where r.cle = v_ligne.cle;
    else
      insert into plateforme.reglages_plateforme (cle, valeur, modifie_par) values (v_ligne.cle, v_ligne.valeur, p_acteur)
      on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
    end if;
  end loop;
  perform private.console_trace(p_acteur, null, 'plateforme.contact', null, v_avant, v_apres);
  return true;
end;
$$;
comment on function public.console_regler_contact(uuid, text, text) is
  'Le téléphone et le WhatsApp de SkanEcom, montrés aux commerçants qui n''arrivent plus à entrer (super-administrateur, tracé ; vide : retiré).';
revoke execute on function public.console_regler_contact(uuid, text, text) from public, anon, authenticated;
grant  execute on function public.console_regler_contact(uuid, text, text) to service_role;
