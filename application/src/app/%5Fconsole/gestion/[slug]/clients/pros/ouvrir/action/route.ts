import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { repondreComptePro } from "@/lib/courriels/compte-pro";
import { lisClient } from "@/lib/gestion/clients";
import { lisSiege, messagePro } from "@/lib/gestion/pro";

/* Ouvrir un compte professionnel sans attendre une demande (public.gestion_ouvrir_compte_pro) : la fiche du client
   est créée au besoin, il est prévenu par les moyens que la boutique a réglés, et on arrive sur sa fiche. */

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
  const clients = `/gestion/${slug}/clients`;
  const page = `${clients}/pros/ouvrir`;
  const donne = lisClient(f);
  if (!donne) return versAvecErreur(page, "Choisissez un client, ou créez sa fiche.");
  const siege = lisSiege(f);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_ouvrir_compte_pro", {
    p_boutique_id: boutique.boutique_id, p_client: siege ? { ...donne.client, adresse: siege } : donne.client, p_metier: String(f.get("metier") ?? "").trim() || null,
  });
  if (error?.hint === "deja" && error.details) return vers(`${clients}/${error.details}?${new URLSearchParams({ ok: `${error.message}.` })}`);
  if (error) return versAvecErreur(page, messagePro(error.hint, error.message));
  const { client_id, raison_sociale } = data as { client_id: string; raison_sociale: string };
  const partis = await repondreComptePro(boutique.boutique_id, client_id);
  return vers(`${clients}/${client_id}?${new URLSearchParams({
    ok: `Compte professionnel ouvert à ${raison_sociale}. ${partis.length ? `Le client est prévenu par ${partis.join(" et par ")}.` : "Aucun message n'est parti : prévenez-le par WhatsApp, le message est prêt."}`,
  })}#compte-pro`);
}
