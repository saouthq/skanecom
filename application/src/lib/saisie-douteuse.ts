/* ============================================================================
   UNE SAISIE QUI ÉTONNE — « Merci, 98104566. » : le téléphone tapé à la place
   du nom, « Sfax » pour toute adresse, et la commande partait sans un mot
   (testeurs du 23/12). On ne refuse rien : la page demande une seconde fois
   (« C'est bien votre nom ? »), et celui qui dit oui commande.
   ========================================================================== */

const plie = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Un nom fait de chiffres, une adresse e-mail, une lettre répétée. */
export function nomDouteux(nom: string): boolean {
  const n = nom.trim();
  if (!n) return false;
  if (/\p{N}/u.test(n) || n.includes("@") || !/\p{L}/u.test(n)) return true;
  return new Set(plie(n).replace(/ /g, "")).size === 1;
}

/** Ce qui dit une rue ou un repère, en français comme en arabe écrit en lettres latines. */
const REPERE = /\b(rue|r|av|ave|avenue|bd|bld|boulevard|route|rte|impasse|place|passage|allee|cite|residence|res|immeuble|imm|bloc|lot|lotissement|villa|appartement|appt|apt|etage|km|kilometre|zone|marche|ecole|lycee|mosquee|pharmacie|poste|gare|station|cafe|hopital|clinique|faculte|centre|nahj|charaa|chera|hay|houma|douar|ferme|plage|port|derriere|devant|face|pres|cote)\b/;

/** Une adresse où le livreur ne trouverait personne : rien, la ville ou le gouvernorat répétés, un
 *  numéro seul, deux mots sans rue ni repère (« Menzah 6 »). `noms` : les villes et gouvernorats connus. */
export function adresseDouteuse(a: { ligne1: string; ligne2?: string; ville: string; gouvernorat?: string }, noms: string[] = []): boolean {
  const ligne = plie(a.ligne1);
  if (!ligne) return false;
  if (!/\p{L}/u.test(ligne)) return true;
  // Le complément donne le repère que la première ligne n'a pas.
  if (REPERE.test(plie(a.ligne2 ?? ""))) return false;
  const lieux = [a.ville, a.gouvernorat ?? "", ...noms].map(plie).filter(Boolean);
  if (lieux.includes(ligne)) return true;
  return !REPERE.test(ligne) && !/[؀-ۿ]/.test(a.ligne1) && `${ligne} ${plie(a.ligne2 ?? "")}`.trim().split(" ").length <= 2;
}
