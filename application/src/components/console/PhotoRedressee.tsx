"use client";

import { reduire, nomPour } from "@/lib/reduire-photo";

/* ============================================================================
   UN CHAMP PHOTO DANS UN FORMULAIRE ORDINAIRE (nouveau produit, image d'un
   rayon) : la photo choisie est redressée et allégée dans le navigateur avant
   l'envoi, comme au dépôt des photos d'une fiche. Une photo de téléphone en
   portrait ne doit son sens qu'à une indication (EXIF) que le serveur retire :
   sans ce passage, elle arrivait couchée sur la vitrine, et pesait 5 Mo.
   Sans JavaScript, ou si le navigateur ne sait pas la lire : envoyée telle quelle.
   ========================================================================== */

export function PhotoRedressee({ id, name, required, className }: { id: string; name: string; required?: boolean; className?: string }) {
  return (
    <input
      id={id}
      name={name}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      required={required}
      className={className}
      onChange={async (e) => {
        const champ = e.currentTarget;
        const f = champ.files?.[0];
        if (!f || !f.type.startsWith("image/")) return;
        try {
          const blob = await reduire(f);
          if (blob === f) return;
          const t = new DataTransfer();
          t.items.add(new File([blob], nomPour(f, blob), { type: blob.type }));
          champ.files = t.files;
        } catch {
          // la photo part telle quelle ; le serveur dira ce qui ne va pas
        }
      }}
    />
  );
}
