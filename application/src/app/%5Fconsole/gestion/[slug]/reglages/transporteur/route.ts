import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { memeOrigine, vers } from "@/lib/console/http";
import { chiffrementPret, chiffrer } from "@/lib/gestion/chiffre";
import { TRANSPORTEURS, contexteTransporteur, estTransporteur } from "@/lib/transporteurs";

/* ============================================================================
   LE TRANSPORTEUR CONNECTÉ (Réglages → Livraison) — brancher le compte de la
   boutique chez un transporteur (sa clé, chiffrée ici, rangée par la base
   qui redit le rôle), ou le retirer. Comme Konnect.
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
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const dire = (m: string, ok = false) =>
    vers(`/gestion/${slug}/reglages/livraison?${new URLSearchParams({ ...(ok ? { ok: m } : { erreur: m }), dans: "transporteur" })}#t-transporteur`);
  const b = boutique.boutique_id;
  const sb = await clientSession();

  if (texte("geste") === "retirer") {
    const { data, error } = await sb.rpc("gestion_transporteur_retirer", { p_boutique_id: b });
    if (error) return dire("Seuls le propriétaire et les administrateurs retirent le transporteur.");
    return dire(data ? "Transporteur retiré : le transporteur et le suivi s'écrivent de nouveau à la main." : "Aucun transporteur à retirer.", true);
  }

  const lecture = await sb.rpc("gestion_transporteur", { p_boutique_id: b });
  if (lecture.error) return dire("Seuls le propriétaire et les administrateurs branchent un transporteur.");
  const code = texte("transporteur");
  if (!estTransporteur(code)) return dire("Choisissez un transporteur.");
  const t = TRANSPORTEURS[code];
  const mode = texte("mode") === "reel" ? "reel" : "essai";
  let chiffre: string | null = null;
  let fin: string | null = null;
  if (t.cle) {
    const cle = texte("cle");
    if (cle.length < 8 || cle.length > 400 || /\s/.test(cle)) return dire(`La clé d'API ${t.nom} est illisible : copiez-la entière depuis votre espace ${t.nom}.`);
    if (!(await chiffrementPret())) return dire("Le chiffrement des clés n'est pas prêt sur ce serveur : prévenez SkanEcom.");
    chiffre = await chiffrer(cle, contexteTransporteur(b));
    if (!chiffre) return dire("La clé n'a pas pu être chiffrée.");
    fin = cle.slice(-4);
  }
  const { data: u } = await sb.auth.getUser();
  const { error } = await clientService().rpc("transporteur_brancher", {
    p_boutique_id: b, p_user: u.user?.id ?? null, p_transporteur: code, p_cle_chiffree: chiffre, p_cle_fin: fin, p_mode: mode,
  });
  if (error) {
    return dire(error.code === "42501" ? "Seuls le propriétaire et les administrateurs branchent un transporteur."
      : error.hint === "simulation" ? "La simulation est réservée aux boutiques de démonstration : elle écrirait un faux numéro de suivi à vos clients."
      : error.message);
  }
  return dire(t.relie
    ? `${t.nom} branché : sur une commande à préparer, « Créer le colis » relève le numéro de suivi.`
    : `${t.nom} est noté, mais pas encore relié à SkanEcom (il nous faut leur documentation d'API) : le suivi reste à écrire à la main d'ici là.`, true);
}
