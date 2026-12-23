"use client";

import { Icone } from "./Icone";
import { enNombre } from "@/lib/gestion/mots";

/* ============================================================================
   LA SUITE D'UNE LONGUE LISTE DE SAISIE — un inventaire, un transfert, une
   réception sur 3 000 articles : l'écran dessinait trois mille lignes et leurs
   champs, 6 à 12 secondes avant le premier geste (alpha, Mourad N058). Il en
   dessine soixante ; le reste se cherche par son nom, se scanne, ou s'ajoute
   d'un clic. Ce qui est saisi part toujours, affiché ou non.
   ========================================================================== */

/** Combien d'articles d'un coup ; un rayon ordinaire tient entier. */
export const PAS_DE_LISTE = 60;

export function Suite({ reste, quoi, onSuite }: { /** Combien n'en sont pas encore affichés. */ reste: number; quoi: [string, string]; onSuite: () => void }) {
  if (reste <= 0) return null;
  const n = Math.min(reste, PAS_DE_LISTE);
  return (
    <div className="suite-liste">
      <button type="button" className="btn btn-second" onClick={onSuite}>
        <Icone nom="bas" taille={15} /> Afficher {n > 1 ? `les ${n} ${quoi[1]} suivants` : `l'${quoi[0]} suivant`}
      </button>
      <span className="discret">{reste > n ? `${enNombre(reste)} encore : cherchez par nom, c'est plus rapide.` : "Puis la liste est complète."}</span>
    </div>
  );
}
