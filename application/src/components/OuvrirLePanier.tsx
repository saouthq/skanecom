"use client";

import { useEffect } from "react";
import Image from "@/components/ImageFichier";
import Link from "next/link";
import { Fleche, Panier as IconePanier } from "./Icones";
import { Prix } from "./Prix";
import { LigneChangee, LigneManque, useManques } from "./ManquesPanier";
import { ouvrePanier, retireDuPanier, usePanierLu } from "@/lib/panier";
import { nombreArticles, PANIER_VIDE, totalLigne } from "@/lib/panier-contrat";
import { manqueDe } from "@/lib/panier-manques";
import { usePanierPro } from "@/lib/prix-pro";
import { urlFichier } from "@/lib/photos";
import { t } from "@/lib/i18n";

/* ============================================================================
   L'ADRESSE /panier — le panier vit dans un tiroir de l'en-tête ; qui tape
   l'adresse, suit un lien partagé ou y revient par l'historique le voit
   s'ouvrir. Derrière, la page n'est plus un relais (« il s'ouvre sur le
   côté ») mais le panier lui-même, en lecture : les pièces, puis
   « Commander » — le tiroir refermé, on n'est pas devant une page vide
   (revue de Luna n° 2, G8). Les quantités se changent dans le tiroir ; le
   total exact (lots, livraison) est celui du tiroir et du tunnel.
   ========================================================================== */

export function OuvrirLePanier() {
  // Après le montage de l'en-tête : son tiroir écoute alors l'ouverture.
  useEffect(() => {
    const id = window.setTimeout(ouvrePanier, 0);
    return () => window.clearTimeout(id);
  }, []);
  const garde = usePanierLu();
  // Aux prix de qui le regarde, et du jour : la page disait le prix public à un pro, et l'ancien prix d'un article
  // dont la promotion était finie (alpha, clients N073, N076).
  const { panier: vu } = usePanierPro(garde ?? PANIER_VIDE);
  const panier = garde ? vu : null;
  const manques = useManques(vu.lignes, garde !== null);
  // Avant la lecture du navigateur : rien d'inventé, la place gardée.
  if (!panier) return <div className="panier-page" aria-busy="true" />;
  const n = nombreArticles(panier);

  if (panier.lignes.length === 0) {
    return (
      <div className="panier-page">
        <div className="panier-vide">
          <span className="panier-vide-icone" aria-hidden="true"><IconePanier taille={26} /></span>
          <p>{t.panier.vide}</p>
          <p className="legende">{t.panier.videTexte}</p>
        </div>
        <div className="panier-page-gestes">
          <Link className="btn btn-primaire" href="/catalogue">{t.panier.voirCatalogue}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="panier-page">
      <p className="panier-page-compte">{t.panier.titreCompte(n)}</p>
      <ul className="panier-lignes panier-page-lignes">
        {panier.lignes.map((ligne) => {
          const manque = manqueDe(ligne, manques);
          return (
          <li key={ligne.varianteId} className="panier-ligne">
            <Link href={`/produit/${ligne.produitSlug}`} className="panier-vignette" tabIndex={-1} aria-hidden="true">
              {ligne.image ? (
                <Image src={urlFichier(ligne.image)} alt="" fill sizes="96px" />
              ) : (
                <span className="panier-vignette-attente">{ligne.libelle.trim().charAt(0)}</span>
              )}
            </Link>
            <div className="panier-ligne-corps">
              <div className="panier-ligne-tete">
                <Link href={`/produit/${ligne.produitSlug}`} className="panier-libelle">{ligne.libelle}</Link>
                <span className="panier-ligne-prix"><Prix millimes={totalLigne(ligne).total} /></span>
              </div>
              <p className="legende tabular-nums">
                {ligne.sku}
                <span> · {t.panier.quantiteCourte(ligne.quantite)}</span>
                {ligne.auPrixPro ? <span> · {t.pro.prixPro}</span> : null}
              </p>
              <LigneChangee ligne={ligne} manque={Boolean(manque)} />
              {manque ? <LigneManque ligne={ligne} manque={manque} onRetirer={() => retireDuPanier(ligne.varianteId)} /> : null}
            </div>
          </li>
          );
        })}
      </ul>
      <div className="panier-page-gestes">
        <Link href="/commande" className="btn btn-primaire">
          {t.panier.commander}
          <Fleche taille={16} className="icone-fleche rtl:-scale-x-100" />
        </Link>
        <button type="button" className="btn btn-second" onClick={ouvrePanier}>{t.panier.modifier}</button>
        <Link className="btn btn-lien" href="/catalogue">{t.panier.continuer}</Link>
      </div>
    </div>
  );
}
