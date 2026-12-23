import type { Metadata } from "next";
import Link from "next/link";
import { Gabarit } from "@/components/Gabarit";
import { CarteProduit } from "@/components/CarteProduit";
import { EnteteListe } from "@/components/EnteteListe";
import { ChampRecherche } from "@/components/ChampRecherche";
import { ConseilsLies } from "@/components/Conseils";
import { Loupe } from "@/components/Icones";
import { cadre as chargeCadre, descendance, type Cadre } from "@/lib/boutique";
import { listeProduits, type CriteresSql, type Liste, type TriSql } from "@/lib/catalogue";
import { chercheConseils } from "@/lib/conseils";
import { champ, t } from "@/lib/i18n";
import { dinarsVersMillimes } from "@/lib/prix";
import { comprendre, motsUtiles, neDitQueLesSoldes, neNommeRien, nomme, type Comprise } from "@/lib/recherche-phrase";
import { contactDe } from "@/lib/contact";
import { motsDIci } from "@/lib/mots-dici";

/* La recherche lit son terme dans l'adresse (`?q=`) : c'est la seule page de
   la vitrine qui n'est pas mise en cache. Elle cherche en base (nom, marque,
   description, référence, fautes de frappe comprises : public.liste_produits).

   Avec le réglage catalogue.recherche_phrase, une phrase se comprend d'abord
   (lib/recherche-phrase.ts) : le rayon, les déclinaisons, le prix, le stock
   deviennent des filtres, le reste est cherché en texte. Ce qui est compris
   est montré, avec « mot pour mot » (`&mot=1`) pour chercher la phrase telle
   quelle. Rien de compris, ou rien de trouvé : la recherche mot pour mot.

   Les conseils de la boutique qui répondent à la question se montrent aussi
   (public.chercher_conseils) : sous les pièces trouvées, ou d'abord quand
   aucune ne correspond à tous les mots. */

/** Ce que la phrase comprise a trouvé, précédé des pièces qui portent ce nom : « valise cabine » est
 *  un rayon et une taille, mais aussi la « Valise cabine business » — les suggestions la montraient,
 *  la page la cachait (alpha, 23/12). */
async function avecCellesDeCeNom(cadre: Cadre, requete: string, liste: Liste): Promise<Liste> {
  const nom = motsUtiles(requete) ?? requete;
  const exactes = (await listeProduits(cadre.boutique.id, { q: nom }, "pertinence", 1, 12)).produits.filter((p) => nomme(champ(p, "nom"), nom));
  const dejaLa = new Set(liste.produits.map((p) => p.id));
  const oubliees = exactes.filter((p) => !dejaLa.has(p.id));
  const devant = new Set(exactes.map((p) => p.id));
  return { ...liste, total: liste.total + oubliees.length, produits: [...exactes, ...liste.produits.filter((p) => !devant.has(p.id))] };
}

/** La phrase comprise, cherchée : avec ses mots restants, puis sans eux
 *  (`ignores` : les mots qui n'ont rien donné, dits à l'écran). */
async function chercheComprise(cadre: Cadre, requete: string): Promise<{ comprise: Comprise; liste: Liste; ignores: string | null } | null> {
  const tout = await listeProduits(cadre.boutique.id, {}, "nouveautes", 1, 1);
  const comprise = comprendre(requete, {
    rayons: cadre.categories.map((c) => ({ slug: c.slug, nom: champ(c, "nom") })),
    axes: tout.facettes.axes.map((a) => ({
      cle: a.cle,
      nom: champ(a, "label"),
      valeurs: (tout.facettes.options[a.cle] ?? []).map((o) => o.valeur),
    })),
  });
  // Prix barrés masqués (réglage) : la boutique ne montre pas ses promotions, la page non plus.
  if (!comprise || (comprise.promo && !cadre.prixBarres)) return null;
  const criteres: CriteresSql = {
    ...(comprise.rayon ? { rayon: comprise.rayon } : {}),
    ...(Object.keys(comprise.options).length ? { options: comprise.options } : {}),
    ...(comprise.enStock ? { en_stock: true } : {}),
    ...(comprise.promo ? { promo: true } : {}),
    ...(comprise.prixMin !== null ? { prix_min: dinarsVersMillimes(comprise.prixMin) } : {}),
    ...(comprise.prixMax !== null ? { prix_max: dinarsVersMillimes(comprise.prixMax) } : {}),
  };
  // Les mots restants, puis sans leurs nombres (« tube pvc 32 », et aucun de 32).
  const sansNombres = comprise.reste.split(" ").filter((m) => !/^\d+$/.test(m)).join(" ");
  for (const reste of new Set([comprise.reste, sansNombres])) {
    if (!reste) continue;
    const avecTexte = await listeProduits(cadre.boutique.id, { ...criteres, q: reste }, "pertinence", 1, 48);
    if (avecTexte.total > 0) return { comprise: { ...comprise, reste }, liste: await avecCellesDeCeNom(cadre, requete, avecTexte), ignores: null };
  }
  const sansTexte = await listeProduits(cadre.boutique.id, criteres, "pertinence", 1, 48);
  return sansTexte.total > 0 ? { comprise: { ...comprise, reste: "" }, liste: await avecCellesDeCeNom(cadre, requete, sansTexte), ignores: comprise.reste || null } : null;
}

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
  // « soldes », triées ou « en stock seulement » : toujours les promotions, pas le mot.
  const promos = cadre.prixBarres && mot !== "1" && neDitQueLesSoldes(requete);
  const comprise = requete.length >= 2 && (cadre.recherchePhrase || promos) && mot !== "1" && !affine ? await chercheComprise(cadre, requete) : null;
  let liste = comprise?.liste ?? (requete.length >= 2 ? await listeProduits(cadre.boutique.id, { ...(promos ? { promo: true } : { q: requete }), ...(enStock ? { en_stock: true } : {}) }, tri, 1, 48) : null);
  // Plusieurs mots, rien trouvé (« robe bretelles terracotta », une pièce retirée
  // depuis le partage du lien) : ce que la question nomme (« comment choisir une valise cabine » :
  // « valise cabine »), puis moins de mots — les derniers d'abord, puis chacun seul —, quatre
  // essais au plus. Le bilan dit ce qui est montré.
  let elargie: string | null = null;
  if (!comprise && !affine && liste && liste.total === 0) {
    const utile = motsUtiles(requete);
    const mots = (utile ?? requete).split(" ").filter((m) => m.length > 1 && !neNommeRien(m));
    // « trolley », « شنطة » : le mot des boutiques d'abord (lib/mots-dici.ts).
    const dIci = motsDIci(utile ?? requete);
    const essais = [...dIci, ...(utile ? [utile] : []), ...mots.slice(0, -1).map((_, i) => mots.slice(0, mots.length - 1 - i).join(" ")), ...mots.slice(1)]
      .filter((e, i, tous) => e.length >= 2 && e !== requete && tous.indexOf(e) === i).slice(0, 4 + dIci.length);
    for (const e of essais) {
      const l = await listeProduits(cadre.boutique.id, { q: e }, "pertinence", 1, 48);
      if (l.total > 0) { liste = l; elargie = e; break; }
    }
  }
  // Toujours rien : le nom le plus proche de ce qu'on a tapé (« valize »), dit comme tel.
  let proche = false;
  if (!comprise && !affine && liste && liste.total === 0 && !neNommeRien(requete)) {
    const l = await listeProduits(cadre.boutique.id, { q: motsUtiles(requete) ?? requete, approche: true }, "pertinence", 1, 24);
    if (l.total > 0) { liste = l; proche = true; }
  }
  const n = liste?.total ?? 0;
  const conseils = await lusConseils;
  const conseilsDabord = conseils.length > 0 && (n === 0 || elargie !== null || proche);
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
          {n === 0 && neDitQueLesSoldes(requete) ? t.recherche.pasDePromotion : proche ? t.recherche.resultatsProches(n, requete) : elargie ? t.recherche.resultatsElargis(n, requete, elargie) : n === 0 && conseils.length > 0 ? t.recherche.resultatsConseils(conseils.length, requete) : liste ? t.recherche.resultats(n, requete) : requete ? t.recherche.tropCourt : t.recherche.invite}
        </p>
        {requete.length >= 2 && (n > 1 || affine) ? (
          <nav className="recherche-tri" aria-label={t.catalogue.trier}>
            {([["pertinence", t.recherche.triPertinence], ["prix-asc", t.catalogue.tris.prixCroissant], ["prix-desc", t.catalogue.tris.prixDecroissant], ["nouveautes", t.catalogue.tris.nouveautes]] as const).map(([cle, libelle]) => (
              <Link key={cle} href={`/recherche?${new URLSearchParams({ q: requete, ...(cle !== "pertinence" ? { tri: cle } : {}), ...(enStock ? { stock: "1" } : {}) })}`}
                    aria-current={tri === cle ? "true" : undefined} scroll={false}>{libelle}</Link>
            ))}
            <Link href={`/recherche?${new URLSearchParams({ q: requete, ...(tri !== "pertinence" ? { tri } : {}), ...(enStock ? {} : { stock: "1" }) })}`}
                  aria-current={enStock ? "true" : undefined} className="recherche-tri-stock" scroll={false}>{t.catalogue.enStockSeulement}</Link>
          </nav>
        ) : null}
        {comprise ? (
          <div className="recherche-comprise">
            <span className="recherche-comprise-titre">{t.recherche.compris}</span>
            <ul>
              {comprise.comprise.morceaux.map((m) => (
                <li key={`${m.genre}-${m.libelle}`} data-genre={m.genre}>{m.libelle}</li>
              ))}
              {comprise.comprise.reste ? <li data-genre="texte">{t.recherche.reste(comprise.comprise.reste)}</li> : null}
            </ul>
            {comprise.ignores ? <p className="recherche-comprise-ignore">{t.recherche.ignores(comprise.ignores)}</p> : null}
            <Link className="lien-souligne" href={`/recherche?${new URLSearchParams({ q: requete, mot: "1" })}`}>
              {t.recherche.motPourMot(requete)}
            </Link>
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
        <RechercheVide cadre={cadre} requete={requete} />
      ) : null}
      {conseilsDabord ? null : <ConseilsLies conseils={conseils} gabarit={gabarit} titre={t.conseils.liesRecherche} id="recherche-conseils-titre" />}
    </Gabarit>
  );
}

/** Rien trouvé : les rayons garnis, d'un geste, et — si la boutique a
 *  WhatsApp — la question posée à la boutique, la recherche déjà écrite.
 *  « Voir le catalogue » seul laissait repartir les mains vides. */
function RechercheVide({ cadre, requete }: { cadre: Cadre; requete: string }) {
  // Les rayons qui ont des pièces, sous-rayons compris (comme le menu).
  const garnis = cadre.racines.filter((r) => descendance(cadre.categories, r.slug).some((c) => (c.nb_produits ?? 0) > 0));
  // « soldes » : rien à raccourcir, ni pièce à demander à la boutique.
  const soldes = neDitQueLesSoldes(requete);
  const whatsapp = soldes ? null : contactDe(cadre, t.recherche.demandeWhatsapp(cadre.boutique.nom, requete)).whatsapp;
  return (
    <div className="listing-vide recherche-vide">
      <p>{soldes ? t.recherche.pasDePromotionTexte : t.recherche.videTexte}</p>
      {garnis.length ? (
        <ul className="recherche-vide-rayons" role="list" aria-label={t.recherche.rayonsAria}>
          {garnis.map((r) => (
            <li key={r.slug}><Link href={`/categorie/${r.slug}`}>{champ(r, "nom")}</Link></li>
          ))}
        </ul>
      ) : null}
      <div className="recherche-vide-actions">
        <Link className="btn btn-second" href="/catalogue">{t.commun.voirLeCatalogue}</Link>
        {whatsapp ? (
          <a className="btn btn-second" href={whatsapp.href} target="_blank" rel="noopener noreferrer">{t.recherche.demanderWhatsapp}</a>
        ) : null}
      </div>
    </div>
  );
}
