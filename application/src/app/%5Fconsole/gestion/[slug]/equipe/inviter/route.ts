import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { ROLES_EQUIPE, lienBienvenue, nomEnvoye, texteInvitation } from "@/lib/console/equipe";
import { clientService } from "@/lib/console/service";
import { envoyerAccesParCourriel, envoyerLienParCourriel, jetonAcces, modeRemise } from "@/lib/console/equipe-serveur";
import { adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { cheminEquipeBoutique, deposerLien, messageEquipe } from "@/lib/gestion/equipe";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { lieuEnvoye } from "@/lib/gestion/roles";

/* ============================================================================
   INVITER UNE PERSONNE DANS L'ÉQUIPE (le propriétaire, B7).

   Audit de sécurité du 07/12 (migration …_comptes_et_codes) :
   · la base ne dit plus au propriétaire si l'adresse a un compte ailleurs
     sur la plateforme (gestion_compte : membre de l'équipe ou non, rien
     d'autre) ; le serveur le lit lui-même, et l'écran répond pareil ;
   · un lien d'accès ne se fabrique que pour un compte NÉ de l'invitation de
     cette boutique et jamais connecté — un compte neuf. Un compte qui existe
     déjà entre avec son mot de passe, ou en choisit un par « Mot de passe
     oublié », dans sa propre boîte ;
   · le lien part par e-mail à la personne : il n'est montré au propriétaire
     que si la plateforme le permet (réglage « invitations.lien_affiche »).

   L'ordre compte : la base vérifie le propriétaire AVANT que GoTrue ne crée
   le moindre compte (gestion_compte), puis inscrit le membre, puis trace le
   lien (gestion_lien_membre, qui redit la règle).
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const retour = cheminEquipeBoutique(slug);
  const f = await req.formData();
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const role = String(f.get("role") ?? "");
  const lieu = lieuEnvoye(f);
  const nomme = nomEnvoye(f);
  const saisie = { email, role, nom: String(f.get("nom") ?? "").slice(0, 80), ...(lieu ? { lieu } : {}) };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return versAvecErreur(retour, "Adresse e-mail invalide.", saisie);
  if (!ROLES_EQUIPE.some((r) => r.code === role)) return versAvecErreur(retour, "Choisissez un rôle.", saisie);
  if ("erreur" in nomme) return versAvecErreur(retour, nomme.erreur, saisie);

  const sb = await clientSession();
  const b = boutique.boutique_id;
  const { data: compte, error: e1 } = await sb.rpc("gestion_compte", { p_boutique_id: b, p_email: email });
  if (e1) return versAvecErreur(retour, messageEquipe(e1.hint, e1.message), saisie);
  const membre = compte as { membre?: boolean; actif?: boolean } | null;
  if (membre?.membre && membre.actif) {
    return versAvecErreur(retour, `${email} fait déjà partie de l'équipe : changez son rôle dans la liste.`, saisie);
  }
  const libelle = LIBELLES_ROLE[role] ?? role;
  const remise = await modeRemise();

  // Le compte de cette adresse, s'il en a un : lu par le serveur, jamais rendu au propriétaire.
  const { data: lu } = await clientService().rpc("console_compte", { p_email: email });
  const existant = lu as { user_id: string; confirme: boolean } | null;
  let userId = existant?.user_id;
  let jeton: string | null = null;
  if (!existant) {
    // Un compte neuf, né de cette invitation : le seul à qui un lien se remet.
    const j = await jetonAcces(null, email, "invite", { boutique: b });
    if (!j.ok) return versAvecErreur(retour, j.message, saisie);
    userId = j.userId;
    jeton = j.jeton;
  }
  const { error: e2 } = await sb.rpc("gestion_ajouter_membre", { p_boutique_id: b, p_user_id: userId, p_role: role, p_lieu: lieu });
  if (e2) return versAvecErreur(retour, messageEquipe(e2.hint, e2.message), saisie);
  // Son nom, dit par le patron. Un refus n'arrête pas l'invitation : le compte existe déjà, et le nom se redonne dans la liste.
  if (nomme.nom) await sb.rpc("gestion_nommer_membre", { p_boutique_id: b, p_user_id: userId, p_nom: nomme.nom });

  // Sans e-mails ni lien montré, rien à remettre : l'invitation attend (« Nouvelle invitation »).
  if (remise === "impossible") jeton = null;
  else if (jeton || (existant && !existant.confirme)) {
    // La base dit si un lien se remet (un compte né de cette invitation, jamais connecté), et le trace. Un
    // compte existant qui ne l'est pas (invité ailleurs, créé par une vitrine) entre sans lien.
    const { error: e3 } = await sb.rpc("gestion_lien_membre", { p_boutique_id: b, p_user_id: userId });
    if (e3 && !existant) return versAvecErreur(retour, messageEquipe(e3.hint, e3.message));
    if (e3) jeton = null;
    else if (!jeton) {
      // Une invitation pas encore acceptée, de cette boutique (un membre retiré avant d'avoir répondu) : elle repart.
      const j = await jetonAcces(null, email, "invite", { boutique: b });
      if (!j.ok) return versAvecErreur(retour, j.message);
      jeton = j.jeton;
    }
  }

  let envoi: { ok: boolean; raison?: string } | undefined;
  if (remise === "afficher" && jeton) {
    const echec = await deposerLien(req, slug, { boutique: boutique.nom, userId: userId!, email, jeton, type: "invite" });
    if (echec) return versAvecErreur(retour, echec);
  } else if (remise === "courriel") {
    // La porte des boutiques, à son adresse réglée (en local seulement, à défaut : lib/origine.ts).
    const origine = adresseGestion() ?? origineLocale(req);
    if (!origine) return versAvecErreur(retour, "L'adresse du backoffice n'est pas réglée : aucun e-mail ne peut partir.");
    envoi = jeton
      ? await envoyerLienParCourriel({ email, lien: lienBienvenue(origine, jeton, "invite", email), type: "invite" }, slug)
      : await envoyerAccesParCourriel(email, `${origine}/connexion`, slug);
  }
  const t = texteInvitation({ email, libelle, remise, lien: Boolean(jeton), envoi });
  return "ok" in t ? vers(`${retour}?${new URLSearchParams({ ok: t.ok })}`) : versAvecErreur(retour, t.erreur);
}
