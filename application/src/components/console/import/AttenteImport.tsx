"use client";

import { useEffect, useRef, useState } from "react";

/* Trois mille lignes prennent plusieurs secondes : le formulaire dit ce qui se passe et depuis quand, au lieu de
   laisser croire que rien ne répond (et de faire cliquer deux fois). La barre avance au rythme mesuré (environ
   450 lignes par seconde à l'import), sans jamais prétendre avoir fini : la page suivante le dira. */
export function AttenteImport({ texte, lignes, parSeconde }: { texte: string; lignes: number; parSeconde: number }) {
  const ici = useRef<HTMLDivElement>(null);
  const [secondes, setSecondes] = useState<number | null>(null);
  useEffect(() => {
    const f = ici.current?.closest("form");
    if (!f) return;
    let horloge = 0;
    const part = () => {
      const debut = Date.now();
      setSecondes(0);
      window.clearInterval(horloge);
      horloge = window.setInterval(() => setSecondes(Math.floor((Date.now() - debut) / 1000)), 1000);
    };
    // Revenue par « Précédent », la page n'attend plus rien.
    const revient = () => { window.clearInterval(horloge); setSecondes(null); };
    f.addEventListener("submit", part);
    window.addEventListener("pageshow", revient);
    return () => { window.clearInterval(horloge); f.removeEventListener("submit", part); window.removeEventListener("pageshow", revient); };
  }, []);
  const prevu = Math.max(2, Math.ceil(lignes / parSeconde));
  return (
    <div ref={ici} className="imp-attente" role="status" data-court={secondes === null ? undefined : ""}>
      {secondes === null ? null : (
        <>
          <span>{texte}{secondes >= 2 ? ` ${secondes} s${prevu > 3 ? `, environ ${prevu} s en tout` : ""}.` : ""} Gardez cette page ouverte.</span>
          <span className="imp-attente-barre" aria-hidden="true"><i style={{ animationDuration: `${prevu * 1.6}s` }} /></span>
        </>
      )}
    </div>
  );
}
