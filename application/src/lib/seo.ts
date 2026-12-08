import type { Cadre } from "./boutique";
import type { AvisProduit } from "./avis";
import type { Categorie, Liste, Produit } from "./catalogue";
import type { Filtres } from "./filtres";
import { valeurAvecUnite } from "./caracteristiques";
import { texte } from "./theme";
import { t } from "./i18n";
import { champ } from "./i18n";
import { photosProduit, urlFichier } from "./photos";
import { prixDecimal } from "./prix";

/* ============================================================================
   LE RÉFÉRENCEMENT — ce que la vitrine dit d'elle aux moteurs (Google, Bing)
   et aux assistants (Gemini, ChatGPT…) : migration …_referencement.

   · les données structurées (schema.org, JSON-LD) : la boutique, le fil
     d'Ariane, l'offre d'un produit avec sa livraison et son retour ;
   · de quoi écrire le plan du site, le flux produits de Google Merchant
     Center et le fichier llms.txt.

   Règle : rien d'inventé. Une information que la boutique n'a pas réglée
   n'est pas écrite (pas de politique de retour, de délai ou de note fictifs).
   ========================================================================== */

export type Ld = Record<string, unknown>;

/** L'adresse publique de la boutique (« https://maymar.tn »), sans barre finale ; `null` sans domaine. */
export function racineDe(cadre: Cadre): string | null {
  return cadre.boutique.hote_principal ? `https://${cadre.boutique.hote_principal}` : null;
}

/** La boutique se référence-t-elle ? Jamais dans l'aperçu d'un brouillon, jamais une boutique de
 *  démonstration (un catalogue montré à un prospect n'est pas le sien), jamais sur une adresse
 *  workers.dev (l'aperçu en ligne, un Worker sans son domaine), et jamais sur un environnement
 *  d'essai tout entier (NEXT_PUBLIC_SANS_INDEX=1 : l'aperçu en ligne, même sous un vrai domaine). */
export function indexable(cadre: Cadre): boolean {
  if (process.env.NEXT_PUBLIC_SANS_INDEX === "1") return false;
  if (cadre.apercu || cadre.demonstration) return false;
  return !/\.workers\.dev$/.test(cadre.boutique.hote_principal ?? "");
}

/** Un réglage public de la boutique, typé ; absent : `null`. */
function reglage<T>(cadre: Cadre, cle: string): T | null {
  const v = cadre.reglages[cle];
  return v === undefined || v === null || v === "" ? null : (v as T);
}

/** Le titre de la boutique dans Google : celui du commerçant (Réglages → Référencement), celui
 *  de la marque (console), sinon son nom. */
export function titreBoutique(cadre: Cadre): string {
  return reglage<string>(cadre, "seo.titre") || texte(cadre.theme.textes, "seo_titre") || cadre.boutique.nom;
}

/** La description de la boutique dans Google, dans le même ordre ; à défaut, une phrase composée,
 *  qui ne promet le paiement à la livraison qu'à une boutique qui l'offre (ni à un site vitrine). */
export function descriptionBoutique(cadre: Cadre): string {
  return reglage<string>(cadre, "seo.description") || texte(cadre.theme.textes, "seo_description")
    || texte(cadre.theme.textes, "resume") || t.seo.descriptionSite(cadre.boutique.nom, cadre.siteVitrine ? null : cadre.livraison.cod);
}

/* ---- Le titre et la description « pour Google » d'une page, d'un rayon, d'un conseil ----
   Écrits au backoffice (migrations …_referencement, …_referencement_rayons_pages, …_conseils) ;
   vides, la vitrine compose. */

/** Le titre d'une page dans Google : celui écrit pour lui, tel quel (le gabarit du site y
 *  ajouterait une seconde fois le nom de la boutique), sinon le sien, que le gabarit complète. */
export function titreMeta(meta: string | null | undefined, titre: string): string | { absolute: string } {
  const m = (meta ?? "").trim();
  return m ? { absolute: m } : titre;
}

/** Ce que Google affiche comme titre : pour l'aperçu du résultat au backoffice. */
export function titreGoogle(meta: string | null | undefined, titre: string, boutique: string): string {
  const m = (meta ?? "").trim();
  return m || t.seo.gabaritTitre(boutique).replace("%s", titre);
}

/** La description d'un rayon dans Google : celle écrite pour lui ; sinon la sienne, quand elle dit
 *  quelque chose (50 caractères au moins) ; sinon une phrase propre à ce rayon et à cette boutique. */
export function descriptionRayon(cadre: Cadre, categorie: Categorie): string {
  const meta = (categorie.meta_description_fr ?? "").trim();
  if (meta) return meta;
  const propre = champ(categorie, "description").trim();
  return propre.length >= 50
    ? propre
    : t.seo.rayonDescription(champ(categorie, "nom"), cadre.boutique.nom, propre, cadre.siteVitrine ? null : cadre.livraison.cod);
}

/* ---- Les listes filtrées qui deviennent des pages (réglage seo.pages_filtres) ----
   Une liste filtrée par UN critère — une marque, une couleur, une puissance — qui réunit assez
   de produits répond à une vraie recherche (« perceuse STANLEY »). Elle est alors proposée à
   Google comme une page, avec son titre. En dessous du seuil, ou filtrée par plusieurs critères,
   elle reste hors de l'index : une page presque vide dessert la boutique. C'est ce seuil qui
   adapte la règle à chaque boutique : un petit catalogue, une marque unique n'en ouvrent aucune. */
export const SEUIL_PAGE_FILTREE = 4;

/** Le critère d'une liste filtrée par un seul critère, première page, ordre par défaut ; sinon `null`. */
export function critereSeul(f: Filtres): { cle: string; valeur: string } | null {
  const axes = Object.entries(f.options).filter(([, v]) => v.length > 0);
  if (axes.length !== 1 || axes[0][1].length !== 1) return null;
  if (f.enStock || f.minDinars !== null || f.maxDinars !== null || f.page !== 1 || f.tri !== "nouveautes") return null;
  return { cle: axes[0][0], valeur: axes[0][1][0] };
}

/** La page d'une liste filtrée : son titre et sa description — ou `null` si elle ne se référence
 *  pas (réglage coupé, plusieurs critères, trop peu de produits, ou un filtre qui ne retire rien).
 *  `rayon` : le nom du rayon (`null` : tout le catalogue) ; `corpus` : ses produits sans filtre. */
export function pageFiltree(cadre: Cadre, f: Filtres, liste: Liste, rayon: string | null, corpus: number): { titre: string; description: string } | null {
  if (reglage<string>(cadre, "seo.pages_filtres") === "non" || cadre.siteVitrine) return null;
  const c = critereSeul(f);
  if (!c || liste.total < SEUIL_PAGE_FILTREE || liste.total >= corpus) return null;
  const axe = liste.facettes.axes.find((a) => a.cle === c.cle);
  const valeur = valeurAvecUnite(c.valeur, axe);
  const libelle = axe ? champ(axe, "label") : "";
  // « Perceuses STANLEY » ; « Valises cabine — Noir » ; pour tout le catalogue : « STANLEY », « Couleur : Noir ».
  const titre = c.cle === "marque" ? (rayon ? `${rayon} ${valeur}` : valeur)
    : rayon ? `${rayon} — ${valeur}` : libelle ? `${libelle} : ${valeur}` : valeur;
  return { titre, description: t.seo.filtreDescription(titre, cadre.boutique.nom, liste.total, cadre.livraison.cod) };
}

/** Le code de validation collé depuis Google ou Bing : la balise entière est acceptée, on en garde le contenu. */
export function codeDeValidation(saisie: string): string {
  const s = saisie.trim();
  const contenu = /content\s*=\s*["']([^"']+)["']/i.exec(s)?.[1];
  return (contenu ?? s).trim();
}

/** Les balises de validation de propriété (Search Console, Bing Webmaster), pour `metadata.verification`. */
export function validations(cadre: Cadre): { google?: string; other?: Record<string, string> } | undefined {
  const google = reglage<string>(cadre, "seo.google_verification");
  const bing = reglage<string>(cadre, "seo.bing_verification");
  if (!google && !bing) return undefined;
  return { ...(google ? { google } : {}), ...(bing ? { other: { "msvalidate.01": bing } } : {}) };
}

/** La marque d'un produit : la sienne, sinon celle de la boutique quand elle vend sa propre marque
 *  (réglage seo.marque_boutique) ; `null` si aucune n'est dite. */
export function marqueDe(cadre: Cadre, marque: string | null | undefined): string | null {
  return (marque ?? "").trim() || reglage<string>(cadre, "seo.marque_boutique") || null;
}

/** Le flux produits est-il publié ? (réglage, hors prix masqués) */
export function fluxOuvert(cadre: Cadre): boolean {
  return reglage<boolean>(cadre, "seo.flux_google") === true && !cadre.prixMasques;
}

/** Les robots des assistants sont-ils les bienvenus ? (réglage ; oui par défaut, comme tout robot) */
export function assistantsAutorises(cadre: Cadre): boolean {
  return reglage<string>(cadre, "seo.robots_ia") !== "refuser";
}

/** Les robots des assistants et de leurs entraînements, tels qu'ils se nomment (01/12/2026). */
export const ROBOTS_IA = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai",
  "Google-Extended", "PerplexityBot", "Perplexity-User", "CCBot", "Bytespider", "Applebot-Extended",
  "Amazonbot", "Meta-ExternalAgent", "cohere-ai",
];

export const echappeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
    // Les caractères de commande que XML refuse.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** Une description sans sa mise en forme (« - puce », « ## titre », « **gras** », liens) : du texte courant. */
export function texteBrut(source: string | null | undefined, max = 5000): string {
  const t = (source ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Le retour, tel que la boutique l'a réglé (Réglages → Informations légales) ; `null` s'il n'est pas dit. */
function retour(cadre: Cadre): Ld | null {
  const jours = Number(reglage<number>(cadre, "legal.retractation_jours") ?? 0);
  if (!Number.isFinite(jours) || jours <= 0) return null;
  const frais = reglage<string>(cadre, "legal.retour_frais");
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "TN",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: jours,
    returnMethod: "https://schema.org/ReturnByMail",
    ...(frais === "boutique" ? { returnFees: "https://schema.org/FreeReturn" }
      : frais === "client" ? { returnFees: "https://schema.org/ReturnFeesCustomerResponsibility" } : {}),
  };
}

/** Ce que coûte la livraison d'un panier de ce montant, quand la boutique a UN tarif (fixe) ; `null` au tarif par zone. */
export function fraisPour(cadre: Cadre, montantMillimes: number): number | null {
  if (cadre.siteVitrine || cadre.fraisMillimes === null) return null;
  if (cadre.seuilGratuiteMillimes !== null && montantMillimes >= cadre.seuilGratuiteMillimes) return 0;
  return cadre.fraisMillimes;
}

/** La livraison d'une offre : son prix (tarif fixe seulement) et son délai (celui des zones). */
function livraison(cadre: Cadre, montantMillimes: number): Ld | null {
  const frais = fraisPour(cadre, montantMillimes);
  const delai = cadre.livraison.delaiJours;
  if (frais === null && !delai) return null;
  return {
    "@type": "OfferShippingDetails",
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "TN" },
    ...(frais !== null ? { shippingRate: { "@type": "MonetaryAmount", value: prixDecimal(frais), currency: "TND" } } : {}),
    ...(delai ? {
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        transitTime: { "@type": "QuantitativeValue", minValue: delai.min, maxValue: delai.max, unitCode: "DAY" },
      },
    } : {}),
  };
}

/** Un code-barres qui est un vrai GTIN (EAN-8, UPC-12, EAN-13, GTIN-14) : chiffres et clé de contrôle justes. */
export function gtinDe(code: string | null | undefined): string | null {
  const c = (code ?? "").trim();
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)) return null;
  const chiffres = [...c].map(Number);
  const cle = chiffres.pop()!;
  const somme = chiffres.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle ? c : null;
}

/** L'offre d'une déclinaison (schema.org/Offer) ; rien aux prix masqués. */
export function offreLd(cadre: Cadre, v: { sku: string; prix_millimes: number; stock: number; quantite_min?: number }, chemin: string): Ld {
  const racine = racineDe(cadre);
  const livre = livraison(cadre, v.prix_millimes);
  const rend = retour(cadre);
  return {
    "@type": "Offer",
    sku: v.sku,
    ...(racine ? { url: `${racine}${chemin}` } : {}),
    price: prixDecimal(v.prix_millimes),
    priceCurrency: "TND",
    itemCondition: "https://schema.org/NewCondition",
    availability: v.stock >= Math.max(v.quantite_min ?? 1, 1) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    seller: { "@type": "Organization", name: cadre.boutique.nom },
    ...(livre ? { shippingDetails: livre } : {}),
    ...(rend ? { hasMerchantReturnPolicy: rend } : {}),
  };
}

/** Un produit (schema.org/Product) : sa fiche, ou l'accueil d'une boutique à produit unique.
 *  Les avis sont ceux de clients livrés, publiés par la boutique — jamais d'autres. */
export function produitLd(cadre: Cadre, produit: Produit, avis: AvisProduit | null = null): Ld {
  const note = avis && avis.total > 0 && avis.moyenne !== null ? avis : null;
  const chemin = `/produit/${produit.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: champ(produit, "nom"),
    description: texteBrut(champ(produit, "description")) || undefined,
    image: photosProduit(produit).map((p) => p.src),
    brand: marqueDe(cadre, produit.marque) ? { "@type": "Brand", name: marqueDe(cadre, produit.marque) } : undefined,
    category: produit.categorie ? champ(produit.categorie, "nom") : undefined,
    sku: produit.variantes[0]?.sku,
    // Le code-barres, quand c'est un vrai GTIN : Google reconnaît le produit.
    gtin: produit.variantes.map((v) => gtinDe(v.code_barres)).find(Boolean) ?? undefined,
    // Les prix masqués (site vitrine, « sur demande ») ne s'écrivent pas non plus ici.
    offers: cadre.prixMasques ? undefined
      : produit.variantes.filter((v) => v.prix_millimes > 0).map((v) => offreLd(cadre, v, chemin)),
    aggregateRating: note ? { "@type": "AggregateRating", ratingValue: note.moyenne, reviewCount: note.total, bestRating: 5, worstRating: 1 } : undefined,
    review: note
      ? note.avis.slice(0, 5).map((a) => ({
          "@type": "Review",
          author: { "@type": "Person", name: a.auteur },
          datePublished: a.cree_le.slice(0, 10),
          reviewRating: { "@type": "Rating", ratingValue: a.note, bestRating: 5, worstRating: 1 },
          ...(a.texte ? { reviewBody: a.texte } : {}),
        }))
      : undefined,
  };
}

/** Le fil d'Ariane (schema.org/BreadcrumbList) : l'accueil, puis les étapes ; la dernière est la page même. */
export function filLd(cadre: Cadre, etapes: { nom: string; href?: string }[], cheminPage: string): Ld | null {
  const racine = racineDe(cadre);
  if (!racine) return null;
  const tout = [{ nom: cadre.boutique.nom, href: "/" }, ...etapes];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: tout.map((e, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: e.nom,
      item: `${racine}${i === tout.length - 1 ? cheminPage : e.href ?? cheminPage}`,
    })),
  };
}

/** Un conseil (schema.org/Article) : son titre, sa description, sa couverture, ses dates (posées
 *  par la base : la première mise en ligne, le dernier changement du contenu), son auteur — une
 *  personne, sinon la boutique —, son éditeur (la boutique, son logo), et les produits dont il
 *  parle. Sans domaine, rien : la boutique ne se référence pas encore. */
export function conseilLd(
  cadre: Cadre,
  c: { slug: string; titre: string; description: string; couverture: string | null; auteur: string | null; publie_le: string; modifie_le: string },
  produits: { nom: string; slug: string }[] = [],
): Ld | null {
  const racine = racineDe(cadre);
  if (!racine) return null;
  const adresse = `${racine}/conseils/${c.slug}`;
  const logo = cadre.theme.logo?.chemin ? urlFichier(cadre.theme.logo.chemin) : null;
  const boutique = { "@type": "Organization", name: cadre.boutique.nom, url: `${racine}/` };
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${adresse}#conseil`,
    headline: c.titre,
    ...(c.description ? { description: c.description } : {}),
    ...(c.couverture ? { image: [urlFichier(c.couverture)] } : {}),
    datePublished: c.publie_le,
    dateModified: c.modifie_le,
    author: c.auteur ? { "@type": "Person", name: c.auteur } : boutique,
    publisher: { ...boutique, ...(logo ? { logo: { "@type": "ImageObject", url: logo } } : {}) },
    mainEntityOfPage: { "@type": "WebPage", "@id": adresse },
    url: adresse,
    inLanguage: cadre.boutique.langue_defaut,
    ...(produits.length ? { mentions: produits.map((p) => ({ "@type": "Product", name: p.nom, url: `${racine}/produit/${p.slug}` })) } : {}),
  };
}

/** Une liste de pages (schema.org/ItemList) : les conseils de la boutique. */
export function listeLd(cadre: Cadre, nom: string, elements: { nom: string; chemin: string }[]): Ld | null {
  const racine = racineDe(cadre);
  if (!racine || elements.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: nom,
    numberOfItems: elements.length,
    itemListElement: elements.map((e, i) => ({ "@type": "ListItem", position: i + 1, name: e.nom, url: `${racine}${e.chemin}` })),
  };
}

/** Un numéro en chiffres seuls, indicatif compris : « 71 234 567 » → « 21671234567 ».
 *  Même règle que numeroInternational (lib/gestion/reglages.ts), recopiée : ce
 *  module-là importe celui-ci, et l'importer ici tirerait le backoffice dans la vitrine. */
function enInternational(n: string): string {
  const chiffres = n.replace(/\D/g, "").replace(/^00/, "");
  return chiffres.length === 8 ? `216${chiffres}` : chiffres;
}

/** La boutique elle-même (schema.org/OnlineStore) et son site : sur l'accueil. */
export function boutiqueLd(cadre: Cadre, description: string): Ld[] {
  const racine = racineDe(cadre);
  if (!racine) return [];
  const logo = cadre.theme.logo?.chemin ? urlFichier(cadre.theme.logo.chemin) : null;
  const rend = retour(cadre);
  const magasin = cadre.retrait;
  const boutique: Ld = {
    "@context": "https://schema.org",
    // Ce qu'est la boutique : une boutique en ligne ; un site vitrine (pas de commande en ligne) est
    // un établissement s'il a une adresse, une organisation sinon.
    "@type": cadre.siteVitrine ? (magasin ? "LocalBusiness" : "Organization") : "OnlineStore",
    "@id": `${racine}/#boutique`,
    name: cadre.boutique.nom,
    url: `${racine}/`,
    ...(description ? { description } : {}),
    ...(logo ? { logo, image: logo } : {}),
    ...(cadre.reseaux.length ? { sameAs: cadre.reseaux.map((r) => r.url) } : {}),
    ...(cadre.telephone || cadre.whatsapp || cadre.email ? {
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer service",
        ...(cadre.telephone || cadre.whatsapp ? { telephone: `+${enInternational((cadre.telephone ?? cadre.whatsapp)!)}` } : {}),
        ...(cadre.email ? { email: cadre.email } : {}),
        areaServed: "TN",
        availableLanguage: cadre.boutique.langues_actives,
      },
    } : {}),
    ...(magasin ? { address: { "@type": "PostalAddress", streetAddress: magasin.adresse, addressLocality: magasin.ville, addressCountry: "TN" } } : {}),
    ...(cadre.siteVitrine ? { areaServed: "TN" } : {}),
    ...(rend && !cadre.siteVitrine ? { hasMerchantReturnPolicy: rend } : {}),
  };
  const site: Ld = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${racine}/#site`,
    name: cadre.boutique.nom,
    url: `${racine}/`,
    inLanguage: cadre.boutique.langue_defaut,
    publisher: { "@id": `${racine}/#boutique` },
  };
  return [boutique, site];
}

/** Une balise de données structurées, sûre dans une page (« < » échappé). */
export function scriptLd(donnees: Ld | Ld[]): { __html: string } {
  return { __html: JSON.stringify(donnees).replace(/</g, "\\u003c") };
}
