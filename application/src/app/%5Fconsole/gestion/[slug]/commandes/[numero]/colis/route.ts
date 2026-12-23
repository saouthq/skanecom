import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { memeOrigine, vers } from "@/lib/console/http";
import { dechiffrer } from "@/lib/gestion/chiffre";
import { TRANSPORTEURS, contexteTransporteur, estTransporteur } from "@/lib/transporteurs";

/* Créer le colis chez le transporteur connecté : il rend sa référence et le
   numéro de suivi, notés sur la commande (qui reste « à préparer »). */
export const dynamic = "force-dynamic";

type Bordereau = { commandes: { numero: string; nom: string; telephone: string; ligne1: string | null; ligne2: string | null; ville: string | null; gouvernorat: string | null;
  total: number; statut_paiement: string; reglement?: object | null; lignes: { quantite: number }[] }[] };

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  const fiche = `/gestion/${slug}/commandes/${encodeURIComponent(numero)}`;
  const dire = (m: string) => vers(`${fiche}?${new URLSearchParams({ erreur: m })}`);

  const sb = await clientSession();
  // Avant de lire la clé et de créer quoi que ce soit chez le transporteur : la base redit le rôle
  // (propriétaire, administrateur, préparation), l'étape, et qu'il n'y a pas déjà un colis (migration 126100).
  // (Un vrai transporteur devra en plus recevoir le numéro de commande comme clé d'unicité : deux
  // demandes au même instant passent toutes deux ce contrôle.)
  const { error: refus } = await sb.rpc("gestion_colis_a_creer", { p_boutique_id: boutique.boutique_id, p_numero: numero });
  if (refus) {
    return dire(refus.hint === "etat" ? "Cette commande n'est plus à préparer."
      : refus.hint === "colis" ? "Cette commande a déjà son colis."
      : refus.hint === "role" ? "Créer le colis revient à la préparation, au propriétaire ou à un administrateur."
      : "Le colis n'a pas pu être créé : réessayez.");
  }
  const { data: compte } = await clientService().rpc("transporteur_compte", { p_boutique_id: boutique.boutique_id });
  const c = compte as { transporteur: string; cle_chiffree: string | null; mode: "essai" | "reel" } | null;
  if (!c || !estTransporteur(c.transporteur)) return dire("Aucun transporteur branché (Réglages → Livraison).");
  const t = TRANSPORTEURS[c.transporteur];
  if (!t.relie) return dire(`${t.nom} n'est pas encore relié à SkanEcom : écrivez le transporteur et le numéro de suivi à la main.`);
  const cle = c.cle_chiffree ? await dechiffrer(c.cle_chiffree, contexteTransporteur(boutique.boutique_id)) : null;
  if (t.cle && !cle) return dire(`La clé ${t.nom} ne se lit plus : rebranchez le compte (Réglages → Livraison).`);

  const { data, error } = await sb.rpc("gestion_bordereaux", { p_boutique_id: boutique.boutique_id, p_numeros: [numero], p_etape: null });
  const cmd = (data as Bordereau | null)?.commandes?.[0];
  if (error || !cmd) return dire("Cette commande ne se lit pas.");
  const r = await t.creerColis({
    numero: cmd.numero, nom: cmd.nom, telephone: cmd.telephone,
    adresse: [cmd.ligne1, cmd.ligne2].filter(Boolean).join(", "), ville: cmd.ville, gouvernorat: cmd.gouvernorat,
    // Payée en ligne, ou réglée à la boutique à échéance : le transporteur ne demande rien au client.
    a_encaisser_millimes: cmd.statut_paiement === "paye" || cmd.reglement ? 0 : cmd.total,
    articles: cmd.lignes.reduce((n, l) => n + l.quantite, 0), poids_grammes: null,
  }, cle, c.mode);
  if (!r.ok) return dire(r.raison);
  const { error: e } = await sb.rpc("gestion_noter_colis", {
    p_boutique_id: boutique.boutique_id, p_numero: numero, p_transporteur: c.transporteur === "simulation" ? "Simulation" : t.nom,
    p_reference: r.colis.reference, p_suivi: r.colis.suivi, p_etiquette: r.colis.etiquette,
  });
  if (e) return dire(e.hint === "etat" ? "Cette commande n'est plus à préparer." : e.message);
  // La fiche dit les gestes réussis par ?fait= (son message, au bon endroit).
  return vers(`${fiche}?fait=colis`);
}
