import { chargeCadre } from "@/lib/boutique";
import { listeProduits } from "@/lib/catalogue";
import { chercheConseils } from "@/lib/conseils";
import { urlPhoto } from "@/lib/photos";
import { motsDIci } from "@/lib/mots-dici";
import { cherche } from "@/lib/recherche";
import { budgetSeul, occasionDe, parleDePrix } from "@/lib/recherche-phrase";
import { champ } from "@/lib/i18n";
import type { ReponseSuggestions, Suggestion } from "@/lib/suggestions";

/* Les suggestions de la recherche, pendant la frappe (components/
   ChampRecherche.tsx) : les six pièces les plus pertinentes, avec ce qu'il
   faut pour les reconnaître d'un coup d'œil (photo, marque, prix, et la
   référence d'une pièce unique), et le nombre total — « Voir les 12
   résultats ». La même recherche que la page (public.liste_produits). Et les
   deux conseils de la boutique qui y répondent le mieux, s'il y en a. */

export const dynamic = "force-dynamic";


function reponse(corps: ReponseSuggestions, statut = 200): Response {
  return Response.json(corps, { status: statut, headers: { "cache-control": "private, max-age=30" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre) return reponse({ total: 0, produits: [], conseils: [] }, 404);
  const q = (new URL(req.url).searchParams.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (q.length < 2) return reponse({ total: 0, produits: [], conseils: [] });

  // « moins de 50 », « cadeau » : la même réponse que la page, jamais un article à un autre prix (lib/recherche.ts).
  const lue = (parleDePrix(q) && !cadre.prixMasques) || occasionDe(q) !== null;
  const commeLaPage = () => cherche(q, { ...cadre, recherchePhrase: false }, (criteres, tri, parPage) => listeProduits(cadre.boutique.id, criteres, tri, 1, parPage)).then((r) => r.liste);
  const [exacte, conseils] = await Promise.all([
    lue
      ? commeLaPage()
      : listeProduits(cadre.boutique.id, { q }, "pertinence", 1, 6),
    cadre.conseils > 0 ? chercheConseils(cadre.boutique.id, q, 2) : [],
  ]);
  // Rien : le mot des boutiques (« trolley » : « valise »), puis le nom le plus proche (« valize »), comme sur la page.
  let liste = exacte;
  if (!lue && liste.total === 0 && conseils.length === 0) {
    for (const e of motsDIci(q)) {
      liste = await listeProduits(cadre.boutique.id, { q: e }, "pertinence", 1, 6);
      if (liste.total > 0) break;
    }
    // « 50 » : rien ne porte ce nombre, la page le lira comme un budget.
    if (liste.total === 0 && budgetSeul(q)) liste = await commeLaPage();
    if (liste.total === 0 && q.length >= 5) liste = await listeProduits(cadre.boutique.id, { q, approche: true }, "pertinence", 1, 6);
  }
  const produits = liste.produits.slice(0, 6).map((p): Suggestion => {
    const prix = p.variantes.map((v) => v.prix_millimes);
    return {
      slug: p.slug,
      nom: champ(p, "nom"),
      marque: p.marque,
      reference: p.variantes.length === 1 ? p.variantes[0].sku : null,
      prix: prix.length ? Math.min(...prix) : 0,
      plusieursPrix: new Set(prix).size > 1,
      photo: urlPhoto(p)?.src ?? null,
    };
  });
  return reponse({ total: liste.total, produits, conseils: conseils.map((c) => ({ slug: c.slug, titre: champ(c, "titre") })) });
}
