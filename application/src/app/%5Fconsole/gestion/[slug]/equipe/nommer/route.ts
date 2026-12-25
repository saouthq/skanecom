import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { nomEnregistre, nomEnvoye } from "@/lib/console/equipe";
import { cheminEquipeBoutique, messageEquipe, type MembreBoutique } from "@/lib/gestion/equipe";

/* Comment s'appelle un membre (le propriétaire, …_nom_des_membres.sql) : son
   nom signe ses gestes à la place de son adresse. Vide, il s'enlève. */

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
  const n = nomEnvoye(f);
  if ("erreur" in n) return versAvecErreur(retour, n.erreur);
  const sb = await clientSession();
  const userId = String(f.get("user_id") ?? "");
  const { data, error: e1 } = await sb.rpc("gestion_equipe", { p_boutique_id: boutique.boutique_id });
  if (e1) return versAvecErreur(retour, messageEquipe(e1.hint, e1.message));
  const membre = ((data ?? []) as MembreBoutique[]).find((m) => m.user_id === userId);
  if (!membre) return versAvecErreur(retour, "Ce compte ne fait pas partie de l'équipe.");
  const { error } = await sb.rpc("gestion_nommer_membre", { p_boutique_id: boutique.boutique_id, p_user_id: userId, p_nom: n.nom });
  if (error) return versAvecErreur(retour, messageEquipe(error.hint, error.message));
  return vers(`${retour}?${new URLSearchParams({ ok: nomEnregistre(membre.email, n.nom) })}`);
}
