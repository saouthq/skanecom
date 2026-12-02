import { adresseConsole, adresseGestion } from "@/lib/console/portes";
import { enFond } from "@/lib/gestion/skanfact";
import { envoyer } from "./envoi";
import { MARQUE_PLATEFORME } from "./messages";
import { rendre, type Courriel } from "./modele";

/* ============================================================================
   LES E-MAILS DE L'ASSISTANCE (migration …_tickets.sql) — au nom de SkanEcom :
   à l'équipe SkanEcom quand une boutique ouvre un ticket ou y répond ; à ceux
   de la boutique qui ont écrit dans le ticket quand SkanEcom répond. Le
   ticket, lui, est déjà en base : un e-mail manqué ne perd rien, et le menu
   des deux côtés porte un compteur.
   ========================================================================== */

type Boutique = { slug: string; nom: string };

const lignes = (texte: string | null) => (texte ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 40);

/** À SkanEcom : une boutique a écrit. */
export function courrielTicketBoutique(d: {
  numero: number; sujet: string; boutique: Boutique; auteur: string | null; texte: string | null;
  bloquant: boolean; nouveau: boolean; rouvert?: boolean; capture: boolean;
}, lien: string | null): Courriel {
  const quoi = d.nouveau ? "Nouveau ticket" : d.rouvert ? "Ticket rouvert" : "Réponse de la boutique";
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${d.bloquant ? "[Bloquant] " : ""}Ticket n° ${d.numero} · ${d.boutique.nom} : ${d.sujet}`,
    apercu: `${quoi}${d.auteur ? `, par ${d.auteur}` : ""}`,
    titre: `${quoi} · n° ${d.numero}`,
    paragraphes: [
      `${d.boutique.nom}${d.auteur ? ` (${d.auteur})` : ""} ${d.nouveau ? "a ouvert un ticket" : d.rouvert ? "a rouvert un ticket résolu" : "a répondu"} : « ${d.sujet} ».`,
      ...(d.bloquant ? ["La boutique dit que ce problème l'empêche de travailler."] : []),
    ],
    encarts: [{ titre: "Son message", lignes: [...lignes(d.texte), ...(d.capture ? ["(une capture d'écran est jointe au ticket)"] : [])] }],
    bouton: lien ? { libelle: "Ouvrir le ticket", url: lien } : undefined,
    notes: [],
    raison: "Vous recevez cet e-mail parce que vous êtes de l'équipe SkanEcom.",
  });
}

/** À la boutique : SkanEcom a écrit. */
export function courrielTicketSkanEcom(d: {
  numero: number; sujet: string; boutique: Boutique; texte: string | null; etat: string; nouveau: boolean; capture: boolean;
}, lien: string | null): Courriel {
  const suite = d.etat === "resolu" ? "Le ticket est marqué résolu : si ce n'est pas réglé, répondez-y, il se rouvre."
    : d.etat === "attente" ? "Nous attendons votre réponse pour continuer."
    : "Nous nous en occupons et revenons vers vous.";
  return rendre(MARQUE_PLATEFORME, {
    sujet: d.nouveau ? `Ticket n° ${d.numero} ouvert pour ${d.boutique.nom} : ${d.sujet}` : `Réponse à votre ticket n° ${d.numero} : ${d.sujet}`,
    apercu: d.nouveau ? "SkanEcom a ouvert un ticket pour votre boutique" : "SkanEcom vous a répondu",
    titre: d.nouveau ? `Un ticket ouvert pour vous · n° ${d.numero}` : `SkanEcom vous a répondu · n° ${d.numero}`,
    paragraphes: [
      d.nouveau
        ? `Nous avons ouvert un ticket pour ${d.boutique.nom}, pour garder la trace de ce que nous nous sommes dit : « ${d.sujet} ».`
        : `Voici notre réponse à votre ticket « ${d.sujet} ».`,
    ],
    encarts: [{ titre: "Notre message", lignes: [...lignes(d.texte), ...(d.capture ? ["(une capture d'écran est jointe au ticket)"] : [])] }],
    bouton: lien ? { libelle: "Lire et répondre", url: lien } : undefined,
    notes: [suite],
    raison: `Vous recevez cet e-mail parce que vous suivez ce ticket pour ${d.boutique.nom}. Répondez depuis le backoffice, pas à cet e-mail.`,
  });
}

function partir(adresses: unknown, c: Courriel, numero: number): void {
  const liste = (Array.isArray(adresses) ? adresses : []).filter((a): a is string => typeof a === "string" && a.includes("@")).slice(0, 12);
  if (!liste.length) return;
  enFond(Promise.allSettled(liste.map((a) => envoyer({ a, nom: MARQUE_PLATEFORME.nom, sujet: c.sujet, html: c.html, texte: c.texte, nature: "equipe" })))
    .then((envois) => {
      for (const e of envois) if (e.status === "rejected" || !e.value.ok) console.error(`ticket ${numero} : e-mail non parti`);
    }));
}

/** Prévenir SkanEcom (en fond : la réponse au commerçant n'attend pas l'e-mail). */
export function annoncerASkanEcom(adresses: unknown, d: Parameters<typeof courrielTicketBoutique>[0]): void {
  const base = adresseConsole();
  partir(adresses, courrielTicketBoutique(d, base ? `${base}/assistance/${d.numero}` : null), d.numero);
}

/** Prévenir la boutique. */
export function annoncerALaBoutique(adresses: unknown, d: Parameters<typeof courrielTicketSkanEcom>[0]): void {
  const base = adresseGestion();
  partir(adresses, courrielTicketSkanEcom(d, base ? `${base}/gestion/${d.boutique.slug}/assistance/${d.numero}` : null), d.numero);
}
