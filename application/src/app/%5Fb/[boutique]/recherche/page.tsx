import type { Metadata } from "next";
import Link from "next/link";
import { Gabarit } from "@/components/Gabarit";
import { CarteProduit } from "@/components/CarteProduit";
import { EnteteListe } from "@/components/EnteteListe";
import { ChampRecherche } from "@/components/ChampRecherche";
import { ConseilsLies } from "@/components/Conseils";
import { Loupe } from "@/components/Icones";
import { cheminFiltres, FILTRES_VIDES } from "@/lib/filtres";
import { cadre as chargeCadre, descendance, type Cadre } from "@/lib/boutique";
import { listeProduits, type TriSql } from "@/lib/catalogue";
import { chercheConseils } from "@/lib/conseils";
import { champ, t } from "@/lib/i18n";
import { cherche } from "@/lib/recherche";
import { neDitQueLesSoldes, type Comprise } from "@/lib/recherche-phrase";
import { contactDe } from "@/lib/contact";

/* La recherche lit son terme dans l'adresse (`?q=`) : c'est la seule page de
   la vitrine qui n'est pas mise en cache. Elle cherche en base (nom, marque,
   description, référence, fautes de frappe comprises : public.liste_produits).

   Un prix (« moins de 50 ») se comprend toujours ; avec le réglage
   catalogue.recherche_phrase, le rayon et les déclinaisons aussi. Ce qui est
   compris est montré, avec « mot pour mot » (`&mot=1`) pour chercher la phrase
   telle quelle. L'ordre des essais, et ce qui est montré quand rien ne porte
   les mots : lib/recherche.ts.

   Les conseils de la boutique qui répondent à la question se montrent aussi
   (public.chercher_conseils) : sous les pièces trouvées, ou d'abord quand
   aucune ne correspond à tous les mots. */

export const metadata: Metadata = {
  title: t.seo.rechercheTitre,
  robots: { index: false, follow: true },
};

export default async function Recherche({
  params,
  searchParams,
}: {
  params: Promise<{ boutique: string }>;
  searchParams: Promise<{ q?: string; mot?: string; tri?: string; stock?: string }>;
}) {
  const [{ boutique }, { q, mot, tri: triDemande, stock }] = await Promise.all([params, searchParams]);
  // Trier, ne garder que l'en-stock : sur les résultats mêmes (joué au téléphone : on cherchait « meuleuse », on voulait la moins chère).
  const tri: TriSql = (["prix-asc", "prix-desc", "nouveautes"] as const).find((x) => x === triDemande) ?? "pertinence";
  const enStock = stock === "1";
  const affine = tri !== "pertinence" || enStock;
  const cadre = await chargeCadre(boutique);
  const requete = (q ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const lusConseils = requete.length >= 2 && cadre.conseils > 0 ? chercheConseils(cadre.boutique.id, requete) : Promise.resolve([]);
  const trouvee = requete.length >= 2
    ? await cherche(requete, cadre, (criteres, ordre, parPage) => listeProduits(cadre.boutique.id, criteres, ordre, 1, parPage), { mot: mot === "1", tri, enStock })
    : null;
  const { liste, comprise, ignores, elargie, proche, occasion } = trouvee ?? { liste: null, comprise: null, ignores: null, elargie: null, proche: false, occasion: null };
  const n = liste?.total ?? 0;
  const conseils = await lusConseils;
  const conseilsDabord = conseils.length > 0 && (n === 0 || elargie !== null || proche || occasion !== null);
  // Rien à ce prix : ni un mot plus court, ni un autre mot n'y changera rien.
  const prixVide = n === 0 && comprise !== null && (comprise.prixMin !== null || comprise.prixMax !== null) ? comprise : null;
  // « moins de 50 » : il n'y a que ce prix, rien à chercher en toutes lettres.
  const queLePrix = comprise !== null && !comprise.reste && !ignores && comprise.morceaux.every((m) => m.genre === "prix");
  // Trier garde la phrase telle qu'elle est lue : comprise, ou mot pour mot.
  const memeLecture: Record<string, string> = mot === "1" ? { mot } : {};
  const gabarit = cadre.theme.code;

  return (
    <Gabarit>
      <EnteteListe gabarit={gabarit} fil={[{ nom: t.recherche.titre }]} titre={requete ? `« ${requete} »` : t.recherche.titre}>
        {/* Au téléphone, la recherche de l'en-tête porte déjà le terme : ce second champ ne sert qu'à une page vide. */}
        <form action="/recherche" method="get" role="search" className="recherche-page" data-terme={requete ? "" : undefined}>
          <label htmlFor="q" className="sr-only">
            {t.recherche.champAria}
          </label>
          <span className="recherche-page-champ">
            <ChampRecherche id="q" defaultValue={requete} placeholder={t.recherche.placeholder} focusArrivee={!requete} />
          </span>
          <button type="submit" className="btn btn-primaire">
            <Loupe taille={18} />
            {t.recherche.lancer}
          </button>
        </form>
        <p className="recherche-bilan" aria-live="polite">
          {n === 0 && neDitQueLesSoldes(requete) ? t.recherche.pasDePromotion
            : occasion?.genre === "rayon" ? t.recherche.occasionRayon(n, occasion.pour, occasion.nom)
            : occasion?.genre === "promo" ? t.recherche.occasionPromo(n, occasion.pour)
            : occasion ? t.recherche.occasionPetitsPrix(occasion.pour)
            : proche ? t.recherche.resultatsProches(n, requete) : elargie ? t.recherche.resultatsElargis(n, requete, elargie) : n === 0 && conseils.length > 0 ? t.recherche.resultatsConseils(conseils.length, requete) : liste ? t.recherche.resultats(n, requete) : requete ? t.recherche.tropCourt : t.recherche.invite}
        </p>
        {/* Nos petits prix sont déjà rangés : du moins cher au plus cher. */}
        {requete.length >= 2 && (n > 1 || affine) && occasion?.genre !== "petits-prix" ? (
          <nav className="recherche-tri" aria-label={t.catalogue.trier}>
            {([["pertinence", t.recherche.triPertinence], ["prix-asc", t.catalogue.tris.prixCroissant], ["prix-desc", t.catalogue.tris.prixDecroissant], ["nouveautes", t.catalogue.tris.nouveautes]] as const).map(([cle, libelle]) => (
              <Link key={cle} href={`/recherche?${new URLSearchParams({ q: requete, ...memeLecture, ...(cle !== "pertinence" ? { tri: cle } : {}), ...(enStock ? { stock: "1" } : {}) })}`}
                    aria-current={tri === cle ? "true" : undefined} scroll={false}>{libelle}</Link>
            ))}
            <Link href={`/recherche?${new URLSearchParams({ q: requete, ...memeLecture, ...(tri !== "pertinence" ? { tri } : {}), ...(enStock ? {} : { stock: "1" }) })}`}
                  aria-current={enStock ? "true" : undefined} className="recherche-tri-stock" scroll={false}>{t.catalogue.enStockSeulement}</Link>
          </nav>
        ) : null}
        {comprise ? (
          <div className="recherche-comprise">
            <span className="recherche-comprise-titre">{t.recherche.compris}</span>
            <ul>
              {comprise.morceaux.map((m) => (
                <li key={`${m.genre}-${m.libelle}`} data-genre={m.genre}>{m.libelle}</li>
              ))}
              {comprise.reste ? <li data-genre="texte">{t.recherche.reste(comprise.reste)}</li> : null}
            </ul>
            {ignores && n > 0 ? <p className="recherche-comprise-ignore">{comprise.prixMin !== null || comprise.prixMax !== null ? t.recherche.ignoresPrix(ignores) : t.recherche.ignores(ignores)}</p> : null}
            {queLePrix ? null : (
              <Link className="lien-souligne" href={`/recherche?${new URLSearchParams({ q: requete, mot: "1" })}`}>
                {t.recherche.motPourMot(requete)}
              </Link>
            )}
          </div>
        ) : null}
      </EnteteListe>

      {conseilsDabord ? <ConseilsLies conseils={conseils} gabarit={gabarit} titre={t.conseils.liesRecherche} id="recherche-conseils-titre" /> : null}
      {liste && liste.produits.length > 0 ? <h2 className="sr-only">{t.catalogue.grilleTitre}</h2> : null}
      {liste && liste.produits.length > 0 ? (
        <div className={`${gabarit === "technique" ? "te-grille" : "ed-grille"} recherche-resultats`}>
          {liste.produits.map((p, i) => (
            <CarteProduit key={p.id} produit={p} gabarit={gabarit} prixBarres={cadre.prixBarres} prixMasques={cadre.prixMasques} prioritaire={i < 4} />
          ))}
        </div>
      ) : liste ? (
        <RechercheVide cadre={cadre} requete={requete} prix={prixVide} />
      ) : null}
      {conseilsDabord ? null : <ConseilsLies conseils={conseils} gabarit={gabarit} titre={t.conseils.liesRecherche} id="recherche-conseils-titre" />}
    </Gabarit>
  );
}

/** Rien trouvé : les rayons garnis, d'un geste, et — si la boutique a
 *  WhatsApp — la question posée à la boutique, la recherche déjà écrite.
 *  « Voir le catalogue » seul laissait repartir les mains vides. */
function RechercheVide({ cadre, requete, prix }: { cadre: Cadre; requete: string; prix: Comprise | null }) {
  // Les rayons qui ont des pièces, sous-rayons compris (comme le menu).
  const garnis = cadre.racines.filter((r) => descendance(cadre.categories, r.slug).some((c) => (c.nb_produits ?? 0) > 0));
  // « soldes » : rien à raccourcir, ni pièce à demander à la boutique.
  const soldes = neDitQueLesSoldes(requete);
  const whatsapp = soldes ? null : contactDe(cadre, t.recherche.demandeWhatsapp(cadre.boutique.nom, requete)).whatsapp;
  return (
    <div className="listing-vide recherche-vide">
      <p>{soldes ? t.recherche.pasDePromotionTexte : prix ? t.recherche.rienACePrix : t.recherche.videTexte}</p>
      {garnis.length ? (
        <ul className="recherche-vide-rayons" role="list" aria-label={t.recherche.rayonsAria}>
          {garnis.map((r) => (
            <li key={r.slug}><Link href={`/categorie/${r.slug}`}>{champ(r, "nom")}</Link></li>
          ))}
        </ul>
      ) : null}
      <div className="recherche-vide-actions">
        {prix && prix.prixMax !== null
          ? <Link className="btn btn-second" href={cheminFiltres("/catalogue", { ...FILTRES_VIDES, tri: "prix-asc" })}>{t.recherche.duMoinsCher}</Link>
          : <Link className="btn btn-second" href="/catalogue">{t.commun.voirLeCatalogue}</Link>}
        {whatsapp ? (
          <a className="btn btn-second" href={whatsapp.href} target="_blank" rel="noopener noreferrer">{t.recherche.demanderWhatsapp}</a>
        ) : null}
      </div>
    </div>
  );
}
