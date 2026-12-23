"use client";

import { useEffect, useRef } from "react";
import { reduire, nomPour } from "@/lib/reduire-photo";

/* ============================================================================
   UN CHAMP PHOTO DANS UN FORMULAIRE ORDINAIRE (nouveau produit, image d'un
   rayon) : la photo choisie est redressée et allégée dans le navigateur avant
   l'envoi, comme au dépôt des photos d'une fiche. Une photo de téléphone en
   portrait ne doit son sens qu'à une indication (EXIF) que le serveur retire :
   sans ce passage, elle arrivait couchée sur la vitrine, et pesait 5 Mo.
   Sans JavaScript, ou si le navigateur ne sait pas la lire : envoyée telle quelle.
   Le téléphone y met une à trois secondes : un formulaire envoyé entre-temps
   attend que la photo soit prête (alpha, 23/12 : l'originale partait, et la
   robe arrivait couchée).
   ========================================================================== */

export function PhotoRedressee({ id, name, required, className, aideId, surChoix }: {
  id: string; name: string; required?: boolean; className?: string; aideId?: string;
  /** La photo qu'on vient de choisir (nulle : le choix est annulé), pour la montrer. */
  surChoix?: (f: File | null) => void;
}) {
  const champRef = useRef<HTMLInputElement>(null);
  const travail = useRef<Promise<void> | null>(null);
  useEffect(() => {
    const form = champRef.current?.form;
    if (!form) return;
    const attend = (e: SubmitEvent) => {
      if (!travail.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const bouton = e.submitter;
      void travail.current.then(() => form.isConnected && form.requestSubmit(bouton instanceof HTMLButtonElement || bouton instanceof HTMLInputElement ? bouton : undefined));
    };
    form.addEventListener("submit", attend, true);
    return () => form.removeEventListener("submit", attend, true);
  }, []);
  const redresse = async (champ: HTMLInputElement) => {
    const f = champ.files?.[0];
    if (!f || !f.type.startsWith("image/")) return;
    try {
      const blob = await reduire(f);
      // Une autre photo choisie entre-temps : celle-ci ne la remplace pas.
      if (blob === f || champ.files?.[0] !== f) return;
      const t = new DataTransfer();
      t.items.add(new File([blob], nomPour(f, blob), { type: blob.type }));
      champ.files = t.files;
    } catch {
      // la photo part telle quelle ; le serveur dira ce qui ne va pas
    }
  };
  return (
    <input
      ref={champRef}
      id={id}
      name={name}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      required={required}
      className={className}
      aria-describedby={aideId}
      onChange={(e) => {
        surChoix?.(e.currentTarget.files?.[0] ?? null);
        const p: Promise<void> = redresse(e.currentTarget).finally(() => { if (travail.current === p) travail.current = null; });
        travail.current = p;
      }}
    />
  );
}
