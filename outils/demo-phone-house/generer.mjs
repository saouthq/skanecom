// La démonstration « Phone House Tunis », deuxième passe : de VRAIES photos à la place des appareils
// dessinés (règle de Skander, 03/12/2026 : jamais d'illustration). Les modèles du premier catalogue
// (2024) n'étant plus au catalogue des fabricants, chaque produit passe à son équivalent d'aujourd'hui —
// même marque ou même usage — lu sur le catalogue public de LDLC (ldlc.com) : nom, référence et
// code-barres du fabricant, photos de la marque.
//
//   node outils/demo-phone-house/generer.mjs            # lit les fiches (cache), télécharge les photos, écrit la passe
//   node outils/demo-phone-house/generer.mjs --frais    # relit les fiches en ligne
//   node outils/demo-phone-house/ouverture.mjs          # puis l'ouverture de l'accueil
//
// Écrit supabase/seed-phone-house-2.sql (une mise à jour SUR PLACE : les produits et leurs déclinaisons
// gardent leurs identifiants, les commandes simulées restent attachées), le fichier d'import
// outils/demo-phone-house/catalogue.csv, et supabase/fichiers-demo/phone-house-tunis/produits/.
// L'enseigne est fictive ; les textes sont les nôtres, tirés des fiches ; les prix sont des prix d'exemple
// (le prix public en euros, converti) ; aucun avis client. Les photos restent celles des marques
// (supabase/fichiers-demo/CREDITS.md). Demande ImageMagick (convert). Une requête par seconde au plus.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, "../..");
const CACHE = path.join(RACINE, ".outils/demo-phone-house");
const PHOTOS = path.join(RACINE, "supabase/fichiers-demo/phone-house-tunis/produits");
const UA = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36" };
const FRAIS = process.argv.includes("--frais");
const B = "00000000-0000-4000-8000-000000000008";
const DINARS_PAR_EURO = 3.4;
const pro = (n) => `00000000-0000-4000-8003-00000000080${n}`;

// n° du produit (son identifiant ne change pas), l'ancien slug, puis ce qu'il devient ; ses déclinaisons :
// [ancienne référence, fiche LDLC, options]. Les faits des descriptions viennent des fiches lues.
const CATALOGUE = [
  [1, "galaxy-a55-5g", "galaxy-a57-5g", "Galaxy A57 5G", "Smartphones", "Écran Super AMOLED Plus 6,7 pouces à 120 Hz, 8 Go de mémoire vive, batterie 5 000 mAh. Étanche IP68, double SIM, 5G.",
    { ecran: "6.7", memoire: "8", garantie: "12" },
    [["SAM-A55-128-NOIR", "PB00733126", { couleur: "Gris", stockage: "128 Go" }], ["SAM-A55-256-NOIR", "PB00733130", { couleur: "Gris", stockage: "256 Go" }],
     ["SAM-A55-128-BLEU", "PB00733127", { couleur: "Bleu", stockage: "128 Go" }]]],
  [2, "redmi-note-13-pro", "redmi-note-17-pro-5g", "Redmi Note 17 Pro 5G", "Smartphones", "Écran 6,83 pouces à 120 Hz, 6 Go de mémoire vive, 256 Go. Étanche IP68, double SIM, 5G.",
    { ecran: "6.83", memoire: "6", garantie: "12" },
    [["XIA-RN13P-256-NOIR", "PB00753845", { couleur: "Noir" }], ["XIA-RN13P-256-VERT", "PB00753847", { couleur: "Bleu" }]]],
  [3, "iphone-15", "iphone-17", "iPhone 17", "Smartphones", "Puce A19, écran Super Retina XDR OLED 6,3 pouces, 256 Go. Étanche IP68, double SIM, 5G.",
    { ecran: "6.3", garantie: "12" },
    [["APL-IP15-128-NOIR", "PB00702804", { couleur: "Noir" }], ["APL-IP15-128-ROSE", "PB00702809", { couleur: "Lavande" }]]],
  [4, "ecouteurs-buds-fe", "ecouteurs-tune-buds-2", "Écouteurs Tune Buds 2", "Audio", "Sans fil, réduction de bruit adaptative, IP54. 12 heures d'autonomie, 36 de plus avec le boîtier.",
    { connectique: "Bluetooth 5.3", garantie: "12" },
    [["SAM-BUDSFE-BLANC", "PB00659028", {}]]],
  [5, "enceinte-flip-6", "enceinte-flip-7", "Enceinte Flip 7", "Audio", "Enceinte portable de 35 W, étanche IP68, 16 heures d'autonomie.",
    { connectique: "Bluetooth 5.4", garantie: "12" },
    [["JBL-FLIP6-NOIR", "PB00674999", { couleur: "Noir" }], ["JBL-FLIP6-ROUGE", "PB00675010", { couleur: "Rouge" }]]],
  [6, "chargeur-rapide-25-w", "chargeur-secteur-usb-c-25-w", "Chargeur secteur USB-C 25 W", "Accessoires", "Chargeur secteur USB-C, 25 W.",
    { connectique: "USB-C", garantie: "6" },
    [["SAM-CH25W", "PB00702731", {}]]],
  [7, "coque-silicone-galaxy-a55", "coque-silicone-galaxy-a57-5g", "Coque silicone Galaxy A57 5G", "Accessoires", "Silicone au toucher gomme, pour le Samsung Galaxy A57 5G.",
    {},
    [["SAM-COQ-A55-NOIR", "PB00733803", {}]]],
  [8, "cable-usb-c-vers-usb-c-1-m", "cable-usb-c-vers-usb-c-1-m", "Câble USB-C vers USB-C 1 m", "Accessoires", "Charge et synchronisation, fabriqué en matériaux recyclés.",
    { connectique: "USB-C vers USB-C" },
    [["XIA-CAB-USBC", "PB00487104", {}]]],
  [9, "verre-trempe-iphone-15", "verre-trempe-iphone-17", "Verre trempé iPhone 17", "Accessoires", "Film de protection intégral en verre trempé, pour l'iPhone 17.",
    {},
    [["GEN-VT-IP15", "PB00703276", {}]]],
];

// La seconde vue est la deuxième image de la fiche, sauf là où celle-ci est un visuel publicitaire
// (du texte, des pictogrammes) et non une photo du produit.
const SECONDE_VUE = { PB00487104: 2 };

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function fiche(id) {
  fs.mkdirSync(CACHE, { recursive: true });
  const cache = path.join(CACHE, `${id}.json`);
  if (!FRAIS && fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, "utf8"));
  const r = await fetch(`https://www.ldlc.com/fiche/${id}.html`, { headers: UA });
  if (!r.ok) throw new Error(`${id} : HTTP ${r.status}`);
  const page = await r.text();
  let produit = null;
  for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { for (const d of [JSON.parse(m[1])].flat()) if (d?.["@type"] === "Product") produit = d; } catch { /* un autre bloc */ }
  }
  if (!produit) throw new Error(`${id} : pas de données de produit`);
  const offre = [produit.offers].flat()[0] ?? {};
  const lu = { nom: produit.name, marque: produit.brand?.name ?? null, reference: produit.mpn ?? null, gtin: produit.gtin13 ?? null,
    prix_euros: Number(offre.price), images: [produit.image].flat().filter(Boolean) };
  fs.writeFileSync(cache, JSON.stringify(lu, null, 2));
  await pause(1100);
  return lu;
}
// La photo de la marque, rognée au sujet puis posée au centre d'un carré blanc : même cadrage partout.
async function photo(url, nom) {
  const cible = path.join(PHOTOS, `${nom}-1200.webp`);
  if (!FRAIS && fs.existsSync(cible)) return;
  const brut = path.join(CACHE, `${nom}.src`);
  if (FRAIS || !fs.existsSync(brut)) {
    const r = await fetch(url, { headers: UA });
    if (!r.ok) throw new Error(`photo ${nom} : HTTP ${r.status}`);
    fs.writeFileSync(brut, Buffer.from(await r.arrayBuffer()));
    await pause(600);
  }
  for (const largeur of [1200, 600]) {
    const interieur = Math.round(largeur * 0.84);
    execFileSync("convert", [`${brut}[0]`, "-background", "white", "-flatten", "-fuzz", "3%", "-trim", "+repage", "-resize", `${interieur}x${interieur}`,
      "-gravity", "center", "-extent", `${largeur}x${largeur}`, "-quality", "82", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  }
}
// La photo d'un rayon : la tuile de l'accueil est en 4/3 — la même photo de marque, posée entière dans ce
// format (une photo carrée y serait rognée en haut et en bas).
const RAYONS = [["smartphones", "sm-a576bzabeub"], ["audio", "jbltbuds2blk"], ["accessoires", "altacgf25wh"]];
function photoDeRayon(slug, source) {
  const dossier = path.join(PHOTOS, "../rayons");
  fs.mkdirSync(dossier, { recursive: true });
  for (const largeur of [1200, 600]) {
    const hauteur = largeur * 0.75, interieur = Math.round(hauteur * 0.82);
    execFileSync("convert", [`${path.join(CACHE, `${source}.src`)}[0]`, "-background", "white", "-flatten", "-fuzz", "3%", "-trim", "+repage", "-resize", `${interieur}x${interieur}`,
      "-gravity", "center", "-extent", `${largeur}x${hauteur}`, "-quality", "82", "-define", "webp:method=6", path.join(dossier, `${slug}-${largeur}.webp`)]);
  }
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
// Le prix d'exemple : au dinar pour un appareil, au dixième pour un accessoire.
const dinars = (euros) => { const d = euros * DINARS_PAR_EURO; return (d >= 100 ? Math.round(d) : Math.round(d * 10) / 10) * 1000; };

fs.mkdirSync(PHOTOS, { recursive: true });
const produits = [];
for (const [n, ancienSlug, slug, nom, rayon, description, caracs, variantes] of CATALOGUE) {
  const lues = [];
  for (const [ancienne, id, opts] of variantes) {
    const f = await fiche(id);
    if (!f.reference || !Number.isFinite(f.prix_euros) || !f.images.length) throw new Error(`${id} : fiche incomplète`);
    // La référence du fabricant (« 80902 / MZB0OVIEU » → « MZB0OVIEU », « MG6J4F/A » → « MG6J4F-A »).
    const ref = f.reference.split(" / ").pop().toUpperCase().replace(/[^A-Z0-9-]+/g, "-");
    const base = ref.toLowerCase();
    // Une photo par coloris : deux capacités d'un même coloris montrent le même appareil.
    const jumelle = lues.find((v) => (v.opts.couleur ?? "") === (opts.couleur ?? ""));
    if (!jumelle) await photo(f.images[0], base);
    // Une seconde vue pour la première déclinaison de chaque produit : la galerie de la fiche.
    const vue = f.images[SECONDE_VUE[id] ?? 1];
    const seconde = !lues.length && vue ? `${base}-2` : null;
    if (seconde) await photo(vue, seconde);
    lues.push({ ancienne, ref, opts, prix: Math.round(dinars(f.prix_euros)), gtin: /^\d{12,14}$/.test(f.gtin ?? "") ? f.gtin : null, photo: jumelle ? jumelle.photo : base, seconde, marque: f.marque, nomSource: f.nom });
    process.stdout.write(".");
  }
  // Un même appareil ne change pas de prix avec sa couleur : à capacité égale, le prix le plus bas relevé.
  for (const v of lues) v.prix = Math.min(...lues.filter((w) => (w.opts.stockage ?? "") === (v.opts.stockage ?? "")).map((w) => w.prix));
  produits.push({ n, ancienSlug, slug, nom, rayon, description, caracs, marque: lues[0].marque, variantes: lues });
}
for (const [slug, source] of RAYONS) photoDeRayon(slug, source);
console.log("");

// ---- Le fichier d'import d'exemple (celui qu'on montre dans la console) ----
const csv = ["Produit;Référence;Prix;Prix barré;Stock;Rayon;Marque;Description;Couleur;Stockage",
  ...produits.flatMap((p) => p.variantes.map((v) => [p.nom, v.ref, String(v.prix / 1000).replace(".", ","), "", "10", p.rayon, p.marque ?? "", p.description, v.opts.couleur ?? "", v.opts.stockage ?? ""].join(";")))];
fs.writeFileSync(path.join(ICI, "catalogue.csv"), csv.join("\n") + "\n");

// ---- La deuxième passe ----
const libelle = (o) => Object.values(o).join(" · ");
const L = [`-- =====================================================================
-- SkanEcom · PHONE HOUSE TUNIS, deuxième passe : de vraies photos
-- =====================================================================
-- Écrit par outils/demo-phone-house/generer.mjs : ne pas le retoucher à la main.
--
-- La première version montrait des appareils DESSINÉS. Règle de Skander
-- (03/12/2026) : jamais d'illustration, toujours de vraies photos. Les
-- modèles d'origine (2024) n'étant plus au catalogue des fabricants, chaque
-- produit passe à son équivalent d'aujourd'hui, lu sur le catalogue public
-- de LDLC : nom, référence et code-barres du fabricant, photos de la marque.
-- Les textes sont les nôtres, tirés des fiches ; les prix sont des prix
-- d'exemple (le prix public en euros, converti) ; aucun prix barré ni avis
-- inventé. Crédits : supabase/fichiers-demo/CREDITS.md.
--
-- Une mise à jour SUR PLACE : produits et déclinaisons gardent leurs
-- identifiants, les commandes simulées restent attachées et
-- prennent le nom du produit d'aujourd'hui. Rien n'est supprimé, sauf les
-- lignes de photos, remplacées. Sans effet si la passe a déjà été jouée.
-- =====================================================================

do $$
declare
  b constant uuid := '${B}';
  arrivage record;
begin
  if not exists (select 1 from public.produits where boutique_id = b and id = '${pro(1)}' and slug = '${CATALOGUE[0][1]}') then
    return;
  end if;

  update public.produits p
     set slug = n.slug, nom_fr = n.nom, description_fr = n.description, marque = n.marque, caracteristiques = n.caracs::jsonb
    from (values
${produits.map((p) => `      ('${pro(p.n)}', ${q(p.slug)}, ${q(p.nom)}, ${q(p.description)}, ${p.marque ? q(p.marque) : "null"}, ${q(JSON.stringify(p.caracs))})`).join(",\n")}
    ) as n(id, slug, nom, description, marque, caracs)
   where p.boutique_id = b and p.id = n.id::uuid;

  -- La référence et le code-barres sont ceux du fabricant ; le stock ne bouge pas.
  update public.variantes v
     set sku = n.sku, code_barres = n.code_barres, options = n.options::jsonb, prix_millimes = n.prix, prix_barre_millimes = null
    from (values
${produits.flatMap((p) => p.variantes.map((v) => `      (${q(v.ancienne)}, ${q(v.ref)}, ${v.gtin ? q(v.gtin) : "null"}, ${q(JSON.stringify(v.opts))}, ${v.prix}::bigint)`)).join(",\n")}
    ) as n(ancienne, sku, code_barres, options, prix)
   where v.boutique_id = b and v.sku = n.ancienne;

  -- Un arrivage : les commandes simulées avaient vidé le stock des appareils (tout le rayon en rupture).
  -- Les nouveaux modèles arrivent en quantité, écrits au journal du stock comme une réception.
  perform set_config('skanecom.ecriture_stock', 'on', true);
  for arrivage in
    update public.variantes x
       set stock = x.stock + n.quantite
      from (values
${produits.flatMap((p) => p.variantes.map((v, i) => [p, v, i])).filter(([p]) => p.rayon !== "Accessoires").map(([p, v, i], k) => `        (${q(v.ref)}, ${[9, 5, 6, 8, 7, 4, 3, 14, 10, 6][k] ?? 6})`).join(",\n")}
      ) as n(sku, quantite)
     where x.boutique_id = b and x.sku = n.sku
    returning x.id, n.quantite, x.stock
  loop
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire)
    values (b, arrivage.id, arrivage.quantite, arrivage.stock, 'reception', 'Arrivage des nouveaux modèles (jeu de démo)');
  end loop;
  perform set_config('skanecom.ecriture_stock', '', true);

  -- L'historique des commandes simulées suit : le nom, la déclinaison et la référence d'aujourd'hui.
  update public.commande_lignes l
     set produit_nom = n.nom, variante_libelle = nullif(n.libelle, ''), sku = n.sku
    from (values
${produits.flatMap((p) => p.variantes.map((v) => `      (${q(v.ancienne)}, ${q(v.ref)}, ${q(p.nom)}, ${q(libelle(v.opts))})`)).join(",\n")}
    ) as n(ancienne, sku, nom, libelle)
   where l.boutique_id = b and l.sku = n.ancienne;

  -- Les photos : celles des marques remplacent les visuels dessinés. La photo de tête (le premier
  -- coloris) et une seconde vue sont communes au produit ; chaque autre coloris a la sienne.
  delete from public.produit_images where boutique_id = b;
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid,
         (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         'phone-house-tunis/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
${produits.flatMap((p) => {
    // La photo de tête (celle des cartes) est commune : le premier coloris, de dos et de face. La seconde
    // vue, commune elle aussi, se révèle au survol d'une carte. Les autres coloris sont attitrés à leur
    // déclinaison : la fiche change de photo avec la couleur.
    const nom = `${p.marque ? `${p.marque} ` : ""}${p.nom}`;
    const lignes = []; const vus = new Set();
    for (const v of p.variantes) {
      const cle = v.opts.couleur ?? "";
      if (vus.has(cle)) continue;
      vus.add(cle);
      lignes.push([vus.size === 1 ? "null" : q(v.ref), v.photo, `${nom}${cle ? `, ${cle.toLowerCase()}` : ""}`]);
    }
    const s = p.variantes[0];
    if (s.seconde) lignes.splice(1, 0, ["null", s.seconde, `${nom}, autre vue`]);
    return lignes.map(([sku, fichier, alt], k) => `      ('${pro(p.n)}', ${sku}, ${q(fichier)}, ${q(alt)}, ${k + 1})`);
  }).join(",\n")}
    ) as i(produit_id, sku, fichier, alt, position);

  -- Les rayons : leur photo au format de la tuile (sans elle, la vitrine prend celle d'un produit, carrée).
  update public.categories c
     set image_chemin = 'phone-house-tunis/rayons/' || c.slug || '-1200.webp'
   where c.boutique_id = b and c.slug in (${RAYONS.map(([slug]) => q(slug)).join(", ")});

  -- L'accueil : l'ouverture montée avec ces photos (outils/demo-phone-house/ouverture.mjs), et son texte.
  update public.themes t
     set sections = replace(replace(replace(t.sections::text,
           'phone-house-tunis/accueil/ouverture-2000.webp', 'phone-house-tunis/accueil/ouverture-photos-2000.webp'),
           'phone-house-tunis/accueil/ouverture-portrait-1200.webp', 'phone-house-tunis/accueil/ouverture-photos-portrait-1200.webp'),
           'Trois smartphones, bleu, noir et rose, sur un fond sombre', 'Trois smartphones : un iPhone 17 lavande, un Galaxy A57 bleu nuit et un Redmi Note 17 Pro noir, sur un fond sombre')::jsonb
   where t.boutique_id = b;
  -- Un brouillon de vitrine en cours, s'il y en a un, suit les mêmes chemins.
  update public.themes_brouillons t
     set contenu = replace(replace(t.contenu::text,
           'phone-house-tunis/accueil/ouverture-2000.webp', 'phone-house-tunis/accueil/ouverture-photos-2000.webp'),
           'phone-house-tunis/accueil/ouverture-portrait-1200.webp', 'phone-house-tunis/accueil/ouverture-photos-portrait-1200.webp')::jsonb
   where t.boutique_id = b;
end
$$;
`];
fs.writeFileSync(path.join(RACINE, "supabase/seed-phone-house-2.sql"), L.join("\n"));
console.log(`${produits.length} produits, ${produits.reduce((n, p) => n + p.variantes.length, 0)} déclinaisons → supabase/seed-phone-house-2.sql`);
for (const p of produits) console.log(`  ${(p.marque ?? "—").padEnd(8)} ${p.nom.padEnd(30)} ${p.variantes.map((v) => `${v.ref} ${v.prix / 1000}`).join(" | ")}`);
