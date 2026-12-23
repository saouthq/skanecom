import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { lisClient, type ClientDonne } from "@/lib/gestion/clients";
import { lisDevis, messageDevis, phraseEnvoi } from "@/lib/gestion/devis";
import { envoyerDevis } from "@/lib/courriels/devis";
import { repondreComptePro } from "@/lib/courriels/compte-pro";

/* ============================================================================
   ENREGISTRER UN NOUVEAU DEVIS — l'écran « Nouveau devis » : le client (du
   fichier, ou créé là), la liste, le transport, la validité, le mot. Brouillon,
   ou envoyé : par e-mail si le client en a un, et le lien dans tous les cas.
   Une clé tirée par l'écran : envoyé deux fois, il ne fait qu'un devis.
   Réussi, on va sur sa fiche ; refusé, on revient à l'écran, tout reste tapé.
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
  const page = `/gestion/${slug}/devis/nouveau`;
  const refuse = (m: string) => versAvecErreur(page, m);
  const d = lisDevis(f);
  if ("erreur" in d) return refuse(d.erreur);
  const donne = lisClient(f);
  if (!donne) return refuse("Choisissez un client, ou créez sa fiche.");

  const sb = await clientSession();
  let client: ClientDonne = donne.client;
  let ouvert = "";
  if (donne.pro) {
    // Le compte d'abord : ses prix pro valent dès ce devis.
    const { data, error } = await sb.rpc("gestion_ouvrir_compte_pro", { p_boutique_id: boutique.boutique_id, p_client: donne.client, p_metier: null });
    // Déjà ouvert (un collègue, ou un deuxième essai) : c'est ce qu'on voulait ; la base dit de quelle fiche.
    if (error && error.hint !== "deja") return refuse(messageDevis(error.hint, error.message));
    client = { id: error ? error.details : (data as { client_id: string }).client_id };
    if (!error) {
      ouvert = "Compte professionnel ouvert. ";
      await repondreComptePro(boutique.boutique_id, client.id!);
    }
  }
  const { data, error } = await sb.rpc("gestion_enregistrer_devis", {
    p_boutique_id: boutique.boutique_id, p_numero: null, p_cle: String(f.get("cle") ?? ""), p_client: client,
    p_lignes: d.lignes, p_options: d.options, p_envoyer: d.envoyer, p_version: null,
  });
  if (error) return refuse(ouvert + messageDevis(error.hint, error.message));
  const r = data as { numero: string; statut: string; rejoue: boolean };
  const fiche = `/gestion/${slug}/devis/${r.numero}`;
  if (r.rejoue) return vers(fiche);
  if (!d.envoyer) return vers(`${fiche}?${new URLSearchParams({ ok: `${ouvert}Brouillon enregistré : le client ne voit rien tant que le devis n'est pas envoyé.` })}`);
  const { envoi, email } = await envoyerDevis(boutique.boutique_id, r.numero);
  return vers(`${fiche}?${new URLSearchParams({ ok: ouvert + phraseEnvoi(envoi, email) })}`);
}
