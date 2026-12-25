import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from "fflate";
import { EXPORTS, catalogueCsv, tableurCsv, versCsv, type ExportCatalogue } from "./export";

/* ============================================================================
   L'EXPORT ENTIER (alpha, console N067) — « Vos données » en un seul fichier,
   et les photos à côté.

   Les exports d'avant se téléchargeaient un par un, et rien n'emportait les
   photos, les avis, les pages ni les devis. Une boutique qui part emporte
   tout : une archive qui s'écrit au fil de l'eau (rien n'est gardé entier en
   mémoire), avec
   · les tableaux faits pour être lus, les mêmes que l'export d'à côté ;
   · dans « tout », chaque table telle quelle, pour qui reprend la boutique
     ailleurs ;
   · un mode d'emploi.
   Les photos suivent, par archives de deux cents, rangées par produit.
   ========================================================================== */

/** Les dossiers de public.gestion_export_tables, dans l'ordre de l'archive. */
export const DOSSIERS = ["catalogue", "prix", "achats", "stock", "clients", "commandes", "service", "vitrine", "assistance"] as const;

/** Photos par archive : assez peu pour qu'un téléchargement coupé se reprenne sans tout refaire. */
export const PHOTOS_PAR_PARTIE = 200;
export const partiesDePhotos = (total: number) => Math.ceil(total / PHOTOS_PAR_PARTIE);

type Rpc = (nom: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; hint?: string } | null }>;
type Ajoute = (nom: string, contenu: string | Uint8Array) => void;

/** Une archive ZIP écrite au fil de l'eau : `remplit` ajoute ses fichiers un à un, et le navigateur
 *  les reçoit à mesure. Une erreur en route coupe le téléchargement : jamais une archive qui a l'air entière. */
export function archive(remplit: (ajoute: Ajoute) => AsyncGenerator<void>): ReadableStream<Uint8Array> {
  const sortie: Uint8Array[] = [];
  let erreur: Error | null = null;
  const zip = new Zip((e, morceau) => { if (e) erreur = e; else sortie.push(morceau); });
  const tour = remplit((nom, contenu) => {
    // Un texte se compresse ; une photo l'est déjà.
    const f = typeof contenu === "string" ? new ZipDeflate(nom, { level: 6 }) : new ZipPassThrough(nom);
    zip.add(f);
    f.push(typeof contenu === "string" ? strToU8(contenu) : contenu, true);
  });
  let fini = false;
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      while (!fini && sortie.length === 0) {
        if ((await tour.next()).done) { zip.end(); fini = true; }
      }
      if (erreur) throw erreur;
      for (const m of sortie.splice(0)) ctrl.enqueue(m);
      if (fini) ctrl.close();
    },
    async cancel() { await tour.return(undefined); },
  });
}

/** Une table telle quelle, en CSV : ses colonnes, dans l'ordre où elles viennent ; un objet s'écrit en JSON. */
export function tableEnCsv(lignes: Record<string, unknown>[]): string {
  const colonnes = [...new Set(lignes.flatMap((l) => Object.keys(l)))];
  const texte = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return tableurCsv(colonnes, lignes.map((l) => colonnes.map((c) => texte(l[c]))));
}

/** Le mode d'emploi, en tête de l'archive (il est écrit en dernier : il dit ce qu'elle contient vraiment). */
export function modeDEmploi(nom: string, le: string, lisibles: { titre: string; aide: string; lignes: number }[], photos: number): string {
  const pleins = lisibles.filter((x) => x.lignes > 0), vides = lisibles.filter((x) => x.lignes === 0);
  return [
    `Les données de ${nom}, telles qu'elles étaient le ${le}.`,
    "",
    "CE QU'IL Y A ICI",
    ...pleins.map((x) => `- ${x.titre}.csv : ${x.aide}`),
    "- dossier « tout » : chaque tableau de la boutique, tel quel (avis, devis, pages, promotions, achats…). Il sert à qui reprend votre boutique sur un autre outil.",
    ...(vides.length ? ["", `Rien à y mettre, donc pas de fichier : ${vides.map((x) => x.titre.toLowerCase()).join(", ")}.`] : []),
    "",
    "LES OUVRIR",
    "Un fichier .csv s'ouvre dans Excel, LibreOffice ou Google Sheets. Dans le dossier « tout », les montants sont en millimes (189000 = 189,000 TND) et les heures en temps universel.",
    "",
    "VOS PHOTOS",
    photos ? `Elles ne sont pas dans ce fichier : téléchargez-les à part, au même endroit (${photos} photo${photos > 1 ? "s" : ""}, rangée${photos > 1 ? "s" : ""} par produit).` : "La boutique n'a aucune photo.",
    "",
    "À GARDER POUR VOUS",
    "Ces fichiers contiennent les noms, téléphones et adresses de vos clients. Rangez-les en lieu sûr, et ne les envoyez pas par une messagerie.",
    "",
  ].join("\r\n");
}

const leve = (r: { data: unknown; error: { message: string; hint?: string } | null }) => {
  if (r.error) throw Object.assign(new Error(r.error.message), { hint: r.error.hint });
  return r.data;
};

/** Tout sauf les photos. `rpc` lit avec les droits de la personne : la base revérifie son rôle à chaque appel. */
export async function* toutExporter(ajoute: Ajoute, o: { rpc: Rpc; boutiqueId: string; nom: string; le: string; adressePhoto: (chemin: string) => string; fini?: () => PromiseLike<unknown> }): AsyncGenerator<void> {
  const lisibles: { titre: string; aide: string; lignes: number }[] = [];
  // Qui a fait quoi, par son nom comme à l'écran ; les noms illisibles, l'adresse reste.
  const { data: noms } = await o.rpc("gestion_noms_equipe", { p_boutique_id: o.boutiqueId });
  const nomDe = (qui: string) => (noms as Record<string, string> | null)?.[qui.toLowerCase()] ?? qui;
  for (const [cle, x] of Object.entries(EXPORTS)) {
    // Un export d'un mois à la fois (la TVA) ou à une date (le stock) n'a pas sa place ici : chaque commande porte
    // déjà la sienne. Les factures, elles, se lisent année par année, plus bas.
    if (x.periode) continue;
    let lignes: number, csv: string;
    if (cle === "catalogue") {
      const c = leve(await o.rpc("gestion_export_catalogue", { p_boutique_id: o.boutiqueId })) as ExportCatalogue;
      lignes = c.lignes.length; csv = catalogueCsv(c, o.adressePhoto);
    } else {
      const l = (leve(await o.rpc("gestion_export", { p_boutique_id: o.boutiqueId, p_quoi: cle })) ?? []) as Record<string, unknown>[];
      lignes = l.length; csv = versCsv(cle, l, nomDe);
    }
    lisibles.push({ titre: x.titre, aide: x.aide, lignes });
    if (lignes > 0) { ajoute(`${x.titre}.csv`, csv); yield; }
  }
  // Les factures et avoirs : à garder des années, et le commerçant qui part n'en avait que le JSON du dossier « tout »
  // (facture simple relue, 24/12). La base n'en rend pas plus d'un an à la fois.
  const registre = leve(await o.rpc("gestion_factures", { p_boutique_id: o.boutiqueId, p_limite: 1 })) as { mois?: string[] } | null;
  const factures: Record<string, unknown>[] = [];
  for (const an of [...new Set((registre?.mois ?? []).map((m) => m.slice(0, 4)))].sort()) {
    factures.push(...((leve(await o.rpc("gestion_export_factures", { p_boutique_id: o.boutiqueId, p_du: `${an}-01-01`, p_au: `${an}-12-31` })) ?? []) as Record<string, unknown>[]));
  }
  lisibles.push({ titre: EXPORTS.factures.titre, aide: EXPORTS.factures.aide, lignes: factures.length });
  if (factures.length) { ajoute(`${EXPORTS.factures.titre}.csv`, versCsv("factures", factures)); yield; }
  for (const dossier of DOSSIERS) {
    for (let page = 0, suite = true; suite; page++) {
      const r = leve(await o.rpc("gestion_export_tables", { p_boutique_id: o.boutiqueId, p_dossier: dossier, p_page: page })) as { tables: Record<string, Record<string, unknown>[]>; suite: boolean };
      for (const [table, l] of Object.entries(r.tables)) ajoute(`tout/${table}${page ? `-${page + 1}` : ""}.csv`, tableEnCsv(l));
      suite = r.suite;
      yield;
    }
  }
  const photos = leve(await o.rpc("gestion_export_photos", { p_boutique_id: o.boutiqueId, p_partie: 1, p_par_partie: 0 })) as { total: number };
  ajoute("LISEZ-MOI.txt", "\uFEFF" + modeDEmploi(o.nom, o.le, lisibles, photos.total));
  // Noté seulement maintenant : un téléchargement coupé avant n'est pas un export rendu.
  await o.fini?.();
}

/** Une archive de photos. Un fichier disparu du dépôt est dit dans l'archive, il ne l'arrête pas. */
export async function* photosExporter(ajoute: Ajoute, o: { photos: { chemin: string; nom: string }[]; lire: (chemin: string) => Promise<Uint8Array | null>; fini?: () => PromiseLike<unknown> }): AsyncGenerator<void> {
  const absentes: string[] = [];
  for (const p of o.photos) {
    const octets = await o.lire(p.chemin);
    if (octets) { ajoute(p.nom, octets); yield; } else absentes.push(p.nom);
  }
  if (absentes.length || o.photos.length === 0) {
    ajoute("LISEZ-MOI.txt", "\uFEFF" + (absentes.length ? `Photos introuvables dans le dépôt de fichiers :\r\n${absentes.map((x) => `- ${x}`).join("\r\n")}\r\n` : "Aucune photo dans cette boutique.\r\n"));
  }
  await o.fini?.();
}
