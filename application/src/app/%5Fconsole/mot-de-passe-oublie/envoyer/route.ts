import { clientService } from "@/lib/console/service";
import { ipDe, memeOrigine, vers } from "@/lib/console/http";
import { jetonAcces } from "@/lib/console/equipe-serveur";
import { lienBienvenue } from "@/lib/console/equipe";
import { MARQUE_PLATEFORME, courrielMotDePasse } from "@/lib/courriels/messages";
import { envoyer } from "@/lib/courriels/envoi";
import { porte } from "@/lib/console/session";
import { adresseConsole, adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";

/* Envoyer le lien « mot de passe oublié ». La base en limite le rythme par
   adresse, et par adresse IP (vingt adresses en une heure) ; l'écran répond pareil dans tous les cas (compte ou non, envoyé
   ou trop tôt) : on ne dit jamais quelles adresses ont un compte. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const email = String((await req.formData()).get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const ip = ipDe(req);
  const { data: permis } = await clientService(ip).rpc("compte_demande_mot_de_passe", { p_email: email, p_ip: ip });
  if (permis === true) {
    // Le lien mène à l'adresse réglée de la porte par laquelle la demande est venue — jamais à l'en-tête
    // Origin, que le client écrit (en local seulement, à défaut d'adresse réglée : lib/origine.ts).
    const origine = ((await porte()) === "gestion" ? adresseGestion() : adresseConsole()) ?? origineLocale(req);
    if (!origine) {
      console.error("mot de passe oublié : l'adresse de la console n'est pas réglée, aucun lien ne part");
    } else {
      const r = await jetonAcces(ip, email, "recovery");
      if (r.ok) {
        const c = courrielMotDePasse(MARQUE_PLATEFORME, lienBienvenue(origine, r.jeton, "recovery", email));
        await envoyer({ a: email, nom: MARQUE_PLATEFORME.nom, sujet: c.sujet, html: c.html, texte: c.texte, nature: "equipe" });
      }
    }
  }
  return vers(`/mot-de-passe-oublie?${new URLSearchParams({ envoye: "1", email })}`);
}
