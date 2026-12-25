import { SAISIE_MINIMUM_MS } from "@/lib/duree-saisie";
import { STRUCTURES_CONSOLE } from "@/lib/console/structures";
import { LIBELLES_THEME } from "@/lib/console/libelles";
import { toutCompris } from "@/lib/console/payer";
import { moyensDeJoindre, type ContactSkanEcom, type MoyenDeJoindre } from "@/lib/joindre-skanecom";

/* ============================================================================
   LE SITE PUBLIC DE SKANECOM (skanecom.com) — ce qu'il montre et ce qu'il
   reçoit, en fonctions pures (la page, sa route et la façade s'en servent).

   Son adresse : NEXT_PUBLIC_SITE_HOTE (skanecom.com ; skanecom.localhost en
   local). « www. » devant redirige vers elle. Sans réglage : pas de site, la
   façade traite l'adresse comme une boutique inconnue.

   Ce qu'il montre vient de la base (public.site_contenu, migration
   …_site_public) : les formules (le prix seulement s'il est fixé et montré), les
   démonstrations que la console y met, les métiers. Rien d'inventé : pas de
   chiffre de clients, pas d'avis, pas de prix qui n'existe pas.
   ========================================================================== */

export { adresseHote, hoteDuSite, hoteSite } from "@/lib/site-hote";

// --- Ce que la base rend ---------------------------------------------------------------------

export type FormuleSite = { code: string; nom: string; description: string | null; prix_mensuel_millimes: number | null; droits: string[] };
export type DroitSite = { code: string; groupe: string; libelle: string; description: string | null };
/** `apparence` : ce que la page reprend de sa vitrine (lettre des titres, photos), lu par lib/site-habillage.ts. */
export type DemoSite = { slug: string; nom: string; hote: string; structure: string | null; apparence?: unknown };
export type MetierSite = { code: string; nom: string };
/** `joindre` : où appeler ou écrire à SkanEcom (console → E-mails → Envoi), vide tant que rien n'est réglé. */
export type ContenuSite = { formules: FormuleSite[]; droits: DroitSite[]; demonstrations: DemoSite[]; metiers: MetierSite[]; joindre: MoyenDeJoindre[] };

const liste = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** La réponse de public.site_contenu, toujours bien formée (une base muette donne des listes vides). */
export function contenuSite(brut: unknown, contact?: ContactSkanEcom): ContenuSite {
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  return {
    formules: liste<FormuleSite>(o.formules).map((f) => ({ ...f, droits: liste<string>(f.droits) })),
    droits: liste<DroitSite>(o.droits),
    demonstrations: liste<DemoSite>(o.demonstrations),
    metiers: liste<MetierSite>(o.metiers),
    joindre: contact ? moyensDeJoindre(contact) : [],
  };
}

// --- Les formules ----------------------------------------------------------------------------

const NOMBRE = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

/** Le même prix, avec la TVA et le timbre (« 59,310 TND à payer, TVA et timbre fiscal compris ») : ce que la facture demandera. */
export function prixFormuleTtc(millimes: number | null | undefined): string | null {
  return prixFormule(millimes) === null ? null : toutCompris(millimes!);
}

/** Le prix mensuel d'une formule, lisible, hors taxe (« 49 TND HT par mois ») ; null tant que SkanEcom ne l'a pas fixé. */
export function prixFormule(millimes: number | null | undefined): string | null {
  if (millimes === null || millimes === undefined || !Number.isFinite(millimes) || millimes < 0) return null;
  return `${NOMBRE.format(millimes / 1000).replace(/\u202f/g, "\u00a0")}\u00a0TND HT par mois`;
}

/** Les familles de fonctions, dans l'ordre où la page les présente. */
export const GROUPES_DROITS: { code: string; titre: string }[] = [
  { code: "vendre", titre: "Vendre plus" },
  { code: "fideliser", titre: "Faire revenir" },
  { code: "modules", titre: "Les modules" },
  { code: "mesurer", titre: "Mesurer" },
];

export type LigneComparatif = { code: string; libelle: string; description: string | null; formules: Record<string, boolean> };

/** Ce qu'aucune formule n'ouvre ni ne ferme : toute boutique l'a (sans droit dans plateforme.droits). Dit en tête du
 *  comparatif : sa seule ligne sur les factures, « au nom d'une société », était « Non incluse » en Essentiel. */
export const DANS_TOUTES: { code: string; libelle: string; description: string }[] = [
  { code: "backoffice", libelle: "Votre vitrine et votre backoffice", description: "Au téléphone comme à l'ordinateur." },
  { code: "livraison", libelle: "Le paiement à la livraison", description: "Avec le suivi des colis et de l'argent chez les livreurs." },
  { code: "factures", libelle: "Une facture par commande, d'un bouton", description: "Son numéro, votre matricule fiscal, la TVA : à imprimer, par e-mail ou sur WhatsApp." },
  { code: "google", libelle: "Le référencement sur Google", description: "Vos fiches et vos rayons préparés pour la recherche." },
];

/** Le comparatif des formules : par famille, chaque fonction et les formules qui l'ouvrent. Une famille
 *  inconnue de la page passe en dernier, sous son propre nom ; une famille vide n'apparaît pas. */
export function comparatif(c: Pick<ContenuSite, "formules" | "droits">): { code: string; titre: string; lignes: LigneComparatif[] }[] {
  if (!c.droits.length) return [];
  const partout = Object.fromEntries(c.formules.map((f) => [f.code, true]));
  const connus = new Set(GROUPES_DROITS.map((g) => g.code));
  const autres = [...new Set(c.droits.map((d) => d.groupe).filter((g) => !connus.has(g)))].map((g) => ({ code: g, titre: g }));
  return [{ code: "toutes", titre: "Dans toutes les formules", lignes: DANS_TOUTES.map((l) => ({ ...l, formules: partout })) }, ...[...GROUPES_DROITS, ...autres]
    .map((g) => ({
      ...g,
      lignes: c.droits.filter((d) => d.groupe === g.code).map((d) => ({
        code: d.code, libelle: d.libelle, description: d.description,
        formules: Object.fromEntries(c.formules.map((f) => [f.code, f.droits.includes(d.code)])),
      })),
    }))
    .filter((g) => g.lignes.length > 0)];
}

/** Dans quelles formules se trouve une fonction : rien si toutes l'ont (rien à préciser), sinon « Formules
 *  Pro et Complète ». La page présentait la relance des paniers à tous, le tableau disait non (alpha). */
export function reserveA(formules: Pick<FormuleSite, "nom" | "droits">[], droits: string[]): string | null {
  const avec = formules.filter((f) => droits.every((d) => f.droits.includes(d)));
  if (!avec.length || avec.length === formules.length) return null;
  const noms = avec.map((f) => f.nom);
  return noms.length === 1 ? `Formule ${noms[0]}` : `Formules ${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
}

/** « Combien ça coûte ? » : à partir de quel prix, si la console l'a fixé ; sinon, quand on le dit. */
export function reponsePrix(formules: Pick<FormuleSite, "nom" | "prix_mensuel_millimes">[]): string {
  const fixes = formules.filter((f) => f.prix_mensuel_millimes !== null).sort((a, b) => a.prix_mensuel_millimes! - b.prix_mensuel_millimes!);
  const complet = prixFormuleTtc(fixes[0]?.prix_mensuel_millimes);
  return fixes.length
    ? `À partir de ${prixFormule(fixes[0].prix_mensuel_millimes)}${complet ? ` (${complet})` : ""}, avec la formule ${fixes[0].nom}. Le prix de votre formule vous est redit au téléphone, avant de commencer.`
    : "Un prix par mois, selon la formule. Nous vous le donnons au premier appel, avant de commencer quoi que ce soit.";
}

// --- Les modèles -----------------------------------------------------------------------------

/** Ce que la page dit d'une structure de vitrine : son nom, et son allure (pas les métiers qu'on lui
 *  prête : la démonstration montrée en a un, qui pourrait le contredire). Inconnue : son code. */
export function structureSite(code: string | null): { nom: string; pour: string | null } {
  const s = STRUCTURES_CONSOLE.find((x) => x.code === code);
  return { nom: (code && LIBELLES_THEME[code]) || code || "Vitrine", pour: s?.pour ?? null };
}

// --- La demande ------------------------------------------------------------------------------

export type DemandeSite = {
  commerce: string; contact: string; telephone: string; email: string; metier: string; ville: string; message: string; modele: string;
};

/** Les bornes de chaque champ, comme la base (public.site_demander) : coupées ici, revérifiées là-bas. */
export const LIMITES_DEMANDE: Record<keyof DemandeSite, number> = {
  commerce: 120, contact: 120, telephone: 40, email: 200, metier: 30, ville: 80, message: 1000, modele: 120,
};

/** Le corps d'une demande, lu champ par champ : une chaîne, coupée à sa borne ; tout le reste, vide. */
export function lireDemande(corps: unknown): DemandeSite {
  const o = (corps && typeof corps === "object" ? corps : {}) as Record<string, unknown>;
  const champ = (k: keyof DemandeSite) => (typeof o[k] === "string" ? (o[k] as string).slice(0, LIMITES_DEMANDE[k]) : "");
  return {
    commerce: champ("commerce"), contact: champ("contact"), telephone: champ("telephone"), email: champ("email"),
    metier: champ("metier"), ville: champ("ville"), message: champ("message"), modele: champ("modele"),
  };
}

/** Un robot : le champ piège rempli, ou un envoi en moins de deux secondes après l'ouverture du formulaire. */
export function demandeDeRobot(corps: unknown): boolean {
  const o = (corps && typeof corps === "object" ? corps : {}) as Record<string, unknown>;
  const piege = typeof o.site === "string" && o.site.trim() !== "";
  const vite = typeof o.duree === "number" && o.duree < SAISIE_MINIMUM_MS;
  return piege || vite;
}

/** Les champs qu'une erreur de la base désigne (son « hint ») : le formulaire y amène le visiteur. */
export const CHAMPS_DEMANDE = new Set(["commerce", "contact", "telephone", "email", "ville", "message"]);

/** L'e-mail qui prévient l'équipe SkanEcom : quoi, qui, comment le rappeler, où le retrouver. */
export function courrielEquipe(d: DemandeSite, console_: string | null, nouveau: boolean): { sujet: string; lignes: string[] } {
  const net = (s: string) => s.trim().replace(/\s+/g, " ");
  const commerce = net(d.commerce);
  const contact = net(d.contact);
  return {
    sujet: `${nouveau ? "Une demande" : "Une nouvelle demande"} depuis le site : ${commerce}`,
    lignes: [
      `${commerce}${contact ? ` (${contact})` : ""} veut sa boutique.`,
      `Son numéro : ${d.telephone.trim()}`,
      ...(d.email.trim() ? [`Son e-mail : ${d.email.trim()}`] : []),
      ...(net(d.ville) ? [`Sa ville : ${net(d.ville)}`] : []),
      ...(net(d.modele) ? [`Le modèle qui lui plaît : ${net(d.modele)}`] : []),
      ...(d.message.trim() ? ["", d.message.trim()] : []),
      ...(nouveau ? [] : ["", "(Le même numéro avait déjà demandé aujourd'hui : son prospect est complété.)"]),
      ...(console_ ? ["", `Le prospect : ${console_}/prospects`] : []),
    ],
  };
}
