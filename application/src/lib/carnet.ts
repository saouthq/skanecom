import { chiffresTelephone } from "./commande";

/* ============================================================================
   LE CARNET D'ADRESSES AU TUNNEL — ce que le compte sait déjà remplit la
   commande (bêta, Hajer H014 : connectée, elle retapait tout à chaque achat,
   et s'est trompée d'un chiffre). Une adresse au nom ou au numéro de
   quelqu'un d'autre reste celle d'un colis pour quelqu'un d'autre : c'est
   lui que le livreur appelle, et vous que la boutique remercie (H016).
   ========================================================================== */

export type AdresseCarnet = {
  id?: string; nom_destinataire: string; telephone: string; ligne1: string; ligne2: string | null; ville: string;
  gouvernorat_code: string | null; code_postal: string | null;
};
export type Moi = { nom: string | null; telephone: string | null };

/** Ce que l'adresse remplit au tunnel ; `recoit` : « oui » si quelqu'un d'autre reçoit. */
export type Livraison = {
  nom: string; ligne1: string; ligne2: string; ville: string; gouvernorat: string; codePostal: string;
  recoit: string; recoitNom: string; recoitTelephone: string;
};

const prenom = (nom: string) => nom.trim().split(/\s+/)[0]?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() ?? "";
/** « 20 123 456 », comme le champ l'attend (l'indicatif est à côté) ; "" si ce n'est pas un numéro tunisien. */
export const telephoneCourt = (n: string | null | undefined): string => {
  const huit = n ? chiffresTelephone(n) : null;
  return huit ? `${huit.slice(0, 2)} ${huit.slice(2, 5)} ${huit.slice(5)}` : "";
};

/** À qui va cette adresse : moi (le même numéro, le même prénom), ou quelqu'un d'autre. */
export function livraisonDe(a: AdresseCarnet, moi: Moi): Livraison {
  const lieu = { ligne1: a.ligne1, ligne2: a.ligne2 ?? "", ville: a.ville, gouvernorat: a.gouvernorat_code ?? "", codePostal: a.code_postal ?? "" };
  const [sien, mien] = [telephoneCourt(a.telephone), telephoneCourt(moi.telephone)];
  const autreNumero = Boolean(sien && mien && sien !== mien);
  if (!moi.nom || (!autreNumero && prenom(a.nom_destinataire) === prenom(moi.nom))) {
    return { ...lieu, nom: moi.nom || a.nom_destinataire, recoit: "", recoitNom: "", recoitTelephone: "" };
  }
  return { ...lieu, nom: moi.nom, recoit: "oui", recoitNom: a.nom_destinataire, recoitTelephone: autreNumero ? sien : "" };
}

/** À l'ouverture : le carnet remplit ce qui est encore vide. L'adresse d'un bloc, jamais mêlée à celle qu'on tape. */
export function remplirDuCarnet<C extends Livraison & { telephone: string }>(champs: C, a: AdresseCarnet | null | undefined, moi: Moi): C {
  const suite = { ...champs, telephone: champs.telephone || telephoneCourt(moi.telephone), nom: champs.nom || moi.nom || a?.nom_destinataire || "" };
  if (!a || champs.ligne1.trim() || champs.ville.trim()) return suite;
  const { nom, ...lieu } = livraisonDe(a, moi);
  return { ...suite, nom: champs.nom || nom, ...lieu };
}

/** « Changer de numéro » : un autre client prend la main. Ce que le compte d'avant avait rempli s'en va (son numéro, son nom,
 *  son adresse d'un bloc) ; ce qui a été tapé à la main reste. */
export function retireDuCompte<C extends Livraison & { telephone: string }>(champs: C, adresses: (AdresseCarnet | null | undefined)[], moi: Moi): C {
  const suite = { ...champs };
  if (telephoneCourt(moi.telephone) && telephoneCourt(champs.telephone) === telephoneCourt(moi.telephone)) suite.telephone = "";
  const pose = adresses.filter((a) => a !== null && a !== undefined).map((a) => livraisonDe(a, moi)).find((l) => l.ligne1 === champs.ligne1 && l.ville === champs.ville);
  if (champs.nom && (champs.nom === moi.nom || champs.nom === pose?.nom)) suite.nom = "";
  if (!pose) return suite;
  return { ...suite, ligne1: "", ligne2: "", ville: "", gouvernorat: "", codePostal: "", recoit: "", recoitNom: "", recoitTelephone: "" };
}
