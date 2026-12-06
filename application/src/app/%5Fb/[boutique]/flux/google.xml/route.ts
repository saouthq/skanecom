import { chargeCadre } from "@/lib/boutique";
import { fluxProduits } from "@/lib/catalogue";
import { urlFichier } from "@/lib/photos";
import { prixDecimal } from "@/lib/prix";
import { echappeXml, fluxOuvert, fraisPour, gtinDe, marqueDe, texteBrut } from "@/lib/seo";
import { avecCachePublic } from "@/lib/cache-public";

/* ============================================================================
   LE FLUX PRODUITS — pour Google Merchant Center (réglage seo.flux_google,
   coupé par défaut). Une ligne par déclinaison en vente : son prix, son stock,
   sa photo, sa marque, son code-barres (GTIN). Google y puise ses fiches
   Shopping gratuites, et son mode IA y prend ses produits.

   À donner tel quel à Merchant Center : Produits → Sources de données →
   « Ajouter un fichier » → l'adresse https://<boutique>/flux/google.xml.
   ========================================================================== */
export const revalidate = 3600;

const balise = (nom: string, valeur: string | null | undefined) =>
  valeur ? `<g:${nom}>${echappeXml(valeur)}</g:${nom}>` : "";

type Attribut = "color" | "size" | "material" | "pattern";

/** L'attribut Google d'un axe de déclinaison ou d'une ligne de fiche technique : « couleur » →
 *  color, « taille » → size, « matière » → material, « motif » → pattern. Selon le métier, ils
 *  sont l'un ou l'autre : une robe se décline en tailles, sa matière est dans sa fiche. */
function attributDe(cle: string, libelle: string): Attribut | null {
  const n = `${cle} ${libelle}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/couleur|coloris|teinte|color/.test(n)) return "color";
  if (/taille|pointure|size/.test(n)) return "size";
  if (/matiere|materiau|composition|material/.test(n)) return "material";
  if (/motif|imprime|pattern/.test(n)) return "pattern";
  return null;
}

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre?.boutique.hote_principal || !fluxOuvert(cadre)) return new Response("", { status: 404 });

  const racine = `https://${cadre.boutique.hote_principal}`;
  const produits = await fluxProduits(cadre.boutique.id);
  const lignes: string[] = [];
  for (const p of produits) {
    const lien = `${racine}/produit/${p.slug}`;
    const description = texteBrut(p.description) || p.nom;
    const marque = marqueDe(cadre, p.marque);
    for (const v of p.variantes) {
      const valeurs = Object.values(v.options ?? {}).filter(Boolean);
      const titre = (valeurs.length ? `${p.nom} — ${valeurs.join(", ")}` : p.nom).slice(0, 150);
      const photo = v.image_chemin ?? p.images[0] ?? null;
      // Sans photo, Google refuse la ligne : elle n'est pas écrite (l'écran Référencement le dit).
      if (!photo) continue;
      const autres = p.images.filter((i) => i !== photo).slice(0, 10);
      const gtin = gtinDe(v.code_barres);
      const promo = v.prix_barre_millimes !== null && v.prix_barre_millimes > v.prix_millimes;
      const frais = fraisPour(cadre, v.prix_millimes);
      // La déclinaison d'abord (sa couleur, sa taille), puis la fiche technique pour ce qu'elle ne dit pas.
      const attributs = new Map<Attribut, string>();
      for (const [cle, valeur] of Object.entries(v.options ?? {})) {
        const a = attributDe(cle, p.options?.[cle] ?? "");
        if (a && valeur && !attributs.has(a)) attributs.set(a, valeur);
      }
      for (const [libelle, valeur] of Object.entries(p.caracteristiques ?? {})) {
        const a = attributDe("", libelle);
        if (a && valeur && !attributs.has(a)) attributs.set(a, valeur.slice(0, 200));
      }
      lignes.push(
        "<item>" +
        balise("id", (v.sku || v.id).slice(0, 50)) +
        (p.variantes.length > 1 ? balise("item_group_id", p.slug.slice(0, 50)) : "") +
        `<title>${echappeXml(titre)}</title>` +
        `<description>${echappeXml(description)}</description>` +
        `<link>${echappeXml(lien)}</link>` +
        balise("image_link", urlFichier(photo)) +
        autres.map((i) => balise("additional_image_link", urlFichier(i))).join("") +
        balise("availability", v.en_stock ? "in_stock" : "out_of_stock") +
        balise("price", `${prixDecimal(promo ? v.prix_barre_millimes! : v.prix_millimes)} TND`) +
        (promo ? balise("sale_price", `${prixDecimal(v.prix_millimes)} TND`) : "") +
        balise("condition", "new") +
        balise("brand", marque) +
        balise("gtin", gtin) +
        balise("mpn", v.sku) +
        (!gtin && !marque ? balise("identifier_exists", "no") : "") +
        balise("product_type", p.rayon) +
        [...attributs].map(([a, valeur]) => balise(a, valeur)).join("") +
        (v.poids_grammes ? balise("shipping_weight", `${v.poids_grammes} g`) : "") +
        (frais !== null ? `<g:shipping><g:country>TN</g:country><g:price>${prixDecimal(frais)} TND</g:price></g:shipping>` : "") +
        "</item>",
      );
    }
  }
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n<channel>\n` +
    `<title>${echappeXml(cadre.boutique.nom)}</title>\n<link>${racine}/</link>\n` +
    `<description>${echappeXml(`${cadre.boutique.nom} — produits`)}</description>\n` +
    lignes.join("\n") + `\n</channel>\n</rss>\n`;
  return new Response(xml, { headers: avecCachePublic("public, max-age=3600", { "content-type": "application/xml; charset=utf-8" }) });
}
