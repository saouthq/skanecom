import { Liste } from "@/components/console/Liste";
import type { ChoixLieu } from "@/lib/gestion/lieux";

/* ============================================================================
   OÙ TRAVAILLE UN MEMBRE (membres.lieu_id, …_lieu_dune_personne.sql) — pour
   la confirmation, la préparation et le magasin, dans une boutique qui range
   son stock en plusieurs lieux. À un seul lieu, personne ne voit ce choix.
   ========================================================================== */

function Choix({ id, lieux, valeur }: { id: string; lieux: ChoixLieu[]; valeur?: string | null }) {
  return (
    <Liste id={id} name="lieu" defaultValue={valeur ?? ""} className="entree">
      <option value="">Tous les lieux</option>
      {lieux.map((l) => <option key={l.id} value={l.id}>{l.nom} seulement</option>)}
    </Liste>
  );
}

/** Dans la liste des membres, à côté du rôle. */
export function ListeLieu({ userId, qui, lieux, valeur }: { userId: string; qui: string; lieux: ChoixLieu[]; valeur?: string | null }) {
  return (
    <>
      <label className="sr-only" htmlFor={`lieu-${userId}`}>Lieu de travail de {qui}</label>
      <Choix id={`lieu-${userId}`} lieux={lieux} valeur={valeur} />
    </>
  );
}

/** Dans l'invitation : il ne se montre qu'aux rôles qu'il concerne (console.css, .eq-lieu). */
export function ChampLieu({ lieux, valeur }: { lieux: ChoixLieu[]; valeur?: string | null }) {
  return (
    <div className="champ eq-lieu">
      <label htmlFor="lieu">Où travaille cette personne ?</label>
      <Choix id="lieu" lieux={lieux} valeur={valeur} />
      <p className="aide">
        Dans un seul lieu : elle voit et traite les commandes qui en partent, et n&apos;y change que ce stock-là.
        Elle lit celui des autres, pour répondre « on l&apos;a à côté ».
      </p>
    </div>
  );
}
