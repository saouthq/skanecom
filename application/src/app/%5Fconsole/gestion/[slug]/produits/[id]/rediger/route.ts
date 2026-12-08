import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { compte, proposer, redactionOuverte } from "@/lib/gestion/claude";
import { faitsDe, messageRedaction, type EtatRedaction, type FicheIA, type Genre } from "@/lib/gestion/redaction";

/* ============================================================================
   PROPOSER AVEC L'IA (module redaction) — le bouton de la fiche
   (components/console/PropositionIA.tsx) demande une proposition : le titre
   et la description « pour Google » (genre google), ou la description de la
   fiche (genre fiche, avec ce que le champ contient : les mots du
   commerçant). La réponse est la proposition, en JSON : RIEN n'est
   enregistré ici. Le commerçant l'accepte (le formulaire de la fiche part,
   comme s'il l'avait tapée), la retouche ou l'écarte.
   Les données sont relues en base, pas prises au navigateur ; chaque
   demande compte dans la limite du jour de la boutique, et son coût est noté.
   ========================================================================== */

export const dynamic = "force-dynamic";

const PRIVE = { "cache-control": "private, no-store" };
const refus = (erreur: string, status: number) => Response.json({ ok: false, erreur }, { status, headers: PRIVE });

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!memeOrigine(req)) return refus("Origine refusée.", 403);
  const { slug, id } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return refus("Votre session a expiré : reconnectez-vous.", 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return refus("Produit introuvable.", 404);
  if (!PEUT_MODIFIER.includes(boutique.role)) return refus("Votre rôle dans l'équipe ne permet pas de modifier la fiche.", 403);

  const corps = (await req.json().catch(() => ({}))) as { genre?: unknown; texte?: unknown };
  const genre: Genre = corps.genre === "google" ? "google" : "fiche";
  // La description de la fiche part de ce que le champ contient (des notes, un brouillon) ; Google, de la fiche enregistrée.
  const texte = genre === "fiche" && typeof corps.texte === "string" ? corps.texte.slice(0, 5000) : undefined;

  const sb = await clientSession();
  const b = boutique.boutique_id;
  const [{ data: etat }, { data: fiches }, cadre] = await Promise.all([
    sb.rpc("gestion_redaction_etat", { p_boutique_id: b }),
    sb.rpc("gestion_redaction_fiches", { p_boutique_id: b, p_produits: [id] }),
    cadreDeGestion(sb, b),
  ]);
  if (!redactionOuverte(etat as EtatRedaction | null)) return refus("La rédaction par l'IA n'est pas ouverte pour votre boutique.", 403);
  const fiche = ((fiches ?? []) as FicheIA[])[0];
  if (!fiche || !cadre) return refus("Produit introuvable.", 404);

  // La limite du jour : réservée avant l'appel (deux demandes simultanées ne la dépassent pas).
  const { error: limite } = await sb.rpc("gestion_redaction_reserver", { p_boutique_id: b, p_nombre: 1 });
  if (limite) return refus(messageRedaction(limite.hint, limite.message), limite.hint === "redaction_limite" ? 429 : 403);

  const r = await proposer(genre, faitsDe(cadre, fiche, texte));
  const { error: note } = await sb.rpc("gestion_redaction_noter", { p_boutique_id: b, p_usage: compte([r]) });
  if (note) console.error("Rédaction : coût non noté", note.message);
  const { data: apres } = await sb.rpc("gestion_redaction_etat", { p_boutique_id: b });
  const restantes = (apres as EtatRedaction | null)?.restantes ?? null;
  // Une proposition écartée (elle inventait, elle n'a pas abouti) est une réponse, pas une panne : 200 et ok: false.
  if (!r.ok) return Response.json({ ok: false, erreur: r.raison, restantes }, { headers: PRIVE });
  return Response.json({ ok: true, proposition: r.proposition, restantes }, { headers: PRIVE });
}
