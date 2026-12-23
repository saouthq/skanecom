import type { Cadre } from "./boutique";
import type { AvisProduit } from "./avis";
import type { Magasin } from "./commande";
import type { Categorie, Liste, Produit, Variante } from "./catalogue";
import type { Filtres } from "./filtres";
import { valeurAvecUnite } from "./caracteristiques";
import { texte } from "./theme";
import { t } from "./i18n";
import { champ, localeOgDe } from "./i18n";
import { photosProduit, urlFichier, urlPhoto } from "./photos";
import { prixDecimal } from "./prix";

/* ============================================================================
   LE RÉFÉRENCEMENT — ce que la vitrine dit d'elle aux moteurs (Google, Bing)
   et aux assistants (Gemini, ChatGPT…) : migration …_referencement.

   · les données structurées (schema.org, JSON-LD) : la boutique, le fil
     d'Ariane, un produit — ou, décliné, un groupe de produits — avec son
     offre, sa livraison et son retour ;
   · de quoi écrire le plan du site, le flux produits de Google Merchant
     Center et le fichier llms.txt ;
   · le titre des pages 2 et suivantes d'une liste, la fiche partagée.

   Règle : rien d'inventé. Une information que la boutique n'a pas réglée
   n'est pas écrite (pas de politique de retour, de délai ou de note fictifs).
   ========================================================================== */

export type Ld = Record<string, unknown>;

/** L'adresse publique de la boutique (« https://maymar.tn »), sans barre finale ; `null` sans domaine. */
export function racineDe(cadre: Cadre): string | null {
  return cadre.boutique.hote_principal ? `https://${cadre.boutique.hote_principal}` : null;
}

/** Une adresse que Google peut référencer : ni celle de l'aperçu en ligne (workers.dev), ni aucune d'un
 *  environnement d'essai tout entier (NEXT_PUBLIC_SANS_INDEX=1). La console la juge ainsi pour chaque
 *  boutique (Référencement), comme la vitrine. */
export function adresseReferencable(hote: string | null | undefined): boolean {
  if (process.env.NEXT_PUBLIC_SANS_INDEX === "1") return false;
  return !/\.workers\.dev$/.test(hote ?? "");
}

/** Une boutique se référence-t-elle, hors de toute page (la tâche IndexNow en a besoin aussi) ?
 *  Jamais une boutique de démonstration (un catalogue montré à un prospect n'est pas le sien), et
 *  jamais sur une adresse qui ne se référence pas (adresseReferencable). */
export function seReference(b: { hote: string | null; demonstration: boolean }): boolean {
  return !b.demonstration && adresseReferencable(b.hote);
}

/** La boutique se référence-t-elle ? Comme seReference, et jamais dans l'aperçu d'un brouillon. */
export function indexable(cadre: Cadre): boolean {
  return !cadre.apercu && seReference({ hote: cadre.boutique.hote_principal, demonstration: cadre.demonstration });
}

/** Les pages 2 et suivantes d'une liste (catalogue, rayon, page de marque) disent leur rang au
 *  titre et à la description (« Valises — page 2 ») : sans lui, Google voit le même titre et la
 *  même description sur chaque page de la liste. La première page ne change pas. */
export function paginee(m: { titre: string; description: string }, page: number): { titre: string; description: string } {
  return page > 1 ? { titre: t.seo.pageN(m.titre, page), description: t.seo.pageN(m.description, page) } : m;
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

/** Une saisie de propriété, mise en forme : « maymar.tn » → « sc-domain:maymar.tn » ;
 *  « https://www.maymar.tn » → « https://www.maymar.tn/ » ; vide reste vide, l'illisible tel quel
 *  (la base le refuse et le dit). Réglages → Référencement, seo.search_console_propriete. */
export function proprieteSearchConsole(saisie: string): string {
  const s = saisie.trim();
  if (/^sc-domain:/i.test(s)) return `sc-domain:${s.slice(10).trim().toLowerCase()}`;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return `${u.protocol}//${u.host}${u.pathname.endsWith("/") ? u.pathname : `${u.pathname}/`}`;
    } catch {
      return s;
    }
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(s) ? `sc-domain:${s.toLowerCase()}` : s;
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

/** Les quatre propriétés d'une déclinaison que Google lit, dans le flux comme dans les données
 *  structurées (schema.org/color, size, material, pattern). */
export type Attribut = "color" | "size" | "material" | "pattern";

/** L'attribut Google d'un axe de déclinaison ou d'une ligne de fiche technique : « couleur » →
 *  color, « taille » → size, « matière » → material, « motif » → pattern. Selon le métier, ils
 *  sont l'un ou l'autre : une robe se décline en tailles, sa matière est dans sa fiche. Les
 *  autres axes (stockage, contenance, version…) n'en ont pas : `null`. */
export function attributDe(cle: string, libelle: string): Attribut | null {
  const n = `${cle} ${libelle}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/couleur|coloris|teinte|color/.test(n)) return "color";
  if (/taille|pointure|size/.test(n)) return "size";
  if (/matiere|materiau|composition|material/.test(n)) return "material";
  if (/motif|imprime|pattern/.test(n)) return "pattern";
  return null;
}

/** L'identifiant du groupe d'une fiche à plusieurs déclinaisons : le même dans le flux
 *  (item_group_id) et dans les données structurées (productGroupID), pour que Google les relie. */
export function idDeGroupe(slug: string): string {
  return slug.slice(0, 50);
}

/** L'adresse d'une fiche qui ouvre une de ses déclinaisons, déjà choisie (components/SelectionVariante.tsx
 *  lit `?declinaison=`) ; l'adresse canonique reste celle de la fiche. */
export function cheminDeclinaison(slug: string, declinaisonId: string): string {
  return `/produit/${slug}?declinaison=${encodeURIComponent(declinaisonId)}`;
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

/** Un produit pour les moteurs : sa fiche, ou l'accueil d'une boutique à produit unique.
 *  · Une seule déclinaison en vente (ou des prix masqués) : un schema.org/Product, avec ses offres.
 *  · Plusieurs : un schema.org/ProductGroup, comme Google le demande pour les variantes de produits
 *    (developers.google.com/search/docs/appearance/structured-data/product-variants, « single-page ») :
 *    ce qui est commun (nom, description, marque, rayon, photos, avis) sur le groupe, son identifiant
 *    (productGroupID, celui du flux), les propriétés qui varient (variesBy), et chaque déclinaison en
 *    Product (hasVariant) avec son nom, sa référence, son GTIN, sa photo, sa couleur ou sa taille, et
 *    une offre dont l'adresse ouvre cette déclinaison ; le groupe garde l'adresse de la fiche.
 *  Les avis sont ceux de clients livrés, publiés par la boutique — jamais d'autres. */
export function produitLd(cadre: Cadre, produit: Produit, avis: AvisProduit | null = null): Ld {
  const note = avis && avis.total > 0 && avis.moyenne !== null ? avis : null;
  const chemin = `/produit/${produit.slug}`;
  const marque = marqueDe(cadre, produit.marque);
  const commun = {
    name: champ(produit, "nom"),
    description: texteBrut(champ(produit, "description")) || undefined,
    image: photosProduit(produit).map((p) => p.src),
    brand: marque ? { "@type": "Brand", name: marque } : undefined,
    category: produit.categorie ? champ(produit.categorie, "nom") : undefined,
  };
  const avisLd = {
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
  // Les prix masqués (site vitrine, « sur demande ») ne s'écrivent pas non plus ici.
  const enVente = cadre.prixMasques ? [] : produit.variantes.filter((v) => v.prix_millimes > 0);
  if (enVente.length > 1) {
    const racine = racineDe(cadre);
    const { variesBy, declinaison } = declinaisonsLd(produit);
    return {
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      ...commun,
      ...(racine ? { url: `${racine}${chemin}` } : {}),
      productGroupID: idDeGroupe(produit.slug),
      ...(variesBy.length ? { variesBy } : {}),
      hasVariant: enVente.map((v) => ({ ...declinaison(v), offers: offreLd(cadre, v, cheminDeclinaison(produit.slug, v.id)) })),
      ...avisLd,
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    ...commun,
    sku: produit.variantes[0]?.sku,
    // Le code-barres, quand c'est un vrai GTIN : Google reconnaît le produit.
    gtin: produit.variantes.map((v) => gtinDe(v.code_barres)).find(Boolean) ?? undefined,
    offers: cadre.prixMasques ? undefined : enVente.map((v) => offreLd(cadre, v, chemin)),
    ...avisLd,
  };
}

/** Les déclinaisons d'une fiche, pour un ProductGroup : les propriétés schema.org qui varient
 *  (variesBy : celles des axes qui en ont une — couleur, taille, matière, motif), et chaque
 *  déclinaison en Product. Un axe sans propriété (stockage, contenance…) est dit en caractéristique
 *  (additionalProperty) ; deux axes de même propriété : le premier la prend. */
function declinaisonsLd(produit: Produit): { variesBy: string[]; declinaison: (v: Variante) => Ld } {
  const pris = new Set<Attribut>();
  const axes = produit.options.map((o) => {
    const a = attributDe(o.cle, o.label_fr ?? "");
    const attribut = a && !pris.has(a) ? a : null;
    if (attribut) pris.add(attribut);
    return { cle: o.cle, libelle: champ(o, "label") || o.cle, attribut };
  });
  const nom = champ(produit, "nom");
  return {
    variesBy: axes.filter((a) => a.attribut).map((a) => `https://schema.org/${a.attribut}`),
    declinaison: (v) => {
      const valeurs = axes.map((a) => ({ ...a, valeur: v.options?.[a.cle] ?? "" })).filter((a) => a.valeur);
      const autres = valeurs.filter((a) => !a.attribut);
      const photo = urlPhoto(produit, v);
      return {
        "@type": "Product",
        // Plus précis que le nom du groupe, comme Google le veut : « Valise cabine — Cabine 55 cm, Noir » ;
        // une déclinaison qui ne dit aucun axe se distingue par sa référence.
        name: `${nom} — ${valeurs.length ? valeurs.map((a) => a.valeur).join(", ") : v.sku}`,
        sku: v.sku,
        ...(gtinDe(v.code_barres) ? { gtin: gtinDe(v.code_barres) } : {}),
        // La photo que la fiche montre pour elle : la sienne, celle d'une sœur de même allure, sinon la première.
        ...(photo ? { image: photo.src } : {}),
        ...Object.fromEntries(valeurs.filter((a) => a.attribut).map((a) => [a.attribut, a.valeur])),
        ...(autres.length ? { additionalProperty: autres.map((a) => ({ "@type": "PropertyValue", name: a.libelle, value: a.valeur })) } : {}),
      };
    },
  };
}

type ImagePartage = { url: string; width?: number; height?: number; type?: string; alt?: string };

/** L'Open Graph de la fiche partagée (WhatsApp, Facebook, Pinterest…), pour ses métadonnées : Next
 *  remplace en entier celui de la boutique (« website »), le nom de la boutique et la langue sont
 *  donc redits. Une fiche à vendre ne pose ici AUCUN type : son og:type « product » et son prix sont
 *  écrits par la page (balisesProduit) — Next ne connaît pas « product », et `other` les écrirait en
 *  `name=` quand Facebook lit `property=`. Une réalisation du Studio n'est pas un produit : « website ». */
export function partageFiche(cadre: Cadre, og: { url: string; title: string; description: string; images?: ImagePartage[] }) {
  const openGraph = { siteName: cadre.boutique.nom, locale: localeOgDe(cadre.boutique.langue_defaut), ...og };
  return cadre.theme.structure === "studio" ? { openGraph: { type: "website" as const, ...openGraph } } : { openGraph };
}

/** Les balises Open Graph d'un produit, que la fiche écrit elle-même (`<meta property=…>`, que React
 *  place dans le <head>) : og:type « product » et le prix le plus bas de ses déclinaisons en vente,
 *  en dinars — rien sur le prix aux prix masqués ; rien pour une réalisation du Studio. */
export function balisesProduit(cadre: Cadre, produit: Produit): { propriete: string; contenu: string }[] {
  if (cadre.theme.structure === "studio") return [];
  const prix = cadre.prixMasques ? [] : produit.variantes.map((v) => v.prix_millimes).filter((p) => p > 0);
  return [
    { propriete: "og:type", contenu: "product" },
    ...(prix.length ? [
      { propriete: "product:price:amount", contenu: prixDecimal(Math.min(...prix)) },
      { propriete: "product:price:currency", contenu: "TND" },
    ] : []),
  ];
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

const adresseLd = (m: Magasin): Ld => ({
  "@type": "PostalAddress", streetAddress: m.adresse, addressLocality: m.ville, ...(m.gouvernorat ? { addressRegion: m.gouvernorat } : {}), addressCountry: "TN",
});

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
    ...(magasin ? { address: adresseLd(magasin) } : {}),
    // Plusieurs magasins de retrait (…_magasins_retrait) : Google les lit un par un.
    ...(cadre.magasins.length > 1 ? {
      hasPOS: cadre.magasins.map((m) => ({
        "@type": "Place", name: `${cadre.boutique.nom} · ${m.nom}`, address: adresseLd(m), ...(m.telephone ? { telephone: m.telephone } : {}),
      })),
    } : {}),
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
