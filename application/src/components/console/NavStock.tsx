import Link from "next/link";
import { Icone, type NomIcone } from "./Icone";

/* ============================================================================
   LES ÉCRANS DU STOCK, EN ONGLETS — la vue d'ensemble (ce qu'il faut
   commander, ce qui dort), tout le stock article par article, les arrivages
   du fournisseur, l'inventaire, les lieux (réglage stock.lieux), le journal.
   Les mêmes onglets en tête de chacun : on passe de l'un à l'autre sans
   revenir en arrière, et au téléphone la rangée défile d'un doigt.
   ========================================================================== */

export type OngletStock = "apercu" | "etat" | "arrivages" | "inventaire" | "lieux" | "journal";

export function NavStock({ slug, actif, lieux = false, saisie = true }: {
  slug: string; actif: OngletStock;
  /** Plusieurs lieux de stock (réglage allumé) : l'onglet « Lieux » paraît. */
  lieux?: boolean;
  /** Propriétaire, administrateur, préparation : ceux qui reçoivent et comptent. */
  saisie?: boolean;
}) {
  const base = `/gestion/${slug}`;
  const onglets: { cle: OngletStock; libelle: string; href: string; icone: NomIcone }[] = [
    { cle: "apercu", libelle: "Vue d'ensemble", href: `${base}/stock`, icone: "jauge" },
    { cle: "etat", libelle: "Tout le stock", href: `${base}/stock/etat`, icone: "colis" },
    ...(saisie ? [
      { cle: "arrivages" as const, libelle: "Arrivages", href: `${base}/produits/arrivages`, icone: "camion" as const },
      { cle: "inventaire" as const, libelle: "Inventaire", href: `${base}/stock/inventaire`, icone: "coche" as const },
    ] : []),
    ...(lieux ? [{ cle: "lieux" as const, libelle: "Lieux", href: `${base}/stock/lieux`, icone: "lieu" as const }] : []),
    { cle: "journal", libelle: "Journal", href: `${base}/stock/journal`, icone: "journal" },
  ];
  return (
    <nav className="onglets st-nav" aria-label="Les écrans du stock">
      {onglets.map((o) => (
        <Link key={o.cle} href={o.href} aria-current={o.cle === actif ? "page" : undefined}>
          <Icone nom={o.icone} taille={15} /> {o.libelle}
        </Link>
      ))}
    </nav>
  );
}
