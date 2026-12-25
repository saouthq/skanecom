import Link from "next/link";
import { CarteProduit } from "./CarteProduit";
import { FormulaireFiltres } from "./Filtres";
import { ordreNaturel, tranches } from "@/lib/ordre-valeurs";
import { FeuilleFiltres } from "./FeuilleFiltres";
import { SelecteurTri } from "./SelecteurTri";
import { Croix } from "./Icones";
import { champ, t } from "@/lib/i18n";
import { cheminFiltres, nombreFiltresActifs, puces, type Filtres } from "@/lib/filtres";
import type { Liste } from "@/lib/catalogue";
import { valeurAvecUnite } from "@/lib/caracteristiques";
import type { CodeTheme } from "@/lib/theme";

/** Le formulaire de filtres sans JavaScript, ouvert par « Filtrer » (popover HTML). */
const SANS_SCRIPT = "filtres-sans-script";

/* ============================================================================
   LE LISTING — partagé par « tout le catalogue » et par chaque rayon.

   La liste arrive filtrée, triée et paginée par la base
   (public.liste_produits) : tous les nombres affichés (compte de résultats,
   compteur par option, bornes de prix) en viennent.

   Deux dispositions :
   · ÉDITORIALE — la grille prend toute la largeur ; les filtres vivent dans
     un tiroir (« Filtrer »), comme chez les maisons de mode ;
   · TECHNIQUE — colonne de filtres permanente sur grand écran (on affine
     beaucoup : tension, conditionnement, dimension), tiroir sur téléphone.
   ========================================================================== */

export function Listing({
  boutiqueId,
  liste,
  filtres,
  base,
  corpus,
  avecRayons,
  gabarit,
  prixBarres = false,
  prixMasques = false,
  filtresRapides = false,
}: {
  boutiqueId: string;
  liste: Liste;
  filtres: Filtres;
  /** L'adresse de la liste sans filtres — cible des formulaires et des puces. */
  base: string;
  /** Nombre de produits de la liste sans aucun filtre (rayon ou catalogue). */
  corpus: number;
  avecRayons: boolean;
  gabarit: CodeTheme;
  prixBarres?: boolean;
  /** Réglage `vitrine.prix_masques` d'un site vitrine. */
  prixMasques?: boolean;
  /** Réglage `catalogue.filtres_rapides` : la pointure, la taille… en pastilles au-dessus de la grille. */
  filtresRapides?: boolean;
}) {
  let actifs = nombreFiltresActifs(filtres);
  const pages = Math.max(1, Math.ceil(liste.total / liste.par_page));
  let lesPuces = puces(base, filtres, {
    enStock: t.stock.enStock,
    prix: t.catalogue.prixEntre,
    valeur: (cle, v) => valeurAvecUnite(v, liste.facettes.axes.find((a) => a.cle === cle)),
  });
  // Une tranche cochée (« 1 300 à 1 700 W ») : une puce, un filtre — pas une par valeur.
  for (const axe of liste.facettes.axes) {
    const options = ordreNaturel(liste.facettes.options[axe.cle] ?? []);
    const choisies = filtres.options[axe.cle] ?? [];
    if (axe.type !== "nombre" || options.length <= 6 || choisies.length < 2) continue;
    const unite = (v: number) => valeurAvecUnite(String(v), axe);
    for (const tr of tranches(options)) {
      const valeurs = tr.options.map((o) => o.valeur);
      if (valeurs.length < 2 || !valeurs.every((v) => choisies.includes(v))) continue;
      const libelles = new Set(valeurs.map((v) => valeurAvecUnite(v, axe)));
      lesPuces = lesPuces.filter((pu) => !libelles.has(pu.libelle));
      const reste = choisies.filter((v) => !valeurs.includes(v));
      lesPuces.push({
        libelle: tr.premiere ? t.catalogue.trancheMoins(unite(tr.a)) : tr.derniere ? t.catalogue.tranchePlus(unite(tr.de)) : t.catalogue.trancheEntre(unite(tr.de), unite(tr.a)),
        url: cheminFiltres(base, { ...filtres, options: { ...filtres.options, [axe.cle]: reste }, page: 1 }),
      });
      actifs -= valeurs.length - 1;
    }
  }
  const technique = gabarit === "technique";
  // Les axes cochés suivent la cliente jusqu'à la fiche : filtrée sur « M »,
  // elle y arrive sur la taille M (SelectionVariante).
  const parametres = new URLSearchParams();
  for (const [cle, valeurs] of Object.entries(filtres.options)) for (const v of valeurs) parametres.append(cle, v);
  const choix = parametres.size ? `?${parametres}` : "";

  // Le filtre rapide (réglage catalogue.filtres_rapides, cartes éditoriales) : le premier axe de
  // mesure qui tient en une rangée — la pointure d'un soulier, la taille d'une valise.
  // Chaque pastille coche ou décoche sa valeur, comme dans la feuille des filtres.
  // Ni la couleur (elle a ses pastilles) ni la marque (elle a ses pages) : une mesure de la pièce.
  const COULEURS = ["couleur", "coloris", "teinte", "marque"];
  const clesAxes = [
    ...liste.facettes.axes.map((a) => a.cle).filter((c) => c in liste.facettes.options),
    ...Object.keys(liste.facettes.options).filter((c) => !liste.facettes.axes.some((a) => a.cle === c)),
  ];
  const cleRapide = !technique && filtresRapides
    ? clesAxes.find((c) => !COULEURS.includes(c) && liste.facettes.options[c].length >= 2 && liste.facettes.options[c].length <= 16)
    : undefined;
  const axeRapide = cleRapide ? liste.facettes.axes.find((a) => a.cle === cleRapide) : undefined;
  // Son nom, comme dans la feuille des filtres (dont le module est réservé au navigateur).
  const rapide = cleRapide ? {
    cle: cleRapide, axe: axeRapide,
    nom: (axeRapide && champ(axeRapide, "label")) || t.catalogue.axes[cleRapide] || cleRapide.charAt(0).toUpperCase() + cleRapide.slice(1).replace(/_/g, " "),
  } : undefined;

  // `avecCompte` : « Voir les 12 résultats » sur le bouton. Pas sans script : le
  // nombre ne suit pas les cases cochées avant l'envoi.
  const formulaire = (prefixe: string, avecCompte = true) => (
    <FormulaireFiltres boutiqueId={boutiqueId} base={base} facettes={prixMasques ? { ...liste.facettes, prix: null } : liste.facettes} valeurs={filtres} prefixe={prefixe} avecRayons={avecRayons} resultats={avecCompte ? liste.total : undefined} />
  );

  /* Rien à filtrer : la boutique (ou le rayon) n'a encore aucune pièce
     publiée. Ni filtres ni tri — parler de filtres serait faux. */
  if (corpus === 0) {
    return (
      <div className="listing-vide">
        <h2>{t.accueil.selectionVideTitre}</h2>
        <p>{t.accueil.selectionVide}</p>
      </div>
    );
  }

  return (
    <div className={technique ? "te-listing" : "ed-listing"}>
      {technique ? (
        <aside className="te-filtres cache-mobile" aria-label={t.catalogue.filtres}>
          <p className="te-filtres-titre">{t.catalogue.affiner}</p>
          {formulaire("bureau")}
        </aside>
      ) : null}

      <section className="listing-corps" aria-label={t.catalogue.compte(liste.total, corpus)}>
        <div className="listing-outils">
          <FeuilleFiltres actifs={actifs} className={technique ? "cache-desktop" : undefined} sansScript={SANS_SCRIPT}>
            {formulaire("feuille")}
          </FeuilleFiltres>
          <p className="compte" aria-live="polite">
            {t.catalogue.compte(liste.total, corpus)}
          </p>
          <SelecteurTri base={base} valeurs={filtres} />
        </div>

        {/* Sans JavaScript, le tiroir n'existe pas (Tiroir.tsx ne rend rien
            côté serveur) : le même formulaire est rendu ici, en popover HTML,
            que le bouton « Filtrer » ouvre sans script. Un navigateur sans
            popover le montre dans la page. Avec JavaScript, le navigateur n'y
            lit que du texte et React ne l'hydrate pas. Hors de .listing-outils,
            dont les règles visent tout formulaire. */}
        <noscript>
          <div
            id={SANS_SCRIPT}
            popover="auto"
            role="dialog"
            aria-labelledby={`${SANS_SCRIPT}-titre`}
            className={`feuille-sans-script tiroir-filtres${technique ? " cache-desktop" : ""}`}
          >
            <div className="tiroir-tete">
              <h2 id={`${SANS_SCRIPT}-titre`} className="tiroir-titre">{t.catalogue.filtres}</h2>
              <button type="button" className="icone-btn" popoverTarget={SANS_SCRIPT} popoverTargetAction="hide" aria-label={t.catalogue.fermer}>
                <Croix taille={18} />
              </button>
            </div>
            <div className="tiroir-corps">{formulaire("sans-script", false)}</div>
          </div>
        </noscript>

        {rapide ? (
          <div className="filtres-rapides" role="group" aria-label={rapide.nom}>
            <span className="filtres-rapides-nom">{rapide.nom}</span>
            <ul>
              {ordreNaturel(liste.facettes.options[rapide.cle] ?? []).map((o) => {
                const choisies = filtres.options[rapide.cle] ?? [];
                const actif = choisies.includes(o.valeur);
                const suivantes = actif ? choisies.filter((v) => v !== o.valeur) : [...choisies, o.valeur];
                return (
                  <li key={o.valeur}>
                    <Link className="filtre-rapide" aria-current={actif ? "true" : undefined} scroll={false}
                      href={cheminFiltres(base, { ...filtres, options: { ...filtres.options, [rapide.cle]: suivantes }, page: 1 })}>
                      {valeurAvecUnite(o.valeur, rapide.axe)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {lesPuces.length > 0 ? (
          <div className="puces listing-puces">
            {lesPuces.map((p) => (
              <Link key={p.url + p.libelle} className="puce" href={p.url} scroll={false} aria-label={t.catalogue.retirerLeFiltre(p.libelle)}>
                {p.libelle}
                <Croix taille={12} />
              </Link>
            ))}
            <Link className="btn-lien legende" href={base} scroll={false}>
              {t.catalogue.toutEffacer}
            </Link>
          </div>
        ) : null}

        {liste.produits.length > 0 ? (
          <>
            <h2 className="sr-only">{t.catalogue.grilleTitre}</h2>
            <div className={technique ? "te-grille" : "ed-grille"}>
              {liste.produits.map((p, i) => (
                <CarteProduit key={p.id} produit={p} gabarit={gabarit} prixBarres={prixBarres} prixMasques={prixMasques} prioritaire={i < 4} choix={choix} />
              ))}
            </div>

            {pages > 1 ? (
              <nav className="pagination" aria-label={t.catalogue.pageSur(liste.page, pages)}>
                {liste.page > 1 ? (
                  <Link className="btn btn-second" rel="prev" href={cheminFiltres(base, { ...filtres, page: liste.page - 1 })}>
                    {t.catalogue.precedente}
                  </Link>
                ) : null}
                <span className="legende">{t.catalogue.pageSur(liste.page, pages)}</span>
                {liste.page < pages ? (
                  <Link className="btn btn-second" rel="next" href={cheminFiltres(base, { ...filtres, page: liste.page + 1 })}>
                    {t.catalogue.suivante}
                  </Link>
                ) : null}
              </nav>
            ) : actifs > 0 ? (
              <div className="listing-fin">
                <p className="legende">{t.catalogue.tousAffiches(liste.total)}</p>
                <Link className="btn btn-second" href={base}>
                  {t.catalogue.retirerEtVoirTout(corpus)}
                </Link>
              </div>
            ) : null}
          </>
        ) : (
          <div className="listing-vide">
            <h2>{t.catalogue.videTitre}</h2>
            <p>{t.catalogue.videTexte}</p>
            <Link className="btn btn-primaire" href={base}>
              {t.catalogue.retirerLesFiltres}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
