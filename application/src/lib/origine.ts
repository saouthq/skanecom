/* La requête vient-elle d'une page du même site ? Exigé de tout formulaire
   qui écrit (console, commande), en plus des cookies SameSite=Lax : un site
   tiers ne peut pas faire poster un formulaire à sa place. */
export function memeOrigine(req: Request): boolean {
  const origine = req.headers.get("origin");
  const hote = req.headers.get("host");
  if (!origine || !hote) return false;
  try {
    return new URL(origine).host === hote;
  } catch {
    return false;
  }
}

/* L'origine de la requête, EN LOCAL seulement (localhost, *.localhost,
   127.0.0.1) ; null ailleurs. Un lien envoyé par e-mail ou remis (invitation,
   mot de passe, confirmation) part de l'adresse réglée — la console, le
   backoffice, le domaine de la boutique —, jamais de l'en-tête Origin, que
   le client écrit (audit du 07/12) : celle-ci n'est qu'un repli, en local,
   quand l'adresse n'est pas réglée. */
export function origineLocale(req: Request): string | null {
  const origine = req.headers.get("origin");
  if (!origine) return null;
  try {
    const u = new URL(origine);
    const local = u.hostname === "localhost" || u.hostname.endsWith(".localhost") || u.hostname === "127.0.0.1";
    return local && (u.protocol === "http:" || u.protocol === "https:") ? u.origin : null;
  } catch {
    return null;
  }
}
