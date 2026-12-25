import { typographie } from "@/lib/typographie";
import { quand } from "./libelles";

/* ============================================================================
   AVANT DE PARTIR (public.gestion_avant_de_partir ; alpha, clients N072) — ce
   que le client a écrit et que personne n'a lu, ou l'appel qu'il a demandé,
   dit au-dessus du bouton qui expédie, sur la fiche et en lot. Jamais un
   blocage : le bouton reste, il dit seulement « quand même ».
   ========================================================================== */

export type AvantDePartir = {
  numero: string; nom: string;
  /** Ce que l'écran a montré : renvoyé avec le geste, pour voir ce qui est arrivé entre-temps. */
  cle: string;
  genre: "message" | "relance" | "retard" | "non_recue" | "echange" | "correction" | "a_corriger" | "a_annuler" | "appel";
  message: string | null; le: string;
  /** Un appel demandé : ce qui a été noté depuis. */
  appele_le: string | null; repondu_le: string | null; au_livreur: boolean;
};

const prenomDe = (nom: string) => nom.trim().split(/\s+/)[0] || nom;

/** Personne n'a rien fait : le bouton dit « quand même ». Un appel déjà noté est seulement rappelé. */
export const attendEncore = (x: AvantDePartir): boolean => x.genre !== "appel" || (!x.appele_le && !x.repondu_le && !x.au_livreur);

/** Celui qui prépare lit ce que le client demande, sans pouvoir lui répondre : à qui le montrer, plutôt qu'un lien qui ne
 *  mène à rien (alpha, Mourad N105 : « Lui répondre, ou C'est vu », et ni l'un ni l'autre n'était possible à Bilel). */
export const quiRepond = (genre: string): string => typographie(
  genre === "a_annuler" ? "L'annuler revient à qui confirme les commandes : montrez-lui cette demande."
    : genre === "a_corriger" ? "La corriger revient à qui confirme les commandes : montrez-lui cette demande."
      : "Lui répondre revient à qui confirme les commandes : montrez-lui ce message.");

/** Une phrase : qui, et ce qui attend. */
export function phraseAvant(x: AvantDePartir, maintenant: Date): string {
  const p = prenomDe(x.nom);
  switch (x.genre) {
    case "appel": return typographie(`${p} a demandé qu'on l'appelle. ${
      x.appele_le ? `Appel noté ${quand(x.appele_le, maintenant)}.`
        : x.repondu_le ? `Vous lui avez répondu par écrit ${quand(x.repondu_le, maintenant)}.`
          : x.au_livreur ? "C'est dit au livreur." : "Aucun appel n'est noté depuis."}`);
    case "a_annuler": return typographie(`${p} demande d'annuler cette commande.`);
    case "a_corriger": return typographie(`${p} demande de corriger cette commande : rien n'est encore changé.`);
    case "correction": return typographie(`${p} a corrigé sa commande : vérifiez l'étiquette du colis.`);
    default: return typographie(`${p} vous a écrit, et personne ne lui a répondu.`);
  }
}

/** Ce qui est arrivé depuis que l'écran s'est ouvert : à lire avant que ça parte. Null si tout a été montré. */
export function arriveDepuis(tout: AvantDePartir[], vus: string[]): string | null {
  const neufs = tout.filter((x) => attendEncore(x) && !vus.includes(x.cle));
  if (!neufs.length) return null;
  const qui = [...new Set(neufs.map((x) => `${x.nom} (${x.numero})`))];
  return qui.length === 1
    ? `Rien n'est parti : ${qui[0]} vient d'écrire. Lisez son message, puis recommencez.`
    : `Rien n'est parti : ${qui.slice(0, 3).join(", ")}${qui.length > 3 ? ` et ${qui.length - 3} autre${qui.length > 4 ? "s" : ""}` : ""} viennent d'écrire. Lisez leurs messages, puis recommencez.`;
}

/** Un long message, dans la barre du lot : le début, entier sur la fiche. */
export const debut = (message: string, max = 160): string => (message.length <= max ? message : `${message.slice(0, max).replace(/\s+\S*$/, "")}…`);

/** La barre du lot : ce qui attend d'abord. Un appel que le livreur a sur son étiquette ne s'y redit pas, il cacherait le reste. */
export const dansLeLot = (tout: AvantDePartir[], maintenant: Date) => tout.filter((x) => attendEncore(x) || !x.au_livreur)
  .map((x) => ({ numero: x.numero, cle: x.cle, phrase: phraseAvant(x, maintenant), message: x.message ? debut(x.message.trim()) : null, attend: attendEncore(x) }))
  .sort((a, b) => Number(b.attend) - Number(a.attend));
