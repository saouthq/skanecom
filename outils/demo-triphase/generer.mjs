// La démonstration « Comptoir Triphasé » (matériel électrique, structure Technique), composée de
// références RÉELLES — Legrand, Schneider Electric, Nexans, Philips, Sefram, Knipex, Wago… — lues sur le
// catalogue public d'un marchand de matériel électrique (123elec.com), avec les photos des marques.
//
//   node outils/demo-triphase/generer.mjs            # lit les fiches (cache), télécharge les photos, écrit le jeu
//   node outils/demo-triphase/generer.mjs --frais    # relit les fiches en ligne
//
// Écrit supabase/seed-triphase.sql et supabase/fichiers-demo/comptoir-triphase/produits/<référence>-{1200,600}.webp.
// L'enseigne est fictive. Les noms sont ceux des fabricants ; les textes sont les nôtres ; les prix sont des
// prix d'exemple (le prix public en euros, converti) ; les stocks sont inventés. Aucun avis client.
// Les photos restent la propriété des marques (supabase/fichiers-demo/CREDITS.md).
// Demande ImageMagick (convert). Une requête par seconde au plus, chaque fiche gardée en cache.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(RACINE, ".outils/demo-triphase");
const PHOTOS = path.join(RACINE, "supabase/fichiers-demo/comptoir-triphase/produits");
const SOURCE = "https://www.123elec.com/";
const UA = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36" };
const FRAIS = process.argv.includes("--frais");
const B = "00000000-0000-4000-8000-000000000010";
const DINARS_PAR_EURO = 3.4;

const RAYONS = [
  ["tableau-electrique", "Tableau électrique", "Disjoncteurs, différentiels, parafoudres et coffrets."],
  ["appareillage", "Appareillage", "Prises, interrupteurs et commandes, en trois finitions."],
  ["cables-et-fils", "Câbles et fils", "Fils rigides, câbles et gaines, à la couronne."],
  ["eclairage-led", "Éclairage LED", "Ampoules, spots, réglettes et projecteurs."],
  ["mesure-et-outillage", "Mesure et outillage", "Multimètres, vérificateurs de tension et outils isolés 1 000 V."],
  ["raccordement-et-pose", "Raccordement et pose", "Bornes, boîtes d'encastrement et goulottes."],
];

// slug, nom, description, rayon, à la une, options [clé, libellé], variantes [adresse de la fiche, ses options], caractéristiques
const CATALOGUE = [
  ["disjoncteur-dnx3-ph-n-courbe-c", "Disjoncteur DNX³ Ph+N courbe C 4,5 kA", "Un module, bornes à vis, pouvoir de coupure 4 500 A. La protection des circuits d'éclairage, de prises et de gros appareils du logement.", "tableau-electrique", true,
    [["calibre", "Calibre"]],
    [["legrand-disjoncteur-electrique-dnx3-uni-neutre-10a", { calibre: "10 A" }], ["legrand-disjoncteur-electrique-dnx3-uni-neutre-16a", { calibre: "16 A" }],
     ["legrand-disjoncteur-electrique-dnx3-uni-neutre-20a", { calibre: "20 A" }], ["legrand-disjoncteur-electrique-dnx3-uni-neutre-32a", { calibre: "32 A" }]],
    { tension: "230", norme: "NF EN 60898-1", garantie: "2" }],
  ["interrupteur-differentiel-dx3-30-ma-type-ac", "Interrupteur différentiel DX³ 30 mA type AC", "Deux modules, sensibilité 30 mA, bouton de test en façade. La protection des personnes, en tête de chaque rangée du tableau.", "tableau-electrique", true,
    [["calibre", "Calibre"]],
    [["legrand-dx3-interrupteur-differentiel-40a-30ma-type-ac-230v-411505", { calibre: "40 A" }], ["legrand-dx3-interrupteur-differentiel-63a-30ma-type-ac-230v-411506", { calibre: "63 A" }]],
    { tension: "230", norme: "NF EN 61008-1", garantie: "2" }],
  ["parafoudre-monophase-autoprotege-type-2", "Parafoudre monophasé autoprotégé type 2, 12 kA", "Protège l'installation des surtensions de foudre, sans disjoncteur de déconnexion à ajouter. Voyant de fin de vie.", "tableau-electrique", false, [],
    [["legrand-parafoudre-monophase-autoprotege-type-2-12ka-230v-003971", {}]],
    { tension: "230", norme: "NF EN 61643-11", garantie: "2" }],
  ["contacteur-jour-nuit-cx3-25-a", "Contacteur jour-nuit CX³ 25 A", "Un module, sélecteur à trois positions : marche forcée, automatique, arrêt. Lance le chauffe-eau aux heures creuses.", "tableau-electrique", false, [],
    [["legrand-cx3-contacteur-jour-nuit-25a", {}]],
    { calibre: "25", tension: "230", garantie: "2" }],
  ["tableau-electrique-nu-resi9-13-modules", "Tableau électrique nu Resi9, 13 modules par rangée", "Coffret en saillie livré nu : rails, borniers de terre et de neutre en place. Il se choisit d'après le nombre de rangées.", "tableau-electrique", true,
    [["taille", "Taille"]],
    [["schneider-resi9-tableau-electrique-1-rangee-13-modules-r9h13401", { taille: "1 rangée · 13 modules" }], ["schneider-resi9-tableau-electrique-2-rangees-26-modules-r9h13402", { taille: "2 rangées · 26 modules" }],
     ["schneider-resi9-tableau-electrique-3-rangees-39-modules-r9h13403", { taille: "3 rangées · 39 modules" }]],
    { ip: "IP30", norme: "NF EN 60670-24", garantie: "2" }],

  ["prise-de-courant-2p-t-dooxie", "Prise de courant 2P+T dooxie 16 A", "Mécanisme à griffes avec son enjoliveur, bornes automatiques. Trois finitions ; la plaque de finition se choisit à part.", "appareillage", true,
    [["couleur", "Finition"]],
    [["legrand-dooxie-prise-de-courant-2p-t-blanc-600337", { couleur: "Blanc" }], ["legrand-dooxie-prise-de-courant-2p-t-a-puits-noir-600537", { couleur: "Noir" }],
     ["legrand-dooxie-prise-de-courant-2p-t-a-puits-aluminium-600437", { couleur: "Aluminium" }]],
    { calibre: "16", tension: "250", norme: "NF C 61-314", garantie: "2" }],
  ["interrupteur-va-et-vient-dooxie", "Interrupteur va-et-vient dooxie 10 A", "Mécanisme à griffes avec sa large touche. Se monte en simple allumage ou en va-et-vient ; la plaque de finition se choisit à part.", "appareillage", false,
    [["couleur", "Finition"]],
    [["legrand-dooxie-interrupteur-va-et-vient-blanc-600001", { couleur: "Blanc" }], ["legrand-dooxie-interrupteur-va-et-vient-noir-600201", { couleur: "Noir" }],
     ["legrand-dooxie-interrupteur-va-et-vient-aluminium-600101", { couleur: "Aluminium" }]],
    { calibre: "10", tension: "250", norme: "NF EN 60669-1", garantie: "2" }],
  ["prise-2p-t-avec-chargeur-usb-c-dooxie", "Prise 2P+T avec chargeur USB type C dooxie", "Une prise de courant et un port de charge USB type C dans une seule boîte d'encastrement. La plaque de finition se choisit à part.", "appareillage", true,
    [["couleur", "Finition"]],
    [["legrand-dooxie-prise-de-courant-2p-t-surface-avec-prise-usb-type-c-blanc-600341", { couleur: "Blanc" }], ["legrand-dooxie-prise-de-courant-2p-t-avec-usb-noir-600541", { couleur: "Noir" }],
     ["legrand-dooxie-prise-de-courant-2p-t-affleurante-avec-chargeur-usb-type-c-aluminium-600441", { couleur: "Aluminium" }]],
    { calibre: "16", tension: "250", garantie: "2" }],
  ["bouton-poussoir-dooxie", "Bouton-poussoir dooxie 6 A", "Pour commander un télérupteur, une minuterie ou une sonnette. La plaque de finition se choisit à part.", "appareillage", false,
    [["couleur", "Finition"]],
    [["legrand-dooxie-bouton-poussoir-blanc-600004", { couleur: "Blanc" }], ["legrand-dooxie-bouton-poussoir-noir-600204", { couleur: "Noir" }],
     ["legrand-dooxie-bouton-poussoir-aluminium-600104", { couleur: "Aluminium" }]],
    { calibre: "6", tension: "250", garantie: "2" }],

  ["fil-rigide-h07v-u-couronne-de-100-m", "Fil rigide H07V-U, couronne de 100 m", "Âme en cuivre massif, isolant PVC. 1,5 mm² pour l'éclairage, 2,5 mm² pour les prises, dans les trois couleurs de la norme.", "cables-et-fils", true,
    [["section", "Section"], ["couleur", "Couleur"]],
    [["fils-electriques-rigides-h07vu-1-5-rouge-nexans-mobiway-pop-couronne-de-100m", { section: "1,5 mm²", couleur: "Rouge" }], ["fils-electriques-rigides-h07vu-1-5-bleu-nexans-mobiway-pop-couronne-de-100m", { section: "1,5 mm²", couleur: "Bleu" }],
     ["fils-electriques-rigides-h07vu-1-5-vert-jaune-nexans-mobiway-pop-couronne-de-100m", { section: "1,5 mm²", couleur: "Vert-jaune" }],
     ["fils-electriques-rigides-h07vu-2-5-rouge-nexans-mobiway-pop-couronne-de-100m", { section: "2,5 mm²", couleur: "Rouge" }], ["fils-electriques-rigides-h07vu-2-5-bleu-nexans-mobiway-pop-couronne-de-100m", { section: "2,5 mm²", couleur: "Bleu" }],
     ["fils-electriques-rigides-h07vu-2-5-vert-jaune-nexans-mobiway-pop-couronne-de-100m", { section: "2,5 mm²", couleur: "Vert-jaune" }]],
    { tension: "750", norme: "NF C 32-201", garantie: "2" }],
  ["cable-rigide-u-1000-r2v-3g-couronne-de-50-m", "Câble rigide U-1000 R2V 3G, couronne de 50 m", "Trois conducteurs en cuivre sous gaine noire, pour l'intérieur comme pour l'extérieur, en apparent ou enterré sous fourreau.", "cables-et-fils", false,
    [["section", "Section"]],
    [["cable-electrique-ro2v-3g-1-5-couronne-de-50m", { section: "3G1,5 mm²" }], ["cable-electrique-ro2v-3g-2-5-couronne-de-50m", { section: "3G2,5 mm²" }]],
    { tension: "1000", norme: "NF C 32-321", garantie: "2" }],
  ["gaine-icta-turbogliss-couronne-de-100-m", "Gaine ICTA Turbogliss, couronne de 100 m", "Gaine annelée souple, non propagatrice de la flamme, à l'intérieur lubrifié : les fils glissent. À noyer dans la dalle ou à passer en cloison.", "cables-et-fils", false,
    [["diametre", "Diamètre"]],
    [["gaine-electrique-icta-turbogliss-d16-legrand-05116-couronne-de-100m", { diametre: "16 mm" }], ["gaine-electrique-icta-turbogliss-d20-legrand-05120-couronne-de-100m", { diametre: "20 mm" }],
     ["gaine-electrique-icta-turbogliss-d25-legrand-05125-couronne-de-100m", { diametre: "25 mm" }]],
    { norme: "NF EN 61386-22", garantie: "2" }],
  ["cable-souple-h05vv-f-2x1-5-couronne-de-50-m", "Câble souple H05VV-F 2×1,5 mm², couronne de 50 m", "Âmes souples multibrins : pour les rallonges, les luminaires et les appareils mobiles.", "cables-et-fils", false,
    [["couleur", "Couleur"]],
    [["cable-electrique-souple-h05vvf-2x1-5mm-blanc-miguelez-couronne-de-50m", { couleur: "Blanc" }], ["cable-electrique-souple-h05vvf-2x1-5mm-gris-miguelez-couronne-de-50m", { couleur: "Gris" }]],
    { tension: "500", norme: "NF EN 50525-2-11", garantie: "2" }],

  ["ampoule-led-e27-corepro-4000-k", "Ampoule LED E27 CorePro, blanc neutre 4 000 K", "Allumage instantané, 15 000 heures. Pour remplacer une 100 W à la maison, ou l'équivalent 200 W pour un atelier.", "eclairage-led", true,
    [["puissance", "Puissance"]],
    [["philips-corepro-ampoule-led-e27-230v-10-5w-100w-1521lm-4000k-ledbulb-377554", { puissance: "10,5 W · 1 521 lm" }],
     ["philips-corepro-ampoule-led-e27-230v-23w-200w-3452lm-4000k-ledbulb-346697", { puissance: "23 W · 3 452 lm" }]],
    { teinte: "4000", tension: "230", garantie: "2" }],
  ["spot-led-encastrable-6-w-100-mm", "Spot LED encastrable 6 W, 100 mm, teinte réglable", "Compatible isolant, variable, trois teintes de blanc au choix sur le spot. En version fixe ou orientable.", "eclairage-led", true,
    [["modele", "Modèle"]],
    [["spot-led-bbc-encastrable-dimmable-230v-6w-595lm-cct-100mm-blanc", { modele: "Fixe" }], ["spot-led-bbc-encastrable-et-orientable-dimmable-230v-6w-595lm-cct-100mm-blanc", { modele: "Orientable" }]],
    { puissance: "6", tension: "230", garantie: "2" }],
  ["reglette-led-etanche-4000-k", "Réglette LED étanche, blanc neutre 4 000 K", "LED intégrée, corps étanche : pour le garage, l'atelier, la buanderie. Trois longueurs.", "eclairage-led", false,
    [["longueur", "Longueur"]],
    [["reglette-led-integree-etanche-230v-15w-1825lm-4000k-60cm-grise", { longueur: "60 cm · 15 W" }], ["reglette-led-integree-etanche-230v-35w-3880lm-4000k-120cm-grise", { longueur: "120 cm · 35 W" }],
     ["reglette-led-integree-etanche-230v-50w-5115lm-4000k-150cm-grise", { longueur: "150 cm · 50 W" }]],
    { ip: "IP65", teinte: "4000", tension: "230", garantie: "2" }],
  ["projecteur-exterieur-led-ip65", "Projecteur extérieur LED IP65, teinte réglable", "Boîtier noir étanche, trois teintes de blanc au choix sur le projecteur. Pour une façade, une cour, un portail.", "eclairage-led", false,
    [["puissance", "Puissance"]],
    [["projecteur-exterieur-led-230v-10w-1150lm-ip65-3cct-noir", { puissance: "10 W · 1 150 lm" }], ["projecteur-exterieur-led-230v-20w-2300lm-ip65-3cct-noir", { puissance: "20 W · 2 300 lm" }],
     ["projecteur-exterieur-led-230v-30w-3450lm-ip65-3cct-noir", { puissance: "30 W · 3 450 lm" }]],
    { ip: "IP65", tension: "230", garantie: "2" }],

  ["multimetre-numerique-de-poche-7212", "Multimètre numérique de poche 7212, 6 000 points", "Tension, courant, résistance et continuité sonore dans un format de poche. Livré avec ses cordons.", "mesure-et-outillage", true, [],
    [["sefram-multimetre-numerique-de-poche-6000-points-sefram7212", {}]],
    { norme: "NF EN 61010-1", garantie: "2" }],
  ["pince-amperemetrique-400-a-bk312c", "Pince ampèremétrique 400 A AC, 600 V AC/DC", "Mesure le courant sans ouvrir le circuit. Fait aussi la tension, en alternatif comme en continu.", "mesure-et-outillage", false, [],
    [["sefram-pince-amperemetrique-400a-ac-et-600v-ac-dc-bk312c", {}]],
    { norme: "NF EN 61010-2-032", garantie: "2" }],
  ["verificateur-d-absence-de-tension-sefram-62", "Vérificateur d'absence de tension Sefram 62", "À voyants LED et signal sonore : l'outil de la consignation, avant toute intervention sur un circuit.", "mesure-et-outillage", false, [],
    [["sefram-vat-verificateur-d-absence-de-tension-sonore-a-led-sefram62", {}]],
    { norme: "NF EN 61243-3", garantie: "2" }],
  ["jeu-de-6-tournevis-isoles-1-000-v", "Jeu de 6 tournevis isolés 1 000 V", "Plats et cruciformes, lame isolée jusqu'à la pointe : pour travailler au voisinage de pièces sous tension.", "mesure-et-outillage", true, [],
    [["expert-by-facom-jeu-de-6-tournevis-cruciformes-et-plats-isoles-1000v-e160911", {}]],
    { norme: "NF EN 60900", garantie: "5" }],
  ["pince-a-denuder-automatique-evostrip", "Pince à dénuder automatique Evostrip, 0,03 à 10 mm²", "Se règle toute seule sur la section du fil. Coupe-fil intégré, 200 mm.", "mesure-et-outillage", false, [],
    [["knipex-evostrip-pince-a-denuder-automatique-auto-ajustable-0-03-a-10mm-200mm-1240200", {}]],
    { garantie: "5" }],

  ["bornes-de-connexion-a-leviers-serie-222", "Bornes de connexion à leviers série 222", "Pour fils souples et rigides, sans outil : on lève, on glisse, on rabat. En boîte de 2, 3 et 5 entrées mélangées.", "raccordement-et-pose", true,
    [["boite", "Boîte"]],
    [["wago-panache-de-30-bornes-de-connexion-s222", { boite: "Panaché de 30" }], ["wago-s222-50-bornes-de-connexion-rapide-2-3-et-5-fils-pour-fils-souples-et-rigides", { boite: "Panaché de 50" }]],
    { calibre: "32", tension: "400", norme: "NF EN 60998", garantie: "2" }],
  ["boite-d-encastrement-multifix-air-67-mm", "Boîte d'encastrement Multifix Air Ø 67 mm", "Pour cloison sèche, étanche à l'air, griffes de fixation. Deux profondeurs.", "raccordement-et-pose", false,
    [["profondeur", "Profondeur"]],
    [["schneider-multifix-air-boite-encastrement-simple-etanche-a-l-air-d67-p40-imt35001", { profondeur: "40 mm" }], ["schneider-multifix-air-boite-encastrement-simple-etanche-a-l-air-d67-p47-imt35032", { profondeur: "47 mm" }]],
    { norme: "NF EN 60670-1", garantie: "2" }],
  ["goulotte-electrique-65-x-100-mm-2-m", "Goulotte électrique 65 × 100 mm, 2 m", "Blanche, couvercle clipsable : pour passer câbles et prises en apparent, au bureau comme à l'atelier.", "raccordement-et-pose", false, [],
    [["ggk-goulotte-electrique-65x100mm-l-2m-blanche-ean8065", {}]],
    { norme: "NF EN 50085-2-1", garantie: "2" }],
];

const MARQUES = { LEGRAND: "Legrand", SCHNEIDER: "Schneider Electric", NEXANS: "Nexans", PHILIPS: "Philips", SEFRAM: "Sefram", KNIPEX: "Knipex", WAGO: "Wago",
  "EXPERT BY FACOM": "Expert by Facom", FACOM: "Facom", MIGUELEZ: "Miguélez", GGK: "GGK", "PHASE NEUTRE": "Phase Neutre", "123ELEC": null };

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// La fiche d'une référence : ses données structurées (schema.org/Product), gardées en cache.
async function fiche(adresse) {
  fs.mkdirSync(CACHE, { recursive: true });
  const cache = path.join(CACHE, `${adresse.slice(0, 150)}.json`);
  if (!FRAIS && fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, "utf8"));
  const r = await fetch(`${SOURCE}${adresse}.html`, { headers: UA });
  if (!r.ok) throw new Error(`${adresse} : HTTP ${r.status}`);
  const page = await r.text();
  let produit = null;
  for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const d = JSON.parse(m[1]); if (d?.["@type"] === "Product") produit = d; } catch { /* un autre bloc */ }
  }
  if (!produit) throw new Error(`${adresse} : pas de données de produit`);
  const lu = { nom: produit.name, marque: produit.brand?.name ?? null, reference: produit.sku, gtin: produit.gtin13 ?? null,
    prix_euros: Number(produit.offers?.price), poids_kg: parseFloat(produit.weight ?? "") || null, image: produit.image };
  fs.writeFileSync(cache, JSON.stringify(lu, null, 2));
  await pause(1100);
  return lu;
}

// La photo de la marque, en entier (hors du cache d'images réduites du marchand), sur un carré blanc.
async function photo(url, nom) {
  const cible = path.join(PHOTOS, `${nom}-1200.webp`);
  if (!FRAIS && fs.existsSync(cible)) return;
  const brut = path.join(CACHE, `${nom}.src`);
  if (FRAIS || !fs.existsSync(brut)) {
    const entiere = url.replace(/\/cache\/[0-9a-f]{32}\//, "/");
    let r = await fetch(entiere, { headers: UA });
    if (!r.ok) r = await fetch(url, { headers: UA });
    if (!r.ok) throw new Error(`photo ${nom} : HTTP ${r.status}`);
    fs.writeFileSync(brut, Buffer.from(await r.arrayBuffer()));
    await pause(600);
  }
  for (const largeur of [1200, 600]) {
    // Rognée au sujet, puis posée au centre d'un carré blanc avec une marge : toutes les photos ont le même cadrage.
    const interieur = Math.round(largeur * 0.84);
    execFileSync("convert", [brut, "-background", "white", "-flatten", "-fuzz", "3%", "-trim", "+repage", "-resize", `${interieur}x${interieur}`,
      "-gravity", "center", "-extent", `${largeur}x${largeur}`, "-quality", "82", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  }
}

// Un stock inventé, mais stable d'une génération à l'autre (il suit la référence) ; une rupture de temps en temps.
const stock = (ref, prix) => { let h = 7; for (const c of ref) h = (h * 31 + c.charCodeAt(0)) % 9973; return h % 17 === 0 ? 0 : Math.max(2, Math.round((h % 90 + 6) * (prix < 20000 ? 4 : prix < 80000 ? 1.4 : 0.5))); };
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cat = (n) => `00000000-0000-4000-8002-0000000010${String(n).padStart(2, "0")}`;
const pro = (n) => `00000000-0000-4000-8003-0000000010${String(n).padStart(2, "0")}`;
const att = (n) => `00000000-0000-4000-8006-0000000010${String(n).padStart(2, "0")}`;

// ---- La composition -------------------------------------------------------------------------
fs.mkdirSync(PHOTOS, { recursive: true });
const produits = [];
const credits = new Map();
for (const [slug, nom, description, rayon, une, options, variantes, caracs] of CATALOGUE) {
  const lues = [];
  const parImage = new Map();
  for (const [adresse, opts] of variantes) {
    const f = await fiche(adresse);
    if (!f.reference || !Number.isFinite(f.prix_euros) || !f.image) throw new Error(`${adresse} : fiche incomplète`);
    const ref = f.reference.toUpperCase().replace(/[^A-Z0-9-]/g, "-");
    const image = f.image.replace(/\/cache\/[0-9a-f]{32}\//, "/");
    // Deux déclinaisons que le marchand montre avec la même photo n'en gardent qu'une.
    if (!parImage.has(image)) { parImage.set(image, ref.toLowerCase()); await photo(f.image, ref.toLowerCase()); }
    const prix = Math.round(f.prix_euros * DINARS_PAR_EURO * 10) * 100;
    lues.push({ ref, opts, prix, gtin: /^\d{13}$/.test(f.gtin ?? "") ? f.gtin : null, poids: f.poids_kg ? Math.round(f.poids_kg * 1000) : null,
      // (une référence mise à la une n'est jamais en rupture : c'est elle qu'on montre)
      stock: stock(ref, prix) || (une ? 14 : 0), photo: parImage.get(image), marque: f.marque, nomSource: f.nom });
    process.stdout.write(".");
  }
  const marque = MARQUES[(lues[0].marque ?? "").toUpperCase()] ?? (lues[0].marque && !/123/.test(lues[0].marque) ? lues[0].marque : null)
    ?? (lues[0].ref.startsWith("PHN") ? "Phase Neutre" : null);
  if (marque) credits.set(marque, (credits.get(marque) ?? 0) + parImage.size);
  produits.push({ slug, nom, description, rayon, une, options, caracs, marque, variantes: lues });
}
console.log("");

// ---- Le jeu de démonstration ----------------------------------------------------------------
const nbVariantes = produits.reduce((n, p) => n + p.variantes.length, 0);
const nbPhotos = produits.reduce((n, p) => n + new Set(p.variantes.map((v) => v.photo)).size, 0);
const R = Object.fromEntries(RAYONS.map((r, i) => [r[0], i + 1]));
const marquesDites = [...credits.keys()].sort((a, b) => a.localeCompare(b, "fr"));
const L = [];
L.push(`-- =====================================================================
-- SkanEcom · jeu de démonstration : COMPTOIR TRIPHASÉ (matériel électrique)
-- =====================================================================
-- Écrit par outils/demo-triphase/generer.mjs : ne pas le retoucher à la main.
--
-- La démonstration de la structure « Technique » (les grands catalogues :
-- filtres permanents, références, stock chiffré, prix TTC, ajout direct),
-- la seule qui n'avait pas la sienne dans la galerie des modèles de la
-- console (demandée par Skander le 03/12/2026). Un comptoir de matériel
-- électrique : ${produits.length} références, ${nbVariantes} déclinaisons, six rayons.
--
-- Les références sont RÉELLES (${marquesDites.join(", ")}),
-- avec les photos des marques, les références et les codes-barres des
-- fabricants. L'enseigne est fictive ; les textes sont les nôtres ; les prix
-- sont des prix d'exemple (le prix public en euros, converti) ; les stocks
-- sont inventés. Aucun avis client inventé.
-- Les photos restent celles des marques : supabase/fichiers-demo/CREDITS.md.
--
-- Sur l'aperçu seulement (.github/workflows/apercu.yml) : le jeu local des
-- parcours automatiques n'en a pas besoin. Démonstration hors de la liste
-- d'origine, son adresse workers.dev se crée toute seule au déploiement.
-- Un fichier à part : l'aperçu en ligne joue chaque jeu une fois. Rejouable
-- sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '${B}';
begin
  if exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values
    (b, 'comptoir-triphase', 'Comptoir Triphasé', 'active', '{fr}', true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('triphase.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"CTR"'),
    (b, 'livraison.frais_fixes_millimes',    '8000'),
    (b, 'livraison.seuil_gratuite_millimes', '300000'),
    (b, 'catalogue.favoris',                 'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.afficher_prix_barres',    'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'contact.telephone',                 '"21670000010"'),
    (b, 'contact.whatsapp',                  '"21670000010"'),
    (b, 'contact.horaires',                  '"Du lundi au samedi, de 7 h 30 à 17 h 30"'),
    (b, 'legal.email',                       '"comptoir@triphase.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Le stock affiché est celui du comptoir · livraison offerte dès 300 dinars"');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000001001', b, 'Sousse et Sahel',     6000, 1, 1, 1),
    ('00000000-0000-4000-8001-000000001002', b, 'Reste de la Tunisie', 8000, 2, 3, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('sousse', 'monastir', 'mahdia') then '00000000-0000-4000-8001-000000001001'::uuid
              else '00000000-0000-4000-8001-000000001002'::uuid end
  from public.gouvernorats g;

  -- Les rayons (leur photo : celle d'un de leurs produits, migration …_photos_des_rayons).
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
${RAYONS.map(([s, n, d], i) => `    ('${cat(i + 1)}', b, null, ${q(s)}, ${q(n)}, ${q(d)}, ${i + 1})`).join(",\n")};

  -- Les caractéristiques : celles qu'un électricien cherche, en filtres permanents du catalogue.
  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('${att(1)}', b, 'calibre',   'Calibre',                'A',   'nombre', true,  true,  0),
    ('${att(2)}', b, 'puissance', 'Puissance',              'W',   'nombre', true,  true,  1),
    ('${att(3)}', b, 'tension',   'Tension assignée',       'V',   'nombre', false, false, 2),
    ('${att(4)}', b, 'ip',        'Indice de protection',   null,  'texte',  true,  true,  3),
    ('${att(5)}', b, 'teinte',    'Température de couleur', 'K',   'nombre', true,  false, 4),
    ('${att(6)}', b, 'norme',     'Norme',                  null,  'texte',  false, false, 5),
    ('${att(7)}', b, 'garantie',  'Garantie',               'ans', 'nombre', true,  false, 6);
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, c.id, a.id
    from public.categories c cross join public.attributs a
   where c.boutique_id = b and a.boutique_id = b
     and (a.cle in ('tension', 'norme', 'garantie')
          or (a.cle = 'calibre'   and c.slug in ('tableau-electrique', 'appareillage', 'raccordement-et-pose'))
          or (a.cle = 'puissance' and c.slug = 'eclairage-led')
          or (a.cle = 'ip'        and c.slug in ('eclairage-led', 'tableau-electrique'))
          or (a.cle = 'teinte'    and c.slug = 'eclairage-led'));

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
${produits.map((p, i) => `    ('${pro(i + 1)}', b, '${cat(R[p.rayon])}', ${q(p.slug)}, ${q(p.nom)},\n     ${q(p.description)}, ${p.marque ? q(p.marque) : "null"}, null, true, ${p.une}, ${i + 1})`).join(",\n")};

  -- Ce qui distingue les déclinaisons d'une référence. La clé « couleur » : la fiche montre des pastilles
  -- (application/src/lib/coloris.ts).
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select b, o.produit_id::uuid, o.cle, o.label, o.position
    from (values
${produits.flatMap((p, i) => p.options.map(([c, l], k) => `      ('${pro(i + 1)}', ${q(c)}, ${q(l)}, ${k + 1})`)).join(",\n")}
    ) as o(produit_id, cle, label, position);

  -- La référence et le code-barres sont ceux du fabricant : le scanner du backoffice les reconnaît.
  insert into public.variantes (boutique_id, produit_id, sku, code_barres, options, prix_millimes, prix_barre_millimes, stock, poids_grammes, position)
  select b, v.produit_id::uuid, v.sku, v.code_barres, v.options::jsonb, v.prix, null::bigint, v.stock, v.poids, v.position
    from (values
${produits.flatMap((p, i) => p.variantes.map((v, k) => `      ('${pro(i + 1)}', ${q(v.ref)}, ${v.gtin ? q(v.gtin) : "null"}, ${q(JSON.stringify(v.opts))}, ${v.prix}::bigint, ${v.stock}, ${v.poids ?? "null"}::integer, ${k + 1}::smallint)`)).join(",\n")}
    ) as v(produit_id, sku, code_barres, options, prix, stock, poids, position);

  -- Les photos des marques : une par déclinaison quand elle se voit (calibre, finition, couleur), attitrée à
  -- elle — la fiche change de photo avec le choix ; une seule pour la référence quand rien ne change à l'œil.
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid,
         (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         'comptoir-triphase/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
${produits.flatMap((p, i) => {
    const vus = new Set(); let pos = 0; const lignes = [];
    for (const v of p.variantes) {
      if (vus.has(v.photo)) continue;
      vus.add(v.photo); pos++;
      const partagee = p.variantes.filter((w) => w.photo === v.photo).length > 1 || p.variantes.length === 1;
      const precision = Object.values(v.opts).join(", ");
      lignes.push(`      ('${pro(i + 1)}', ${partagee ? "null" : q(v.ref)}, ${q(v.photo)}, ${q(`${p.nom}${precision && !partagee ? ` — ${precision}` : ""}`)}, ${pos})`);
    }
    return lignes;
  }).join(",\n")}
    ) as i(produit_id, sku, fichier, alt, position);

  update public.produits p set caracteristiques = c.valeurs::jsonb
    from (values
${produits.map((p, i) => `      ('${pro(i + 1)}', ${q(JSON.stringify(p.caracs))})`).join(",\n")}
    ) as c(produit_id, valeurs)
   where p.boutique_id = b and p.id = c.produit_id::uuid;

  -- La marque : structure Technique, l'orange des repères, Archivo.
  insert into public.themes (boutique_id, code, couleurs, polices, textes, sections) values
    (b, 'technique', '{"accent": "#F97316"}', '{"titres": "archivo", "texte": "archivo"}',
     $t\${"resume_fr": "Matériel électrique pour les artisans et les particuliers : tableau, appareillage, câbles, éclairage LED, mesure. Le stock affiché est celui du comptoir ; paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "Comptoir Triphasé — matériel électrique, paiement à la livraison",
       "origine_fr": "Sousse",
       "politique_retour_fr": "Retour possible sous 7 jours, matériel non posé, dans son emballage d'origine. Les câbles coupés à la demande ne sont pas repris."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/tableau-electrique",
        "textes": {"etiquette_fr": "Au comptoir et en ligne",
                   "titre_fr": "Le matériel électrique,\\nen stock\\net chiffré.",
                   "chapo_fr": "Disjoncteurs, appareillage, câbles, éclairage LED et outils de mesure : la référence du fabricant, le prix TTC et le stock du comptoir sous chaque pièce.",
                   "cta_fr": "Voir le tableau électrique",
                   "image_alt_fr": "__ALT_OUVERTURE__"},
        "image": {"chemin": "comptoir-triphase/accueil/ouverture-2000.webp", "chemin_portrait": "comptoir-triphase/accueil/ouverture-portrait-1200.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 10, "textes": {"titre_fr": "Les références qui sortent le plus"}},
       {"type": "selection", "nombre": 5, "rayon": "eclairage-led", "textes": {"titre_fr": "Éclairage LED"}},
       {"type": "selection", "nombre": 5, "rayon": "cables-et-fils", "textes": {"titre_fr": "Câbles et fils, à la couronne"}},
       {"type": "marques"}
     ]$s$);

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes
  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);
end
$$;
`);
const alt = "Un interrupteur différentiel et trois disjoncteurs alignés, une bobine de fil et un multimètre, sur un fond sombre";
fs.writeFileSync(path.join(RACINE, "supabase/seed-triphase.sql"), L.join("\n").replace("__ALT_OUVERTURE__", alt.replace(/"/g, "'")));
console.log(`${produits.length} références, ${nbVariantes} déclinaisons, ${nbPhotos} photos → supabase/seed-triphase.sql`);
console.log([...credits].map(([m, n]) => `${m} : ${n}`).join(" · "));
for (const p of produits) console.log(`  ${(p.marque ?? "—").padEnd(18)} ${p.nom.slice(0, 52).padEnd(52)} ${p.variantes.map((v) => `${v.ref} ${(v.prix / 1000).toFixed(1)}`).join(" | ").slice(0, 110)}`);
