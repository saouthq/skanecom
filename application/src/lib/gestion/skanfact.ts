import { enFond } from "@/lib/en-fond";
import { clientService } from "@/lib/console/service";
import { adresseSkanFact, secretPartenaire } from "@/lib/console/skanfact";
import { dechiffrer } from "./chiffre";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";

/* ============================================================================
   LA FILE DES ENVOIS VERS LE SKANFACT DU COMMERÇANT (module « Facturation
   SkanFact », docs/boutique.md de SkanFact, B1 à B4 ; migration 81).

   La base met chaque envoi dans la file (une commande confirmée ou livrée,
   un paiement à la livraison, un retour) ; ce fichier les fait partir, au
   serveur, avec la clé de la boutique (gardée chiffrée, déchiffrée ici le
   temps des appels) :
   · B1 la facture : les lignes figées de la commande en prix TTC au millime,
     chacune au taux de TVA de son article (figé à la vente), à défaut celui
     choisi dans la connexion ; la remise (un code promo)
     répartie sur les lignes au millime près — SkanFact n'a pas de champ de
     remise : une ligne dont la quantité ne divise pas son prix remisé se
     coupe en deux (même article, deux prix qui diffèrent d'un millime) ; la
     livraison, une ligne à son taux ; l'encaissement s'il est fait ;
     totalAttendu, le total payé : SkanFact refuse une facture qui ne le
     ferait pas, sans prendre de numéro ;
   · B3 le paiement à la livraison ;
   · B4 le retour : toute la commande (refusée, annulée), l'article
     remboursé au SAV, ou les pièces qu'un client rapporte (l'argent rendu,
     revue de Luna doc. 6, S2), avec l'argent rendu ;
   · une commande réglée avec un avoir (…_skanfact_avoir_paiement) : sa
     facture porte le prix entier (l'avoir a déjà réduit la première), et
     l'avoir la règle une fois livrée, en deux appels : l'argent rendu sur
     le retour d'où il vient (B4, le même id), encaissé sur la nouvelle
     facture (B3), du même montant et du même jour. SkanFact ne rend
     l'argent d'un retour qu'une fois : ce qui ne se reporte pas reste dû
     sur la facture, et la fiche de la commande dit quoi faire.
   Ce qui part se limite au contrat : le client (nom, ref, e-mail,
   téléphone, adresse, matricule), les lignes, les paiements. Rien d'autre.

   Fiabilité : le corps est figé au premier essai (skanfact_prendre) ; une
   erreur réseau, un 429 ou un 5xx le remettent dans la file, renvoyé plus
   tard À L'IDENTIQUE (SkanFact rend le même résultat, jamais un doublon) ;
   un refus (400, 403, 404, 409) ne se renvoie pas : sa phrase attend le
   commerçant, qui corrige et clique « Réessayer » ; un 401 coupe la
   connexion (la boutique se reconnecte, la file attend).
   ========================================================================== */

type Ligne = { id: string; designation: string; code: string | null; quantite: number; prix: number; total: number; tva?: string | null };

type Commande = {
  id: string; numero: string; statut: string; mode_paiement: string; statut_paiement: string;
  /** Convenu avec un client professionnel (paiement.echeance) : son chèque ou son virement arrive plus tard. */
  reglement_moyen?: string | null;
  /** Payée au magasin : espèces (null), carte, chèque ou virement (…_caisse_du_magasin). */
  paye_par?: string | null;
  client_id: string | null; nom: string; telephone: string | null; email: string | null; adresse: string;
  matricule: string | null; raison_sociale: string | null; frais: number; remise: number; total: number;
  /** La part de la « remise » qui est un avoir dont le client s'est servi : elle règle la facture, elle ne la réduit pas. */
  par_avoir?: number;
  /** Un échange (…_echange_contre) : la commande d'où vient la pièce. Sa facture ne porte que l'écart, et le dit. */
  echange_de?: string | null;
};

type Corps = Record<string, unknown>;

type EnvoiFile = {
  id: string; genre: "facture" | "paiement" | "retour"; cle: string; corps: Corps | null; essais: number; motif: string | null;
  facture: { etat: string; corps: Corps | null } | null; paiement_a_part: boolean;
  commande: Commande; lignes: Ligne[]; sav_ligne: string | null;
  // Un règlement reçu à échéance : ce qu'en prend cette commande, le jour où il est arrivé, le numéro du chèque.
  reglement?: { moyen: string; montant: number; recu_le: string; reference: string | null } | null;
  // Un retour du client après la livraison : l'argent rendu, son mode, et les pièces.
  // (`argent` : ce qui est vraiment sorti, moins ce qui s'est déduit de ce qu'il devait)
  retour_client?: { montant: number; argent?: number; mode: string; lignes: { ligne_id: string; quantite: number }[];
    /** Ce que la TVA du mois en dit, taux par taux (private.rendus_de). */ taux?: { tva: string | null; montant: number }[] | null } | null;
  // L'envoi « avoir » : le code dont le client s'est servi, et le ou les retours dont il vient.
  avoir?: { code: string | null; retours: RetourSource[] } | null;
};

/** Le retour dont vient un avoir : son envoi à SkanFact, ce qu'il a rendu ; `servi` : son argent y a déjà été rendu pour une autre commande. */
export type RetourSource = { commande: string; cle: string; etat: string; corps: Corps | null; montant: number; servi: boolean };

/** Ce que porte l'envoi « avoir », figé au premier essai : l'argent à rendre sur chaque retour, puis à encaisser sur la facture. */
type CorpsAvoir = {
  code: string; montant: string; rendre: { commande: string; id: string; corps: Corps }[]; paiement: Corps | null;
  /** Ce que SkanFact ne sait pas reporter seul, et pourquoi. */
  reste?: { montant: string; raison: "servi" | "avant"; commande?: string };
};

type File = {
  connexion: { entreprise: string; cle_chiffree: string; tva_produits: string; tva_livraison: string };
  jour: string;
  envois: EnvoiFile[];
};

export type LigneSkanFact = { designation: string; code?: string; quantite: string; prixUnitaireTTC: string; tauxTva: string };

/** Des millimes en texte décimal (« 29.900 »), sans nombre à virgule. Le signe
 *  est posé à part : sinon -500 perdrait le sien (« 0.500 », la partie entière valant 0). */
export const texte = (millimes: number) =>
  `${millimes < 0 ? "-" : ""}${Math.trunc(Math.abs(millimes) / 1000)}.${String(Math.abs(millimes) % 1000).padStart(3, "0")}`;

/** Les lignes de la facture : chacune à son taux (à défaut celui de la connexion), la remise répartie au millime près, la livraison à part ;
 *  `sources` dit de quelle ligne de la commande vient chacune. La remise se partage au prorata du TTC : chaque taux en porte sa part. */
export function lignesDeFacture(
  source: { id?: string; designation: string; code: string | null; quantite: number; total: number; tva?: string | null }[],
  remise: number, frais: number, tvaProduits: string, tvaLivraison: string,
): { lignes: LigneSkanFact[]; sources: (string | null)[]; total: number } | { erreur: string } {
  const somme = source.reduce((s, l) => s + l.total, 0);
  if (!source.length) return { erreur: "La commande n'a pas de ligne" };
  if (remise > somme) return { erreur: "La remise dépasse le montant des articles" };
  // La remise, au prorata de chaque ligne ; les millimes qui restent vont aux plus grandes parts perdues.
  const parts = source.map((l, i) => {
    const exact = somme ? (remise * l.total) / somme : 0;
    return { i, r: Math.floor(exact), reste: exact - Math.floor(exact) };
  });
  let manque = remise - parts.reduce((s, p) => s + p.r, 0);
  for (const p of [...parts].sort((a, b) => b.reste - a.reste || source[b.i].total - source[a.i].total)) {
    if (manque <= 0) break;
    if (p.r < source[p.i].total) { p.r += 1; manque -= 1; }
  }
  const sortie: LigneSkanFact[] = [];
  const sources: (string | null)[] = [];
  source.forEach((l, i) => {
    const net = l.total - parts[i].r;
    const base = Math.floor(net / l.quantite);
    const plus = net - base * l.quantite; // ce nombre d'unités coûte un millime de plus
    const ligne = (quantite: number, prix: number) => {
      sortie.push({
        designation: l.designation.slice(0, 300), ...(l.code ? { code: l.code.slice(0, 60) } : {}),
        quantite: String(quantite), prixUnitaireTTC: texte(prix), tauxTva: l.tva ?? tvaProduits,
      });
      sources.push(l.id ?? null);
    };
    if (l.quantite - plus > 0) ligne(l.quantite - plus, base);
    if (plus > 0) ligne(plus, base + 1);
  });
  if (frais > 0) {
    sortie.push({ designation: "Livraison", quantite: "1", prixUnitaireTTC: texte(frais), tauxTva: tvaLivraison });
    sources.push(null);
  }
  return { lignes: sortie, sources, total: somme - remise + frais };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Le client, tel que le contrat le permet : nom, ref, e-mail, téléphone, adresse, matricule. Rien d'autre. */
function client(c: Commande) {
  return {
    nom: (c.raison_sociale ?? c.nom).slice(0, 300),
    ...(c.client_id ? { ref: c.client_id } : {}),
    ...(c.email && EMAIL.test(c.email) ? { email: c.email.slice(0, 300) } : {}),
    ...(c.telephone ? { telephone: c.telephone.slice(0, 40) } : {}),
    ...(c.adresse ? { adresse: c.adresse.slice(0, 1000) } : {}),
    ...(c.matricule ? { matricule: c.matricule.slice(0, 40) } : {}),
  };
}

/**
 * La remise que la facture porte : celle d'un code promo, jamais la part réglée avec un avoir (elle
 * a déjà réduit la facture du retour). Une facture partie avant cette règle garde la sienne : son
 * total est ce que le client a payé en argent.
 */
const remiseFacturee = (c: Commande, faite: Corps | null) =>
  faite && faite.totalAttendu === texte(c.total) ? c.remise : c.remise - (c.par_avoir ?? 0);

/** Les moyens que SkanFact connaît : une traite y est « autre ». */
const modeSkanFact = (m: string) => (m === "traite" ? "autre" : m);
const modeDe = (c: Commande) => (c.mode_paiement === "cod" ? (c.paye_par ?? "especes") : c.mode_paiement === "echeance" ? modeSkanFact(c.reglement_moyen ?? "autre") : "en_ligne");

/**
 * Un montant rendu qui n'est pas le prix des pièces, partagé entre leurs taux de TVA, au prorata de
 * ce qu'elles valent : un avoir au mauvais taux rendrait à l'État une TVA qui n'a jamais été due.
 * Les millimes qui restent vont au premier taux ; un seul taux : une seule ligne.
 */
function parTaux(montant: number, lignes: LigneSkanFact[], tvaProduits: string): { tva: string; montant: number }[] {
  const poids = new Map<string, number>();
  for (const l of lignes) poids.set(l.tauxTva, (poids.get(l.tauxTva) ?? 0) + Number(l.quantite) * Math.round(Number(l.prixUnitaireTTC) * 1000));
  const total = [...poids.values()].reduce((s, n) => s + n, 0);
  if (!total) return [{ tva: tvaProduits, montant }];
  const parts = [...poids].sort((a, b) => b[1] - a[1]).map(([tva, p]) => ({ tva, montant: Math.floor((montant * p) / total) }));
  parts[0].montant += montant - parts.reduce((s, p) => s + p.montant, 0);
  return parts.filter((p) => p.montant > 0);
}

/**
 * Les lignes de l'avoir d'un retour client. Les pièces rendues à leur prix
 * facturé (une ligne coupée en deux au millime se reprend dans l'ordre) ;
 * si l'argent rendu est exactement ce prix — ou ce prix et la livraison —,
 * ce sont ces lignes. Sinon (un geste commercial, une retenue, l'écart d'un échange), une
 * ligne au montant rendu, par taux de TVA : l'avoir dit ce qui a vraiment été rendu. Ces taux
 * sont ceux de la TVA du mois quand elle les connaît : les deux disent la même chose.
 */
export function lignesDuRetour(
  facturees: LigneSkanFact[], sources: (string | null)[], rendues: { ligne_id: string; quantite: number }[],
  montant: number, c: Pick<Commande, "numero" | "frais">, tvaProduits: string, taux: { tva: string | null; montant: number }[] = [],
): { lignes: LigneSkanFact[] } | { erreur: string } {
  if (!(montant > 0)) return { erreur: "Rien n'a été rendu au client : pas d'avoir" };
  const millimes = (t: string) => Math.round(Number(t) * 1000);
  const lignes: LigneSkanFact[] = [];
  let valeur = 0;
  for (const r of rendues) {
    let reste = r.quantite;
    sources.forEach((src, i) => {
      if (src !== r.ligne_id || reste <= 0 || !facturees[i]) return;
      const q = Math.min(reste, Number(facturees[i].quantite));
      if (q <= 0) return;
      lignes.push({ ...facturees[i], quantite: String(q) });
      valeur += q * millimes(facturees[i].prixUnitaireTTC);
      reste -= q;
    });
    if (reste > 0) return { erreur: "Une pièce rapportée n'est pas sur la facture de la commande" };
  }
  if (valeur === montant) return { lignes };
  const livraison = facturees.find((l, i) => sources[i] === null && l.designation === "Livraison");
  if (livraison && c.frais > 0 && valeur + c.frais === montant) return { lignes: [...lignes, livraison] };
  // Sans pièce désignée (un geste commercial) : les taux de toute la facture, livraison à part.
  const surQuoi = lignes.length ? lignes : facturees.filter((_, i) => sources[i] !== null);
  // (tout le montant, à des taux que la facture porte : sinon, au prorata)
  const connus = taux.filter((p): p is { tva: string; montant: number } => facturees.some((l) => l.tauxTva === p.tva));
  const duMois = connus.length === taux.length && connus.reduce((s, p) => s + p.montant, 0) === montant;
  return {
    lignes: (duMois ? connus : parTaux(montant, surQuoi, tvaProduits)).map((p) => ({
      designation: `Retour sur la commande ${c.numero}`.slice(0, 300), quantite: "1", prixUnitaireTTC: texte(p.montant), tauxTva: p.tva,
    })),
  };
}

type Construit = { corps: Corps } | { erreur: string } | { rien: true } | { attend: true };

/**
 * L'avoir qui règle une commande livrée : ce qu'il a payé sort du ou des retours dont il vient, et
 * entre sur la facture. SkanFact ne rend l'argent d'un retour qu'une fois : ce qui a déjà servi, ou
 * qui date d'avant la connexion, ne se reporte pas seul — rien n'est inventé, la fiche le dit.
 */
function construireAvoir(e: EnvoiFile, jour: string, factureFaite: Corps | null): Construit {
  const du = e.commande.par_avoir ?? 0;
  if (du <= 0 || factureFaite?.totalAttendu === texte(e.commande.total)) return { rien: true };
  const sources = e.avoir?.retours ?? [];
  // L'avoir du retour n'est pas encore chez SkanFact : son argent ne peut pas en sortir. Il part d'abord.
  if (sources.some((r) => r.etat !== "fait" || !r.corps)) return { attend: true };
  const code = e.avoir?.code ?? "";
  const reference = `Avoir ${code}`.trim().slice(0, 80);
  let reste = du;
  const rendre: CorpsAvoir["rendre"] = [];
  for (const r of sources) {
    const part = Math.min(reste, r.montant);
    if (r.servi || part <= 0) continue;
    rendre.push({ commande: r.commande, id: r.cle, corps: { ...r.corps, date: jour, remboursement: { mode: "autre", montant: texte(part), reference } } });
    reste -= part;
  }
  const corps: CorpsAvoir = {
    code, montant: texte(du), rendre,
    paiement: du - reste > 0 ? { id: "avoir", mode: "autre", montant: texte(du - reste), date: jour, reference } : null,
    ...(reste > 0 ? { reste: { montant: texte(reste), ...(sources.length ? { raison: "servi" as const, commande: sources[0].commande } : { raison: "avant" as const }) } } : {}),
  };
  return { corps };
}

/** Le corps d'un envoi, la première fois qu'il part (ensuite, c'est le corps figé). */
export function construire(e: EnvoiFile, f: Pick<File, "connexion" | "jour">, factureFaite: Corps | null): Construit {
  const c = e.commande;
  if (e.genre === "facture") {
    const lignes = c.echange_de ? e.lignes.map((x) => ({ ...x, designation: `${x.designation} (échange, commande ${c.echange_de})` })) : e.lignes;
    const l = lignesDeFacture(lignes, remiseFacturee(c, null), c.frais, f.connexion.tva_produits, f.connexion.tva_livraison);
    if ("erreur" in l) return { erreur: l.erreur };
    const facture = c.total + (c.par_avoir ?? 0);
    if (l.total !== facture) return { erreur: `Les lignes font ${texte(l.total)} TND et la commande ${texte(facture)} TND` };
    // L'encaissement, s'il est fait — et qu'il ne part pas à part (B3 : le paiement à la livraison, les règlements à échéance).
    const paye = c.statut_paiement === "paye" && !e.paiement_a_part && c.mode_paiement !== "echeance" && c.total > 0;
    return {
      corps: {
        reference: c.numero, date: f.jour, client: client(c), lignes: l.lignes, timbre: false,
        ...(paye ? { paiement: { id: "commande", mode: modeDe(c), montant: texte(c.total), date: f.jour, reference: "" } } : {}),
        totalAttendu: texte(facture),
      },
    };
  }
  if (e.genre === "paiement") {
    if (e.cle === "avoir") return construireAvoir(e, f.jour, factureFaite);
    if (c.total <= 0) return { rien: true };
    if (e.reglement) {
      const r = e.reglement;
      return { corps: { id: e.cle, mode: modeSkanFact(r.moyen), montant: texte(r.montant), date: r.recu_le.slice(0, 10), reference: (r.reference ?? "").slice(0, 80) } };
    }
    return { corps: { id: e.cle, mode: c.paye_par ?? "especes", montant: texte(c.total), date: f.jour, reference: "" } };
  }
  // Un retour : les pièces rapportées par le client, l'article remboursé au SAV, ou toute la commande.
  const facture = factureFaite ?? {};
  if (e.retour_client) {
    const plan = lignesDeFacture(e.lignes, remiseFacturee(c, factureFaite), c.frais, f.connexion.tva_produits, f.connexion.tva_livraison);
    if ("erreur" in plan) return { erreur: plan.erreur };
    const facturees = Array.isArray(facture.lignes) ? (facture.lignes as LigneSkanFact[]) : plan.lignes;
    const r = lignesDuRetour(facturees, plan.sources, e.retour_client.lignes, e.retour_client.montant, c, f.connexion.tva_produits, e.retour_client.taux ?? []);
    if ("erreur" in r) return { erreur: r.erreur };
    const mode = e.retour_client.mode === "virement" ? "virement" : e.retour_client.mode === "especes" ? "especes" : null;
    // Un avoir (bon d'achat) : le client garde son crédit, rien ne sort de la caisse.
    const argent = e.retour_client.argent ?? e.retour_client.montant;
    const paye = mode !== null && argent > 0 && c.statut_paiement === "paye";
    return {
      corps: {
        id: e.cle, date: f.jour, motif: e.motif ?? "Retour", timbre: false, lignes: r.lignes,
        ...(paye ? { remboursement: { mode, montant: texte(argent), reference: "" } } : {}),
        totalAttendu: texte(e.retour_client.montant),
      },
    };
  }
  if (e.sav_ligne) {
    // (Un envoi d'avant …_sav_rembourse : depuis, un SAV « Remboursé » passe par le retour de la commande.)
    // L'article tel qu'il a été facturé (son prix remisé, son taux) : une unité rendue, et l'argent.
    const plan = lignesDeFacture(e.lignes, remiseFacturee(c, factureFaite), c.frais, f.connexion.tva_produits, f.connexion.tva_livraison);
    const facturees = Array.isArray(facture.lignes) ? (facture.lignes as LigneSkanFact[]) : [];
    const i = "erreur" in plan ? -1 : plan.sources.indexOf(e.sav_ligne);
    const ligne = i >= 0 ? (facturees[i] ?? ("erreur" in plan ? undefined : plan.lignes[i])) : undefined;
    if (!ligne) return { erreur: "L'article remboursé n'est pas sur la facture de la commande" };
    const prix = ligne.prixUnitaireTTC;
    const paye = c.statut_paiement === "paye" && Number(prix) > 0;
    return {
      corps: {
        id: e.cle, date: f.jour, motif: e.motif ?? "Retour", timbre: false,
        lignes: [{ ...ligne, quantite: "1" }],
        ...(paye ? { remboursement: { mode: modeDe(c), montant: prix, reference: "" } } : {}),
        totalAttendu: prix,
      },
    };
  }
  // Toute la commande, telle qu'elle a été facturée ; jamais payée (refusée, annulée) : rien à rendre en argent.
  return { corps: { id: e.cle, date: f.jour, motif: e.motif ?? "Retour", timbre: facture.timbre === true } };
}

type Resultat =
  | { resultat: "fait"; reponse: Corps }
  | { resultat: "refuse" | "plus_tard"; erreur: string }
  | { resultat: "coupee"; erreur: string };

const DELAI_MS = 10_000;

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Ce que SkanFact a répondu, rangé : fait, refusé (sa phrase), plus tard (le même corps), ou la clé refusée. */
export function classer(statut: number, corps: Record<string, unknown> | null, genre: EnvoiFile["genre"]): Resultat {
  const motif = typeof corps?.motif === "string" && corps.motif.trim() ? majuscule(corps.motif.trim()) : null;
  if (statut >= 200 && statut < 300 && corps) {
    const facture = (corps.facture ?? {}) as Record<string, unknown>;
    const retour = (corps.retour ?? {}) as Record<string, unknown>;
    const avoir = (retour.avoir ?? {}) as Record<string, unknown>;
    // Ce qui se garde de la réponse : la pièce et son reste, jamais le client.
    const garde = (o: Record<string, unknown>, cles: string[]) =>
      Object.fromEntries(cles.filter((k) => typeof o[k] === "string" || typeof o[k] === "boolean" || typeof o[k] === "number").map((k) => [k, o[k]]));
    const reponse: Corps = {
      facture: garde(facture, ["id", "numero", "date", "netAPayer", "reste", "ecran"]),
      ...(genre === "facture" ? { deja: corps.deja === true } : {}),
      ...(genre === "retour" ? { avoir: garde(avoir, ["id", "numero", "date", "montant", "ecran"]), rembourse: retour.rembourse ?? null, deja: retour.deja === true } : {}),
    };
    if (genre === "retour" && !avoir.numero && !avoir.id) return { resultat: "plus_tard", erreur: "SkanFact a répondu sans l'avoir : la demande sera renvoyée" };
    if (genre === "facture" && !facture.id) return { resultat: "plus_tard", erreur: "SkanFact a répondu sans la facture : la demande sera renvoyée" };
    return { resultat: "fait", reponse };
  }
  if (statut === 401) return { resultat: "coupee", erreur: "SkanFact refuse la clé de la boutique (accès retiré ou clé expirée) : reconnectez la boutique à SkanFact" };
  if (statut === 403) return { resultat: "refuse", erreur: motif ?? "La clé de la boutique n'a pas le geste « facturer les commandes de la boutique » : reconnectez la boutique à SkanFact" };
  if (statut === 404) return { resultat: "refuse", erreur: motif ?? (genre === "facture"
    ? "SkanFact ne trouve pas l'entreprise de la boutique avec cette clé"
    : "SkanFact ne trouve pas la facture de cette commande") };
  if (statut === 409 || statut === 400 || statut === 422) {
    const champ = typeof corps?.champ === "string" ? ` (champ « ${corps.champ} »)` : "";
    return { resultat: "refuse", erreur: (motif ?? "SkanFact refuse cette demande") + champ };
  }
  if (statut === 429) return { resultat: "plus_tard", erreur: "Trop de demandes à SkanFact à la fois : renvoyée dans un instant" };
  if (statut >= 500) return { resultat: "plus_tard", erreur: "SkanFact ne répond pas pour l'instant : la demande sera renvoyée, à l'identique" };
  return { resultat: "plus_tard", erreur: `SkanFact a répondu ${statut} : la demande sera renvoyée` };
}

const cheminDe = (entreprise: string, numero: string, genre: EnvoiFile["genre"]) => {
  const base = `/v1/entreprises/${encodeURIComponent(entreprise)}/commandes-en-ligne`;
  const ref = encodeURIComponent(numero);
  return genre === "facture" ? base : genre === "paiement" ? `${base}/${ref}/paiements` : `${base}/${ref}/retours`;
};

async function appeler(url: string, cle: string, route: string, corps: Corps, genre: EnvoiFile["genre"]): Promise<Resultat> {
  let r: Response;
  try {
    r = await fetch(`${url}${route}`, {
      method: "POST",
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
      cache: "no-store",
    });
  } catch {
    return { resultat: "plus_tard", erreur: "SkanFact ne répond pas : la demande sera renvoyée, à l'identique" };
  }
  let lu: Record<string, unknown> | null = null;
  try {
    lu = (await r.json()) as Record<string, unknown>;
  } catch {
    // corps illisible : le statut suffit
  }
  return classer(r.status, lu, genre);
}

/** L'avoir qui règle une commande : rendu sur chaque retour dont il vient, puis encaissé sur sa facture. Chaque appel se redemande sans risque. */
async function reporterAvoir(url: string, cle: string, entreprise: string, numero: string, corps: CorpsAvoir): Promise<Resultat> {
  for (const r of corps.rendre) {
    const fait = await appeler(url, cle, cheminDe(entreprise, r.commande, "retour"), r.corps, "retour");
    if (fait.resultat !== "fait") return fait;
    const voulu = (r.corps.remboursement as { montant: string }).montant;
    if (Number(fait.reponse.rembourse) !== Number(voulu)) {
      return { resultat: "refuse", erreur: `L'argent du retour de la commande ${r.commande} a déjà été rendu dans SkanFact (${String(fait.reponse.rembourse ?? "0.000")} TND) : l'avoir ${corps.code} ne peut pas en sortir une seconde fois` };
    }
  }
  const regle = { code: corps.code, montant: corps.paiement ? String(corps.paiement.montant) : texte(0), ...(corps.reste ? { reste: corps.reste } : {}) };
  if (!corps.paiement) return { resultat: "fait", reponse: { avoir_regle: regle } };
  const paye = await appeler(url, cle, cheminDe(entreprise, numero, "paiement"), corps.paiement, "paiement");
  return paye.resultat === "fait" ? { resultat: "fait", reponse: { ...paye.reponse, avoir_regle: regle } } : paye;
}

export type Bilan = { faits: number; refuses: number; plus_tard: number; coupee: boolean; coupures?: Coupures };

/* LES CLÉS QUITTÉES (brique 135 de SkanFact, migration 82) : une clé que la
   boutique a oubliée (« Déconnecter ») ou remplacée (reconnexion,
   renouvellement) se fait couper dans SkanFact, par le serveur, avec le
   secret de SkanEcom : POST /v1/partenaires/skanecom/deconnecter { cle }.
   200 (coupée, ou déjà coupée) et 404 (SkanFact ne la tient pas de
   SkanEcom : rien à couper) la retirent de la file ; une panne, un 5xx, un
   401 (le secret de la plateforme refusé) la renvoient plus tard, la même
   clé. Jamais d'exception. */
export type Coupures = { coupees: number; en_attente: number };

export async function couperCles(boutiqueId: string): Promise<Coupures> {
  const bilan: Coupures = { coupees: 0, en_attente: 0 };
  try {
    const url = adresseSkanFact();
    const secret = secretPartenaire();
    if (!url || !secret) return bilan;
    const service = clientService();
    const { data } = await service.rpc("skanfact_prendre_coupures", { p_boutique_id: boutiqueId });
    for (const k of (data as { id: string; cle_chiffree: string }[] | null) ?? []) {
      const noter = (resultat: "fait" | "plus_tard", erreur: string | null) =>
        service.rpc("skanfact_noter_coupure", { p_id: k.id, p_resultat: resultat, p_erreur: erreur });
      const cle = await dechiffrer(k.cle_chiffree, boutiqueId);
      if (!cle) {
        // Le chiffrement a changé : la clé ne se relit plus, rien ne peut la faire couper (elle expirera seule).
        await noter("fait", null);
        continue;
      }
      let statut = 0;
      try {
        statut = (await fetch(`${url}/v1/partenaires/skanecom/deconnecter`, {
          method: "POST",
          headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ cle }),
          signal: AbortSignal.timeout(DELAI_MS),
          cache: "no-store",
        })).status;
      } catch {
        // réseau : plus tard
      }
      if (statut === 200 || statut === 404) {
        await noter("fait", null);
        bilan.coupees++;
      } else {
        await noter("plus_tard", statut === 401 ? "SkanFact refuse le secret de SkanEcom, qui s'en occupe"
          : statut ? `SkanFact a répondu ${statut}` : "SkanFact ne répond pas");
        bilan.en_attente++;
      }
    }
  } catch {
    // La base ou le réseau a lâché : la file reste telle quelle, elle repartira.
  }
  return bilan;
}

/** Faire partir ce qui est dû dans la file d'une boutique (ou d'une de ses commandes). Jamais d'exception. */
export async function envoyerFile(boutiqueId: string, options: { numero?: string; max?: number; budgetMs?: number } = {}): Promise<Bilan> {
  const bilan: Bilan = { faits: 0, refuses: 0, plus_tard: 0, coupee: false };
  // Les clés quittées d'abord (elles partent même quand la boutique n'est plus connectée).
  if (!options.numero) bilan.coupures = await couperCles(boutiqueId);
  try {
    const service = clientService();
    const { data, error } = await service.rpc("skanfact_file", { p_boutique_id: boutiqueId, p_numero: options.numero ?? null });
    const f = data as File | null;
    if (error || !f || !f.envois.length) return bilan;
    const url = adresseSkanFact();
    if (!url) return bilan;
    const cle = await dechiffrer(f.connexion.cle_chiffree, boutiqueId);
    if (!cle) {
      // Le chiffrement a changé : la clé gardée ne se relit plus, la boutique se reconnecte.
      await service.rpc("skanfact_couper", { p_boutique_id: boutiqueId });
      bilan.coupee = true;
      return bilan;
    }
    const fin = Date.now() + (options.budgetMs ?? 20_000);
    // Les factures faites pendant ce tour : un paiement ou un retour de la même commande peut partir derrière.
    const faites = new Map<string, Corps>();
    for (const e of f.envois.slice(0, options.max ?? 25)) {
      if (Date.now() > fin) break;
      let factureFaite: Corps | null = null;
      if (e.genre !== "facture") {
        factureFaite = faites.get(e.commande.id) ?? (e.facture?.etat === "fait" ? e.facture.corps : null);
        // Sa facture n'est pas encore faite chez SkanFact : il attend son tour (rien n'est pris, rien n'est compté).
        if (!factureFaite) continue;
      }
      const construit: Construit = e.corps ? { corps: e.corps } : construire(e, f, factureFaite);
      // L'avoir dont il a besoin n'est pas encore chez SkanFact : il attend son tour, rien n'est compté.
      if ("attend" in construit) continue;
      const { data: pris } = await service.rpc("skanfact_prendre", { p_envoi: e.id, p_corps: "corps" in construit ? construit.corps : null });
      if (!pris) continue; // un autre tour l'a pris
      const corps = (pris as { corps: Corps | null }).corps;
      const noter = (resultat: "fait" | "refuse" | "plus_tard", reponse: Corps | null, erreur: string | null) =>
        service.rpc("skanfact_noter", { p_envoi: e.id, p_resultat: resultat, p_reponse: reponse, p_erreur: erreur });
      if ("erreur" in construit) {
        await noter("refuse", null, construit.erreur);
        bilan.refuses++;
        continue;
      }
      if ("rien" in construit) {
        await noter("fait", { rien: true }, null);
        continue;
      }
      const r = e.genre === "paiement" && e.cle === "avoir"
        ? await reporterAvoir(url, cle, f.connexion.entreprise, e.commande.numero, corps as unknown as CorpsAvoir)
        : await appeler(url, cle, cheminDe(f.connexion.entreprise, e.commande.numero, e.genre), corps as Corps, e.genre);
      if (r.resultat === "fait") {
        await noter("fait", r.reponse, null);
        if (e.genre === "facture") faites.set(e.commande.id, corps as Corps);
        bilan.faits++;
      } else if (r.resultat === "coupee") {
        // La clé ne vaut plus : la boutique est coupée, l'envoi attend la reconnexion (le même corps).
        await noter("plus_tard", null, r.erreur);
        await service.rpc("skanfact_couper", { p_boutique_id: boutiqueId });
        bilan.coupee = true;
        break;
      } else {
        await noter(r.resultat, null, r.erreur);
        if (r.resultat === "refuse") bilan.refuses++;
        else bilan.plus_tard++;
      }
    }
  } catch {
    // La base ou le réseau a lâché : la file reste telle quelle, elle repartira.
  }
  return bilan;
}

export { enFond };

/** Après un geste sur une commande : ses envois partent tout de suite (quatre secondes au plus d'attente), le reste en fond. */
export async function envoyerApres(boutiqueId: string, numero?: string): Promise<Bilan | null> {
  // Les e-mails de commande que le geste a mis dans leur file (au client), en fond.
  enFond(envoyerCourrielsCommandes(boutiqueId));
  enFond(envoyerMessagesCommandes(boutiqueId));
  const travail = envoyerFile(boutiqueId, { numero });
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const bilan = await Promise.race([
    travail,
    new Promise<null>((r) => { minuterie = setTimeout(() => r(null), 4000); }),
  ]);
  clearTimeout(minuterie);
  if (!bilan) enFond(travail);
  // Ce qui attendait ailleurs dans la boutique (une panne passée) part aussi, sans faire attendre l'équipe.
  if (numero) enFond(travail.then(() => envoyerFile(boutiqueId)));
  return bilan;
}
