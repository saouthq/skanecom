import { memeOrigine } from "@/lib/origine";
import { clientService } from "@/lib/console/service";
import { envoyer } from "@/lib/courriels/envoi";
import { MARQUE_PLATEFORME, courrielDemandeRecue } from "@/lib/courriels/messages";
import { adresseConsole } from "@/lib/console/portes";
import { ipDuVisiteur, verifierTurnstile } from "@/lib/turnstile";
import { CHAMPS_DEMANDE, courrielEquipe, demandeDeRobot, lireDemande } from "@/lib/site";

/* « Demander ma boutique » — la demande laissée sur le site public de SkanEcom
   (components/site/FormulaireSite.tsx). Elle devient un prospect de la
   console (public.site_demander, ouverte au seul serveur), et l'équipe
   SkanEcom est prévenue par e-mail.

   Contre les robots, comme « Vous voulez la même ? » : le champ piège
   rempli, ou un envoi en moins de deux secondes, reçoivent la même réponse
   qu'une vraie demande, sans rien enregistrer ; Turnstile quand il est
   branché ; la base compte les demandes d'un même visiteur (une empreinte
   de son adresse, jamais l'adresse). */

export const dynamic = "force-dynamic";

const LISIBLES = new Set([...CHAMPS_DEMANDE, "essais"]);

const reponse = (corps: unknown, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

const html = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** L'empreinte du visiteur : son adresse, signée par une clé du serveur (elle ne se retrouve pas). */
async function empreinte(req: Request): Promise<string | null> {
  const ip = ipDuVisiteur(req) ?? "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!ip || !secret) return null;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signe = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`site:${ip}`));
  return Array.from(new Uint8Array(signe), (o) => o.toString(16).padStart(2, "0")).join("");
}

export async function POST(req: Request) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "origine" }, 403);
  const corps = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (demandeDeRobot(corps)) return reponse({ ok: true });
  if (!(await verifierTurnstile(corps?.turnstile, ipDuVisiteur(req)))) {
    return reponse({ ok: false, raison: "robot", champ: null, message: "Nous n'avons pas pu vérifier que vous n'êtes pas un robot : réessayez." }, 422);
  }

  const d = lireDemande(corps);
  const { data, error } = await clientService().rpc("site_demander", {
    p_commerce: d.commerce, p_contact: d.contact, p_telephone: d.telephone, p_email: d.email, p_metier: d.metier,
    p_ville: d.ville, p_message: d.message, p_modele: d.modele, p_empreinte: await empreinte(req),
  });
  if (error) {
    if (error.hint && LISIBLES.has(error.hint)) {
      return reponse({ ok: false, raison: error.hint, champ: CHAMPS_DEMANDE.has(error.hint) ? error.hint : null, message: error.message }, 422);
    }
    console.error(`site_demander : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "serveur" }, 500);
  }

  // L'équipe SkanEcom prévenue ; un envoi manqué ne perd rien : le prospect est dans la console.
  const resultat = data as { nouveau: boolean; equipe: string[] };
  const { sujet, lignes } = courrielEquipe(d, adresseConsole(), resultat.nouveau);
  const envois = await Promise.allSettled((resultat.equipe ?? []).slice(0, 5).map((a) => envoyer({
    a, nom: "SkanEcom", sujet, texte: lignes.join("\n"), html: lignes.map((l) => (l ? `<p>${html(l)}</p>` : "")).join(""), nature: "equipe",
  })));
  for (const e of envois) {
    if (e.status === "rejected" || !e.value.ok) console.error("demande du site : e-mail non parti");
  }
  // L'accusé, à qui a laissé son e-mail (alpha, 23/12 : « rien dans ma boîte, est-ce parti ? »). Une seconde
  // demande du même numéro n'en envoie pas un second.
  let accuse = false;
  if (d.email.trim() && resultat.nouveau) {
    const c = courrielDemandeRecue(MARQUE_PLATEFORME);
    const envoi = await envoyer({ a: d.email.trim(), nom: MARQUE_PLATEFORME.nom, sujet: c.sujet, html: c.html, texte: c.texte, nature: "equipe" }).catch(() => null);
    accuse = envoi?.ok === true;
  }
  return reponse({ ok: true, accuse });
}
