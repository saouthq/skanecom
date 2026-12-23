import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageClients } from "@/lib/gestion/clients";
import { gardeSaisie } from "@/lib/gestion/saisie-gardee";

/* ============================================================================
   CRÉER UN CLIENT — nom, téléphone, e-mail. La base revérifie le rôle, le
   numéro (huit chiffres, un seul client par numéro) et l'e-mail
   (gestion_enregistrer_client). Créé : on arrive sur sa fiche. Refusé : le
   formulaire revient avec ce qui était saisi.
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

  const f = await req.formData();
  const t = (k: string) => String(f.get(k) ?? "").trim().slice(0, 300);
  const clients = `/gestion/${slug}/clients`;
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_enregistrer_client", {
    p_boutique_id: boutique.boutique_id, p_client_id: null, p_nom: t("nom"), p_telephone: t("telephone"), p_email: t("email"),
    p_raison_sociale: t("raison_sociale"), p_matricule: t("matricule"),
  });
  if (error) {
    await gardeSaisie(req, `${clients}/nouveau`, { nom: t("nom"), telephone: t("telephone"), email: t("email"), raison_sociale: t("raison_sociale"), matricule: t("matricule") });
    return vers(`${clients}/nouveau?${new URLSearchParams({
      erreur: ["nom", "telephone", "email", "double", "raison_sociale", "matricule", "facturation"].includes(error.hint ?? "") ? `${error.message}.` : messageClients(error.hint, error.message),
    })}`);
  }
  const r = data as { id: string; nom: string };
  return vers(`${clients}/${r.id}?${new URLSearchParams({ ok: `« ${r.nom} » est créé. « Nouvelle commande » prend ses coordonnées.` })}`);
}
