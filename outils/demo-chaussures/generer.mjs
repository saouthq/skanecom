// La démonstration « Maymar, chaussures de ville » : escarpins, ballerines, mocassins, richelieus et
// derbies de sept marques, tirés de leurs catalogues publics (boutiques Shopify : /products.json donne
// les produits, les pointures et les photos).
//
//   node outils/demo-chaussures/generer.mjs            # lit les catalogues (cache), télécharge les photos, écrit le jeu
//   node outils/demo-chaussures/generer.mjs --frais    # relit les catalogues en ligne
//
// Écrit : supabase/seed-maymar-chaussures.sql (FICHIER GÉNÉRÉ) et
// supabase/fichiers-demo/maymar/chaussures/*.webp (<nom>-1200.webp et sa moitié).
// TEMPORAIRE, comme les démos DEWALT et valises : noms, modèles et photos restent ceux des marques.
// Les prix sont des prix d'exemple (le prix public, converti en dinars), les stocks sont inventés,
// les pointures américaines et anglaises sont ramenées aux pointures européennes (approximation).
// Demande ImageMagick (convert).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(RACINE, ".outils/demo-chaussures");
const PHOTOS = path.join(RACINE, "supabase/fichiers-demo/maymar/chaussures");
const UA = { "user-agent": "Mozilla/5.0 (demo-catalogue)" };
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(PHOTOS, { recursive: true });

async function catalogue(hote) {
  const tout = [];
  for (let page = 1; page <= 3; page++) {
    const fichier = path.join(CACHE, `${hote}-${page}.json`);
    if (!fs.existsSync(fichier) || process.argv.includes("--frais")) {
      const r = await fetch(`https://${hote}/products.json?limit=250&page=${page}`, { headers: UA });
      if (!r.ok) throw new Error(`${hote} : HTTP ${r.status}`);
      fs.writeFileSync(fichier, await r.text());
    }
    try { tout.push(...JSON.parse(fs.readFileSync(fichier, "utf8")).products); } catch { /* page vide */ }
  }
  return tout;
}

const propre = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const sql = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const nomPropre = (t) => t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const option = (p, noms) => p.options.findIndex((o) => noms.includes(o.name.toLowerCase())) + 1;   // 1, 2, 3 — ou 0
const tags = (p) => p.tags.join(" ").toLowerCase();

const COULEURS = { black: "Noir", brown: "Marron", "dark brown": "Marron foncé", "tobacco brown": "Tabac", burgundy: "Bordeaux", tan: "Camel", white: "Blanc",
  gold: "Doré", silver: "Argent", red: "Rouge", nude: "Nude", beige: "Beige", navy: "Bleu marine", cognac: "Cognac", expresso: "Expresso", taupe: "Taupe", wine: "Bordeaux", scarlet: "Rouge", "cotton candy": "Rose", "passion red": "Rouge", "animal print": "Imprimé animal",
  copper: "Cuivre", "hunting green": "Vert chasse", blush: "Rose poudré", ivory: "Ivoire", pink: "Rose", green: "Vert", blue: "Bleu" };
const couleurFr = (t) => { const c = (t ?? "").toLowerCase().trim(); return COULEURS[c] ?? COULEURS[c.split(/[\s/]/)[0]] ?? (t ? nomPropre(t) : null); };

/* Chaque marque : son site, la devise de ses prix, la pointure (européenne, ou d'où elle vient), et
   pour un produit : son rayon (ou rien : il ne nous intéresse pas), son nom, sa couleur, son modèle. */
const MARQUES = [
  { code: "REP", marque: "Repetto", hote: "www.repetto.com", taux: 3.4, pointure: (s) => Number(s),
    lire: (p) => {
      const rayon = /^Babies|^Ballerines/.test(p.title) && p.product_type === "Ballerines" ? "ballerines-et-babies"
        : p.product_type === "Babies" ? "ballerines-et-babies" : p.product_type === "Mocassins" ? "mocassins-femme" : p.product_type === "Escarpins" ? "escarpins" : null;
      return rayon && { rayon, nom: p.title.replace(/\s+-\s+/g, ", "), modele: p.title };
    }, quotas: { "ballerines-et-babies": 5, "mocassins-femme": 2, escarpins: 2 } },
  { code: "CAR", marque: "Carel", hote: "www.carel.fr", taux: 3.4, pointure: (s) => Number(s),
    lire: (p) => {
      const [modele, reste] = p.title.split(/\s+-\s+/).map((s) => s.trim());
      if (!reste || p.product_type !== "Chaussures") return null;
      const rayon = /^(Escarpins|Slingback)/.test(reste) ? "escarpins" : /^(Ballerines|Babies)/.test(reste) ? "ballerines-et-babies" : /^Mocassins/.test(reste) ? "mocassins-femme" : null;
      return rayon && { rayon, nom: `${reste.replace(/\s+/g, " ")} ${modele}`.replace(/^(\S+(?: \S+)?) (cuir.*) (\S+(?: \S+)?)$/, "$1 $3, $2"), modele };
    }, quotas: { escarpins: 3, "ballerines-et-babies": 2, "mocassins-femme": 1 } },
  { code: "STM", marque: "Steve Madden", hote: "www.stevemadden.com", taux: 3.1, pointure: (s) => (Number.isInteger(Number(s)) ? Number(s) + 30 : NaN),
    lire: (p) => {
      if (p.product_type !== "Women's Shoes") return null;
      const t = tags(p), iCouleur = option(p, ["color"]);
      const couleur = iCouleur ? p.variants[0][`option${iCouleur}`] : "";
      const modele = nomPropre(p.title.trim().split(/\s+/)[0]);   // « CLARI GOLD LEATHER » : le modèle, puis sa couleur
      if (!modele || /boot|sneaker|slipper|clog|platform sandal|flip|wedge|rain/.test(t)) return null;
      const rayon = /\bpumps?\b/.test(t) ? "escarpins" : /ballet flat/.test(t) ? "ballerines-et-babies" : /\bloafers?\b/.test(t) && !/backless|mule/.test(t) ? "mocassins-femme"
        : /dress sandal|heeled sandal|strappy heel|ankle strap heel/.test(t) ? "sandales-a-talons" : null;
      const genre = { escarpins: "Escarpins", "ballerines-et-babies": "Ballerines", "mocassins-femme": "Mocassins", "sandales-a-talons": "Sandales à talon" }[rayon];
      return rayon && { rayon, nom: `${genre} ${modele}`, modele, couleur: couleurFr(couleur.replace(/\s+(leather|patent|suede|satin|fabric|mesh).*$/i, "")) };
    }, quotas: { escarpins: 3, "sandales-a-talons": 3, "ballerines-et-babies": 1, "mocassins-femme": 1 } },
  { code: "SCH", marque: "Schutz", hote: "schutz-shoes.com", taux: 3.1, pointure: (s) => (Number.isInteger(Number(s)) ? Number(s) + 30 : NaN),
    lire: (p) => {
      const t = tags(p), iCouleur = option(p, ["color"]);
      const rayon = p.product_type === "Pumps" ? "escarpins" : p.product_type === "Flats" && /ballet|ballerina/i.test(p.title + t) ? "ballerines-et-babies"
        : p.product_type === "Sandals" && /heel-height:(high|mid)/.test(t) ? "sandales-a-talons" : null;
      const modele = p.title.split(" ")[0];
      const genre = { escarpins: "Escarpins", "ballerines-et-babies": "Ballerines", "sandales-a-talons": "Sandales à talon" }[rayon];
      return rayon && { rayon, nom: `${genre} ${modele}`, modele, couleur: iCouleur ? couleurFr(p.variants[0][`option${iCouleur}`]) : null };
    }, quotas: { escarpins: 3, "sandales-a-talons": 2, "ballerines-et-babies": 1 } },
  { code: "FIN", marque: "Finsbury", hote: "www.finsbury-shoes.com", taux: 3.4, pointure: (s) => Number(s),
    lire: (p) => {
      if (p.product_type !== "CHAUSSURES") return null;
      const [genre, ...reste] = p.title.split(" ");
      const iTaille = option(p, ["taille"]);
      const homme = iTaille ? Math.min(...p.variants.map((v) => Number(v[`option${iTaille}`])).filter((n) => n > 0)) >= 39 : false;
      const rayon = homme && genre === "Richelieu" ? "richelieus" : homme && genre === "Derby" ? "derbies" : homme && /^Mocassins?$/.test(genre) ? "mocassins-homme"
        : homme && genre === "Boucles" ? "derbies" : !homme && genre === "Escarpins" ? "escarpins" : null;
      const modele = nomPropre(reste[0] ?? "");
      return rayon && modele && { rayon, nom: `${genre === "Boucles" ? "Souliers à boucles" : genre} ${modele}${reste.length > 1 ? ` ${reste.slice(1).join(" ").toLowerCase()}` : ""}`, modele };
    }, quotas: { richelieus: 3, derbies: 3, "mocassins-homme": 2, escarpins: 2 } },
  { code: "VEL", marque: "Velasca", hote: "www.velasca.com", taux: 3.4, pointure: (s) => (Number.isInteger(Number(s)) ? Number(s) + 34 : NaN),
    lire: (p) => {
      const rayon = { Oxfords: "richelieus", Derbies: "derbies", "Penny Loafers": "mocassins-homme" }[p.product_type];
      const iCouleur = option(p, ["color"]);
      const genre = { richelieus: "Richelieu", derbies: "Derby", "mocassins-homme": "Mocassins" }[rayon];
      return rayon && { rayon, nom: `${genre} ${p.title}`, modele: p.title, couleur: iCouleur ? couleurFr(p.variants[0][`option${iCouleur}`]) : null };
    }, quotas: { richelieus: 2, derbies: 2, "mocassins-homme": 2 } },
  { code: "MEE", marque: "Meermin", hote: "meermin.com", taux: 3.4, pointure: (s) => (Number.isInteger(Number(s)) ? Number(s) + 34 : NaN),
    lire: (p) => {
      const rayon = { Oxfords: "richelieus", Bluchers: "derbies", Loafers: "mocassins-homme" }[p.product_type];
      const [ref, cuir] = p.title.split(/\s+-\s+/);
      const iCouleur = option(p, ["color"]);
      const genre = { richelieus: "Richelieu", derbies: "Derby", "mocassins-homme": "Mocassins" }[rayon];
      const couleur = iCouleur ? couleurFr(p.variants[0][`option${iCouleur}`]) : null;
      return rayon && cuir && { rayon, nom: `${genre} ${ref}${couleur ? ` ${couleur.toLowerCase()}` : ""}`, modele: `${ref} ${cuir}`, couleur };
    }, quotas: { richelieus: 2, derbies: 1, "mocassins-homme": 2 } },
];
const RAYONS = [
  ["escarpins", "Escarpins", "Talons fins ou carrés, slingbacks : pour le bureau comme pour une soirée."],
  ["ballerines-et-babies", "Ballerines et babies", "À plat, souples, faciles à porter toute la journée."],
  ["sandales-a-talons", "Sandales à talon", "Brides fines et talons hauts, pour les beaux jours et les fêtes."],
  ["mocassins-femme", "Mocassins", "Le confort d'un mocassin, l'allure d'un soulier."],
  ["richelieus", "Richelieus", "Le soulier de ville par excellence, à lacets fermés."],
  ["derbies", "Derbies", "À lacets ouverts ou à boucles : le soulier de tous les jours."],
  ["mocassins-homme", "Mocassins", "Sans lacets, en cuir lisse ou en veau velours."],
];
const POINTURES = { femme: [35, 41], homme: [39, 46] };
const dinars = (prix, taux) => (Math.round((Number(prix) * taux) / 10) * 10 - 1) * 1000;
const stock = (ref) => { let h = 7; for (const c of ref) h = (h * 31 + c.charCodeAt(0)) % 9973; return h % 7 === 0 ? 0 : (h % 9) + 1; };

/** La photo au format des cartes (4:5), sans la rogner : ce qui manque est rempli de la couleur de son propre fond. */
async function photo(url, nom) {
  if (fs.existsSync(path.join(PHOTOS, `${nom}-1200.webp`))) return;
  const brut = path.join(CACHE, `${nom}.src`);
  if (!fs.existsSync(brut)) {
    const r = await fetch(`${url.startsWith("//") ? "https:" : ""}${url}${url.includes("?") ? "&" : "?"}width=1200`, { headers: UA });
    if (!r.ok) throw new Error(`photo ${nom} : HTTP ${r.status}`);
    fs.writeFileSync(brut, Buffer.from(await r.arrayBuffer()));
  }
  const fond = execFileSync("convert", [`${brut}[0]`, "-background", "white", "-flatten", "-format", "%[pixel:p{3,3}]", "info:"]).toString().trim();
  for (const largeur of [1200, 600]) {
    execFileSync("convert", [`${brut}[0]`, "-background", "white", "-flatten", "-resize", `${largeur}x${largeur * 1.25}`, "-background", fond, "-gravity", "center",
      "-extent", `${largeur}x${largeur * 1.25}`, "-quality", "80", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  }
}

// ---- La composition -------------------------------------------------------------------------
const produits = [];
for (const m of MARQUES) {
  const vus = new Set(), comptes = {};
  for (const p of await catalogue(m.hote)) {
    const l = m.lire(p);
    if (!l || p.images.length < 2) continue;
    if ((comptes[l.rayon] ?? 0) >= (m.quotas[l.rayon] ?? 0) || vus.has(l.modele)) continue;
    const iTaille = option(p, ["size", "taille", "pointures uk homme"]);
    if (!iTaille) continue;
    const [min, max] = POINTURES[/homme|richelieus|derbies/.test(l.rayon) ? "homme" : "femme"];
    const pointures = new Map();
    for (const v of p.variants) {
      const eu = m.pointure(v[`option${iTaille}`]);
      if (Number.isInteger(eu) && eu >= min && eu <= max && !pointures.has(eu)) pointures.set(eu, v);
    }
    if (pointures.size < 4) continue;
    vus.add(l.modele); comptes[l.rayon] = (comptes[l.rayon] ?? 0) + 1;
    const slug = propre(`${l.nom} ${m.marque}${l.couleur ? ` ${l.couleur}` : ""}`).slice(0, 70).replace(/-$/, "");
    const images = [];
    for (const [j, im] of p.images.slice(0, 3).entries()) {
      const fichier = `${slug}${j ? `-${j + 1}` : ""}`;
      await photo(im.src, fichier);
      images.push({ fichier, alt: `${l.nom}, ${m.marque}${j ? `, vue ${j + 1}` : ""}` });
    }
    const variantes = [...pointures.entries()].sort((a, b) => a[0] - b[0]).map(([eu, v]) => ({
      eu, ref: `${m.code}-${String(p.id).slice(-9)}-${eu}`, prix: dinars(v.price, m.taux),
      barre: v.compare_at_price && Number(v.compare_at_price) > Number(v.price) ? dinars(v.compare_at_price, m.taux) : null,
    }));
    produits.push({ ...l, marque: m.marque, slug, images, variantes, sources: p.images.slice(0, 3).map((im) => im.src),
      description: `${l.nom}, de ${m.marque}.${l.couleur ? ` Coloris : ${l.couleur.toLowerCase()}.` : ""} Pointures ${variantes[0].eu} à ${variantes.at(-1).eu}.` });
    console.log(`${m.marque} · ${l.rayon} · ${l.nom}${l.couleur ? ` (${l.couleur})` : ""} : ${variantes.length} pointures, ${images.length} photos`);
  }
}
// Les rayons dans l'ordre de la boutique ; dans chacun, les marques se mêlent.
produits.sort((a, b) => RAYONS.findIndex((r) => r[0] === a.rayon) - RAYONS.findIndex((r) => r[0] === b.rayon));
fs.writeFileSync(path.join(CACHE, "produits.json"), JSON.stringify(produits, null, 1));

// ---- Le jeu de démo -------------------------------------------------------------------------
const idRayon = (i) => `00000000-0000-4000-8002-0000000011${String(i + 1).padStart(2, "0")}`;
// Deux rayons de tête : Femme (les quatre premiers), Homme (les trois autres).
const FEMME = "00000000-0000-4000-8002-000000001191", HOMME = "00000000-0000-4000-8002-000000001192";
const parentDe = (slug) => (/homme|richelieus|derbies/.test(slug) ? HOMME : FEMME);
const idProduit = (i) => `00000000-0000-4000-8003-0000000011${String(i + 1).padStart(2, "0")}`;
const rayonDe = Object.fromEntries(RAYONS.map(([slug], i) => [slug, idRayon(i)]));
const marques = [...new Set(produits.map((p) => p.marque))];
const vedettes = new Set(RAYONS.flatMap(([slug]) => produits.filter((p) => p.rayon === slug).slice(0, 2)).map((p) => p.slug));
// L'ouverture et le récit de l'accueil : deux photos d'ambiance des marques, reprises en grand.
async function ambiance(prefixe, rang, nom) {
  const p = produits.find((x) => x.slug.startsWith(prefixe));
  if (!p) throw new Error(`pas de produit ${prefixe} pour l'accueil`);
  const brut = path.join(CACHE, `${nom}.src`);
  if (!fs.existsSync(brut)) {
    const src = p.sources[rang];
    const r = await fetch(`${src.startsWith("//") ? "https:" : ""}${src}${src.includes("?") ? "&" : "?"}width=2000`, { headers: UA });
    if (!r.ok) throw new Error(`photo ${nom} : HTTP ${r.status}`);
    fs.writeFileSync(brut, Buffer.from(await r.arrayBuffer()));
  }
  // En large : le bas de la photo (là où sont les souliers), au format de l'ouverture ; en hauteur : la photo entière.
  for (const largeur of [2000, 1000]) execFileSync("convert", [`${brut}[0]`, "-resize", "2000x", "-gravity", "south", "-crop", "2000x1200+0+0", "+repage",
    "-resize", `${largeur}x`, "-quality", "80", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  for (const largeur of [1200, 600]) execFileSync("convert", [`${brut}[0]`, "-resize", `${largeur}x`, "-quality", "80", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-portrait-${largeur}.webp`)]);
  return { chemin: `maymar/chaussures/${nom}-2000.webp`, portrait: `maymar/chaussures/${nom}-portrait-1200.webp`, alt: p.images[rang].alt };
}
const ouverture = await ambiance("escarpins-victoria", 1, "accueil-escarpins");
const recit = await ambiance("richelieu-bergamo", 1, "accueil-richelieus");
const L = `-- =====================================================================
-- SkanEcom · jeu de démonstration : MAYMAR devient une boutique de chaussures de ville
-- =====================================================================
-- FICHIER GÉNÉRÉ par outils/demo-chaussures/generer.mjs — ne pas modifier à
-- la main : relancer le générateur.
--
-- Demandé par Skander le 02/12/2026 : Maymar reste en démonstration pour
-- l'instant, et montre des chaussures — escarpins, ballerines, sandales à
-- talon, mocassins, richelieus, derbies — de ${marques.length} marques (${marques.join(", ")}),
-- ${produits.length} modèles avec les photos des marques. TEMPORAIRE : noms, modèles et
-- photos restent ceux des marques ; les prix sont des prix d'exemple, les
-- stocks sont inventés, les pointures ramenées aux pointures européennes.
--
-- POUR L'APERÇU EN LIGNE SEULEMENT (.github/workflows/apercu.yml) : le jeu
-- local garde le Maymar des valises, sur lequel s'appuient les parcours
-- automatiques. Rien n'est supprimé : l'ancien catalogue quitte la vitrine
-- (dépublié), ses commandes restent dans l'historique. Rejouable sans dommage.
-- =====================================================================

do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'maymar');
begin
  if b is null or exists (select 1 from public.categories where boutique_id = b and slug = 'escarpins') then
    return;
  end if;

  update plateforme.boutiques set demonstration = true where id = b;
  -- L'ancien catalogue quitte la vitrine ; ses fiches, ses stocks et ses commandes restent au backoffice.
  update public.produits set publie = false, mis_en_avant = false where boutique_id = b and publie;

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'catalogue.favoris',              'true'),
    (b, 'catalogue.prevenir_retour',      'true'),
    (b, 'catalogue.afficher_prix_barres', 'true'),
    (b, 'vitrine.annonce',                '"Livraison partout en Tunisie · paiement à la livraison · échange de pointure offert"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
    ('${FEMME}', b, null, 'femme', 'Femme', 'Escarpins, ballerines, sandales à talon, mocassins.', 101),
    ('${HOMME}', b, null, 'homme', 'Homme', 'Richelieus, derbies, mocassins.', 102);
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
${RAYONS.map(([slug, nom, desc], i) => `    (${sql(idRayon(i))}, b, ${sql(parentDe(slug))}, ${sql(slug)}, ${sql(nom)}, ${sql(desc)}, ${i + 1})`).join(",\n")};

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
${produits.map((p, i) => `    (${sql(idProduit(i))}, b, ${sql(rayonDe[p.rayon])}, ${sql(p.slug)}, ${sql(p.nom)},\n     ${sql(p.description)}, ${sql(p.marque)}, null, true, ${vedettes.has(p.slug)}, ${101 + i})`).join(",\n")};

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position) values
${produits.map((p, i) => `    (b, ${sql(idProduit(i))}, 'pointure', 'Pointure', 1)`).join(",\n")};

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock, position) values
${produits.flatMap((p, i) => p.variantes.map((v, j) => `    (b, ${sql(idProduit(i))}, ${sql(v.ref)}, '{"pointure": "${v.eu}"}', ${v.prix}, ${v.barre ?? "null"}, ${stock(v.ref)}, ${j + 1})`)).join(",\n")};

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position) values
${produits.flatMap((p, i) => p.images.map((im, j) => `    (b, ${sql(idProduit(i))}, ${sql(`maymar/chaussures/${im.fichier}-1200.webp`)}, ${sql(im.alt)}, ${j + 1})`)).join(",\n")};

  -- La marque de Maymar reste la sienne (logo, gabarit éditorial) ; ses textes et son accueil parlent de chaussures.
  update public.themes
     set textes = textes || $t$\{"resume_fr": "Escarpins, ballerines, mocassins, richelieus : les souliers de ville de ${marques.length} marques. Stock réel, livraison dans toute la Tunisie.",
       "seo_titre_fr": "Maymar — chaussures de ville femme et homme, paiement à la livraison",
       "seo_description_fr": "Escarpins, ballerines, mocassins, richelieus et derbies en stock à Tunis. Paiement à la livraison, partout en Tunisie.",
       "politique_retour_fr": "Échange de pointure offert sous 7 jours, chaussures non portées, dans leur boîte."}$t$::jsonb,
         style = coalesce(style, '{}'::jsonb) || '{"photos": "4-5"}'::jsonb,
         sections = $s$[
       {"type": "hero", "lien": "/categorie/escarpins",
        "textes": {"etiquette_fr": "Chaussures de ville",
                   "titre_fr": "Le beau soulier,\\nà votre pointure.",
                   "chapo_fr": "Escarpins, ballerines, mocassins, richelieus : ${produits.length} modèles de ${marques.length} marques. Vous voyez le stock réel, vous payez au livreur.",
                   "cta_fr": "Voir les escarpins",
                   "image_alt_fr": ${JSON.stringify(ouverture.alt)}},
        "image": {"chemin": "${ouverture.chemin}", "chemin_portrait": "${ouverture.portrait}"}},
       {"type": "selection", "nombre": 8, "textes": {"titre_fr": "En boutique aujourd'hui"}},
       {"type": "rayons"},
       {"type": "selection", "nombre": 6, "rayon": "ballerines-et-babies", "textes": {"etiquette_fr": "Femme", "titre_fr": "Ballerines et babies"}},
       {"type": "editorial", "lien": "/categorie/richelieus",
        "textes": {"etiquette_fr": "Homme",
                   "titre_fr": "Le soulier\\nde ville.",
                   "texte_fr": "Richelieus, derbies, mocassins : du 39 au 46, en cuir lisse ou en veau velours. Chaque fiche dit les pointures en stock.",
                   "cta_fr": "Voir les richelieus",
                   "image_alt_fr": ${JSON.stringify(recit.alt)}},
        "image": {"chemin": "${recit.portrait}"}},
       {"type": "selection", "nombre": 6, "rayon": "richelieus", "textes": {"etiquette_fr": "Homme", "titre_fr": "Richelieus"}},
       {"type": "marques"},
       {"type": "engagements"}
     ]$s$::jsonb
   where boutique_id = b;
end
$$;
`;
fs.writeFileSync(path.join(RACINE, "supabase/seed-maymar-chaussures.sql"), L);
console.log(`${produits.length} produits, ${produits.reduce((n, p) => n + p.variantes.length, 0)} pointures, ${produits.reduce((n, p) => n + p.images.length, 0)} photos → supabase/seed-maymar-chaussures.sql`);
