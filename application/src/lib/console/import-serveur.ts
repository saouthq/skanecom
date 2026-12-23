import { litTableur, FICHIER_TROP_LOURD, POIDS_FICHIER_MAX, type Lignes } from "./tableur";
import { LIMITE_LIGNES, lisLignes } from "./import";
import { colonnesChoisies, nouvellesCaracteristiques, rapproche, trouveEntete } from "./import-colonnes";
import { choixEnClair, messageImport, nomRefusees, optionsDuFormulaire, phraseAnnulation, phraseBilan, refuseesCsv, type AnnulationImport, type BilanImport, type ImportLu } from "./import-ecran";
import { accesEquipe, clientSession, versConnexion } from "./session";
import { clientService } from "./service";
import { memeOrigine, vers, versAvecErreur } from "./http";
import { rafraichirVitrine } from "./vitrine-cache";
import { boutiqueDe } from "./equipe-serveur";

/* ============================================================================
   L'IMPORT, CÔTÉ SERVEUR — un seul moteur, deux portes : le commerçant à son
   backoffice (gestion_import_…, sa session, propriétaire et administrateur) et
   l'équipe SkanEcom à la console (console_import_…, service_role, l'acteur
   tracé). Les routes et les pages des deux côtés n'ont plus qu'à ouvrir la
   leur et appeler les mêmes gestes.
   ========================================================================== */

type Erreur = { code?: string; message?: string; hint?: string | null };
type Reponse = PromiseLike<{ data: unknown; error: Erreur | null }>;

export type PorteImport = {
  slug: string;
  /** La page de dépôt ; un import est à `${base}/<id>`. */
  base: string;
  console: boolean;
  deposer: (fichier: string, tableau: Lignes, entete: number) => Reponse;
  lire: (id: string) => Reponse;
  geste: (nom: "tableau" | "verifier" | "appliquer" | "refus" | "annuler", id: string, args?: Record<string, unknown>) => Reponse;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function porteGestion(slug: string, boutiqueId: string): Promise<PorteImport> {
  const sb = await clientSession();
  const p = { p_boutique_id: boutiqueId };
  return {
    slug, base: `/gestion/${slug}/produits/importer`, console: false,
    deposer: (p_fichier, p_tableau, p_entete) => sb.rpc("gestion_import_deposer", { ...p, p_fichier, p_tableau, p_entete }),
    lire: (id) => sb.rpc("gestion_import", { ...p, p_import_id: id }),
    geste: (nom, id, args = {}) => sb.rpc(`gestion_import_${nom}`, { ...p, p_import_id: id, ...args }),
  };
}

export function porteConsole(slug: string, acteur: string, boutiqueId: string, ip: string | null = null): PorteImport {
  const sb = clientService(ip);
  return {
    slug, base: `/boutiques/${slug}/import`, console: true,
    deposer: (p_fichier, p_tableau, p_entete) => sb.rpc("console_import_deposer", { p_acteur: acteur, p_boutique_id: boutiqueId, p_fichier, p_tableau, p_entete }),
    lire: (id) => sb.rpc("console_import", { p_acteur: acteur, p_import_id: id }),
    geste: (nom, id, args = {}) => sb.rpc(`console_import_${nom}`, { p_acteur: acteur, p_import_id: id, ...args }),
  };
}

/** Le backoffice : même origine, équipe de la boutique, double authentification ; la base revérifie le rôle. */
export async function parLaBoutique(req: Request, slug: string, geste: (porte: PorteImport) => Promise<Response>): Promise<Response> {
  if (req.method !== "GET" && !memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  return geste(await porteGestion(slug, boutique.boutique_id));
}

/** La console : l'administrateur est déjà reconnu (ecriture(), exigeAdmin()). */
export async function parLaConsole(slug: string, acteur: string, ip: string | null, geste: (porte: PorteImport) => Promise<Response>): Promise<Response> {
  const boutique = await boutiqueDe(slug);
  return boutique ? geste(porteConsole(slug, acteur, boutique.id, ip)) : vers("/");
}

/** Un import de cette boutique, ou null. */
export async function lisImport(porte: PorteImport, id: string): Promise<ImportLu | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await porte.lire(id);
  if (error) {
    if (error.code === "P0002" || error.hint === "role") return null;
    throw new Error(`Import illisible : ${error.message}`);
  }
  const imp = data as ImportLu | null;
  return imp && imp.boutique.slug === porte.slug ? imp : null;
}

/** 1. Le fichier : ses cellules, telles quelles, et la ligne des noms de colonnes. */
export async function deposer(porte: PorteImport, formulaire: FormData): Promise<Response> {
  const fichier = formulaire.get("fichier");
  if (!(fichier instanceof File) || fichier.size === 0) return versAvecErreur(porte.base, "Choisissez un fichier.");
  if (fichier.size > POIDS_FICHIER_MAX) return versAvecErreur(porte.base, FICHIER_TROP_LOURD);
  let tableau: Lignes;
  try {
    tableau = litTableur(new Uint8Array(await fichier.arrayBuffer()));
  } catch (e) {
    return versAvecErreur(porte.base, `Fichier illisible. ${e instanceof Error && !/invalid|unexpected/i.test(e.message) ? e.message : "Enregistrez-le en .xlsx ou en .csv, puis redéposez-le"}.`);
  }
  // Les lignes vides de la fin (un tableur en garde des milliers) ne comptent pas.
  while (tableau.length && !tableau[tableau.length - 1].some((c) => c)) tableau.pop();
  const pleines = tableau.filter((l) => l.some((c) => c)).length;
  if (pleines === 0) return versAvecErreur(porte.base, "Ce fichier est vide : sa première feuille n'a aucune ligne.");
  if (pleines > LIMITE_LIGNES + 1 || tableau.length > LIMITE_LIGNES + 30) {
    return versAvecErreur(porte.base, `Ce fichier a ${pleines.toLocaleString("fr-FR")} lignes, et un import en prend ${LIMITE_LIGNES.toLocaleString("fr-FR")} au plus. Découpez-le en plusieurs fichiers, avec les noms de colonnes en haut de chacun.`);
  }
  const { data, error } = await porte.deposer(fichier.name, tableau, trouveEntete(tableau));
  if (error) return versAvecErreur(porte.base, messageImport(error));
  return vers(`${porte.base}/${data as string}`);
}

/** 2. Les colonnes choisies : chaque ligne lue, et confrontée au catalogue par la base. */
export async function verifier(porte: PorteImport, id: string, formulaire: FormData): Promise<Response> {
  const page = `${porte.base}/${id}`;
  const imp = await lisImport(porte, id);
  if (!imp) return versAvecErreur(porte.base, "Cet import n'existe plus : déposez de nouveau le fichier.");
  if (imp.statut === "applique" || imp.statut === "annule") return vers(page);
  const lue = Number.parseInt(String(formulaire.get("entete") ?? ""), 10);
  const entete = Number.isInteger(lue) && lue >= -1 && lue < Math.min(30, imp.tete.length) ? lue : imp.entete;
  const proposees = rapproche(imp.tete, entete, imp.contexte);
  const choix = (i: number) => { const v = formulaire.get(`c.${i}`); return typeof v === "string" ? v : null; };
  // (un choix refusé revient à l'écran tel qu'il était)
  const refuse = (message: string) => versAvecErreur(page, message, {
    etape: "colonnes", entete: String(entete), choix: choixEnClair(proposees.map((c) => choix(c.index) ?? c.cible)),
  });
  const colonnes = colonnesChoisies(proposees, choix, imp.contexte);
  if (typeof colonnes === "string") return refuse(colonnes);
  const { data: tableau, error: illisible } = await porte.geste("tableau", id);
  if (illisible || !Array.isArray(tableau)) return versAvecErreur(porte.base, "Ce fichier n'est plus là : déposez-le de nouveau.");
  const lecture = lisLignes(tableau as Lignes, entete, colonnes, imp.contexte.attributs);
  if (lecture.erreurs.length > 0) return refuse(lecture.erreurs.join(" "));
  const { error } = await porte.geste("verifier", id, {
    p_entete: entete, p_colonnes: colonnes, p_axes: lecture.axes, p_lignes: lecture.lignes,
    p_options: { ...(imp.options ?? {}), caracteristiques: nouvellesCaracteristiques(colonnes) },
  });
  if (error) return refuse(messageImport(error));
  return vers(page);
}

/** 3. Les bonnes lignes, au catalogue. */
export async function appliquer(porte: PorteImport, id: string, formulaire: FormData): Promise<Response> {
  const page = `${porte.base}/${id}`;
  const { data, error } = await porte.geste("appliquer", id, { p_options: optionsDuFormulaire((n) => String(formulaire.get(n) ?? "")) });
  if (error) return versAvecErreur(page, messageImport(error));
  rafraichirVitrine(porte.slug);
  return vers(`${page}?${new URLSearchParams({ ok: phraseBilan(data as BilanImport) })}`);
}

/** 4. Annuler ce qui n'a pas bougé depuis. */
export async function annuler(porte: PorteImport, id: string): Promise<Response> {
  const page = `${porte.base}/${id}`;
  const { data, error } = await porte.geste("annuler", id);
  if (error) return versAvecErreur(page, messageImport(error));
  rafraichirVitrine(porte.slug);
  return vers(`${page}?${new URLSearchParams({ ok: phraseAnnulation(data as AnnulationImport) })}`);
}

/** Les lignes refusées, à corriger et à redéposer. */
export async function telechargerRefusees(porte: PorteImport, id: string): Promise<Response> {
  const imp = await lisImport(porte, id);
  if (!imp) return new Response("Import introuvable", { status: 404 });
  const { data, error } = await porte.geste("refus", id);
  const r = data as Parameters<typeof refuseesCsv>[0] | null;
  if (error || !r?.lignes?.length) return versAvecErreur(`${porte.base}/${id}`, "Il n'y a plus de ligne refusée à télécharger.");
  return new Response(refuseesCsv(r), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${nomRefusees(imp.fichier)}"`, "cache-control": "private, no-store" },
  });
}
