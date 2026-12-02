import { clientSession } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { retourCompte, sessionCompte } from "@/lib/console/compte";

/* Dire son nom (ou l'effacer : on revient à l'adresse e-mail). Il se lit à la
   place de l'adresse dans l'équipe, les historiques et l'assistance. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const retour = retourCompte(f.get("retour"));
  const dit = (cle: "ok" | "erreur", texte: string) => vers(`${retour}?${new URLSearchParams({ [cle]: texte, carte: "nom" })}#t-nom`);
  const moi = await sessionCompte();
  if (!moi) return vers("/connexion");
  if (moi.doitConfirmer) return vers("/double-authentification");
  const { data, error } = await (await clientSession()).rpc("mon_profil_enregistrer", { p_nom: String(f.get("nom") ?? "").slice(0, 80) });
  if (error) return dit("erreur", error.hint === "nom" ? `${error.message}.` : "Votre nom n'a pas pu être enregistré : réessayez.");
  const nom = (data as { nom: string | null } | null)?.nom;
  return dit("ok", nom ? `C'est noté : vous apparaissez maintenant comme « ${nom} ».` : "Nom effacé : vous apparaissez par votre adresse e-mail.");
}
