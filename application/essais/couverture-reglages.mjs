import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/* ============================================================================
   LA MATRICE DES RÉGLAGES — chaque réglage du catalogue (plateforme.reglages_catalogue)
   doit avoir un effet, se régler quelque part, et être essayé par un test — dans
   ses deux états.

     lu      : le code le lit (application/src hors écran des réglages, ou une fonction SQL
               qui appelle private.reglage(…, 'clé')) — sinon c'est un réglage mort ;
     réglé   : un écran permet de le changer (backoffice si modifiable par la boutique,
               console sinon) ;
     essayé  : un test le nomme (pgTAP, parcours, tests unitaires) ;
     deux états : chaque état du réglage est PROUVÉ par une assertion sur son effet, pas
               seulement nommé. La preuve est tenue à la main dans couverture-reglages-etats.json
               (à côté de ce script) : pour chaque réglage, soit « libelle » (un texte affiché
               tel quel : pas de comportement, on dit pourquoi), soit ses états et, pour chacun,
               les tests qui le prouvent (« chemin » » « extrait du titre de l'assertion »).
               États attendus : un booléen « oui » et « non » ; un choix, chacune de ses valeurs
               (lues au catalogue) ; un entier « défaut » et « autre », plus « borne » si l'entrée
               en déclare une (0 = sans limite…) ; un texte de comportement « vide » et « rempli ».
               Le script vérifie que chaque test cité existe, nomme la clé et contient l'extrait ;
               « oui » si tous les états sont prouvés, « libellé » pour un texte sans effet,
               « NON » sinon (un booléen, un choix ou un entier n'est jamais un libellé).

   La liste des réglages vient de la base locale (psql) ; le reste, des fichiers.
     node essais/couverture-reglages.mjs            (le tableau, puis les manques)
     node essais/couverture-reglages.mjs --strict   (code de sortie 1 s'il manque quelque chose,
                                                     un état sans preuve compris)
   ========================================================================== */

const RACINE = new URL("../../", import.meta.url).pathname;
const strict = process.argv.includes("--strict");

const psql = (sql) => execFileSync("psql", ["-X", "-At", "-F", "\t", "-h", process.env.PGHOST ?? "127.0.0.1", "-p", process.env.PGPORT ?? "54322",
  "-U", process.env.PGUSER ?? "postgres", "-d", process.env.PGDATABASE ?? "skanecom", "-c", sql],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } });
const catalogue = psql("select cle, modifiable_boutique, coalesce(module, ''), type_valeur, coalesce(choix_possibles::text, '') from plateforme.reglages_catalogue order by cle")
  .trim().split("\n").filter(Boolean).map((l) => {
    const [cle, boutique, module, type, choix] = l.split("\t");
    return { cle, boutique: boutique === "t", module, type, choix: choix ? JSON.parse(choix) : [] };
  });

function fichiers(dossier, ext) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules" || nom.startsWith(".")) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin, ext));
    else if (ext.some((e) => nom.endsWith(e))) sortie.push(chemin);
  }
  return sortie;
}
const lire = (liste) => liste.map((f) => ({ f: relative(RACINE, f), t: readFileSync(f, "utf8") }));

const src = lire(fichiers(join(RACINE, "application/src"), [".ts", ".tsx"]));
const ecranReglages = (f) => /lib\/gestion\/reglages(-ecrans)?\.ts$|gestion\/\[slug\]\/reglages\//.test(f);
const backoffice = src.filter((x) => /%5Fconsole\/gestion\/|lib\/gestion\//.test(x.f));
const console_ = src.filter((x) => /%5Fconsole\//.test(x.f) && !/%5Fconsole\/gestion\//.test(x.f) || /lib\/console\//.test(x.f));
const migrations = lire(fichiers(join(RACINE, "supabase/migrations"), [".sql"]));
const essais = [
  ...lire(fichiers(join(RACINE, "supabase/tests"), [".sql"])),
  ...lire(fichiers(join(RACINE, "application/essais"), [".mjs"])).filter((x) => !/couverture-/.test(x.f)),
  ...lire(fichiers(join(RACINE, "application/tests"), [".ts", ".tsx"])),
];

const nomme = (texte, cle) => texte.includes(`"${cle}"`) || texte.includes(`'${cle}'`) || texte.includes(`\`${cle}\``);
const contient = (liste, cle) => liste.filter((x) => nomme(x.t, cle)).map((x) => x.f);

/* ---- Les deux états : la table des preuves ---------------------------------- */

const TABLE = "application/essais/couverture-reglages-etats.json";
const preuves = JSON.parse(readFileSync(join(RACINE, TABLE), "utf8")).reglages ?? {};
const testParChemin = new Map(essais.map((x) => [x.f, x.t]));

function etatsAttendus({ type, choix }, entree) {
  if (type === "booleen") return ["oui", "non"];
  if (type === "choix") return choix;
  if (type === "entier") return ["défaut", "autre", ...(entree.borne ? ["borne"] : [])];
  return ["vide", "rempli"];
}

/** « oui » (chaque état prouvé), « libellé » (un texte sans effet), ou « NON » et pourquoi. */
function deuxEtats(reglage) {
  const entree = preuves[reglage.cle];
  if (!entree) return { verdict: "NON", raisons: [`absent de ${TABLE}`] };
  if (entree.libelle !== undefined) {
    return reglage.type === "texte"
      ? { verdict: "libellé", raisons: [] }
      : { verdict: "NON", raisons: [`un réglage « ${reglage.type} » change un comportement : il n'est pas un libellé`] };
  }
  const raisons = [];
  const attendus = etatsAttendus(reglage, entree);
  for (const etat of attendus) {
    const liste = entree.etats?.[etat] ?? [];
    if (liste.length === 0) raisons.push(`état « ${etat} » sans preuve`);
    for (const preuve of liste) {
      const [chemin, extrait] = preuve.split(" » ");
      const texte = testParChemin.get(chemin);
      if (texte === undefined) raisons.push(`« ${etat} » : ${chemin} n'est pas un test`);
      else if (!nomme(texte, reglage.cle)) raisons.push(`« ${etat} » : ${chemin} ne nomme pas la clé`);
      // Les apostrophes doublées du SQL ('') comptent pour une.
      else if (!extrait || !texte.replaceAll("''", "'").includes(extrait)) raisons.push(`« ${etat} » : « ${extrait ?? ""} » introuvable dans ${chemin}`);
    }
  }
  for (const etat of Object.keys(entree.etats ?? {})) {
    if (!attendus.includes(etat)) raisons.push(`état « ${etat} » inconnu (attendus : ${attendus.join(", ")})`);
  }
  return { verdict: raisons.length ? "NON" : "oui", raisons };
}

const lignes = catalogue.map((reglage) => {
  const { cle, boutique, module } = reglage;
  const app = contient(src.filter((x) => !ecranReglages(x.f)), cle);
  // En SQL : une lecture par private.reglage(…, 'clé') ou fidelite_reglages & co (la clé dans le corps d'une fonction).
  const sql = migrations.filter((x) => new RegExp(`reglage\\([^;]*?'${cle.replace(/\./g, "\\.")}'`).test(x.t)).map((x) => x.f);
  const ecran = boutique ? contient(backoffice, cle) : contient(console_, cle);
  const tests = contient(essais, cle);
  const etats = deuxEtats(reglage);
  return { cle, module, boutique, lu: app.length + sql.length > 0, regle: ecran.length > 0, essaye: tests.length > 0, tests: tests.length, etats };
});
const inconnus = Object.keys(preuves).filter((cle) => !catalogue.some((r) => r.cle === cle));

const oui = (b) => (b ? "oui" : "NON");
console.log(`${"réglage".padEnd(34)} ${"lu".padEnd(4)} ${"réglé".padEnd(6)} ${"essayé".padEnd(7)} ${"tests".padEnd(6)} deux états`);
for (const l of lignes) console.log(`${l.cle.padEnd(34)} ${oui(l.lu).padEnd(4)} ${oui(l.regle).padEnd(6)} ${oui(l.essaye).padEnd(7)} ${String(l.tests).padEnd(6)} ${l.etats.verdict}`);
const manques = lignes.filter((l) => !l.lu || !l.regle || !l.essaye || l.etats.verdict === "NON");
const comportements = lignes.filter((l) => l.etats.verdict !== "libellé");
console.log(`\n${lignes.length} réglages · lus ${lignes.filter((l) => l.lu).length} · réglables ${lignes.filter((l) => l.regle).length} · essayés ${lignes.filter((l) => l.essaye).length}`
  + ` · deux états prouvés ${comportements.filter((l) => l.etats.verdict === "oui").length}/${comportements.length} (et ${lignes.length - comportements.length} libellés)`);
if (manques.length || inconnus.length) {
  console.log("\nÀ reprendre :");
  for (const l of manques) {
    console.log(`  ${l.cle} : ${[!l.lu && "rien ne le lit", !l.regle && "aucun écran ne le règle", !l.essaye && "aucun test ne le nomme", ...l.etats.raisons].filter(Boolean).join(", ")}`);
  }
  for (const cle of inconnus) console.log(`  ${cle} : dans ${TABLE}, mais plus au catalogue`);
}
if (strict && (manques.length || inconnus.length)) process.exit(1);
