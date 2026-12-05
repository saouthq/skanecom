import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/* ============================================================================
   LA MATRICE DES RÉGLAGES — chaque réglage du catalogue (plateforme.reglages_catalogue)
   doit avoir un effet, se régler quelque part, et être essayé par un test.

     lu      : le code le lit (application/src hors écran des réglages, ou une fonction SQL
               qui appelle private.reglage(…, 'clé')) — sinon c'est un réglage mort ;
     réglé   : un écran permet de le changer (backoffice si modifiable par la boutique,
               console sinon) ;
     essayé  : un test le nomme (pgTAP, parcours, tests unitaires).

   La liste des réglages vient de la base locale (psql) ; le reste, des fichiers.
     node essais/couverture-reglages.mjs            (le tableau, puis les manques)
     node essais/couverture-reglages.mjs --strict   (code de sortie 1 s'il manque quelque chose)
   ========================================================================== */

const RACINE = new URL("../../", import.meta.url).pathname;
const strict = process.argv.includes("--strict");

const psql = (sql) => execFileSync("psql", ["-X", "-At", "-F", "\t", "-h", process.env.PGHOST ?? "127.0.0.1", "-p", process.env.PGPORT ?? "54322",
  "-U", process.env.PGUSER ?? "postgres", "-d", process.env.PGDATABASE ?? "skanecom", "-c", sql],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } });
const catalogue = psql("select cle, modifiable_boutique, coalesce(module, '') from plateforme.reglages_catalogue order by cle")
  .trim().split("\n").filter(Boolean).map((l) => { const [cle, boutique, module] = l.split("\t"); return { cle, boutique: boutique === "t", module }; });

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

const contient = (liste, cle) => liste.filter((x) => x.t.includes(`"${cle}"`) || x.t.includes(`'${cle}'`) || x.t.includes(`\`${cle}\``)).map((x) => x.f);

const lignes = catalogue.map(({ cle, boutique, module }) => {
  const app = contient(src.filter((x) => !ecranReglages(x.f)), cle);
  // En SQL : une lecture par private.reglage(…, 'clé') ou fidelite_reglages & co (la clé dans le corps d'une fonction).
  const sql = migrations.filter((x) => new RegExp(`reglage\\([^;]*?'${cle.replace(/\./g, "\\.")}'`).test(x.t)).map((x) => x.f);
  const ecran = boutique ? contient(backoffice, cle) : contient(console_, cle);
  const tests = contient(essais, cle);
  return { cle, module, boutique, lu: app.length + sql.length > 0, regle: ecran.length > 0, essaye: tests.length > 0, tests: tests.length };
});

const oui = (b) => (b ? "oui" : "NON");
console.log(`${"réglage".padEnd(34)} ${"lu".padEnd(4)} ${"réglé".padEnd(6)} ${"essayé".padEnd(7)} tests`);
for (const l of lignes) console.log(`${l.cle.padEnd(34)} ${oui(l.lu).padEnd(4)} ${oui(l.regle).padEnd(6)} ${oui(l.essaye).padEnd(7)} ${l.tests}`);
const manques = lignes.filter((l) => !l.lu || !l.regle || !l.essaye);
console.log(`\n${lignes.length} réglages · lus ${lignes.filter((l) => l.lu).length} · réglables ${lignes.filter((l) => l.regle).length} · essayés ${lignes.filter((l) => l.essaye).length}`);
if (manques.length) {
  console.log("\nÀ reprendre :");
  for (const l of manques) console.log(`  ${l.cle} : ${[!l.lu && "rien ne le lit", !l.regle && "aucun écran ne le règle", !l.essaye && "aucun test ne le nomme"].filter(Boolean).join(", ")}`);
}
if (strict && manques.length) process.exit(1);
