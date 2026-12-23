import { chargeCadre } from "@/lib/boutique";
import { memeOrigine } from "@/lib/origine";
import { clientService } from "@/lib/console/service";
import { envoyer } from "@/lib/courriels/envoi";
import { adresseConsole } from "@/lib/console/portes";
import { ipDuVisiteur, verifierTurnstile } from "@/lib/turnstile";
import { SAISIE_MINIMUM_MS } from "@/lib/duree-saisie";
import { t } from "@/lib/i18n";

/* « Vous voulez la même ? » — la demande laissée sur une boutique de
   démonstration (components/RubanDemonstration.tsx). Elle devient un
   prospect de la console (public.demonstration_demander, ouverte au seul
   serveur), et l'équipe SkanEcom est prévenue par e-mail.

   Contre les robots, comme le formulaire de contact : le champ piège
   rempli, ou un envoi en moins de deux secondes, reçoivent la même réponse
   qu'une vraie demande, sans rien enregistrer ; la base compte les demandes
   d'un même visiteur (une empreinte de son adresse, jamais l'adresse). */

export const dynamic = "force-dynamic";

const LISIBLES = new Set(["commerce", "telephone", "essais"]);
const CHAMPS = new Set(["commerce", "telephone"]);

const reponse = (corps: unknown, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

const chaine = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const html = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** L'empreinte du visiteur : son adresse, signée par une clé du serveur (elle ne se retrouve pas). */
async function empreinte(req: Request): Promise<string | null> {
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!ip || !secret) return null;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signe = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`demonstration:${ip}`));
  return Array.from(new Uint8Array(signe), (o) => o.toString(16).padStart(2, "0")).join("");
}

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "origine" }, 403);
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre?.demonstration) return reponse({ ok: false, raison: "reglage" }, 404);

  const corps = ((await req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  const duree = typeof corps.duree === "number" ? corps.duree : null;
  if (chaine(corps.site, 200).trim() || (duree !== null && duree < SAISIE_MINIMUM_MS)) return reponse({ ok: true });
  if (!(await verifierTurnstile(corps.turnstile, ipDuVisiteur(req)))) {
    return reponse({ ok: false, raison: "robot", champ: null, message: t.formulaire.robot }, 422);
  }

  const { data, error } = await clientService().rpc("demonstration_demander", {
    p_boutique_id: cadre.boutique.id,
    p_commerce: chaine(corps.commerce, 160),
    p_contact: chaine(corps.contact, 160),
    p_telephone: chaine(corps.telephone, 40),
    p_empreinte: await empreinte(req),
  });
  if (error) {
    if (error.hint && LISIBLES.has(error.hint)) {
      return reponse({ ok: false, raison: error.hint, champ: CHAMPS.has(error.hint) ? error.hint : null, message: error.message }, 422);
    }
    console.error(`demonstration_demander (${boutique}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "serveur" }, 500);
  }

  // L'équipe SkanEcom prévenue ; un envoi manqué ne perd rien : le prospect est dans la console.
  const resultat = data as { demonstration: string; equipe: string[] };
  const commerce = chaine(corps.commerce, 160).trim().replace(/\s+/g, " ");
  const contact = chaine(corps.contact, 160).trim().replace(/\s+/g, " ");
  const telephone = chaine(corps.telephone, 40).trim();
  const console_ = adresseConsole();
  const lignes = [
    `${commerce}${contact ? ` (${contact})` : ""} veut sa boutique.`,
    `Son numéro : ${telephone}`,
    `Vu sur la démonstration « ${resultat.demonstration} ».`,
    ...(console_ ? [`Le prospect : ${console_}/prospects`] : []),
  ];
  const envois = await Promise.allSettled((resultat.equipe ?? []).slice(0, 5).map((a) => envoyer({
    a, nom: "SkanEcom", sujet: `Un commerçant veut sa boutique : ${commerce}`,
    texte: lignes.join("\n"), html: lignes.map((l) => `<p>${html(l)}</p>`).join(""), nature: "equipe",
  })));
  for (const e of envois) {
    if (e.status === "rejected" || !e.value.ok) console.error(`demande de démonstration (${boutique}) : e-mail non parti`);
  }
  return reponse({ ok: true });
}
