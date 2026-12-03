"use client";

import { couleurDeColoris } from "@/lib/coloris";
import { formatePrix } from "@/lib/prix";
import { prixApplique as prixDe, type PrixPro } from "@/lib/prix-pro";
import { champ, t } from "@/lib/i18n";
import { jourPrevu, precommandeDe, stockPourValeur, valeursAxe, type Produit } from "@/lib/catalogue";

/* ============================================================================
   LES AXES D'UNE DÉCLINAISON — taille, couleur, contenance : un bouton par
   valeur, la couleur en pastille. Partagés par le bloc d'achat de la fiche
   (FicheAchat) et la page de vente (VenteMonoproduit).

   Une valeur entièrement épuisée reste visible, barrée et inactive (la
   masquer ferait croire qu'elle n'existe pas) ; avec « Prévenez-moi de son
   retour », elle reste choisissable — et aussi quand un arrivage annoncé
   l'apporte (réglage catalogue.precommandes) : elle se précommande. Le prix
   par valeur ne s'affiche que sur l'axe qui le fait varier.
   ========================================================================== */

export function AxesDeclinaison({ produit, choix, setChoix, prixPros, prevenirRetour, aChoisir = [], surChoix, manque = null }: {
  produit: Produit;
  choix: Record<string, string>;
  setChoix: (maj: (c: Record<string, string>) => Record<string, string>) => void;
  prixPros: PrixPro;
  prevenirRetour: boolean;
  /** Les axes (taille, pointure) qu'aucun bouton ne montre choisi tant que le client n'y a pas touché. */
  aChoisir?: string[];
  surChoix?: (cle: string) => void;
  /** L'axe à choisir que « Ajouter » a réclamé : son message, sous lui. */
  manque?: string | null;
}) {
  /* Les valeurs entièrement épuisées d'un axe : barrées, jamais cachées. */
  const epuisees = (cle: string) => valeursAxe(produit, cle).filter((v) => stockPourValeur(produit, cle, v) === 0);
  /* Parmi elles, celles qu'un arrivage apporte : la date la plus proche. */
  const precommande = (cle: string, valeur: string) =>
    produit.variantes
      .filter((v) => v.options?.[cle] === valeur)
      .map((v) => precommandeDe(v)?.date_prevue)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;

  /* Un choix qui ne mène à aucune déclinaison (la cabine choisie, puis la Soute M dont la seule
     taille est 66 cm) : la valeur touchée est gardée, les autres axes prennent la déclinaison la plus
     proche — celle qui garde le plus des choix en cours, en stock d'abord. Jamais un bouton
     « Ajouter » éteint sans qu'on sache pourquoi. */
  const choisir = (cle: string, valeur: string) => setChoix((c) => {
    const voulu = { ...c, [cle]: valeur };
    const existe = produit.variantes.some((v) => produit.options.every((o) => !voulu[o.cle] || v.options?.[o.cle] === voulu[o.cle]));
    if (existe) return voulu;
    const candidates = produit.variantes.filter((v) => v.options?.[cle] === valeur);
    if (candidates.length === 0) return voulu;
    const note = (v: (typeof candidates)[number]) =>
      produit.options.filter((o) => o.cle !== cle && v.options?.[o.cle] === c[o.cle]).length * 2 + (v.stock > 0 ? 1 : 0);
    const meilleure = [...candidates].sort((a, b) => note(b) - note(a))[0];
    return { ...voulu, ...Object.fromEntries(produit.options.map((o) => [o.cle, meilleure.options?.[o.cle] ?? voulu[o.cle]])) };
  });
  /* Les valeurs d'un axe qui existent avec les choix des axes AU-DESSUS (le format choisi : ses
     seules tailles). La couleur garde toutes les siennes : une teinte d'une autre taille se voit,
     et la toucher change la taille. */
  const compatibles = (rang: number, cle: string) => {
    const avant = produit.options.slice(0, rang).filter((o) => choix[o.cle]);
    return valeursAxe(produit, cle).filter((valeur) => produit.variantes.some((v) =>
      v.options?.[cle] === valeur && avant.every((o) => v.options?.[o.cle] === choix[o.cle])));
  };

  return produit.options.map((axe, rang) => {
    const toutes = valeursAxe(produit, axe.cle);
    const filtrees = axe.cle === "couleur" ? toutes : compatibles(rang, axe.cle);
    const valeurs = filtrees.length ? filtrees : toutes;
    const epuiseesAxe = epuisees(axe.cle).filter((v) => valeurs.includes(v));
    const aPrecommander = epuiseesAxe.filter((v) => precommande(axe.cle, v));
    const horsStock = epuiseesAxe.filter((v) => !aPrecommander.includes(v));
    const estCouleur = axe.cle === "couleur";

    /* Le prix par valeur, quand c'est CET axe qui le fait varier (une
       valise de 75 cm ne coûte pas celui d'une 55). Sur un axe qui ne
       change rien au prix (la couleur), on n'affiche rien. Le prix dit est
       celui de la déclinaison qu'on obtiendrait avec les autres choix
       gardés (la cabine noire, si le noir est choisi) — sinon le plus bas
       de la valeur : jamais un prix qu'on ne paiera pas. */
    const prixParValeur = new Map<string, number>();
    for (const valeur of valeurs) {
      const cible: Record<string, string | undefined> = { ...choix, [axe.cle]: valeur };
      const exacte = produit.variantes.find((v) => produit.options.every((o) => v.options?.[o.cle] === cible[o.cle]));
      if (exacte) { prixParValeur.set(valeur, prixDe(prixPros, exacte)); continue; }
      const prix = produit.variantes.filter((v) => v.options?.[axe.cle] === valeur).map((v) => prixDe(prixPros, v));
      if (prix.length > 0) prixParValeur.set(valeur, Math.min(...prix));
    }
    const axeFaitVarierLePrix = new Set(prixParValeur.values()).size > 1;

    return (
      <fieldset className="axe" key={axe.cle}>
        <legend>
          <span>{champ(axe, "label")}</span>
          <span className="choisi">{aChoisir.includes(axe.cle) ? "" : choix[axe.cle]}</span>
        </legend>
        <div className={estCouleur ? "valeurs valeurs-couleur" : "valeurs"} data-a-choisir={aChoisir.includes(axe.cle) ? "" : undefined}
             data-manque={manque === axe.cle ? "" : undefined} id={`axe-${axe.cle}`}>
          {valeurs.map((valeur) => {
            const epuise = horsStock.includes(valeur);
            const enPrecommande = aPrecommander.includes(valeur);
            return (
              <button
                key={valeur}
                type="button"
                className={estCouleur ? "valeur valeur-couleur" : "valeur"}
                aria-pressed={!aChoisir.includes(axe.cle) && choix[axe.cle] === valeur}
                aria-label={estCouleur ? valeur : undefined}
                title={estCouleur ? valeur : undefined}
                disabled={epuise && !prevenirRetour}
                data-epuise={epuise && prevenirRetour ? "" : undefined}
                data-precommande={enPrecommande ? "" : undefined}
                onClick={() => { choisir(axe.cle, valeur); surChoix?.(axe.cle); }}
              >
                {estCouleur ? (
                  <i style={{ background: couleurDeColoris(valeur) }} aria-hidden="true" />
                ) : (
                  <>
                    <span>{valeur}</span>
                    {axeFaitVarierLePrix ? <span className="prix-option">{formatePrix(prixParValeur.get(valeur) ?? 0)}</span> : null}
                  </>
                )}
              </button>
            );
          })}
        </div>
        {manque === axe.cle ? <p className="axe-manque" role="alert">{t.produit.choisirAxe(champ(axe, "label").toLowerCase())}</p> : null}
        {/* Une phrase par date d'arrivée : deux arrivages, deux dates dites. */}
        {[...new Set(aPrecommander.map((v) => precommande(axe.cle, v)!))].sort().map((date) => (
          <p key={date} className="legende axe-note axe-note-precommande">
            {t.precommande.valeurs(aPrecommander.filter((v) => precommande(axe.cle, v) === date).join(", "), jourPrevu(date))}
          </p>
        ))}
        {horsStock.length > 0 ? (
          <p className="legende axe-note">
            {prevenirRetour ? t.alerte.ruptureExpliquee(horsStock.join(", ")) : t.produit.ruptureExpliquee(horsStock.join(", "))}
          </p>
        ) : null}
      </fieldset>
    );
  });
}
