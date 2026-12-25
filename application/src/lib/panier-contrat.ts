import { paliersDe, totalAvecPaliers, type Palier } from "./paliers";

/* ============================================================================
   CONTRAT DU PANIER — à valider par Max avant qu'il branche le tunnel

   Décision Luna du 11/08 (question alex-1786406877) : la vitrine pose un
   panier LOCAL pour que le site vende, mais sa forme est un CONTRAT et non un
   détail d'implémentation — c'est Max qui branchera le tunnel dessus. Ce
   fichier est le seul endroit où cette forme est définie. Alex ne le modifie
   plus sans repasser par Emma.

   CE QUE CE PANIER EST :  un brouillon de commande, côté navigateur.
   CE QU'IL N'EST PAS :    une réservation de stock, ni une commande, ni un
                           prix engagé. La réservation de stock existe en base
                           (migration `reservation_stock`) et appartient au
                           tunnel.

   ── LE CAS LIMITE, POSÉ DÈS MAINTENANT ───────────────────────────────────
   Entre l'ajout au panier et l'ouverture du tunnel, une variante peut être
   épuisée, retirée ou changée de prix. En COD tunisien c'est le cas NORMAL,
   pas l'exception (le stock bouge au comptoir). Donc :
     · la ligne stocke le prix vu à l'ajout — pour DÉTECTER un écart, jamais
       pour facturer : le prix dû est TOUJOURS relu en base ;
     · `verifieLignes()` ci-dessous confronte le panier à l'état réel et rend
       un verdict par ligne. Le tunnel s'en sert pour prévenir avant de faire
       saisir une adresse ; la vitrine s'en sert pour le compteur d'en-tête.
   ========================================================================== */

/** Clé de stockage, propre à chaque boutique. Deux domaines ont déjà deux
 *  stockages distincts dans le navigateur ; la boutique dans la clé couvre le
 *  cas où deux boutiques partageraient une adresse (aperçu).
 *  Elle porte sa version : le jour où la forme change, un ancien panier n'est
 *  pas lu de travers — il est ignoré, pas « migré à la volée » (une
 *  migration silencieuse de données client est intraçable). */
export function clePanier(boutique: string): string {
  return `skanecom.panier.${boutique}.v1`;
}

export const PANIER_VERSION = 1;

/** Événement émis à chaque écriture, dans l'onglet courant : `storage` ne se
 *  déclenche que dans les AUTRES onglets. Sans lui, le compteur d'en-tête ne
 *  bougerait pas après un ajout. */
export const PANIER_EVENEMENT = "skanecom:panier";

/** Demande d'ouverture du tiroir (« modifier le panier » du tunnel) : l'en-tête
 *  l'écoute. */
export const PANIER_OUVRIR = "skanecom:panier-ouvrir";

/** Un ajout vient d'avoir lieu : l'en-tête fait voler la photo jusqu'au
 *  panier, puis montre la confirmation. Détail : `AjoutAnnonce`. */
export const PANIER_AJOUT = "skanecom:panier-ajout";

/** Une ligne vient d'entrer au panier, d'où que vienne l'ajout (fiche, carte,
 *  tiroir) : les pixels publicitaires la comptent (components/PixelsPub.tsx).
 *  Détail : `LigneAjoutee`. Émis par ajouteAuPanier, jamais par une reprise
 *  de panier (le lien d'une relance n'est pas un ajout). */
export const PANIER_LIGNE = "skanecom:panier-ligne";

export type LigneAjoutee = { sku: string; libelle: string; quantite: number; prixMillimes: number };

export type AjoutAnnonce = {
  libelle: string;
  quantite: number;
  /** Le prix unitaire appliqué à l'ajout (prix pro compris). */
  prixMillimes: number;
  /** Ce que coûte l'ajout quand ce n'est pas quantité × prix unitaire : un
   *  palier (3 pièces pour 147), un pack (son prix, pour ses N pièces). */
  totalMillimes?: number;
  /** Ce qui l'explique, sous le prix (« 3 pour 147,000 TND », « Pack · 2 pièces »). */
  detail?: string;
  /** Le chemin de la photo (`LignePanier.image`), s'il y en a une. */
  image?: string;
  /** D'où part l'envol : la photo à l'écran, sinon le bouton pressé. */
  depuis?: Element | null;
  /** Le bouton pressé : le focus y revient à la fermeture. */
  bouton?: HTMLElement | null;
  /** Ajout au clavier : la confirmation prend le focus (à la souris, non). */
  auClavier?: boolean;
};

export type LignePanier = {
  /** L'unité vendue, stockée et facturée : `variantes.id` (schéma Iris).
   *  C'est la clé d'unicité d'une ligne — jamais le produit. */
  varianteId: string;
  /** COPIE, facultative : le produit, pour relire au panier le prix pro d'un pro qui vient de se connecter
   *  (lib/prix-pro.ts). Sans elle, la ligne garde le prix vu à l'ajout. */
  produitId?: string;
  /** Reconstruire un lien vers la fiche sans requête. */
  produitSlug: string;
  /** Lisible par un humain sur un bordereau (`variantes.sku`). */
  sku: string;
  /** COPIE D'AFFICHAGE — « Valise rigide ABS 4 roues · Cabine 55 cm, Noir ».
   *  Permet d'afficher le panier sans requête. Ce n'est JAMAIS une source de
   *  vérité : au moindre écart, la base gagne. */
  libelle: string;
  quantite: number;
  /** Le prix PUBLIC montré ici en dernier, en MILLIMES : celui de l'ajout, puis celui du jour (metAuJour). Sert à
   *  afficher et à dire un écart, jamais à facturer. */
  prixMillimesAjout: number;
  /** Facultatif : le prix public montré ici AVANT que la boutique le change — la ligne le dit (alpha, clients N076). */
  prixAvant?: number;
  /** Facultatifs : le prix montré ici à un pro connecté (le sien, ou le public d'une promotion plus basse encore), et
   *  celui d'avant. Ils ne s'affichent que si la base vient de redonner ses prix pro à la personne connectée, et
   *  s'oublient à la déconnexion (lib/prix-pro.ts). */
  prixPro?: number;
  prixProAvant?: number;
  /** Facultatif, « Commander à nouveau » : ce qu'il en avait pris, quand il en reste moins (alpha, clients N073). */
  dejaPris?: number;
  /** ISO 8601. Sert au tunnel pour périmer un panier trop vieux s'il le veut. */
  ajouteLe: string;
  /** COPIE D'AFFICHAGE, facultative : le chemin de la vignette (fichier de la
   *  boutique, `<slug>/…`). Un chemin douteux est ignoré à la lecture. */
  image?: string;
  /** COPIE, facultative : la quantité minimale de la déclinaison à l'ajout
   *  (absente = 1). Le tiroir ne descend pas en dessous ; le devis la relit
   *  en base et refuse une ligne qui ne l'atteint pas. */
  quantiteMin?: number;
  /** COPIE D'AFFICHAGE, facultative : les prix par quantité du produit à
   *  l'ajout (« 2 pour 99 », lib/paliers.ts). Le tiroir les applique ; la
   *  base les relit et les applique au chiffrage. */
  paliers?: Palier[];
  /** COPIE D'AFFICHAGE, facultative : la déclinaison était en précommande à
   *  l'ajout, la date prévue de son arrivage (AAAA-MM-JJ, migration 88). Le
   *  tiroir le dit ; le devis relit en base ce qui est en stock ou non. */
  precommande?: string;
};

export type Panier = {
  version: number;
  lignes: LignePanier[];
  majLe: string;
};

export const PANIER_VIDE: Panier = { version: PANIER_VERSION, lignes: [], majLe: "" };

/** État réel d'une variante, tel que le tunnel ou la vitrine le relit en base. */
export type EtatVarianteReel = {
  varianteId: string;
  existe: boolean;
  stock: number;
  prixMillimes: number;
};

export type LigneVerifiee = {
  ligne: LignePanier;
  /** false = variante retirée, dépubliée, ou stock nul. */
  disponible: boolean;
  /** Quantité réellement servable (0 à `quantite`). */
  quantiteServable: number;
  /** Le prix a bougé depuis l'ajout. Le tunnel DOIT le dire avant de valider. */
  ecartPrix: boolean;
  prixMillimesActuel: number | null;
};

/**
 * Confronte un panier à l'état réel. Fonction PURE : ni requête, ni écriture —
 * l'appelant fournit ce qu'il a lu en base. C'est ce qui la rend testable et
 * utilisable des deux côtés (vitrine et tunnel).
 */
export function verifieLignes(
  lignes: LignePanier[],
  reels: EtatVarianteReel[],
): LigneVerifiee[] {
  const parId = new Map(reels.map((r) => [r.varianteId, r]));

  return lignes.map((ligne) => {
    const reel = parId.get(ligne.varianteId);
    if (!reel || !reel.existe) {
      return {
        ligne,
        disponible: false,
        quantiteServable: 0,
        ecartPrix: false,
        prixMillimesActuel: null,
      };
    }
    return {
      ligne,
      disponible: reel.stock > 0,
      quantiteServable: Math.max(0, Math.min(ligne.quantite, reel.stock)),
      ecartPrix: reel.prixMillimes !== ligne.prixMillimesAjout,
      prixMillimesActuel: reel.prixMillimes,
    };
  });
}

export function nombreArticles(panier: Panier): number {
  return panier.lignes.reduce((n, l) => n + Math.max(0, l.quantite), 0);
}

const prixSur = (p: unknown): p is number => Number.isInteger(p) && (p as number) > 0;

/** Lecture défensive : un contenu illisible, d'une autre version ou trafiqué
 *  rend un panier VIDE. Jamais une exception — un localStorage abîmé ne doit
 *  pas empêcher d'afficher la boutique. */
export function litPanier(brut: string | null): Panier {
  if (!brut) return PANIER_VIDE;
  try {
    const objet = JSON.parse(brut) as Partial<Panier>;
    if (objet?.version !== PANIER_VERSION || !Array.isArray(objet.lignes)) return PANIER_VIDE;

    const lignes = objet.lignes.filter(
      (l): l is LignePanier =>
        typeof l?.varianteId === "string" &&
        typeof l?.produitSlug === "string" &&
        typeof l?.sku === "string" &&
        typeof l?.libelle === "string" &&
        Number.isFinite(l?.quantite) &&
        l.quantite > 0 &&
        Number.isFinite(l?.prixMillimesAjout),
    );
    const propres = lignes.map((l) => {
      const { image, quantiteMin, paliers, precommande, prixAvant, prixPro, prixProAvant, dejaPris, ...nus } = l;
      const reste = {
        ...nus,
        ...(prixSur(prixAvant) && prixAvant !== l.prixMillimesAjout ? { prixAvant } : {}),
        ...(prixSur(prixPro) ? { prixPro } : {}),
        ...(prixSur(prixPro) && prixSur(prixProAvant) && prixProAvant !== prixPro ? { prixProAvant } : {}),
        ...(Number.isInteger(dejaPris) && dejaPris! > l.quantite && dejaPris! <= 9999 ? { dejaPris } : {}),
      };
      const avecImage =
        typeof image === "string" && /^[a-z0-9][a-z0-9/_.-]*$/.test(image) && !image.includes("..") ? { ...reste, image } : reste;
      const avecMin = Number.isInteger(quantiteMin) && quantiteMin! > 1 && quantiteMin! <= 999 ? { ...avecImage, quantiteMin } : avecImage;
      const propresPaliers = paliersDe(paliers);
      const avecPaliers = propresPaliers.length ? { ...avecMin, paliers: propresPaliers } : avecMin;
      return typeof precommande === "string" && /^\d{4}-\d{2}-\d{2}$/.test(precommande) ? { ...avecPaliers, precommande } : avecPaliers;
    });
    return { version: PANIER_VERSION, lignes: propres, majLe: objet.majLe ?? "" };
  } catch {
    return PANIER_VIDE;
  }
}

export function serialisePanier(panier: Panier): string {
  return JSON.stringify({ ...panier, version: PANIER_VERSION, majLe: new Date().toISOString() });
}

/** Le minimum d'une ligne (1 sans minimum). */
export function minimumLigne(ligne: Pick<LignePanier, "quantiteMin">): number {
  return ligne.quantiteMin && ligne.quantiteMin > 1 ? ligne.quantiteMin : 1;
}

/** Ajoute (ou incrémente) une ligne. Pure : rend un NOUVEAU panier.
 *  Jamais sous le minimum de la déclinaison, jamais au-delà du stock. */
export function ajouteLigne(
  panier: Panier,
  ligne: Omit<LignePanier, "ajouteLe">,
  stockMax: number,
): Panier {
  const lignes = [...panier.lignes];
  const index = lignes.findIndex((l) => l.varianteId === ligne.varianteId);
  const minimum = minimumLigne(ligne);
  const borne = (q: number) => Math.min(Math.max(q, minimum), Math.max(1, stockMax));

  if (index >= 0) {
    const suivante: LignePanier = {
      ...lignes[index],
      quantite: borne(lignes[index].quantite + ligne.quantite),
      prixMillimesAjout: ligne.prixMillimesAjout,
      ...(ligne.produitId ? { produitId: ligne.produitId } : {}),
    };
    // Il vient de voir le prix du jour, et de choisir sa quantité : ce que la ligne disait d'avant n'a plus lieu.
    delete suivante.prixAvant;
    delete suivante.prixProAvant;
    if (ligne.prixPro) suivante.prixPro = ligne.prixPro;
    else delete suivante.prixPro;
    if (ligne.dejaPris) suivante.dejaPris = ligne.dejaPris;
    else delete suivante.dejaPris;
    // Le minimum relu à l'ajout remplace l'ancien (il a pu changer), les prix par quantité aussi.
    if (minimum > 1) suivante.quantiteMin = minimum;
    else delete suivante.quantiteMin;
    if (ligne.paliers?.length) suivante.paliers = ligne.paliers;
    else delete suivante.paliers;
    if (ligne.precommande) suivante.precommande = ligne.precommande;
    else delete suivante.precommande;
    lignes[index] = suivante;
  } else {
    lignes.push({
      ...ligne,
      quantite: borne(ligne.quantite),
      ajouteLe: new Date().toISOString(),
    });
  }
  return { version: PANIER_VERSION, lignes, majLe: new Date().toISOString() };
}

/** Retire une ligne entière. Pure. */
export function retireLigne(panier: Panier, varianteId: string): Panier {
  return {
    version: PANIER_VERSION,
    lignes: panier.lignes.filter((l) => l.varianteId !== varianteId),
    majLe: new Date().toISOString(),
  };
}

/** Il a choisi sa quantité : « vous en aviez pris 40 » a été lu. */
function sansDejaPris(l: LignePanier): LignePanier {
  if (l.dejaPris === undefined) return l;
  const { dejaPris: _pris, ...reste } = l;
  void _pris;
  return reste;
}

/** Une ligne telle que la boutique la vend aujourd'hui (public.panier_du_jour). */
export type LigneDuJour = { variante_id: string; produit_id: string; prix_millimes: number; quantite_min: number; paliers: { quantite: number; prix_millimes: number }[] };

/** Le panier au prix du jour : le panneau ne promet plus le prix d'une promotion finie, que la commande ne donnait pas.
 *  Le prix montré jusque-là est gardé, pour le dire ; rien n'est dit de la cause. Pure ; rend le MÊME panier si rien
 *  n'a bougé (rien à écrire). */
export function metAuJour(panier: Panier, duJour: LigneDuJour[]): Panier {
  const parId = new Map(duJour.map((d) => [d.variante_id, d]));
  let change = false;
  const lignes = panier.lignes.map((l) => {
    const d = parId.get(l.varianteId);
    if (!d || !prixSur(d.prix_millimes)) return l;
    const { paliers: _p, quantiteMin: _m, ...nue } = l;
    void _p; void _m;
    const paliers = paliersDe(d.paliers);
    const suivante: LignePanier = {
      ...nue, produitId: d.produit_id,
      ...(d.quantite_min > 1 ? { quantiteMin: d.quantite_min } : {}),
      ...(paliers.length ? { paliers } : {}),
    };
    if (d.prix_millimes !== l.prixMillimesAjout) {
      suivante.prixAvant = l.prixMillimesAjout;
      suivante.prixMillimesAjout = d.prix_millimes;
      // Une promotion passe sous son prix pro : c'est elle qu'il paie, et elle qu'il faudra dire quand elle finira.
      if (l.prixPro !== undefined && d.prix_millimes < l.prixPro) {
        suivante.prixProAvant = l.prixPro;
        suivante.prixPro = d.prix_millimes;
      }
    }
    const memes = suivante.prixMillimesAjout === l.prixMillimesAjout && l.produitId === d.produit_id && minimumLigne(l) === minimumLigne(suivante)
      && JSON.stringify(l.paliers ?? []) === JSON.stringify(paliers);
    if (memes) return l;
    change = true;
    return suivante;
  });
  return change ? { version: PANIER_VERSION, lignes, majLe: new Date().toISOString() } : panier;
}

/** Les prix pro que ce pro voit en ce moment, notés sur ses lignes : si la boutique en change un, on lui dira. */
export function notePrixPro(panier: Panier, pros: Readonly<Record<string, number>>): Panier {
  let change = false;
  const lignes = panier.lignes.map((l) => {
    const p = pros[l.varianteId];
    if (p === undefined || p >= l.prixMillimesAjout || p === l.prixPro) return l;
    change = true;
    return { ...l, prixPro: p, ...(l.prixPro ? { prixProAvant: l.prixPro } : {}) };
  });
  return change ? { ...panier, lignes, majLe: new Date().toISOString() } : panier;
}

/** Personne de connecté : aucun prix pro ne reste dans ce navigateur. */
export function oubliePrixPro(panier: Panier): Panier {
  if (!panier.lignes.some((l) => l.prixPro !== undefined || l.prixProAvant !== undefined)) return panier;
  const lignes = panier.lignes.map((l) => {
    const { prixPro: _p, prixProAvant: _a, ...reste } = l;
    void _p; void _a;
    return reste;
  });
  return { ...panier, lignes, majLe: new Date().toISOString() };
}

/** Change la quantité d'une ligne. Une quantité ≤ 0 retire la ligne : c'est le
 *  geste attendu quand on décrémente jusqu'à zéro. Le minimum n'est pas
 *  imposé ici (le tiroir ne propose pas d'aller dessous ; le tunnel le
 *  signale et le devis refuse). Pure. */
export function changeQuantite(
  panier: Panier,
  varianteId: string,
  quantite: number,
  stockMax: number,
): Panier {
  if (quantite <= 0) return retireLigne(panier, varianteId);
  return {
    version: PANIER_VERSION,
    lignes: panier.lignes.map((l) =>
      l.varianteId === varianteId
        ? sansDejaPris({ ...l, quantite: Math.min(quantite, Math.max(1, stockMax)) })
        : l,
    ),
    majLe: new Date().toISOString(),
  };
}

export function totalMillimes(panier: Panier): number {
  return panier.lignes.reduce((somme, l) => somme + totalLigne(l).total, 0);
}

/** Le total d'une ligne, ses prix par quantité appliqués (copie d'affichage). */
export function totalLigne(l: Pick<LignePanier, "prixMillimesAjout" | "quantite" | "paliers">) {
  return totalAvecPaliers(l.prixMillimesAjout, l.quantite, l.paliers);
}
