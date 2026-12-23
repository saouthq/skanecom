"use client";

import { useEffect, useRef, useState } from "react";
import { Icone } from "./Icone";
import { PhotoRedressee } from "./PhotoRedressee";

/* ============================================================================
   LA PHOTO D'ABORD (nouveau produit) — au téléphone, c'est ce qu'on a déjà :
   une grande zone à toucher (la galerie), un bouton pour la prendre tout de
   suite, et l'image choisie se voit. Avant, le champ arrivait en septième et
   disait « Choose File / No file chosen ».

   Un seul champ part (`name`) : la photo prise par l'appareil y est posée.
   ========================================================================== */

export function ZonePhoto({ id, name, aideId }: { id: string; name: string; aideId?: string }) {
  const racine = useRef<HTMLDivElement>(null);
  const appareil = useRef<HTMLInputElement>(null);
  const [vue, setVue] = useState<string | null>(null);
  const [lisible, setLisible] = useState(true);
  useEffect(() => () => { if (vue) URL.revokeObjectURL(vue); }, [vue]);

  const champ = () => racine.current?.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? null;
  const montre = (f: File | null | undefined) => { setLisible(true); setVue(f ? URL.createObjectURL(f) : null); };
  const pose = (f: File | undefined) => {
    const c = champ();
    if (!f || !c) return;
    const t = new DataTransfer();
    t.items.add(f);
    c.files = t.files;
    c.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const retire = () => { const c = champ(); if (c) c.value = ""; montre(null); c?.focus(); };

  return (
    <div className="zp" ref={racine} data-choisie={vue ? "" : undefined}>
      <div className="zp-zone">
        <PhotoRedressee id={id} name={name} className="cf-entree" aideId={aideId} surChoix={montre} />
        {vue && lisible ? (
          /* L'image du téléphone, pas encore envoyée : rien à optimiser. */
          // eslint-disable-next-line @next/next/no-img-element
          <img src={vue} alt="La photo choisie" className="zp-image" onError={() => setLisible(false)} />
        ) : (
          <span className="zp-invite">
            <span className="cf-icone" aria-hidden="true"><Icone nom="photo" taille={20} /></span>
            <strong>{vue ? "Photo choisie" : "Ajouter une photo"}</strong>
            <span className="zp-au-doigt">{vue ? "Touchez pour en choisir une autre" : "Touchez pour la choisir dans votre galerie"}</span>
            {/* À la souris : ni galerie ni appareil photo ; le champ couvre la zone, une photo glissée dessus est prise. */}
            <span className="zp-a-la-souris">{vue ? "Cliquez pour en choisir une autre" : "Cliquez pour la choisir, ou glissez-la ici"}</span>
          </span>
        )}
      </div>
      <div className="zp-gestes">
        <label className="btn btn-second btn-petit zp-appareil">
          <Icone nom="photo" taille={14} /> {vue ? "La reprendre" : "Prendre la photo"}
          <input ref={appareil} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
                 onChange={(e) => { pose(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
        </label>
        {vue ? <button type="button" className="btn btn-fantome btn-petit" onClick={retire}><Icone nom="corbeille" taille={14} /> La retirer</button> : null}
      </div>
    </div>
  );
}
