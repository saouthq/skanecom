import { attendOuverture } from "@/lib/maintenance";
import { decoupe, type Decoupe, type Offre } from "./formules";
import { enNombre } from "@/lib/gestion/mots";
import { formateMontant } from "@/lib/prix";
import { TIMBRE, aVirer } from "./payer";
import { jourLisible, totauxContrat, type ContratSkanFact } from "./skanfact";

/* ============================================================================
   CE QUI SERA FACTURÉ LE MOIS PROCHAIN (public.console_echeances, confronté
   aux contrats de SkanFact) — pour chaque boutique cliente : ce qui part, ce
   qu'elle devrait payer, et ce qui cloche. « 4 boutiques sur 4 comptent »,
   disait Revenus, quand une seule avait un contrat : les trois autres
   n'auraient pas été facturées, sans que rien le dise (alpha, 28/12).

   Le mois en cours dit aussi ce qui est déjà parti (alpha, console N093 :
   « Pas d'échéance ce mois-ci » pour une facture du 1er), et chaque montant
   dit la somme à virer, timbre fiscal compris (console N090).
   ========================================================================== */

/** Une facture que SkanFact a dite, et qui reste à payer (plateforme.facturation_situations). */
export type FactureLue = { numero: string | null; date: string; echeance: string | null; devise: string | null; net: string; reste: string;
  /** Ce que SkanEcom a dit au client (…_vendu_facture_encaisse_relance) : « ne_pas_payer », « repoussee ». */
  consigne?: string | null;
  /** Le jour où il dit l'avoir payée : elle reste due jusqu'au règlement dans SkanFact. */
  dite_payee?: string | null };

export type Echeance = {
  id: string; slug: string; nom: string; statut: string; offre: Offre | null;
  /** Le mot de sa page d'attente, si sa vitrine en montre une. */
  attente: string | null;
  premiere_le: string | null;
  /** La première facture convenue, passée sans que rien ne parte (alpha, console N112). */
  premiere_passee?: string | null;
  client: string | null; raison_sociale: string | null; contrat: string | null;
  prochaine_le: string | null; periode: Offre["periode"];
  /** Ses factures encore à payer, et quand SkanFact les a dites. */
  factures?: FactureLue[]; lue_le?: string | null;
};

export type LigneFacture = {
  slug: string; nom: string;
  /** « part » : une facture partira ; « brouillon » : à émettre à la main ; « partie » : elle est partie ; « manque » :
   *  elle devrait payer, rien ne part ; « rien » : rien à facturer ce mois-ci, et c'est normal. */
  genre: "part" | "brouillon" | "partie" | "manque" | "rien";
  le: string | null;
  /** Le hors taxe, la TVA et le TTC ; null : une facture dont on ne connaît que la somme. */
  montant: Decoupe | null;
  /** Le timbre fiscal, en plus du TTC. */
  timbre: number;
  /** Ce que la facture demande de virer, timbre compris. */
  a_payer: number | null;
  /** Ce qui reste à payer dessus (une facture partie) ; null : rien de relu chez SkanFact depuis, on ne sait pas. */
  reste: number | null;
  etat: string;
  /** Une précision, sans rien à régler. */
  detail: string | null;
  /** Ce qui cloche, et où le régler. */
  souci: string | null;
  href: string;
};

const PAS = { mois: 1, trimestre: 3, annee: 12 } as const;
/** « 2026-12 » → « 2027-01 » (ou le mois d'avant, `pas` négatif). */
export function moisVoisin(mois: string, pas = 1): string {
  const [a, m] = mois.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + pas, 1)).toISOString().slice(0, 7);
}

/** Le jour de l'échéance d'un contrat dans ce mois, ou null : on avance de période en période depuis la prochaine. */
export function echeanceDansLeMois(prochaine: string, periode: keyof typeof PAS, jour: number, mois: string): string | null {
  let m = prochaine.slice(0, 7);
  if (m === mois) return prochaine.slice(0, 10);
  for (let i = 0; m < mois && i < 600; i++) m = moisVoisin(m, PAS[periode]);
  if (m !== mois) return null;
  const [a, mm] = m.split("-").map(Number);
  const dernier = new Date(Date.UTC(a, mm, 0)).getUTCDate();
  return `${m}-${String(Math.min(jour, dernier)).padStart(2, "0")}`;
}

/** Le contrat facture-t-il ce qu'on a convenu ? On compare le montant convenu : le hors taxe, ou le tout compris. */
export const auPrixConvenu = (t: Decoupe, o: Pick<Offre, "prix" | "ttc" | "ttc_fixe">): boolean => (o.ttc_fixe ? t.ttc === o.ttc : t.ht === o.prix);

const duParMois = (b: Echeance) => (b.offre?.prix ? decoupe(b.offre.prix, b.offre.ttc ?? null) : null);
const contratSuivi = (b: Echeance, contrats: ContratSkanFact[] | null) => (b.contrat && contrats ? contrats.find((x) => x.id === b.contrat) ?? null : null);

function ligneDe(b: Echeance, x: Partial<LigneFacture> & Pick<LigneFacture, "genre" | "etat">): LigneFacture {
  const ttc = x.montant?.ttc ?? 0;
  return {
    slug: b.slug, nom: b.nom, le: null, montant: null, timbre: ttc ? TIMBRE : 0, a_payer: x.montant ? aVirer(ttc) : null, reste: 0,
    detail: null, souci: null, href: `/boutiques/${b.slug}/facturation`, ...x,
  };
}

const JOUR_TUNIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
const enMillimes = (texte: string) => Math.round(Number(texte) * 1000);

/** Les factures de ce mois déjà parties : celles que SkanFact a dites et qui restent à payer, puis la dernière
 *  échéance du contrat quand sa facture n'y est plus (réglée depuis). */
export function dejaParties(b: Echeance, contrats: ContratSkanFact[] | null, mois: string): LigneFacture[] {
  const k = contratSuivi(b, contrats);
  const t = k ? totauxContrat(k) : duParMois(b);
  const duMois = (b.factures ?? []).filter((f) => f.date.slice(0, 7) === mois && (f.devise ?? "TND") === "TND");
  // Ce que la facture demande fait foi ; son détail ne se lit que si elle est au prix du contrat (les premières n'avaient pas de timbre).
  const timbreDe = (f: FactureLue) => { const x = enMillimes(f.net) - (t?.ttc ?? NaN); return x === 0 || x === TIMBRE ? x : null; };
  const parties = duMois.map((f) => {
    // On lui a dit de ne pas la payer : ni facturée, ni attendue.
    if (f.consigne === "ne_pas_payer") return ligneDe(b, { genre: "rien", le: f.date, etat: `${f.numero ?? "Facture"} : à ne pas payer`, detail: "Vous l'avez écrit au client : elle ne se compte ni ici, ni dans ses retards." });
    const [net, reste] = [enMillimes(f.net), enMillimes(f.reste)];
    const timbre = timbreDe(f);
    return ligneDe(b, {
      genre: "partie", le: f.date, montant: timbre === null ? null : t, timbre: timbre ?? 0, a_payer: net, reste, etat: `Partie${f.numero ? ` : ${f.numero}` : ""}`,
      detail: `Reste ${formateMontant(reste)} TND à payer${f.echeance ? `, échéance le ${jourLisible(f.echeance)}` : ""}.${f.dite_payee ? ` Il dit avoir payé le ${jourLisible(f.dite_payee)}.` : ""}`,
    });
  });
  const derniere = k?.derniere?.slice(0, 10) ?? null;
  if (!k || !derniere || derniere.slice(0, 7) !== mois || parties.some((p) => p.montant) || duMois.some((f) => f.consigne === "ne_pas_payer" && timbreDe(f) !== null)) return parties;
  if (!k.emettreSeul) return [...parties, ligneDe(b, { genre: "brouillon", le: derniere, montant: t, etat: "Brouillon à émettre dans SkanFact", detail: "S'il n'est pas déjà émis." })];
  const relue = Boolean(b.lue_le && JOUR_TUNIS.format(new Date(b.lue_le)) > derniere);
  return [...parties, ligneDe(b, { genre: "partie", le: derniere, montant: t, reste: relue ? 0 : null, etat: "Partie", detail: `${relue ? "Plus rien à payer dessus." : "Payée ou non : SkanFact ne l'a pas encore dit."} Montant d'après son contrat.` })];
}

/** `contrats` null : SkanFact ne répond pas ; on dit alors ce que la console sait déjà. */
export function factureDuMois(b: Echeance, contrats: ContratSkanFact[] | null, mois: string): LigneFacture {
  const du = duParMois(b);
  const ligne = (x: Partial<LigneFacture> & Pick<LigneFacture, "genre" | "etat">) => ligneDe(b, x);
  const attend = b.statut === "active" && attendOuverture(b.attente);
  const ouverte = b.statut === "active" && !attend;
  const pourquoiPas = b.statut === "fermee" ? "Boutique fermée" : b.statut === "suspendue" ? "Boutique suspendue" : ouverte ? "" : "Pas encore ouverte";
  // Rien de convenu pour ce mois-ci : la première facture est plus tard.
  const plusTard = !b.contrat && b.premiere_le !== null && b.premiere_le.slice(0, 7) > mois;

  const k = contratSuivi(b, contrats);
  if (b.contrat && contrats && !k) {
    return ligne({ genre: ouverte && du ? "manque" : "rien", montant: ouverte ? du : null, etat: "Contrat introuvable", souci: "Le contrat suivi n'existe plus dans SkanFact : refaites-le." });
  }
  const actif = k ? k.actif : Boolean(b.contrat && b.prochaine_le);
  const prochaine = k ? k.prochaine.slice(0, 10) : b.prochaine_le;
  if (b.contrat && actif && prochaine) {
    const periode = k?.periode ?? b.periode ?? "mois";
    const le = echeanceDansLeMois(prochaine, periode, k?.jour ?? Number(prochaine.slice(8, 10)), mois);
    if (!le) return ligne({ genre: "rien", etat: "Pas d'échéance ce mois-ci" });
    const t = k ? totauxContrat(k) : null;
    const base = { le, montant: t ?? du, genre: k && !k.emettreSeul ? "brouillon" as const : "part" as const, etat: k && !k.emettreSeul ? "Brouillon à émettre dans SkanFact" : "Part d'elle-même" };
    if (!ouverte) return ligne({ ...base, souci: `${pourquoiPas}, mais son contrat court toujours : suspendez-le si elle ne doit plus payer.` });
    if (k?.refus) return ligne({ ...base, souci: `SkanFact a refusé la dernière : ${k.refus.motif}` });
    if (periode === "mois" && t && b.offre && du && !auPrixConvenu(t, b.offre)) {
      return ligne({ ...base, souci: "Le contrat ne facture pas le prix convenu : changez l'un ou l'autre." });
    }
    return ligne(base);
  }
  if (!ouverte) return ligne({ genre: "rien", etat: `${pourquoiPas} : rien ne part`, href: `/boutiques/${b.slug}` });
  if (!b.offre || b.offre.prix === null) return ligne({ genre: "manque", etat: "Aucun prix fixé", souci: "Ouverte sans prix : fixez-le, ou choisissez sa formule.", href: `/boutiques/${b.slug}/droits` });
  if (!du) return ligne({ genre: "rien", etat: "Gratuite" });
  if (plusTard) return ligne({ genre: "rien", le: b.premiere_le, etat: "Première facture convenue plus tard" });
  if (b.contrat) return ligne({ genre: "manque", montant: du, etat: "Contrat suspendu", souci: "Ouverte, à un prix convenu, mais son contrat est suspendu : reprenez-le." });
  if (b.premiere_passee) return ligne({ genre: "manque", montant: du, le: b.premiere_passee, etat: "Première facture pas partie", souci: `Convenue avec elle le ${jourLisible(b.premiere_passee)}, et rien n'est parti : créez son abonnement, ou convenez d'une autre date sur sa fiche.` });
  if (!b.client) return ligne({ genre: "manque", montant: du, etat: "Aucun client relié", souci: "Rien ne partira : reliez-la à son client SkanFact, puis créez son abonnement." });
  return ligne({ genre: "manque", montant: du, etat: "Aucun contrat", souci: "Rien ne partira : créez son abonnement dans Facturation." });
}

/** `inconnues` : celles dont on ne sait pas ce qui reste à payer. */
type Totaux = Decoupe & { n: number; timbre: number; a_payer: number; reste: number; inconnues: number };
const additionne = (l: LigneFacture[]): Totaux => l.reduce((s, x) => ({
  n: s.n + 1, ht: s.ht + (x.montant?.ht ?? 0), tva: s.tva + (x.montant?.tva ?? 0), arrondi: s.arrondi + (x.montant?.arrondi ?? 0), ttc: s.ttc + (x.montant?.ttc ?? 0),
  timbre: s.timbre + x.timbre, a_payer: s.a_payer + (x.a_payer ?? 0), reste: s.reste + (x.reste ?? 0), inconnues: s.inconnues + Number(x.reste === null),
}), { n: 0, ht: 0, tva: 0, arrondi: 0, ttc: 0, timbre: 0, a_payer: 0, reste: 0, inconnues: 0 });

/** « 3 factures, tout est payé » : seulement quand SkanFact l'a dit de chacune. */
export function partiesDites(p: Pick<Totaux, "n" | "reste" | "inconnues">): string {
  if (!p.n) return "Aucune facture n'est encore partie ce mois-ci.";
  const suite = [
    p.reste ? `reste ${formateMontant(p.reste)} TND à payer` : null,
    p.inconnues > 1 ? `${enNombre(p.inconnues)} paiements pas encore relus chez SkanFact` : p.inconnues ? "1 paiement pas encore relu chez SkanFact" : null,
  ].filter(Boolean).join(", ") || "tout est payé";
  return `${enNombre(p.n)} facture${p.n > 1 ? "s" : ""}, ${suite}`;
}

export function facturesDuMois(boutiques: Echeance[], contrats: ContratSkanFact[] | null, mois: string) {
  const rang = { manque: 0, part: 1, brouillon: 1, partie: 2, rien: 3 } as const;
  const lignes = boutiques.flatMap((b) => {
    const parties = dejaParties(b, contrats, mois);
    const prevue = factureDuMois(b, contrats, mois);
    // Déjà facturée ce mois-ci : ni « rien », ni « rien ne la facture », ni la même facture annoncée une seconde fois.
    const enTrop = prevue.genre === "rien" ? parties.length > 0
      : prevue.genre === "manque" ? parties.some((p) => p.montant)
        // SkanFact répond : son contrat avance à chaque facture, ce qu'il annonce encore n'est pas parti (refusé, peut-être).
        : contrats === null && parties.some((p) => p.le !== null && prevue.le !== null && p.le >= prevue.le);
    return enTrop ? parties : [...parties, prevue];
  })
    .sort((a, b) => Number(Boolean(b.souci)) - Number(Boolean(a.souci)) || rang[a.genre] - rang[b.genre] || a.nom.localeCompare(b.nom, "fr"));
  const partent = lignes.filter((l) => l.genre === "part" || l.genre === "brouillon");
  const de = (genre: LigneFacture["genre"]) => additionne(lignes.filter((l) => l.genre === genre));
  return { lignes, partent: additionne(partent), parties: de("partie"), manquent: de("manque"), soucis: lignes.filter((l) => l.souci).length };
}
