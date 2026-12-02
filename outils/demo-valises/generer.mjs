// La démonstration « Escale Bagages » (vente de valises), tirée du catalogue public de DELSEY PARIS
// (delsey.com est une boutique Shopify : /products.json donne ses produits et leurs photos).
//
//   node outils/demo-valises/generer.mjs            # lit le catalogue (cache), télécharge les photos, écrit le jeu
//   node outils/demo-valises/generer.mjs --frais    # relit le catalogue en ligne
//
// Écrit : supabase/seed-valises.sql (FICHIER GÉNÉRÉ) et supabase/fichiers-demo/escale-bagages/produits/*.webp
// (<nom>-1200.webp et sa moitié : la règle des photos, application/src/lib/photos.ts).
// TEMPORAIRE, comme la démo DEWALT : noms, références et photos restent ceux de la marque. Les prix
// sont des prix d'exemple (le prix public en euros, converti), les stocks sont inventés. Aucun avis.
// Demande ImageMagick (convert).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(RACINE, ".outils/demo-valises");
const PHOTOS = path.join(RACINE, "supabase/fichiers-demo/escale-bagages/produits");
const SLUG = "escale-bagages";
const B = "00000000-0000-4000-8000-000000000009";
const UA = { "user-agent": "Mozilla/5.0 (demo-catalogue)" };
fs.mkdirSync(CACHE, { recursive: true });

// ---- Le catalogue ---------------------------------------------------------------------------
async function catalogue() {
  const fichier = path.join(CACHE, "catalogue.json");
  if (fs.existsSync(fichier) && !process.argv.includes("--frais")) return JSON.parse(fs.readFileSync(fichier, "utf8"));
  const tout = [];
  for (let page = 1; page <= 8; page++) {
    const r = await fetch(`https://www.delsey.com/fr-fr/products.json?limit=250&page=${page}`, { headers: UA });
    if (!r.ok) throw new Error(`catalogue : HTTP ${r.status}`);
    const { products } = await r.json();
    if (!products.length) break;
    tout.push(...products);
  }
  fs.writeFileSync(fichier, JSON.stringify(tout));
  return tout;
}

// Ce que la démo montre : la collection, le type chez la marque, le rayon, et comment la nommer.
const CHOIX = [
  ["CHATELET AIR 2.0", "Valise", "valises-rigides", "Chatelet Air 2.0", "Valise rigide"],
  ["SHADOW 5.0", "Valise", "valises-rigides", "Shadow 5.0", "Valise rigide"],
  ["TURENNE 2.0", "Valise", "valises-rigides", "Turenne 2.0", "Valise rigide"],
  ["CARROUSEL 2", "Valise", "valises-rigides", "Carrousel 2", "Valise rigide"],
  ["ALU'R", "Valise", "valises-rigides", "Alu'R", "Valise en aluminium"],
  ["SECURITIME ZIP", "Valise", "valises-rigides", "Securitime Zip", "Valise rigide"],
  ["KARAT 2.0", "Valise", "valises-rigides", "Karat 2.0", "Valise rigide"],
  ["LUTECE SE", "Valise", "valises-rigides", "Lutèce SE", "Valise rigide"],
  ["BELMONT PLUS", "Valise", "valises-rigides", "Belmont Plus", "Valise rigide"],
  ["AIR ARMOUR", "Valise", "valises-rigides", "Air Armour", "Valise rigide"],
  ["FREESTYLE", "Valise", "valises-rigides", "Freestyle", "Valise rigide"],
  ["CLAVEL", "Valise", "valises-rigides", "Clavel", "Valise rigide"],
  ["MAUBERT 2.0", "Valise", "valises-souples", "Maubert 2.0", "Valise souple"],
  ["MONTMARTRE 3", "Valise", "valises-souples", "Montmartre 3", "Valise souple"],
  ["SHADOW DLX", "Valise", "valises-souples", "Shadow DLX", "Valise souple"],
  ["SHADOW 5.0", "Trunk", "malles", "Shadow 5.0", "Malle"],
  ["DLC 2.0", "Sac à Dos", "sacs-a-dos", "DLC 2.0", "Sac à dos"],
  ["AVENTURE", "Sac de Voyage Sac à Dos", "sacs-de-voyage", "Aventure", "Sac de voyage à dos"],
  ["CHATELET AIR 2.0", "Vanity", "accessoires-de-voyage", "Chatelet Air 2.0", "Vanity"],
  ["MAUBERT 2.0", "Trousse de Toilette", "accessoires-de-voyage", "Maubert 2.0", "Trousse de toilette"],
];
const RAYONS = [
  ["valises-rigides", "Valises rigides", "Coque rigide, quatre roues : de la cabine à la très grande soute."],
  ["valises-souples", "Valises souples", "Toile légère, poches extérieures, soufflet extensible."],
  ["malles", "Malles", "Le grand volume, à la verticale."],
  ["sacs-a-dos", "Sacs à dos", "Pour le bureau comme pour l'avion."],
  ["sacs-de-voyage", "Sacs de voyage", "À porter au dos ou à la main."],
  ["accessoires-de-voyage", "Accessoires de voyage", "Vanity et trousses de toilette."],
];
const COULEURS_MAX = 3;

const propre = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const sql = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** « Valise Soute Medium Extensible 66.5 CM bleu clair » → { taille: « Soute M extensible 66,5 cm », couleur: « Bleu clair » }. */
function lire(reste, type) {
  let m = reste.match(/^(.*?)(\d+(?:\.\d+)?)\s*(CM|L)\s+(.+)$/i);
  if (!m) {
    // Sans mesure (vanity, trousse) : la couleur est ce qui suit le nom du type.
    const couleur = reste.replace(new RegExp(`^${type}\\s*`, "i"), "").trim();
    return couleur ? { taille: null, ordre: 0, couleur: majuscule(couleur) } : null;
  }
  const [, avant, nombre, unite, couleur] = m;
  const n = nombre.replace(".", ",");
  if (unite.toUpperCase() === "L") {
    const quoi = /sous-si[eè]ge/i.test(avant) ? "Sous-siège " : /cabine/i.test(avant) ? "Cabine " : "";
    return { taille: `${quoi}${n} L`, ordre: Number(nombre) + (quoi ? 0.5 : 0), couleur: majuscule(couleur.trim()) };
  }
  const gabarit = /extra large/i.test(avant) ? "Soute XL" : /large/i.test(avant) ? "Soute L" : /medium/i.test(avant) ? "Soute M"
    : /slim/i.test(avant) ? "Cabine slim" : /cabine/i.test(avant) ? "Cabine" : "";
  const extensible = /extensible/i.test(avant) ? " extensible" : "";
  return { taille: `${gabarit}${extensible} ${n} cm`.trim(), ordre: Number(nombre) + (extensible ? 0.2 : 0) + (/slim/i.test(avant) ? -0.5 : 0), couleur: majuscule(couleur.trim()) };
}

// Le prix d'exemple : le prix public en euros, en dinars, arrondi à « …9 ».
const dinars = (euros) => (Math.round((Number(euros) * 3.4) / 10) * 10 - 1) * 1000;
// Un stock inventé, mais stable d'une génération à l'autre (il suit la référence).
const stock = (ref) => { let h = 7; for (const c of ref) h = (h * 31 + c.charCodeAt(0)) % 9973; return h % 11 === 0 ? 0 : (h % 13) + 2; };

async function photo(url, nom) {
  const cible = path.join(PHOTOS, `${nom}-1200.webp`);
  if (fs.existsSync(cible)) return;
  const brut = path.join(CACHE, `${nom}.src`);
  if (!fs.existsSync(brut)) {
    const r = await fetch(`${url}${url.includes("?") ? "&" : "?"}width=1200`, { headers: UA });
    if (!r.ok) throw new Error(`photo ${nom} : HTTP ${r.status}`);
    fs.writeFileSync(brut, Buffer.from(await r.arrayBuffer()));
  }
  for (const largeur of [1200, 600]) {
    execFileSync("convert", [brut, "-background", "white", "-flatten", "-resize", `${largeur}x${largeur}`, "-gravity", "center", "-extent", `${largeur}x${largeur}`,
      "-quality", "80", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  }
}

// ---- La composition -------------------------------------------------------------------------
const produitsMarque = await catalogue();
fs.mkdirSync(PHOTOS, { recursive: true });
const produits = [];
for (const [collection, type, rayon, nomCollection, genre] of CHOIX) {
  const lignes = [];
  for (const p of produitsMarque) {
    const [col, reste] = p.title.split("|").map((s) => s.trim());
    if (col !== collection || p.product_type !== type || !reste || !p.images.length || !p.variants[0]?.sku) continue;
    const l = lire(reste, type === "Trunk" ? "Trunk" : type);
    if (!l) continue;
    // Les photos dans l'ordre de la marque (« …-01_ » : de face ; « -02 » : de trois quarts…), pas dans celui du flux,
    // qui commence parfois par un gros plan de matière.
    const rang = (src) => Number(src.match(/-(\d{2})_[0-9a-f-]{36}\.\w+/)?.[1] ?? 50);
    const images = p.images.map((i) => i.src).sort((a, b) => rang(a) - rang(b));
    lignes.push({ ...l, ref: p.variants[0].sku, prix: p.variants[0].price, barre: p.variants[0].compare_at_price, poids: p.variants[0].grams, images });
  }
  // Les couleurs les mieux fournies en tailles d'abord ; une ligne par (taille, couleur).
  const parCouleur = new Map();
  for (const l of lignes) {
    const liste = parCouleur.get(l.couleur) ?? [];
    if (!liste.some((x) => x.taille === l.taille)) liste.push(l);
    parCouleur.set(l.couleur, liste);
  }
  const couleurs = [...parCouleur.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, COULEURS_MAX);
  if (!couleurs.length) { console.warn(`rien pour ${collection} / ${type}`); continue; }
  const variantes = couleurs.flatMap(([, liste]) => liste).sort((a, b) => a.ordre - b.ordre || a.couleur.localeCompare(b.couleur));
  const tailles = [...new Set(variantes.map((v) => v.taille).filter(Boolean))];
  const nom = `${genre} ${nomCollection}`;
  const slug = propre(nom);
  // Les photos : deux pour la première couleur (face, puis un autre angle), une pour les suivantes.
  const images = [];
  for (const [i, [couleur, liste]] of couleurs.entries()) {
    const modele = [...liste].sort((a, b) => a.ordre - b.ordre)[0];
    for (const [j, src] of modele.images.slice(0, i === 0 ? 2 : 1).entries()) {
      const fichier = `${slug}-${propre(couleur)}${j ? `-${j + 1}` : ""}`;
      await photo(src, fichier);
      images.push({ fichier, couleur, alt: `${nom}, ${couleur.toLowerCase()}${j ? ", autre vue" : ""}`, ref: modele.ref });
    }
  }
  const poids = variantes.filter((v) => v.poids > 0).map((v) => v.poids);
  const description = [
    `${genre} de la collection ${nomCollection} de DELSEY PARIS.`,
    tailles.length ? `${tailles.length > 1 ? "Tailles" : "Taille"} : ${tailles.join(", ")}.` : "",
    poids.length ? (Math.min(...poids) === Math.max(...poids) ? `Poids : ${(poids[0] / 1000).toLocaleString("fr-FR")} kg.`
      : `De ${(Math.min(...poids) / 1000).toLocaleString("fr-FR")} à ${(Math.max(...poids) / 1000).toLocaleString("fr-FR")} kg selon la taille.`) : "",
  ].filter(Boolean).join(" ");
  produits.push({ nom, slug, rayon, description, tailles: tailles.length > 0, variantes, images, vedette: produits.length < 8 });
  console.log(`${nom} : ${variantes.length} déclinaisons, ${images.length} photos`);
}

fs.writeFileSync(path.join(CACHE, "produits.json"), JSON.stringify(produits, null, 1));

// ---- L'ouverture de l'accueil : trois valises de la marque, côte à côte, sur un fond clair ----
// (un montage des photos elles-mêmes : leur fond blanc se fond dans la teinte par « multiply »).
{
  const { chromium } = await import(path.join(RACINE, "application/node_modules/playwright-core/index.mjs"));
  const accueil = path.join(RACINE, "supabase/fichiers-demo", SLUG, "accueil");
  fs.mkdirSync(accueil, { recursive: true });
  // Chaque photo détourée (le blanc du fond, depuis les quatre coins) puis rognée à sa valise : des valises
  // sombres, que le détourage ne mord pas. Le fond nuit porte le titre blanc de l'ouverture.
  const trio = ["valise-rigide-chatelet-air-2-0-marron", "valise-rigide-shadow-5-0-rose-cendre", "valise-rigide-carrousel-2-bleu"].map((n) => {
    const rogne = path.join(CACHE, `${n}-detoure.png`);
    execFileSync("convert", [path.join(PHOTOS, `${n}-1200.webp`), "-alpha", "set", "-fuzz", "5%", "-fill", "none",
      "-draw", "matte 0,0 floodfill", "-draw", "matte 1199,0 floodfill", "-draw", "matte 0,1199 floodfill", "-draw", "matte 1199,1199 floodfill",
      // Le blanc enfermé (entre les tubes de la poignée, sous la valise) : il ne touche pas les coins.
      "-fuzz", "13%", "-transparent", "white", "-trim", "+repage", rogne]);
    return `data:image/png;base64,${fs.readFileSync(rogne).toString("base64")}`;
  });
  const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
  const page = await navigateur.newPage();
  for (const [nom, l, h, haut, ecart, bas] of [["ouverture-nuit", 2000, 1125, 610, 40, 110], ["ouverture-nuit-portrait", 1200, 1500, 520, 20, 70]]) {
    await page.setViewportSize({ width: l, height: h });
    await page.setContent(`<body style="margin:0;height:100vh;overflow:hidden;background:radial-gradient(120% 90% at ${nom === "ouverture-nuit" ? "72% 60%" : "50% 78%"},#3A5068 0%,#22303F 45%,#141C25 100%);display:flex;align-items:flex-end;justify-content:${nom === "ouverture-nuit" ? "flex-end" : "center"};padding:0 ${nom === "ouverture-nuit" ? 120 : 0}px ${bas}px;box-sizing:border-box">
      <div style="position:absolute;left:0;right:0;bottom:0;height:${bas + 26}px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,0))"></div>
      ${trio.map((src, i) => `<img src="${src}" style="height:${i === 1 ? haut * 1.12 : haut}px;margin-left:${i ? ecart : 0}px;position:relative;filter:drop-shadow(0 26px 22px rgba(0,0,0,.5))">`).join("")}</body>`);
    const png = path.join(CACHE, `${nom}.png`);
    await page.screenshot({ path: png });
    for (const largeur of [l, l / 2]) execFileSync("convert", [png, "-resize", `${largeur}x`, "-quality", "84", "-define", "webp:method=6", path.join(accueil, `${nom}-${largeur}.webp`)]);
  }
  await navigateur.close();
}

// ---- Le jeu de démo -------------------------------------------------------------------------
const idRayon = (i) => `00000000-0000-4000-8002-0000000009${String(i + 1).padStart(2, "0")}`;
const idProduit = (i) => `00000000-0000-4000-8003-0000000009${String(i + 1).padStart(2, "0")}`;
const rayonDe = Object.fromEntries(RAYONS.map(([slug], i) => [slug, idRayon(i)]));
const L = [];
L.push(`-- =====================================================================
-- SkanEcom · jeu de démonstration : ESCALE BAGAGES (valises)
-- =====================================================================
-- FICHIER GÉNÉRÉ par outils/demo-valises/generer.mjs — ne pas modifier à
-- la main : relancer le générateur.
--
-- La boutique de démonstration d'un vendeur de valises (demandée par
-- Skander le 02/12/2026) : ${produits.length} modèles DELSEY PARIS, leurs tailles et leurs
-- couleurs, avec les photos de la marque. L'enseigne « Escale Bagages »
-- est fictive. TEMPORAIRE : noms, références et photos restent ceux de la
-- marque ; les prix sont des prix d'exemple, les stocks sont inventés.
-- Aucun avis client inventé. Rejouable sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '${B}';
begin
  if exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values
    (b, '${SLUG}', 'Escale Bagages', 'active', '{fr}', true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('valises.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"ESC"'),
    (b, 'livraison.frais_fixes_millimes',    '8000'),
    (b, 'livraison.seuil_gratuite_millimes', '400000'),
    (b, 'catalogue.favoris',                 'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.afficher_prix_barres',    'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'contact.telephone',                 '"+216 70 000 009"'),
    (b, 'contact.whatsapp',                  '"21670000009"'),
    (b, 'contact.horaires',                  '"Du lundi au samedi, de 9 h à 19 h"'),
    (b, 'legal.email',                       '"bonjour@escale-bagages.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Livraison offerte dès 400 dinars · paiement à la livraison"');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000000091', b, 'Grand Tunis',         8000, 1, 2, 1),
    ('00000000-0000-4000-8001-000000000092', b, 'Reste de la Tunisie', 8000, 2, 4, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('tunis', 'ariana', 'ben-arous', 'manouba') then '00000000-0000-4000-8001-000000000091'::uuid
              else '00000000-0000-4000-8001-000000000092'::uuid end
  from public.gouvernorats g;

  -- Les rayons (leur photo : celle d'un de leurs produits, migration …_photos_des_rayons).
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
${RAYONS.map(([slug, nom, desc], i) => `    (${sql(idRayon(i))}, b, null, ${sql(slug)}, ${sql(nom)}, ${sql(desc)}, ${i + 1})`).join(",\n")};

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
${produits.map((p, i) => `    (${sql(idProduit(i))}, b, ${sql(rayonDe[p.rayon])}, ${sql(p.slug)}, ${sql(p.nom)},\n     ${sql(p.description)}, 'DELSEY PARIS', null, true, ${p.vedette}, ${i + 1})`).join(",\n")};

  -- La clé « couleur » : la fiche montre des pastilles (application/src/lib/coloris.ts).
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position) values
${produits.flatMap((p, i) => [...(p.tailles ? [`    (b, ${sql(idProduit(i))}, 'taille', 'Taille', 1)`] : []), `    (b, ${sql(idProduit(i))}, 'couleur', 'Couleur', ${p.tailles ? 2 : 1})`]).join(",\n")};

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock, poids_grammes, position) values
${produits.flatMap((p, i) => p.variantes.map((v, j) => {
    const options = JSON.stringify({ ...(v.taille ? { taille: v.taille } : {}), couleur: v.couleur });
    const prix = dinars(v.prix), barre = v.barre && Number(v.barre) > Number(v.prix) ? dinars(v.barre) : null;
    return `    (b, ${sql(idProduit(i))}, ${sql(v.ref)}, ${sql(options)}, ${prix}, ${barre ?? "null"}, ${stock(v.ref)}, ${v.poids > 0 ? v.poids : "null"}, ${j + 1})`;
  })).join(",\n")};

  -- Les photos de la marque : chacune attitrée aux déclinaisons de sa couleur.
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid, (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         '${SLUG}/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
${produits.flatMap((p, i) => p.images.map((im, j) => `      (${sql(idProduit(i))}, ${sql(im.ref)}, ${sql(im.fichier)}, ${sql(im.alt)}, ${j + 1})`)).join(",\n")}
    ) as i(produit_id, sku, fichier, alt, position);

  -- La marque de la boutique : le préréglage « Bagages et voyage » (éditorial, bleu nuit).
  insert into public.themes (boutique_id, code, couleurs, polices, textes, sections) values
    (b, 'editorial', '{"accent": "#1F4E79", "fond": "#F5F6F7"}', '{"titres": "instrument-serif", "texte": "instrument-sans"}',
     $t$\{"resume_fr": "Valises cabine et soute, sacs de voyage et accessoires DELSEY PARIS. Paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "Escale Bagages — valises et sacs de voyage, paiement à la livraison",
       "origine_fr": "Tunis",
       "politique_retour_fr": "Retour possible sous 14 jours, bagage non utilisé, étiquettes en place."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/valises-rigides",
        "textes": {"etiquette_fr": "DELSEY PARIS",
                   "titre_fr": "La bonne valise,\\npour chaque départ.",
                   "chapo_fr": "De la cabine à la très grande soute : ${produits.length} modèles, payés à la livraison, partout en Tunisie.",
                   "cta_fr": "Voir les valises",
                   "image_alt_fr": "Trois valises rigides côte à côte : marron, rose et bleue"},
        "image": {"chemin": "${SLUG}/accueil/ouverture-nuit-2000.webp", "chemin_portrait": "${SLUG}/accueil/ouverture-nuit-portrait-1200.webp"}},
       {"type": "selection", "nombre": 8, "textes": {"titre_fr": "Les modèles phares"}},
       {"type": "rayons"},
       {"type": "selection", "nombre": 6, "rayon": "valises-souples", "textes": {"titre_fr": "Les valises souples"}},
       {"type": "selection", "nombre": 6, "rayon": "sacs-a-dos", "textes": {"titre_fr": "Sacs à dos et sacs de voyage"}},
       {"type": "engagements"}
     ]$s$);

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes
  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);
end
$$;
`);
fs.writeFileSync(path.join(RACINE, "supabase/seed-valises.sql"), L.join("\n"));
console.log(`${produits.length} produits, ${produits.reduce((n, p) => n + p.variantes.length, 0)} déclinaisons, ${produits.reduce((n, p) => n + p.images.length, 0)} photos → supabase/seed-valises.sql`);
