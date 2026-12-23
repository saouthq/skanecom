import Link from "next/link";
import { Icone } from "./Icone";
import { MOTIFS_SUSPENSION } from "@/lib/console/libelles";
import { jourEntier } from "@/lib/console/depart";
import { dateFr } from "@/lib/dates";

/* En tête du backoffice d'une boutique que SkanEcom a suspendue, ou fermée à
   la fin du contrat : pourquoi, le message laissé à son équipe, et, fermée,
   jusqu'à quand reprendre ses données (alpha, N065, N066). Il reste tant que
   dure cet état (on ne le ferme pas : ce n'est pas une annonce). */
const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export type EtatArret = {
  motif: string | null; message: string | null; le: string | null;
  fermee?: boolean; effacer_avant?: string | null; export_le?: string | null; peut_exporter?: boolean;
};

export function BandeauSuspension({ s, slug }: { s: EtatArret; slug: string }) {
  const depuis = s.le ? ` depuis le ${JOUR.format(new Date(s.le))}` : "";
  return (
    <div className="ann-pile" role="region" aria-label={s.fermee ? "Boutique fermée" : "Boutique suspendue"}>
      <div className="ann ann-suspension" data-niveau="maintenance" role="alert">
        <Icone nom="alimentation" taille={16} />
        <p className="ann-texte">
          <b>
            {s.fermee ? `Votre boutique est fermée${depuis}.` : `Votre vitrine est suspendue par SkanEcom${depuis}${s.motif ? ` · ${MOTIFS_SUSPENSION[s.motif] ?? s.motif}` : ""}.`}
          </b>{" "}
          {s.message ? <>«&nbsp;{s.message}&nbsp;» </> : null}
          {s.fermee ? (
            <>
              Vos commandes en cours restent à finir ici.
              {s.effacer_avant ? ` Vos données seront effacées au plus tard le ${jourEntier(s.effacer_avant)}.` : ""}{" "}
              {s.peut_exporter
                ? <><Link href={`/gestion/${slug}/reglages/donnees`}>{s.export_le ? "Les télécharger de nouveau" : "Téléchargez-les"}</Link>.</>
                : "Votre propriétaire peut les télécharger."}
            </>
          ) : "Les visiteurs ne la voient plus ; vos commandes en cours restent à traiter ici."}
        </p>
      </div>
    </div>
  );
}
