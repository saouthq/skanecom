import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { lienBienvenue, texteLienEnvoye, texteLienImpossible } from "@/lib/console/equipe";
import { envoyerLienParCourriel, jetonAcces, modeRemise } from "@/lib/console/equipe-serveur";
import { adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { cheminEquipeBoutique, deposerLien, messageEquipe } from "@/lib/gestion/equipe";

/* Un nouveau lien d'accès pour un membre (le propriétaire) : l'invitation à
   nouveau si elle n'a pas servi, sinon un lien pour rechoisir son mot de
   passe. La base vérifie d'abord que ce compte est né de l'invitation de
   cette boutique et ne s'est jamais connecté (et trace le lien) ; alors
   seulement GoTrue fabrique le jeton. Le lien part par e-mail à la personne,
   montré au propriétaire seulement si la plateforme le permet (audit de
   sécurité du 07/12). */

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
  const remise = await modeRemise();
  if (remise === "impossible") return versAvecErreur(retour, texteLienImpossible());
  const f = await req.formData();
  const userId = String(f.get("user_id") ?? "");
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_lien_membre", { p_boutique_id: boutique.boutique_id, p_user_id: userId });
  if (error) return versAvecErreur(retour, messageEquipe(error.hint, error.message));
  const { email, en_attente } = data as { email: string; en_attente: boolean };

  const type = en_attente ? "invite" : "recovery";
  const j = await jetonAcces(null, email, type, { boutique: boutique.boutique_id });
  if (!j.ok) return versAvecErreur(retour, j.message);
  if (remise === "courriel") {
    const origine = adresseGestion() ?? origineLocale(req);
    if (!origine) return versAvecErreur(retour, "L'adresse du backoffice n'est pas réglée : aucun e-mail ne peut partir.");
    const r = await envoyerLienParCourriel({ email, lien: lienBienvenue(origine, j.jeton, type, email), type }, slug);
    if (!r.ok) return versAvecErreur(retour, `L'e-mail n'est pas parti (${r.raison}) : réessayez dans un instant.`);
    return vers(`${retour}?${new URLSearchParams({ ok: texteLienEnvoye(type, email) })}`);
  }
  const echec = await deposerLien(req, slug, { boutique: boutique.nom, userId, email, jeton: j.jeton, type });
  if (echec) return versAvecErreur(retour, echec);
  const ok = type === "invite"
    ? `Nouvelle invitation pour ${email} : l'ancien lien ne marche plus.`
    : `Lien pour choisir un nouveau mot de passe, pour ${email}. Son mot de passe actuel reste valable tant que le lien n'a pas servi.`;
  return vers(`${retour}?${new URLSearchParams({ ok })}`);
}
