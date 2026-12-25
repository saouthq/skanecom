import Link from "next/link";
import { Icone } from "./Icone";
import { motifPourLui } from "@/lib/console/libelles";
import { auSoir, jourEntier } from "@/lib/console/depart";
import { dateFr } from "@/lib/dates";
import { jourTunis } from "@/lib/jours";

/* En tête du backoffice d'une boutique que SkanEcom a suspendue, ou fermée à
   la fin du contrat : pourquoi, le message laissé à son équipe, et, fermée,
   jusqu'à quand reprendre ses données (alpha, N065, N066). Une fermeture
   notée pour plus tard s'annonce de même, sans rien arrêter (console N116).
   Il reste tant que dure cet état (on ne le ferme pas : ce n'est pas une
   annonce). */
const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export type EtatArret = {
  motif: string | null; message: string | null; le: string | null;
  fermee?: boolean; effacer_avant?: string | null; export_le?: string | null; peut_exporter?: boolean;
  /** Encore ouverte, elle fermera ; `ferme_le` : son dernier jour servi. */
  prevue?: boolean; ferme_le?: string | null;
  /** Ses clients le lisent sur la vitrine à partir de ce jour (…_la_vitrine_dit_qu_elle_ferme). */
  annoncee_des?: string | null;
};

export function BandeauSuspension({ s, slug }: { s: EtatArret; slug: string }) {
  if (s.prevue && s.ferme_le) return <Prevue s={s} slug={slug} le={s.ferme_le} />;
  const motif = motifPourLui(s.motif);
  const depuis = s.le ? ` depuis le ${JOUR.format(new Date(s.le))}` : "";
  return (
    <div className="ann-pile" role="region" aria-label={s.fermee ? "Boutique fermée" : "Boutique suspendue"}>
      <div className="ann ann-suspension" data-niveau="maintenance" role="alert">
        <Icone nom="alimentation" taille={16} />
        <p className="ann-texte">
          <b>
            {s.fermee ? `Votre boutique est fermée${depuis}.` : `Votre vitrine est suspendue par SkanEcom${depuis}${motif ? ` · ${motif}` : ""}.`}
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
          ) : `Les visiteurs ne la voient plus ; vos commandes en cours restent à traiter ici.${s.ferme_le ? ` Elle ferme pour de bon ${auSoir(s.ferme_le)}.` : ""}`}
        </p>
      </div>
    </div>
  );
}

function Prevue({ s, slug, le }: { s: EtatArret; slug: string; le: string }) {
  const raviser = new URLSearchParams({ sujet: "Garder ma boutique ouverte", categorie: "abonnement", texte: `Bonjour, je ne veux plus que ma boutique ferme ${auSoir(le)}. Appelez-moi pour en parler.` });
  return (
    <div className="ann-pile" role="region" aria-label="Fermeture prévue">
      <div className="ann ann-fermeture" role="status">
        <Icone nom="horloge" taille={16} />
        <p className="ann-texte">
          <b>Votre boutique ferme {auSoir(le)}.</b>{" "}
          {s.message ? <>«&nbsp;{s.message}&nbsp;» </> : null}
          D&apos;ici là, vos clients peuvent commander comme d&apos;habitude{!s.annoncee_des ? "" : s.annoncee_des <= jourTunis() ? ", et la vitrine leur dit la date" : `, et la vitrine leur dira la date à partir du ${jourEntier(s.annoncee_des)}`}.{" "}
          {s.peut_exporter ? <><Link href={`/gestion/${slug}/reglages/donnees`}>Téléchargez vos données</Link>, ou <Link href={`/gestion/${slug}/assistance/nouveau?${raviser}`}>dites-nous si vous changez d&apos;avis</Link>.</> : null}
        </p>
      </div>
    </div>
  );
}
