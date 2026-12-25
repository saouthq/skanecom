import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";

/* ============================================================================
   RATTACHER UN CODE-BARRES À UNE DÉCLINAISON — depuis la réception d'un
   arrivage (components/console/FormReception.tsx) : un code scanné que la
   boutique ne connaît pas encore se rattache sur place à l'article qu'on a
   en main, sans quitter la saisie. La base garde la règle
   (public.gestion_enregistrer_code_barres : les rôles qui tiennent le stock,
   un code par déclinaison, jamais deux fois le même).
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: unknown, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

/** Les codes-barres de la boutique ({ variante_id: code }) : les écrans qui scannent (saisie d'une
 *  commande, commande fournisseur…) y retrouvent l'article d'un code lu. Réservé à l'équipe. */
/** Avec ?code= : l'article qui porte ce code (ou cette référence), son nom et son rayon ; null si personne. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return reponse({ ok: false, codes: {} }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return reponse({ ok: false, codes: {} }, 404);
  const sb = await clientSession();
  const code = new URL(req.url).searchParams.get("code")?.trim().slice(0, 60);
  if (code) {
    const { data, error } = await sb.rpc("gestion_trouver_code", { p_boutique_id: boutique.boutique_id, p_code: code });
    const a = data as { produit: string; libelle: string | null; rayon: string | null } | null;
    return reponse({ ok: !error, article: a ? { nom: `${a.produit}${a.libelle ? ` ${a.libelle}` : ""}`, rayon: a.rayon } : null });
  }
  const { data, error } = await sb.rpc("gestion_codes_barres", { p_boutique_id: boutique.boutique_id });
  if (error) console.error(`gestion_codes_barres (${slug}) : ${error.code} ${error.message}`);
  return reponse({ ok: !error, codes: (data ?? {}) as Record<string, string> });
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, message: "Origine refusée." }, 403);
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return reponse({ ok: false, message: "Votre session a pris fin : reconnectez-vous." }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return reponse({ ok: false, message: "Boutique introuvable." }, 404);

  const corps = ((await req.json().catch(() => null)) as { variante?: unknown; code?: unknown } | null) ?? {};
  const variante = typeof corps.variante === "string" ? corps.variante : "";
  const code = typeof corps.code === "string" ? corps.code.trim().slice(0, 40) : "";
  if (!/^[0-9a-f-]{36}$/i.test(variante) || !code) return reponse({ ok: false, message: "Code ou article manquant." }, 422);

  const sb = await clientSession();
  const { error } = await sb.rpc("gestion_enregistrer_code_barres", { p_boutique_id: boutique.boutique_id, p_variante_id: variante, p_code: code });
  if (error) {
    // Les refus de la base se lisent tels quels (code déjà pris, illisible, rôle sans la main sur le stock).
    const lisible = error.hint === "code_double" || error.hint === "code_barres" || error.hint === "variante" || error.code === "42501";
    if (!lisible) console.error(`gestion_enregistrer_code_barres (${slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, message: lisible ? `${error.message}.` : "Le code n'a pas pu être enregistré. Réessayez." }, 422);
  }
  return reponse({ ok: true });
}
