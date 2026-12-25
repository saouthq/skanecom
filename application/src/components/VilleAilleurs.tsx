"use client";
import { useEffect, useRef, useState } from "react";
import { cleVille, villeAilleurs } from "@/lib/commande";
import { t } from "@/lib/i18n";

type Gouvernorat = { code: string; nom: string };

/** « Monastir, Tunis » : dit sous le gouvernorat, et demandé une fois au moment d'envoyer (alpha, clients N082 : l'adresse
 *  corrigée passait sans question, 3 dinars de plus). Envoyée de nouveau telle quelle, ou « Garder Tunis » : c'est oui. */
export function useVilleAilleurs(ville: string, gouvernorat: string, gouvernorats: Gouvernorat[]) {
  const [demandee, setDemandee] = useState<{ cle: string; gardee: boolean } | null>(null);
  const cle = cleVille(ville, gouvernorat);
  return {
    /** À l'envoi. Vrai : on s'arrête, la question prend le focus. */
    arrete: (): boolean => {
      if (demandee?.cle === cle || !villeAilleurs(ville, gouvernorat, gouvernorats)) return false;
      setDemandee({ cle, gardee: false });
      return true;
    },
    demande: demandee?.cle === cle && !demandee.gardee,
    garde: () => setDemandee({ cle, gardee: true }),
  };
}

/** « Kairouan » avec le gouvernorat de Tunis (alpha, clients N055) : sous le gouvernorat, ce qui cloche et le
 *  bon d'un geste. Rien n'est refusé : une rue de Sfax porte peut-être le nom d'une autre ville.
 *  `question` : on a envoyé quand même, il faut choisir (useVilleAilleurs). */
export default function VilleAilleurs({ ville, gouvernorat, gouvernorats, onChoisir, question, onGarder }: {
  ville: string;
  gouvernorat: string;
  gouvernorats: Gouvernorat[];
  onChoisir: (code: string) => void;
  question?: ReturnType<typeof useVilleAilleurs>;
  onGarder?: () => void;
}) {
  const bon = villeAilleurs(ville, gouvernorat, gouvernorats);
  const choisi = gouvernorats.find((g) => g.code === gouvernorat)?.nom;
  const bouton = useRef<HTMLButtonElement>(null);
  const demande = Boolean(question?.demande && bon);
  useEffect(() => {
    if (!demande) return;
    bouton.current?.scrollIntoView({ block: "center" });
    bouton.current?.focus({ preventScroll: true });
  }, [demande]);
  return (
    <div className="ville-ailleurs" role="status" data-demande={demande || undefined}>
      {bon && choisi ? (
        <>
          <p>{t.commande.villeAilleurs(ville.trim(), choisi)}{demande ? ` ${t.commande.villeAilleursAide}` : ""}</p>
          <button ref={bouton} type="button" className={demande ? "btn btn-second" : "btn-lien"} onClick={() => onChoisir(bon.code)}>{t.commande.villeChoisir(bon.nom)}</button>
          {demande ? <button type="button" className="btn-lien" onClick={() => { question?.garde(); onGarder?.(); }}>{t.commande.villeGarder(choisi)}</button> : null}
        </>
      ) : null}
    </div>
  );
}
