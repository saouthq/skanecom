/* ============================================================================
   LES DEUX PORTES — la console de la plateforme et le backoffice des
   boutiques n'entrent pas par la même adresse.

   · LA CONSOLE (NEXT_PUBLIC_CONSOLE_HOTE, console.skanecom.com) : l'équipe
     SkanEcom, et elle seule. Un commerçant qui s'y connecte est refusé, avec
     l'adresse de son backoffice. Le backoffice d'une boutique y reste
     servi pour l'ACCÈS SUPPORT (un administrateur qui entre chez un client
     depuis la console, sans changer d'adresse ni de session).
   · LE BACKOFFICE (NEXT_PUBLIC_GESTION_HOTE, app.skanecom.com) : les équipes
     des boutiques. Aucune page de la console n'y existe (404 dès la façade,
     src/proxy.ts), et la console ne s'y ouvre pour personne, administrateur
     compris (lib/console/session.ts).

   Les sessions ne se partagent pas : les cookies de GoTrue sont posés par
   adresse.

   Sans NEXT_PUBLIC_GESTION_HOTE (ou égal à celui de la console) : une seule
   adresse et une porte COMMUNE, comme avant le 01/12/2026.

   Ce fichier est lu par la façade (src/proxy.ts) : rien que des constantes
   et des fonctions pures.
   ========================================================================== */

const propre = (v: string | undefined) => (v ?? "").trim().toLowerCase();

export const HOTE_CONSOLE = propre(process.env.NEXT_PUBLIC_CONSOLE_HOTE);
export const HOTE_GESTION = propre(process.env.NEXT_PUBLIC_GESTION_HOTE) || HOTE_CONSOLE;
export const PORTES_SEPAREES = HOTE_CONSOLE !== "" && HOTE_GESTION !== HOTE_CONSOLE;

export type Porte = "commune" | "console" | "gestion";

/** L'en-tête que la façade pose sur chaque requête : par quelle porte elle est entrée. */
export const EN_TETE_PORTE = "x-skanecom-porte";

/** L'adresse d'un hôte (« app.skanecom.com », « gestion.localhost » en local). */
function adresseDe(hote: string): string | null {
  if (!/^[a-z0-9.-]+$/.test(hote)) return null;
  return hote === "localhost" || hote.endsWith(".localhost") ? `http://${hote}:${process.env.PORT || "4200"}` : `https://${hote}`;
}

/** L'adresse de la console (sans barre finale), ou null si elle n'est pas réglée. */
export function adresseConsole(): string | null {
  return adresseDe(HOTE_CONSOLE);
}

/** L'adresse du backoffice des boutiques — celle de la console tant que les portes sont communes. */
export function adresseGestion(): string | null {
  return adresseDe(HOTE_GESTION);
}

/** Ce que la porte des boutiques sert, en plus du backoffice lui-même : de quoi entrer (connexion,
 *  second facteur, lien d'accès, mot de passe oublié, nouvelle adresse), les gestes de « Mon compte », le retour de
 *  SkanFact, le signalement d'une page cassée. Tout le reste est la console : il n'y existe pas. */
const CHEMINS_GESTION = [
  "/gestion", "/connexion", "/session", "/double-authentification", "/mot-de-passe-oublie", "/bienvenue", "/refuse", "/changer-adresse",
  "/compte/adresse", "/compte/mot-de-passe", "/compte/nom", "/compte/codes-secours", "/compte/deconnexion", "/skanfact", "/erreur", "/favicon.ico",
];

export function cheminDeGestion(chemin: string): boolean {
  return CHEMINS_GESTION.some((c) => chemin === c || chemin.startsWith(`${c}/`));
}
