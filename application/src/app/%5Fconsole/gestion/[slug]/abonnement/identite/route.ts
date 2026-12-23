import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { chiffrer } from "@/lib/gestion/chiffre";
import { contexteIdentite, estPiece, lisNumero } from "@/lib/identite";

/* Donner, changer ou retirer sa pièce d'identité (Abonnement → « Qui est
   facturé »). Le numéro est chiffré ici, avant la base, qui redit que seul le
   propriétaire le fait. Un refus ne renvoie jamais le numéro dans l'adresse :
   elle reste dans l'historique du navigateur. */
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

  const f = await req.formData();
  const dire = (m: Record<string, string>) => vers(`/gestion/${slug}/abonnement?${new URLSearchParams(m)}#t-ab-identite`);
  const sb = await clientSession();
  if (f.get("geste") === "retirer") {
    const { data, error } = await sb.rpc("gestion_retirer_identite", { p_boutique_id: boutique.boutique_id });
    return dire(error ? { erreur: error.message } : { ok: data ? "Votre pièce d'identité est retirée : il n'en reste rien ici." : "Il n'y avait rien à retirer." });
  }
  const genre = String(f.get("genre") ?? "");
  const nom = String(f.get("nom") ?? "").slice(0, 200);
  if (!estPiece(genre)) return dire({ erreur: "Choisissez la pièce.", champ: "genre", nom });
  const lu = lisNumero(genre, String(f.get("numero") ?? ""));
  if ("erreur" in lu) return dire({ erreur: lu.erreur, champ: "numero", nom, genre });
  const chiffre = await chiffrer(lu.numero, contexteIdentite(boutique.boutique_id));
  if (!chiffre) return dire({ erreur: "Ce champ n'est pas encore protégé sur ce serveur : rien n'est enregistré. Prévenez SkanEcom." });
  const { error } = await sb.rpc("gestion_enregistrer_identite", {
    p_boutique_id: boutique.boutique_id, p_genre: genre, p_nom: nom, p_chiffre: chiffre, p_fin: lu.numero.slice(-3),
  });
  if (error) return dire({ erreur: `${error.message}.`, ...(error.hint === "nom" ? { champ: "nom" } : {}), nom, genre });
  return dire({ ok: "C'est noté. SkanEcom s'en servira pour vos factures, et pour rien d'autre." });
}
