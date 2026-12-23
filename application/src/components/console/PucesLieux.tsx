import Link from "next/link";
import { Icone } from "@/components/console/Icone";
import type { ChoixLieu } from "@/lib/gestion/lieux";

/* Tous les lieux, ou un seul : le filtre des écrans qui se lisent par magasin (tableau de bord,
   encaissements). La base ne rend des lieux que s'il y en a deux : sinon, rien ne s'affiche. */
export function PucesLieux({ lieux, ici, lien }: { lieux: ChoixLieu[] | null | undefined; ici: string | null; lien: (lieu: string | null) => string }) {
  if (!lieux?.length) return null;
  return (
    <nav className="bo-filtre-moi" aria-label="Par lieu">
      <Link href={lien(null)} className="ui-puce" aria-pressed={!ici}>Tous les lieux</Link>
      {lieux.map((l) => (
        <Link key={l.id} href={lien(l.id)} className="ui-puce" aria-pressed={ici === l.id}>
          <Icone nom="lieu" taille={14} /> {l.nom}
        </Link>
      ))}
    </nav>
  );
}
