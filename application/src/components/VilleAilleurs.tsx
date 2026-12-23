"use client";
import { villeAilleurs } from "@/lib/commande";
import { t } from "@/lib/i18n";

/** « Kairouan » avec le gouvernorat de Tunis (alpha, clients N055) : sous le gouvernorat, ce qui cloche et le
 *  bon d'un geste. Rien n'est refusé : une rue de Sfax porte peut-être le nom d'une autre ville. */
export default function VilleAilleurs({ ville, gouvernorat, gouvernorats, onChoisir }: {
  ville: string;
  gouvernorat: string;
  gouvernorats: { code: string; nom: string }[];
  onChoisir: (code: string) => void;
}) {
  const bon = villeAilleurs(ville, gouvernorat, gouvernorats);
  const choisi = gouvernorats.find((g) => g.code === gouvernorat)?.nom;
  return (
    <div className="ville-ailleurs" role="status">
      {bon && choisi ? (
        <>
          <p>{t.commande.villeAilleurs(ville.trim(), choisi)}</p>
          <button type="button" className="btn-lien" onClick={() => onChoisir(bon.code)}>{t.commande.villeChoisir(bon.nom)}</button>
        </>
      ) : null}
    </div>
  );
}
