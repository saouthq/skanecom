import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/* ============================================================================
   LES APPELS À LA BASE — chaque « .rpc("fonction", { p_… }) » du code désigne une
   fonction qui existe, avec des paramètres qu'elle connaît, et tous ceux qu'elle
   exige. Un paramètre oublié ne se voit nulle part : PostgREST répond 404, et un
   écran qui ne lit que « data » reste vide sans rien dire (la page E-mails de la
   console ne disait plus quelles boutiques sont des démonstrations).

   La liste des fonctions vient de la base locale (psql) ; les appels, de src/.
   Un nom ou des paramètres calculés (variable, « ...reste ») ne se vérifient pas, ni
   les « …_apercu », que la base de l'aperçu est seule à avoir (supabase/apercu).
     node essais/couverture-appels.mjs --strict     (code de sortie 1 s'il y en a un de faux)
   ========================================================================== */

const SRC = new URL("../src/", import.meta.url).pathname;
const fonctions = new Map();
for (const l of execFileSync("psql", ["-X", "-At", "-F", "\t", "-h", process.env.PGHOST ?? "127.0.0.1", "-p", process.env.PGPORT ?? "54322",
  "-U", process.env.PGUSER ?? "postgres", "-d", process.env.PGDATABASE ?? "skanecom", "-c",
  "select proname, coalesce(array_to_string(proargnames[1:pronargs], ','), ''), pronargs - pronargdefaults from pg_proc where pronamespace = 'public'::regnamespace"],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim().split("\n")) {
  const [nom, noms, exiges] = l.split("\t"), parametres = noms ? noms.split(",") : [];
  if (!fonctions.has(nom)) fonctions.set(nom, []);
  fonctions.get(nom).push({ connus: new Set(parametres), exiges: parametres.slice(0, Number(exiges)) });
}

const fichiers = (d) => readdirSync(d).flatMap((n) => { const c = join(d, n); return statSync(c).isDirectory() ? fichiers(c) : /\.tsx?$/.test(n) ? [c] : []; });

let appels = 0, calcules = 0;
const faux = [];
for (const chemin of fichiers(SRC)) {
  const texte = readFileSync(chemin, "utf8");
  for (const m of texte.matchAll(/\.rpc\(\s*(?:"([a-z_0-9]+)")?/g)) {
    appels++;
    const debut = m.index + m[0].length;
    let fin = debut, profondeur = 1;
    while (fin < texte.length && profondeur > 0) { if ("([{".includes(texte[fin])) profondeur++; if (")]}".includes(texte[fin])) profondeur--; fin++; }
    const suite = texte.slice(debut, fin - 1).trim();
    // Rien après le nom : aucun paramètre. Un objet écrit là : ses clés. Le reste se calcule ailleurs.
    if (!m[1] || m[1].endsWith("_apercu") || (suite && !/^,\s*(\{[\s\S]*\}\s*,?\s*(\{[^{}]*\}\s*,?)?|\{\s*\})$/.test(suite))) { calcules++; continue; }
    const passes = new Set([...suite.matchAll(/(?<![.\w])(p_[a-z0-9_]+)\s*(?=[:,}])/g)].map((x) => x[1])), reste = suite.includes("...");
    const bon = (fonctions.get(m[1]) ?? []).some((f) => [...passes].every((p) => f.connus.has(p)) && (reste || f.exiges.every((p) => passes.has(p))));
    if (!bon) faux.push(`${relative(SRC, chemin)}:${texte.slice(0, m.index).split("\n").length}  ${m[1]}(${[...passes].join(", ")})  ${fonctions.has(m[1])
      ? `attend ${fonctions.get(m[1]).map((f) => `(${[...f.connus].map((p) => f.exiges.includes(p) ? p : `${p}?`).join(", ")})`).join(" ou ")}` : "n'existe pas"}`);
  }
}
for (const f of faux) console.log(`FAUX  ${f}`);
console.log(`${appels} appels à la base, ${calcules} calculés (non vérifiés), ${faux.length} faux`);
if (faux.length && process.argv.includes("--strict")) process.exit(1);
