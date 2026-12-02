import Link from "next/link";
import { Photo } from "./Photo";
import { EtatStock } from "./EtatStock";
import { AjoutRapide } from "./AjoutRapide";
import { AjoutCarte, MAX_CHOIX_CARTE, type ChoixCarte } from "./AjoutCarte";
import { BoutonFavori } from "./BoutonFavori";
import { BoutonComparer } from "./Comparaison";
import { PrixCarte } from "./PrixCarte";
import { NoteCarte } from "./NoteCarte";
import { couleurDeColoris } from "@/lib/coloris";
import { ColorisCarte } from "./ColorisCarte";
import { champ, t } from "@/lib/i18n";
import { cheminDeDeclinaison, photoSurvol, urlFichier, urlPhoto } from "@/lib/photos";
import { formatePrix } from "@/lib/prix";
import { valeurAvecUnite } from "@/lib/caracteristiques";
import { paliersDe } from "@/lib/paliers";
import {
  coloris as colorisDe,
  etatProduit,
  minimumVariante,
  prixDepuis,
  sePrecommande,
  stockTotal,
  valeursAxe,
  type Produit,
} from "@/lib/catalogue";
import type { CodeTheme } from "@/lib/theme";

/* ============================================================================
   CARTE PRODUIT — l'unité de toutes les grilles, une par gabarit.

   · ÉDITORIALE : la photo d'abord (4:5, la deuxième au survol), le nom et le
     prix en petit, les coloris en pastilles. Rien d'autre : l'image vend.
   · TECHNIQUE : la fiche en miniature — marque, nom, référence, stock CHIFFRÉ,
     prix TTC, et l'ajout direct quand il n'y a qu'une déclinaison.

   Tout ce qu'elle affiche est CALCULÉ depuis les variantes : prix le plus bas
   (jamais un champ d'affichage qui dérive), nombre de coloris et de tailles,
   état du stock. Aucun nombre n'est écrit à la main.
   ========================================================================== */

type Props = {
  produit: Produit;
  gabarit: CodeTheme;
  tailles?: string;
  /** Réglage `catalogue.afficher_prix_barres` de la boutique. */
  prixBarres?: boolean;
  /** Priorité de chargement : les premières cartes visibles seulement. */
  prioritaire?: boolean;
  /** Réglage `vitrine.prix_masques` d'un site vitrine : ni prix ni stock. */
  prixMasques?: boolean;
  /** Les choix des filtres de la liste (« ?taille=M ») : la fiche s'ouvre sur
   *  la déclinaison cherchée, pas sur la première en stock. */
  choix?: string;
};

/** Le plus fort écart prix barré / prix parmi les variantes, en %. */
function remise(produit: Produit): number | null {
  let meilleure = 0;
  for (const v of produit.variantes) {
    if (v.prix_barre_millimes && v.prix_barre_millimes > v.prix_millimes) {
      meilleure = Math.max(meilleure, Math.round((1 - v.prix_millimes / v.prix_barre_millimes) * 100));
    }
  }
  return meilleure > 0 ? meilleure : null;
}

/** Le pluriel d'un nom d'axe : « dimensions » (déjà au pluriel : tel quel),
 *  « coloris », « tailles de lit » (le premier mot), « niveaux », « métaux ». */
export function pluriel(nom: string): string {
  const [premier, ...reste] = nom.split(" ");
  const p = /[sxz]$/.test(premier) ? premier
    : /(eau|au|eu)$/.test(premier) ? `${premier}x`
      : /al$/.test(premier) ? premier.replace(/al$/, "aux")
        : `${premier}s`;
  return [p, ...reste].join(" ");
}

/** « 3 tailles · 2 versions » : les axes autres que la couleur, résumés. */
function declinaisons(produit: Produit): string[] {
  return produit.options
    .filter((axe) => axe.cle !== "couleur")
    .map((axe) => {
      const n = valeursAxe(produit, axe.cle).length;
      return n > 1 ? `${n} ${pluriel(champ(axe, "label").toLowerCase())}` : null;
    })
    .filter((d): d is string => d !== null);
}

/** Ce que le « + » de la photo propose (réglage catalogue.ajout_carte) :
 *  chaque déclinaison, nommée par ses valeurs dans l'ordre des axes, avec
 *  sa photo. Rien au-delà de huit — la fiche s'en charge. */
function choixCarte(produit: Produit): { axe: string | null; choix: ChoixCarte[] } | null {
  if (produit.variantes.length === 0 || produit.variantes.length > MAX_CHOIX_CARTE) return null;
  const axes = produit.options.filter((o) => produit.variantes.some((v) => v.options?.[o.cle]));
  const commune = produit.images.find((i) => i.variante_id === null)?.chemin ?? produit.images[0]?.chemin;
  const seuleCouleur = axes.length === 1 && axes[0].cle === "couleur";
  return {
    axe: axes.length ? axes.map((o) => champ(o, "label")).join(" · ") : null,
    choix: produit.variantes.map((v) => {
      const image = cheminDeDeclinaison(produit, v) ?? commune;
      return {
        varianteId: v.id,
        sku: v.sku,
        libelle: axes.map((o) => v.options?.[o.cle]).filter(Boolean).join(" · "),
        ...(seuleCouleur && v.options?.couleur ? { pastille: v.options.couleur } : {}),
        prixMillimes: v.prix_millimes,
        stock: v.stock,
        minimum: minimumVariante(v),
        ...(image ? { image } : {}),
      };
    }),
  };
}

export function CarteProduit(props: Props) {
  return props.gabarit === "technique" ? <CarteTechnique {...props} /> : <CarteEditoriale {...props} />;
}

function CarteEditoriale({ produit, tailles, prixBarres = false, prioritaire = false, prixMasques = false, choix = "" }: Props) {
  const prix = prixMasques ? null : prixDepuis(produit);
  const etat = prixMasques ? "en-stock" : etatProduit(produit);
  // Épuisé, mais un arrivage annoncé l'apporte : il se précommande.
  const precommande = etat === "rupture" && sePrecommande(produit);
  const couleurs = colorisDe(produit);
  const reduction = prixBarres && !prixMasques ? remise(produit) : null;
  const marqueur =
    precommande ? t.precommande.etat : etat === "rupture" ? t.stock.epuise : etat === "faible" ? t.stock.faible(stockTotal(produit)) : reduction ? `−${reduction} %` : null;
  const autres = declinaisons(produit);
  const ajout = choixCarte(produit);
  const paliers = paliersDe(produit.paliers);

  return (
    <div className="ed-carte">
    <Link className="ed-carte-lien" href={`/produit/${produit.slug}${choix}`}>
      <Photo
        photo={urlPhoto(produit)}
        survol={photoSurvol(produit)}
        ratio="var(--theme-ratio-carte)"
        tailles={tailles ?? "(min-width: 1100px) 24vw, (min-width: 700px) 32vw, 48vw"}
        prioritaire={prioritaire}
        nom={champ(produit, "nom")}
      >
        {marqueur ? <span className="ed-marqueur" data-etat={precommande ? "precommande" : etat}>{marqueur}</span> : null}
      </Photo>
      <span className="ed-carte-corps">
        {/* La marque (réglage catalogue.marque_carte : la feuille la montre). */}
        {produit.marque ? <span className="ed-carte-marque">{produit.marque}</span> : null}
        <span className="ed-carte-ligne">
          <h3 className="ed-carte-nom">{champ(produit, "nom")}</h3>
          {prix !== null ? <PrixCarte classe="ed-carte-prix" produitId={produit.id} variantes={produit.variantes} /> : null}
        </span>
        <NoteCarte note={produit.note} classe="ed-carte-note" />
        {couleurs.length === 1 || (couleurs.length === 0 && autres.length > 0) ? (
          <span className="ed-carte-detail">{[couleurs[0], ...autres].filter(Boolean).join(" · ")}</span>
        ) : null}
      </span>
    </Link>
    {/* Plusieurs couleurs : leurs pastilles, hors du lien — elles montrent la pièce dans leur couleur. */}
    {couleurs.length > 1 ? (
      <ColorisCarte reste={Math.max(0, couleurs.length - 5)} couleurs={couleurs.slice(0, 5).map((c) => {
        const v = produit.variantes.find((x) => x.options?.couleur === c && cheminDeDeclinaison(produit, x));
        const chemin = v ? cheminDeDeclinaison(produit, v) : undefined;
        return { nom: c, teinte: couleurDeColoris(c), ...(chemin ? { image: urlFichier(chemin) } : {}) };
      })} />
    ) : null}
    <BoutonFavori slug={produit.slug} nom={champ(produit, "nom")} className="carte-favori" />
    {ajout && !prixMasques ? (
      <AjoutCarte produitId={produit.id} slug={produit.slug} nom={champ(produit, "nom")} axe={ajout.axe} choix={ajout.choix}
        {...(paliers.length ? { paliers } : {})} />
    ) : null}
    </div>
  );
}

function CarteTechnique({ produit, tailles, prixBarres = false, prioritaire = false, prixMasques = false, choix = "" }: Props) {
  const prix = prixMasques ? null : prixDepuis(produit);
  const etat = etatProduit(produit);
  const restant = stockTotal(produit);
  const precommande = etat === "rupture" && sePrecommande(produit);
  const reduction = prixBarres && !prixMasques ? remise(produit) : null;
  const unique = produit.variantes.length === 1 ? produit.variantes[0] : null;
  const photo = urlPhoto(produit);
  const nom = champ(produit, "nom");
  const autres = declinaisons(produit);
  const couleurs = colorisDe(produit);
  const prixBarre = unique && prixBarres && unique.prix_barre_millimes ? unique.prix_barre_millimes : null;
  // Les caractéristiques que la boutique montre sur la carte (B9) : l'alimentation, la plateforme de batterie…
  const pastilles = (produit.caracteristiques ?? []).filter((c) => c.en_carte).slice(0, 3);

  return (
    <article className="te-carte">
      <Link className="te-carte-lien" href={`/produit/${produit.slug}${choix}`}>
        <Photo photo={photo} ratio="var(--theme-ratio-carte)" tailles={tailles ?? "(min-width: 1100px) 20vw, (min-width: 700px) 30vw, 48vw"} prioritaire={prioritaire}>
          {reduction ? <span className="te-remise">−{reduction} %</span> : null}
        </Photo>
        {produit.marque ? <span className="te-carte-marque">{produit.marque}</span> : null}
        <h3 className="te-carte-nom">{nom}</h3>
        <NoteCarte note={produit.note} classe="te-carte-note" />
        <span className="te-carte-ref">
          {unique ? (
            <>
              {t.produit.refCourte} <bdi>{unique.sku}</bdi>
            </>
          ) : (
            [couleurs.length > 1 ? t.catalogue.colorisN(couleurs.length) : null, ...autres].filter(Boolean).join(" · ") ||
            t.produit.declinaisons
          )}
        </span>
        {pastilles.length ? (
          <span className="te-pastilles">
            {pastilles.map((c) => <span key={c.cle} className="te-pastille">{valeurAvecUnite(c.valeur, c)}</span>)}
          </span>
        ) : null}
      </Link>
      <BoutonFavori slug={produit.slug} nom={nom} className="carte-favori" />
      <BoutonComparer slug={produit.slug} nom={nom} photo={produit.images[0]?.chemin ?? null} className="te-carte-comparer" />
      <div className="te-carte-bas">
        {prixMasques ? null : precommande ? <span className="etat etat-precommande">{t.precommande.etat}</span> : <EtatStock etat={etat} restant={restant} />}
        {prix !== null ? (
          <p className="te-carte-prix">
            <PrixCarte classe="prix-carte" produitId={produit.id} variantes={produit.variantes} fort ttc />
            {prixBarre ? <s className="prix-barre">{formatePrix(prixBarre)}</s> : null}
          </p>
        ) : null}
        {!prixMasques && unique && unique.stock > 0 && unique.stock >= minimumVariante(unique) ? (
          <AjoutRapide
            ligne={{
              varianteId: unique.id,
              produitSlug: produit.slug,
              sku: unique.sku,
              libelle: nom,
              // Des vis par dix : un clic en ajoute dix, le minimum.
              quantite: minimumVariante(unique),
              prixMillimesAjout: unique.prix_millimes,
              ...(produit.images[0]?.chemin ? { image: produit.images[0].chemin } : {}),
              ...(minimumVariante(unique) > 1 ? { quantiteMin: minimumVariante(unique) } : {}),
            }}
            stock={unique.stock}
            nom={nom}
            produitId={produit.id}
          />
        ) : (
          <Link className="btn btn-second btn-bloc te-carte-choisir" href={`/produit/${produit.slug}${choix}`} aria-label={`${t.produit.choisir} — ${nom}`}>
            {etat === "rupture" && !precommande ? t.produit.voir : t.produit.choisir}
          </Link>
        )}
      </div>
    </article>
  );
}
