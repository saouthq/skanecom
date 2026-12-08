import http from "node:http";
import { execFileSync } from "node:child_process";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   LE CONTRÔLE DU RÉFÉRENCEMENT — un robot lit chaque vitrine comme Google la
   lit (le HTML servi, sans navigateur) et refuse une régression :

     · robots.txt et plan du site, sur le domaine principal ;
     · chaque page : un titre et une description, uniques dans la boutique ;
       un seul <h1> ; une adresse canonique, la sienne ; la langue ;
     · l'indexation : ouverte pour une vraie boutique, FERMÉE pour une boutique
       de démonstration (un catalogue montré à un prospect ne se référence pas) ;
     · les données structurées : lisibles, le fil d'Ariane, l'offre d'une fiche
       (prix en TND, disponibilité, adresse) — jamais de prix aux prix masqués ;
     · les photos décrites (alt) ;
     · un produit retiré mène à son rayon ; llms.txt ; le flux selon son réglage ;
     · les conseils : la liste (ItemList), chacun en Article (titre, image,
       dates, auteur, éditeur), au plan du site, dans llms.txt, cités par
       leurs fiches et leurs rayons ; pas de /conseils sans conseil.

     cd application && bun run parcours:seo        # vitrine sur 127.0.0.1:4200

   Jeu de démo requis. Toutes les structures y passent : éditorial, immersif,
   commerce, bento, monoproduit, studio (site vitrine), technique.
   ========================================================================== */

const t = creeTesteur();
const { note, verifie, etape } = t;

// La boutique, son domaine local, ce qu'on attend d'elle.
const BOUTIQUES = [
  { nom: "Maymar (cliente)", hote: "maymar.localhost", indexable: true, vend: true },
  { nom: "Maison Selma (démonstration, immersif)", hote: "mode.localhost", indexable: false, vend: true },
  { nom: "Quincaillerie du Sud (démonstration, commerce)", hote: "quincaillerie.localhost", indexable: false, vend: true },
  { nom: "Yasmine Beauté (démonstration, monoproduit)", hote: "beaute.localhost", indexable: false, vend: true },
  { nom: "Dar Alia (démonstration, bento)", hote: "maison.localhost", indexable: false, vend: true },
  { nom: "Atelier Ocre (démonstration, site vitrine)", hote: "studio.localhost", indexable: false, vend: false },
  { nom: "DEWALT Tunisie (démonstration, technique)", hote: "dewalt.localhost", indexable: false, vend: true },
  { nom: "Phone House Tunis (démonstration, téléphonie)", hote: "phone.localhost", indexable: false, vend: true },
  { nom: "Escale Bagages (démonstration, valises)", hote: "valises.localhost", indexable: false, vend: true },
];
const PAR_GENRE = Number(process.env.SEO_PAR_GENRE ?? 6);

/* Sans navigateur : la vitrine est jointe sur 127.0.0.1, le domaine de la boutique dans l'en-tête
   Host (*.localhost ne se résout pas partout). Les redirections ne sont pas suivies : on les lit. */
const lis = (url) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const requete = http.request({ host: "127.0.0.1", port: u.port, path: `${u.pathname}${u.search}`, method: "GET", headers: { host: u.host, accept: "text/html,*/*" } }, (r) => {
    const morceaux = [];
    r.on("data", (m) => morceaux.push(m));
    r.on("end", () => resolve({ statut: r.statusCode, vers: r.headers.location ?? null, corps: Buffer.concat(morceaux).toString("utf8") }));
  });
  requete.setTimeout(60_000, () => requete.destroy(new Error(`sans réponse : ${url}`)));
  requete.on("error", reject);
  requete.end();
});
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const balise = (html, re) => { const m = re.exec(html); return m ? decode(m[1]).trim() : null; };

/** Ce qu'un moteur lit d'une page. */
function lecture(html) {
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => {
    try { return JSON.parse(m[1]); } catch { return "illisible"; }
  });
  return {
    titre: balise(html, /<title>([^<]*)<\/title>/),
    description: balise(html, /<meta name="description" content="([^"]*)"/),
    canonique: balise(html, /<link rel="canonical" href="([^"]*)"/),
    robots: balise(html, /<meta name="robots" content="([^"]*)"/) ?? "",
    langue: balise(html, /<html[^>]*\slang="([^"]*)"/),
    h1: (html.match(/<h1[\s>]/g) ?? []).length,
    sansAlt: (html.match(/<img\b(?![^>]*\balt=)[^>]*>/g) ?? []).length,
    ld,
    blocs: ld.flatMap((x) => (Array.isArray(x) ? x : [x])),
  };
}

for (const b of BOUTIQUES) await etape(b.nom, async () => {
  const local = t.adresse(b.hote);                 // http://<hote>:4200
  const public_ = `https://${b.hote}`;             // l'adresse que la vitrine écrit d'elle-même
  const versLocal = (u) => u.replace(public_, local);

  const robots = await lis(`${local}/robots.txt`);
  verifie(robots.statut === 200 && robots.corps.includes(`Sitemap: ${public_}/sitemap.xml`) && /User-agent: \*\nAllow: \//.test(robots.corps),
    "robots.txt : tout robot est admis, le plan du site est annoncé sur le domaine principal");

  const plan = await lis(`${local}/sitemap.xml`);
  const adresses = [...plan.corps.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1])).filter((u) => !/\.(webp|jpe?g|png|avif)$/i.test(u));
  verifie(plan.statut === 200 && adresses.length > 2 && adresses.every((u) => u.startsWith(`${public_}/`)),
    `plan du site : ${adresses.length} adresses, toutes sur le domaine principal`);
  verifie(new Set(adresses).size === adresses.length, "aucune adresse en double dans le plan");

  const fiches = adresses.filter((u) => u.includes("/produit/"));
  const rayons = adresses.filter((u) => u.includes("/categorie/"));
  const autres = adresses.filter((u) => !u.includes("/produit/") && !u.includes("/categorie/"));
  verifie(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(plan.corps) || fiches.length === 0, "chaque fiche du plan porte la date de sa dernière modification");

  // Un échantillon de chaque genre de page : assez pour voir une régression, court pour la CI.
  const echantillon = [...autres.slice(0, PAR_GENRE + 2), ...rayons.slice(0, PAR_GENRE), ...fiches.slice(0, PAR_GENRE)];
  const titres = new Map(), descriptions = new Map();
  let defauts = 0;
  const dit = (ok, texte) => { if (!ok) { defauts++; note("DÉFAUT", texte); } };
  for (const u of echantillon) {
    const chemin = u.slice(public_.length) || "/";
    const p = await lis(versLocal(u));
    if (p.statut !== 200) { dit(false, `${chemin} : HTTP ${p.statut} (une adresse du plan doit répondre 200)`); continue; }
    const l = lecture(p.corps);
    dit(Boolean(l.titre) && l.titre.length >= 4, `${chemin} : pas de titre`);
    dit(Boolean(l.description) && l.description.length >= 30, `${chemin} : description absente ou trop courte (${l.description?.length ?? 0} caractères)`);
    dit(l.h1 === 1, `${chemin} : ${l.h1} <h1> (un seul attendu)`);
    dit(l.canonique === u || l.canonique === u.replace(/\/$/, ""), `${chemin} : adresse canonique « ${l.canonique} », attendue « ${u} »`);
    dit(l.langue === "fr" || l.langue === "ar", `${chemin} : langue « ${l.langue} »`);
    dit(b.indexable ? !/noindex/.test(l.robots) : /noindex/.test(l.robots),
      `${chemin} : ${b.indexable ? "fermée à l'indexation alors que la boutique est ouverte" : "ouverte à l'indexation alors que c'est une démonstration"} (« ${l.robots} »)`);
    dit(!l.ld.includes("illisible"), `${chemin} : un bloc de données structurées est illisible`);
    dit(l.sansAlt === 0, `${chemin} : ${l.sansAlt} photo(s) sans texte de remplacement`);
    if (l.titre) titres.set(l.titre, [...(titres.get(l.titre) ?? []), chemin]);
    if (l.description && chemin.startsWith("/produit/")) descriptions.set(l.description, [...(descriptions.get(l.description) ?? []), chemin]);

    if (chemin === "/") {
      // Une boutique en ligne ; un site vitrine est un établissement ou une organisation.
      const boutique = l.blocs.find((x) => ["OnlineStore", "LocalBusiness", "Organization"].includes(x["@type"]) && x["@id"]);
      dit(boutique?.["@type"] === "OnlineStore" ? b.vend : !b.vend, `accueil : la boutique se dit « ${boutique?.["@type"]} »`);
      dit(Boolean(boutique?.name) && boutique.url === `${public_}/`, "accueil : la boutique se présente (nom, adresse) dans ses données structurées");
    }
    if (chemin.startsWith("/categorie/")) {
      dit(l.blocs.some((x) => x["@type"] === "BreadcrumbList"), `${chemin} : pas de fil d'Ariane dans les données structurées`);
    }
    if (chemin.startsWith("/produit/")) {
      const produit = l.blocs.find((x) => x["@type"] === "Product");
      if (b.vend) {
        const offre = produit?.offers?.[0];
        dit(Boolean(produit?.name) && Array.isArray(produit?.image), `${chemin} : le produit n'est pas décrit (nom, photos)`);
        dit(Boolean(offre) && offre.priceCurrency === "TND" && /^\d+\.\d{3}$/.test(offre.price ?? "") && /schema\.org\/(InStock|OutOfStock)$/.test(offre.availability ?? "") && offre.url === u,
          `${chemin} : l'offre est incomplète (prix en TND, disponibilité, adresse)`);
        dit(l.blocs.some((x) => x["@type"] === "BreadcrumbList"), `${chemin} : pas de fil d'Ariane dans les données structurées`);
      } else {
        dit(!produit?.offers, `${chemin} : un site vitrine n'annonce pas de prix dans ses données structurées`);
      }
    }
  }
  for (const [titre, chemins] of titres) dit(chemins.length === 1, `même titre « ${titre} » sur ${chemins.join(", ")}`);
  for (const [, chemins] of descriptions) dit(chemins.length === 1, `même description sur ${chemins.join(", ")}`);
  verifie(defauts === 0, `${echantillon.length} pages lues (${autres.slice(0, PAR_GENRE + 2).length} pages, ${rayons.slice(0, PAR_GENRE).length} rayons, ${fiches.slice(0, PAR_GENRE).length} fiches) : titre, description, <h1>, canonique, indexation, données structurées, photos`);

  // Les pages de marque du plan (réglage seo.pages_filtres, au-dessus du seuil) : une vraie page,
  // son titre à elle (« Perceuses STANLEY »), son <h1>, son adresse canonique, son fil d'Ariane.
  const marques = adresses.filter((u) => u.includes("/marque="));
  if (marques.length) {
    let ok = true;
    for (const u of marques.slice(0, 3)) {
      const p = await lis(versLocal(u));
      const l = lecture(p.corps);
      const marque = decodeURIComponent(u.split("/marque=")[1]);
      const h1 = decode((/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(p.corps)?.[1] ?? "").replace(/<[^>]+>/g, "")).trim();
      const bon = p.statut === 200 && Boolean(l.titre?.includes(marque)) && h1.includes(marque) && l.canonique === u
        && Boolean(l.description?.includes(marque)) && l.blocs.some((x) => x["@type"] === "BreadcrumbList")
        && (b.indexable ? !/noindex/.test(l.robots) : /noindex/.test(l.robots));
      if (!bon) { ok = false; note("DÉFAUT", `${u.slice(public_.length)} : page de marque incomplète (HTTP ${p.statut}, titre « ${l.titre} », <h1> « ${h1} », canonique « ${l.canonique} », robots « ${l.robots} »)`); }
    }
    verifie(ok, `${marques.length} page(s) de marque au plan : chacune a son titre, son <h1>, sa description, son adresse`);
    // Triée, ou filtrée par un second critère : ce n'est plus une page pour Google.
    const triee = lecture((await lis(`${versLocal(marques[0])}/tri=prix-asc`)).corps);
    verifie(/noindex/.test(triee.robots), "la même, triée : hors de l'index");
  }

  // Une page filtrée ne s'indexe pas (elle répète son rayon), mais se suit.
  if (rayons[0] && b.vend) {
    const filtree = await lis(`${versLocal(rayons[0])}?tri=prix-asc`);
    verifie(filtree.statut === 200 || filtree.statut === 307 || filtree.statut === 308, "un rayon trié répond (ou redirige vers son adresse propre)");
  }

  const llms = await lis(`${local}/llms.txt`);
  verifie(llms.statut === 200 && llms.corps.startsWith("# ") && llms.corps.includes(`${public_}/sitemap.xml`), "llms.txt : la boutique résumée pour les assistants");

  const flux = await lis(`${local}/flux/google.xml`);
  verifie(flux.statut === 404 || (flux.statut === 200 && flux.corps.includes("<g:price>") && b.vend), `flux Google : ${flux.statut === 404 ? "fermé (réglage coupé)" : "ouvert, avec ses prix"}`);

  const inconnue = await lis(`${local}/produit/cette-fiche-n-a-jamais-existe`);
  verifie(inconnue.statut === 404, "une fiche qui n'a jamais existé : page introuvable (404)");
});

/* La base locale, pour mettre la vitrine dans les deux situations que le backoffice crée
   (un second domaine, un produit retiré) sans rejouer tout le backoffice ici. */
const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete], { encoding: "utf8" }).trim();

await etape("Ne rien perdre : un seul domaine par boutique, un produit retiré mène à son rayon", async () => {
  const local = t.adresse("maymar.localhost");
  const second = "www.maymar.localhost";
  try {
    sql(`insert into plateforme.domaines (hote, boutique_id, type, principal)
           select '${second}', b.id, 'sous_domaine', false from plateforme.boutiques b where b.slug = 'maymar'
         on conflict (hote) do nothing`);
    const r = await lis(`${t.adresse(second)}/catalogue?tri=nom`);
    verifie(r.statut === 308 && r.vers === `${local}/catalogue?tri=nom`,
      `le second domaine redirige pour de bon vers le principal, même page (HTTP ${r.statut} → ${r.vers})`);
    const principal = await lis(`${local}/catalogue`);
    verifie(principal.statut === 200, "le domaine principal, lui, sert la page");
  } finally {
    sql(`delete from plateforme.domaines where hote = '${second}'`);
  }

  // Une fiche que ce parcours n'a pas encore ouverte (la dernière d'un grand plan) : pas encore en
  // cache. Au backoffice, retirer un produit renouvelle le cache de la vitrine ; ici, on passe à côté.
  const q = t.adresse("quincaillerie.localhost");
  const plan = await lis(`${q}/sitemap.xml`);
  const fiche = [...plan.corps.matchAll(/<loc>https:\/\/quincaillerie\.localhost\/produit\/([^<]+)<\/loc>/g)].map((m) => m[1]).at(-1);
  const rayon = sql(`select coalesce(c.slug, '') from public.produits p join plateforme.boutiques b on b.id = p.boutique_id
                       left join public.categories c on c.boutique_id = p.boutique_id and c.id = p.categorie_id and c.actif
                      where b.slug = 'quincaillerie-demo' and p.slug = '${fiche}'`);
  try {
    sql(`update public.produits p set publie = false from plateforme.boutiques b where b.id = p.boutique_id and b.slug = 'quincaillerie-demo' and p.slug = '${fiche}'`);
    const r = await lis(`${q}/produit/${fiche}`);
    const attendu = rayon ? `/categorie/${rayon}` : "/catalogue";
    verifie([307, 308].includes(r.statut) && (r.vers === attendu || r.vers === `${q}${attendu}`),
      `un produit retiré de la vitrine mène à son rayon (HTTP ${r.statut} → ${r.vers})`);
  } finally {
    sql(`update public.produits p set publie = true from plateforme.boutiques b where b.id = p.boutique_id and b.slug = 'quincaillerie-demo' and p.slug = '${fiche}'`);
  }
});

/* LES CONSEILS (lot « le contenu » du chantier du 08/12, migration …_conseils) : la liste
   /conseils et chaque conseil, lus comme un moteur les lit. Le jeu de démo en publie un par
   gabarit (supabase/seed-conseils.sql) : Escale Bagages (éditorial), DEWALT Tunisie
   (technique, structure commerce). Maymar n'en a pas : elle n'a pas de page /conseils. */
const CONSEILS = [
  { nom: "Escale Bagages", slug: "escale-bagages", hote: "valises.localhost", conseil: "choisir-sa-valise-cabine" },
  { nom: "DEWALT Tunisie", slug: "dewalt-tunisie", hote: "dewalt.localhost", conseil: "choisir-sa-perceuse-visseuse-18-v" },
];
const enRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Le montant comme la vitrine l'écrit (lib/prix.ts, formateMontant) : « 1 249,000 », milliers en espace insécable.
const montant = (millimes) => `${String(Math.floor(millimes / 1000)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${String(millimes % 1000).padStart(3, "0")}`;

for (const b of CONSEILS) await etape(`Les conseils de ${b.nom} : la liste, l'article, le plan du site, llms.txt, le maillage`, async () => {
  const local = t.adresse(b.hote);
  const public_ = `https://${b.hote}`;
  const adresse = `${public_}/conseils/${b.conseil}`;

  // Le plan du site : la liste ; puis le conseil, la date de son dernier changement, sa couverture.
  const plan = (await lis(`${local}/sitemap.xml`)).corps;
  const entree = new RegExp(`<url><loc>${enRegex(adresse)}</loc><lastmod>(\\d{4}-\\d{2}-\\d{2})</lastmod>(<image:image><image:loc>[^<]+</image:loc></image:image>)?</url>`).exec(plan);
  verifie(plan.includes(`<loc>${public_}/conseils</loc>`), "plan du site : la liste des conseils y est");
  verifie(Boolean(entree?.[1]) && Boolean(entree?.[2]), `plan du site : le conseil, la date de son dernier changement (${entree?.[1]}) et sa couverture (Google Images)`);

  // La liste : un <h1>, sa description, son adresse ; le fil d'Ariane et la liste (ItemList) pour les moteurs.
  const liste = await lis(`${local}/conseils`);
  const l = lecture(liste.corps);
  const items = l.blocs.find((x) => x["@type"] === "ItemList");
  const filListe = l.blocs.find((x) => x["@type"] === "BreadcrumbList");
  verifie(liste.statut === 200 && l.h1 === 1 && l.canonique === `${public_}/conseils` && (l.description ?? "").length >= 30 && /noindex/.test(l.robots) && l.sansAlt === 0,
    `/conseils : HTTP ${liste.statut}, ${l.h1} <h1>, canonique « ${l.canonique} », description « ${l.description} », fermée à l'index (démonstration)`);
  verifie(Boolean(items?.itemListElement?.some((x) => x.url === adresse)) && items.numberOfItems === items.itemListElement.length,
    `/conseils : la liste (ItemList, ${items?.numberOfItems} conseil(s)) mène au conseil`);
  verifie(filListe?.itemListElement?.length === 2 && filListe.itemListElement[0].name === b.nom && filListe.itemListElement[1].item === `${public_}/conseils`,
    "/conseils : le fil d'Ariane — la boutique › Conseils");
  verifie(liste.corps.includes(`href="/conseils/${b.conseil}"`), "/conseils : la carte du conseil y mène");

  // Le conseil : un Article complet (titre, image, dates, auteur, éditeur : la boutique), le fil d'Ariane.
  const page = await lis(`${local}/conseils/${b.conseil}`);
  const c = lecture(page.corps);
  const article = c.blocs.find((x) => x["@type"] === "Article");
  const fil = c.blocs.find((x) => x["@type"] === "BreadcrumbList");
  verifie(page.statut === 200 && c.h1 === 1 && c.canonique === adresse && c.langue === "fr" && /noindex/.test(c.robots) && c.sansAlt === 0
    && Boolean(c.titre) && c.titre !== l.titre && (c.description ?? "").length >= 50,
    `le conseil : HTTP ${page.statut}, « ${c.titre} », un <h1>, canonique, description (${c.description?.length ?? 0} car.), photos décrites, fermé à l'index`);
  const publie = Date.parse(article?.datePublished ?? ""), modifie = Date.parse(article?.dateModified ?? "");
  verifie(Boolean(article?.headline) && Array.isArray(article.image) && /^https?:\/\//.test(article.image[0] ?? "")
    && publie > 0 && modifie >= publie && article.url === adresse && article.mainEntityOfPage?.["@id"] === adresse && article.inLanguage === "fr",
    `Article : « ${article?.headline} », l'image, publié le ${article?.datePublished}, modifié le ${article?.dateModified}, son adresse`);
  verifie(article?.author?.["@type"] === "Organization" && article.author.name === b.nom
    && article.publisher?.["@type"] === "Organization" && article.publisher.name === b.nom && article.publisher.url === `${public_}/`,
    `Article : signé par la boutique (aucun auteur nommé dans la démo), publié par elle (${article?.publisher?.name})`);
  verifie(fil?.itemListElement?.length === 3 && fil.itemListElement[1].item === `${public_}/conseils` && fil.itemListElement[2].item === adresse,
    "le conseil : le fil d'Ariane — la boutique › Conseils › le conseil");
  verifie(/<meta property="og:type" content="article"/.test(page.corps) && /<meta property="article:published_time" content="\d{4}-/.test(page.corps),
    "partage : le conseil se présente en article, avec sa date");

  // Les produits dont il parle : les cartes du gabarit, au prix réel ; les mêmes, nommés dans l'Article.
  const section = /id="conseil-produits-titre"[\s\S]*?<\/section>/.exec(page.corps)?.[0] ?? "";
  const produits = [...new Set([...section.matchAll(/href="\/produit\/([^"?#]+)"/g)].map((m) => m[1]))];
  verifie(produits.length > 0 && produits.length === (article?.mentions ?? []).length
    && produits.every((p) => article.mentions.some((x) => x.url === `${public_}/produit/${p}`)),
    `le conseil montre ${produits.length} produit(s), ceux que l'Article nomme (mentions)`);
  const prix = Number(sql(`select coalesce(min((v->>'prix_millimes')::int), 0) from public.vitrine_produits p join plateforme.boutiques b on b.id = p.boutique_id,
                                  jsonb_array_elements(p.variantes) v where b.slug = '${b.slug}' and p.slug = '${produits[0]}'`));
  // Le prix s'écrit en morceaux (les millimes dans leur <span>) : on lit le texte de la section.
  const texteSection = section.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "");
  verifie(prix > 0 && texteSection.includes(montant(prix)), `la carte de « ${produits[0]} » : son prix de la base (${montant(prix)} TND), pas un chiffre recopié dans le texte`);

  // Le maillage : la fiche d'un produit lié et le rayon lié mènent au conseil.
  const fiche = await lis(`${local}/produit/${produits[0]}`);
  verifie(fiche.statut === 200 && fiche.corps.includes(`href="/conseils/${b.conseil}"`), `la fiche « ${produits[0]} » mène au conseil (« Pour bien choisir »)`);
  const rayon = /id="conseil-rayons-titre"[\s\S]*?href="\/categorie\/([^"?#]+)"/.exec(page.corps)?.[1];
  const pageRayon = rayon ? await lis(`${local}/categorie/${rayon}`) : null;
  verifie(pageRayon?.statut === 200 && pageRayon.corps.includes(`href="/conseils/${b.conseil}"`), `le rayon « ${rayon} » mène au conseil`);

  // llms.txt : les conseils, ce qu'un assistant peut citer.
  const llms = (await lis(`${local}/llms.txt`)).corps;
  verifie(llms.includes("## Conseils") && llms.includes(`](${adresse})`), "llms.txt : la section « Conseils », le conseil et son adresse");

  // Une adresse de conseil qui n'existe pas, ou qui n'en a pas la forme : introuvable.
  for (const chemin of ["/conseils/ce-conseil-n-existe-pas", "/conseils/Pas_Un_Conseil"]) {
    const r = await lis(`${local}${chemin}`);
    verifie(r.statut === 404, `${chemin} : page introuvable (HTTP ${r.statut})`);
  }
});

await etape("Une boutique sans conseil en ligne : ni page /conseils, ni entrée au plan, ni section dans llms.txt", async () => {
  const local = t.adresse("maymar.localhost");
  verifie(sql(`select count(*) from public.conseils c join plateforme.boutiques b on b.id = c.boutique_id where b.slug = 'maymar' and c.publie`) === "0",
    "Maymar n'a aucun conseil en ligne");
  const r = await lis(`${local}/conseils`);
  verifie(r.statut === 404, `/conseils : introuvable (HTTP ${r.statut}) — une page vide desservirait la boutique`);
  verifie(!(await lis(`${local}/sitemap.xml`)).corps.includes("/conseils<"), "le plan du site ne l'annonce pas");
  verifie(!(await lis(`${local}/llms.txt`)).corps.includes("## Conseils"), "llms.txt n'en parle pas");
});

process.exit(t.bilan());
