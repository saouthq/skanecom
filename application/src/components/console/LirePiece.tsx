"use client";

import { useEffect, useState } from "react";
import { Icone } from "./Icone";

/* Afficher la pièce d'identité d'un commerçant le temps de la recopier : une
   minute, puis elle se cache. La lire s'écrit au journal, et il le voit. */
export function LirePiece({ slug, resume }: { slug: string; resume: string }) {
  const [etat, setEtat] = useState<{ numero?: string; erreur?: string; attend?: boolean }>({});
  useEffect(() => {
    if (!etat.numero) return;
    const t = window.setTimeout(() => setEtat({}), 60_000);
    return () => window.clearTimeout(t);
  }, [etat.numero]);
  const lire = async () => {
    setEtat({ attend: true });
    try {
      const r = await fetch(`/boutiques/${slug}/identite`, { method: "POST", body: new FormData(), credentials: "same-origin" });
      const j = (await r.json()) as { numero?: string; erreur?: string };
      setEtat(j.numero ? { numero: j.numero } : { erreur: j.erreur ?? "Lecture impossible." });
    } catch {
      setEtat({ erreur: "Lecture impossible : réessayez." });
    }
  };
  return (
    <span className="id-piece">
      {etat.numero ? <b className="tabular-nums" aria-live="polite">{etat.numero}</b> : <span>{resume}</span>}
      {etat.numero
        ? <button type="button" className="btn-lien" onClick={() => setEtat({})}>Cacher</button>
        : <button type="button" className="btn-lien" onClick={lire} disabled={etat.attend}><Icone nom="oeil" taille={13} /> {etat.attend ? "Lecture…" : "Lire"}</button>}
      {etat.erreur ? <span className="champ-erreur" role="alert">{etat.erreur}</span> : null}
    </span>
  );
}
