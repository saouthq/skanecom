// Tient lieu, en local, de l'API Claude d'Anthropic : la rédaction des fiches
// au backoffice (application/src/lib/gestion/claude.ts, module redaction).
// L'application y vient quand ANTHROPIC_ADRESSE le désigne (outils/api-locale.sh
// le pose pour le poste et pour les parcours de la CI) :
//   ANTHROPIC_ADRESSE=http://127.0.0.1:54321/claude-dev
//   POST /claude-dev/v1/messages            (x-api-key, ou Authorization: Bearer)
// Il rend une proposition DÉTERMINISTE, tirée des seules données reçues entre
// <fiche> et </fiche> (les lignes « Clé : valeur » de lib/gestion/redaction.ts),
// au format de la sortie demandée (output_config.format : le titre et la
// description pour Google, ou la description de la fiche), avec un compte de
// jetons plausible (la consigne mise en cache au premier appel, relue ensuite).
// Pour essayer chaque chemin :
//   · une clé qui contient « refusee » : 401 (clé refusée) ;
//   · une clé qui contient « panne » : 529 (service surchargé) ;
//   · une fiche dont les données contiennent « INVENTE » : la proposition
//     invente une garantie et une origine — la vérification de l'application
//     doit la refuser.
// Gardé en mémoire : jamais en production.
import { randomBytes } from "node:crypto";

export const PREFIXE = "/claude-dev";
const CONSIGNES_VUES = new Set(); // les consignes déjà « mises en cache »

const json = (res, statut, corps, entetes = {}) =>
  res.writeHead(statut, { "content-type": "application/json", "request-id": `req_dev_${randomBytes(6).toString("hex")}`, ...entetes }).end(JSON.stringify(corps));
const erreur = (res, statut, type, message) => json(res, statut, { type: "error", error: { type, message } });

/** Le texte d'un message (une chaîne, ou des blocs de texte). */
const texteDe = (contenu) => (typeof contenu === "string" ? contenu : Array.isArray(contenu) ? contenu.map((b) => b?.text ?? "").join("\n") : "");

/** Les données de la fiche : les lignes entre <fiche> et </fiche>, « Clé : valeur ». */
export function lireFiche(message) {
  const bloc = /<fiche>\n?([\s\S]*?)\n?<\/fiche>/.exec(message)?.[1] ?? "";
  const f = { brut: bloc, caracteristiques: [], declinaisons: [] };
  const CONNUES = { Boutique: "boutique", Produit: "nom", Marque: "marque", Rayon: "rayon", Prix: "prix", Paiement: "paiement",
    Livraison: "livraison", "Délai de livraison": "delai", "Garantie de la boutique": "garantie", "Description actuelle": "description", Vente: "vente" };
  for (const ligne of bloc.split("\n")) {
    const i = ligne.indexOf(" : ");
    if (i < 0) continue;
    const cle = ligne.slice(0, i).trim();
    const valeur = ligne.slice(i + 3).trim();
    const axe = /^(.+) \((\d+) choix\)$/.exec(cle);
    if (CONNUES[cle]) f[CONNUES[cle]] = valeur;
    else if (axe) f.declinaisons.push({ axe: axe[1], valeurs: valeur.split(", ") });
    else f.caracteristiques.push({ libelle: cle, valeur });
  }
  return f;
}

/** Ajoute les phrases dans l'ordre, tant que le texte tient dans `max`. */
function assemble(phrases, max) {
  let t = "";
  for (const p of phrases.filter(Boolean)) {
    const essai = t ? `${t} ${p}` : p;
    if (essai.length <= max) t = essai;
  }
  return t;
}

const minuscule = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const dernier = (rayon) => (rayon ?? "").split(" > ").at(-1) ?? "";

/** Ce que le simulateur « écrit » pour une fiche : rien que ses données. */
export function proposition(genre, f) {
  const nom = f.nom ?? "Produit";
  const marque = f.marque && !nom.toLowerCase().includes(f.marque.toLowerCase()) ? f.marque : null;
  const cod = /à la livraison/.test(f.paiement ?? "");
  const livre = Boolean(f.paiement) && !f.vente;
  const rassure = cod ? "Paiement à la livraison partout en Tunisie." : livre ? "Livraison partout en Tunisie." : null;
  const invente = /INVENTE/.test(f.brut) ? "Garantie 5 ans, fabriqué en Italie." : null;
  const conseil = f.caracteristiques.length === 0
    ? "Ajoutez la fiche technique (matière, dimensions, poids) : la proposition sera plus précise."
    : !f.description ? "Écrivez quelques mots sur le produit : ils nourriront la proposition." : "";
  if (genre === "google") {
    const base = `${nom}${marque ? ` ${marque}` : ""}`;
    // Jamais deux fois le même nom (la consigne) : la marque de la boutique elle-même n'est pas répétée.
    const avecBoutique = f.boutique && !base.toLowerCase().includes(f.boutique.toLowerCase()) ? `${base} | ${f.boutique}` : base;
    const titre = avecBoutique.length <= 60 ? avecBoutique : base.length <= 60 ? base : base.slice(0, 60).replace(/\s+\S*$/, "");
    const tete = `${base}${f.rayon ? `, au rayon ${minuscule(dernier(f.rayon))}` : ""}.`;
    const carac = f.caracteristiques.length ? `${f.caracteristiques.slice(0, 2).map((c) => `${c.libelle} : ${c.valeur}`).join(", ")}.` : null;
    const choix = f.declinaisons.length ? `Au choix : ${f.declinaisons[0].valeurs.join(", ")}.` : null;
    let description = assemble([tete, invente, carac, rassure, choix], 155);
    if (description.length < 120) description = assemble([description, f.boutique ? `Chez ${f.boutique}.` : null], 155);
    return { titre, description, conseil };
  }
  const p1 = `${nom}${marque ? `, de ${marque}` : ""}${f.rayon ? `, au rayon ${minuscule(dernier(f.rayon))}` : ""}.`
    + (f.description ? ` ${f.description.split(/(?<=\.)\s+/).slice(0, 2).join(" ")}` : "");
  const p2 = [cod ? "Vous payez à la livraison, en espèces." : null, /en ligne/.test(f.paiement ?? "") ? "Le paiement en ligne est aussi possible." : null,
    livre ? "La boutique livre partout en Tunisie." : "Pour le commander, contactez la boutique.", invente].filter(Boolean).join(" ");
  const lignes = [...f.declinaisons.map((d) => `- ${d.axe} : ${d.valeurs.join(", ")}`), ...f.caracteristiques.map((c) => `- ${c.libelle} : ${c.valeur}`)];
  return { description: [p1, p2, lignes.join("\n")].filter(Boolean).join("\n\n"), conseil };
}

/** La réponse de l'API à une demande (corps JSON de POST /v1/messages). */
export function reponse(corps) {
  const systeme = Array.isArray(corps.system) ? corps.system.map((b) => b?.text ?? "").join("\n") : String(corps.system ?? "");
  const message = texteDe(corps.messages?.at(-1)?.content);
  const proprietes = corps.output_config?.format?.schema?.properties ?? {};
  const genre = "titre" in proprietes ? "google" : "fiche";
  const sortie = JSON.stringify(proposition(genre, lireFiche(message)));
  // Les jetons : quatre caractères environ ; la consigne, écrite au cache la première fois, relue ensuite.
  const consigne = Math.ceil(systeme.length / 4);
  const deja = CONSIGNES_VUES.has(systeme);
  CONSIGNES_VUES.add(systeme);
  return {
    id: `msg_dev_${randomBytes(8).toString("hex")}`,
    type: "message",
    role: "assistant",
    model: corps.model,
    content: [{ type: "text", text: sortie }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: Math.ceil(message.length / 4),
      output_tokens: Math.ceil(sortie.length / 4) + 120,
      cache_creation_input_tokens: deja ? 0 : consigne,
      cache_read_input_tokens: deja ? consigne : 0,
    },
  };
}

export function claudeDev(req, res) {
  const [chemin] = req.url.slice(PREFIXE.length).split("?");
  let corps = "";
  req.on("data", (m) => (corps += m));
  req.on("end", () => {
    if (chemin !== "/v1/messages" || req.method !== "POST") return erreur(res, 404, "not_found_error", "Route inconnue");
    // La clé : en-tête x-api-key, ou « Authorization: Bearer … » (le SDK récent).
    const cle = String(req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    if (!cle || cle.includes("refusee")) return erreur(res, 401, "authentication_error", "invalid x-api-key");
    if (cle.includes("panne")) return erreur(res, 529, "overloaded_error", "Overloaded");
    let d;
    try { d = JSON.parse(corps || "{}"); } catch { return erreur(res, 400, "invalid_request_error", "JSON illisible"); }
    if (typeof d.model !== "string" || !(d.max_tokens > 0) || !Array.isArray(d.messages) || !d.messages.length) {
      return erreur(res, 400, "invalid_request_error", "model, max_tokens et messages attendus");
    }
    return json(res, 200, reponse(d));
  });
}
