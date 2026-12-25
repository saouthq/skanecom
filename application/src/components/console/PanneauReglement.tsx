import { ChoixReglement } from "./ChoixReglement";
import { FormReglement } from "./FormReglement";
import { Icone } from "./Icone";
import { JournalReglements } from "./ReglementsDus";
import { factureGarde } from "@/lib/gestion/facture-ou";
import { formateMontant } from "@/lib/prix";
import { direReglement } from "@/lib/reglement";
import { CLASSES_ECHEANCE, ditEcheanceFermee, ditRappels, etatEcheance, type ReglementDeCommande } from "@/lib/gestion/reglements";

/* ============================================================================
   LE RÈGLEMENT D'UNE COMMANDE (réglage paiement.echeance) — sur sa fiche : par
   quoi et pour quand son client professionnel la règle, ce qui est déjà reçu,
   ce qui reste ; de quoi noter son chèque ou son virement ; et, tant que le
   colis n'est pas parti, changer ce qui est convenu (la direction).
   Une commande payée à la livraison n'a que ce dernier geste, replié.
   ========================================================================== */
export function PanneauReglement({ r, numero, statut, jour, action, caisse, commandes, accorde, saisit, cle, nomDe, factureIci = null }: {
  r: ReglementDeCommande;
  numero: string;
  statut: string;
  jour: string;
  /** Les gestes de la fiche (changer ce qui est convenu). */
  action: string;
  /** Ceux d'Encaissements, qui ramènent ici. */
  caisse: string;
  commandes: string;
  accorde: boolean;
  saisit: boolean;
  cle: string;
  nomDe: (qui: string | null) => string | null;
  /** La facture faite ici, en cours : elle garde ce qui était convenu quand elle a été faite. */
  factureIci?: string | null;
}) {
  const close = statut === "annulee" || statut === "refusee";
  const reste = r.reste_millimes ?? 0;
  const e = r.a_echeance && reste > 0 && !close ? etatEcheance({ statut, echeance_le: r.echeance_le, delai: r.delai }, jour, r.jours_fermes) : null;
  const change = accorde && r.actif && r.pro && ["a_arbitrer", "recue", "confirmee"].includes(statut) && r.regle_millimes === 0;
  // (payée d'avance par carte, puis défaite : la carte ne se convient pas, elle se constate)
  const moyen = r.moyen === "carte" ? "especes" : r.moyen;
  const convenu = r.a_echeance && moyen ? { moyen, delai: r.delai, date: r.delai === null ? r.echeance_le : null } : null;
  if (!r.a_echeance && !change) return null;
  // Un échange sans rien à payer : trois zéros n'apprennent rien, la fiche dit déjà « rien à encaisser ».
  if (r.total_millimes === 0 && !r.reglements.length) return null;
  return (
    <section className="carte rg-panneau" aria-labelledby="t-reglement">
      <div className="carte-tete">
        <div>
          <h2 id="t-reglement" className="carte-titre-icone"><Icone nom="billet" /> Règlement</h2>
          <p>{r.avance ? "À la boutique : elle est livrée, et ce qu'il avait payé d'avance ne la couvre pas." : convenu ? `${direReglement(convenu).replace(/^./, (l) => l.toUpperCase())}. Rien à encaisser à la remise.` : "À la livraison, en espèces : le livreur encaisse."}</p>
        </div>
        {r.a_echeance && !close ? (reste <= 0 ? <span className="ui-etat ui-etat-point ui-etat-vert">{r.regle_millimes > 0 ? "Réglée" : "Rien à régler"}</span> : e ? <span className={CLASSES_ECHEANCE[e.ton]}>{e.texte}</span> : null) : null}
      </div>
      {r.a_echeance ? (
        <dl className="rg-faits">
          <div><dt>À régler</dt><dd className="tabular-nums">{formateMontant(Math.max(0, r.total_millimes - r.deduit_millimes))} TND</dd></div>
          <div><dt>Reçu</dt><dd className="tabular-nums">{formateMontant(r.regle_millimes)} TND</dd></div>
          {!close && r.rendu_millimes > 0 ? <div><dt>Rendu au client</dt><dd className="tabular-nums">{formateMontant(r.rendu_millimes)} TND</dd></div> : null}
          {close ? (r.regle_millimes ? <div className="ec-retard"><dt>À rendre au client</dt><dd className="tabular-nums">{formateMontant(r.regle_millimes)} TND</dd></div> : null)
            : <div><dt>Reste dû</dt><dd className="tabular-nums">{formateMontant(Math.max(0, reste))} TND</dd></div>}
        </dl>
      ) : null}
      {e?.ferme !== undefined && r.echeance_le ? <p className="aide">{ditEcheanceFermee(r.echeance_le, e.ferme)}</p> : null}
      {r.rappels?.length ? <p className="aide">{ditRappels(r.rappels)}</p> : null}
      {r.reglements.length ? <JournalReglements reglements={r.reglements.map((x) => ({ ...x, client: null }))} commandes={commandes} action={caisse} saisit={saisit} nomDe={nomDe} /> : null}
      {r.a_echeance && !close && reste > 0 && saisit && moyen ? (
        <details className="bo-pli" open={statut === "livree" ? true : undefined}>
          <summary><Icone nom="coche" /> Noter le règlement reçu <Icone nom="bas" className="bo-pli-chevron" /></summary>
          <FormReglement action={caisse} base={commandes} jour={jour} cle={cle} toutes
            commandes={[{ numero, statut, total_millimes: r.total_millimes, regle_millimes: r.regle_millimes, reste_millimes: reste, moyen, delai: r.delai, echeance_le: r.echeance_le, livree_le: null, cree_le: "", mode_livraison: "", retard_jours: r.retard_jours, timbre_en_plus_millimes: r.timbre_en_plus_millimes }]} />
        </details>
      ) : null}
      {change ? (
        <details className="bo-pli">
          <summary><Icone nom="crayon" /> {convenu ? "Changer ce qui est convenu" : "Lui accorder une échéance, un chèque ou un virement"} <Icone nom="bas" className="bo-pli-chevron" /></summary>
          <form action={action} method="post" className="bo-formulaire">
            <input type="hidden" name="action" value="reglement" />
            <ChoixReglement initial={convenu ?? r.client} aujourdhui={jour} />
            <div className="bo-boutons"><button className="btn btn-primaire">Enregistrer</button></div>
            {factureIci ? <p className="aide">{factureGarde(factureIci, "l'ancien règlement", saisit)}</p> : null}
          </form>
        </details>
      ) : null}
    </section>
  );
}
