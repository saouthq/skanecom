"use client";

import { useEffect, useRef, useState } from "react";
import { Croix } from "./Icones";
import { nomPour, reduire } from "@/lib/reduire-photo";
import { t } from "@/lib/i18n";

/* ============================================================================
   DES PHOTOS JOINTES — à un avis (DonnerAvis.tsx), au signalement d'un défaut
   (Compte.tsx) : trois au plus, vues avant l'envoi et retirables. Réduites
   dans le navigateur, elles partent juste après ce qu'elles accompagnent ; si
   l'une n'arrive pas, l'avis ou la demande reste, et le message le dit.
   ========================================================================== */

export const PHOTOS_MAX = 3;

/** Une photo choisie, avec l'adresse de son aperçu (révoquée au retrait). */
export type Choisie = { fichier: File; apercu: string };
export type EnvoiPhotos = { photos: number; erreur: string | null };

export function usePhotosJointes() {
  const [choisies, setChoisies] = useState<Choisie[]>([]);
  // Les aperçus vivent le temps du formulaire.
  const vues = useRef<Choisie[]>([]);
  useEffect(() => { vues.current = choisies; }, [choisies]);
  useEffect(() => () => vues.current.forEach((c) => URL.revokeObjectURL(c.apercu)), []);
  return { choisies, setChoisies };
}

/** Les envoie vers `adresse`, rattachées à ce que nomme `cle` (« avis_id », « sav_id »). */
export async function envoyerPhotos(adresse: string, cle: string, id: string, choisies: Choisie[]): Promise<EnvoiPhotos> {
  const f = new FormData();
  f.set(cle, id);
  for (const c of choisies) {
    const blob = await reduire(c.fichier, 1600);
    f.append("photos", blob, nomPour(c.fichier, blob));
  }
  try {
    const r = await fetch(adresse, { method: "POST", body: f });
    const rep = (await r.json().catch(() => null)) as { passees?: number; erreur?: string | null } | null;
    return { photos: rep?.passees ?? 0, erreur: rep ? (rep.erreur ?? null) : t.avis.photosErreur };
  } catch {
    return { photos: 0, erreur: t.avis.photosErreur };
  }
}

export function PhotosJointes({ id, titre, aide, choisies, setChoisies }: {
  id: string; titre: string; aide: string; choisies: Choisie[]; setChoisies: React.Dispatch<React.SetStateAction<Choisie[]>>;
}) {
  const entree = useRef<HTMLInputElement>(null);
  function ajoute(liste: FileList | null) {
    const nouvelles = [...(liste ?? [])]
      .filter((f) => f.type.startsWith("image/") || f.type === "")
      .slice(0, PHOTOS_MAX - choisies.length)
      .map((fichier) => ({ fichier, apercu: URL.createObjectURL(fichier) }));
    if (nouvelles.length) setChoisies((c) => [...c, ...nouvelles]);
    if (entree.current) entree.current.value = "";
  }
  function retire(i: number) {
    URL.revokeObjectURL(choisies[i].apercu);
    setChoisies((c) => c.filter((_, j) => j !== i));
  }
  return (
    <div className="avis-depot">
      <span className="avis-depot-titre" id={`${id}-photos`}>{titre} <span className="legende">({aide})</span></span>
      <ul className="avis-depot-liste" role="list" aria-labelledby={`${id}-photos`}>
        {choisies.map((c, i) => (
          <li key={c.apercu} className="avis-depot-apercu">
            {/* eslint-disable-next-line @next/next/no-img-element -- un aperçu local (blob:), pas une image du site */}
            <img src={c.apercu} alt={t.avis.photoChoisie(i + 1)} />
            <button type="button" className="avis-depot-retirer" aria-label={t.avis.retirerPhoto(i + 1)} onClick={() => retire(i)}>
              <Croix taille={14} />
            </button>
          </li>
        ))}
        {choisies.length < PHOTOS_MAX ? (
          <li>
            <label className="avis-depot-ajout">
              <input ref={entree} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => ajoute(e.target.files)} />
              <span aria-hidden="true">＋</span>
              {t.avis.ajouterPhoto}
            </label>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
