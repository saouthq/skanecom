/* Le texte du SMS d'un code. À part et sans import : le relais de l'API locale (outils/relais-rest.mjs) le lit
   tel quel, pour qu'un essai montre le SMS que le client recevra. */

/** L'alphabet d'un SMS ordinaire (GSM 7 bits) : 160 signes. Un seul signe en dehors — « ê », « … », « ’ » — et le
 *  SMS passe à 70 signes : deux SMS payés pour un code. */
const GSM = /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà!"#%&'()*+,\-./:;<=>?¡\n]*$/;

/** « Fête & Déco » → « Fete & Déco » : les accents qui coûtent partent, les autres restent. Un nom en arabe reste en arabe. */
function enGsm(nom: string): string {
  return Array.from(nom.replace(/[’‘`]/g, "'").replace(/[«»“”]/g, '"').replace(/[–—]/g, "-").replace(/œ/g, "oe").replace(/Œ/g, "Oe"))
    .map((c) => (GSM.test(c) ? c : c.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))
    .join("");
}

/** Le nom de la boutique, écrit et raccourci pour un SMS. */
export function nomPourSms(nom: string): string {
  const propre = enGsm(nom.trim());
  // Quarante signes tiennent largement ; hors de l'alphabet ordinaire (l'arabe), dix-huit pour rester en un SMS.
  const max = GSM.test(propre) ? 40 : 18;
  return propre.length > max ? `${propre.slice(0, max - 1).trimEnd()}.` : propre;
}

/** Le nom de la boutique d'abord — c'est lui que l'acheteur reconnaît —, puis le code, puis la consigne. */
export function texteSms(nom: string, code: string): string {
  return `${nomPourSms(nom)} : votre code est ${code}. Ne le donnez à personne.`;
}
