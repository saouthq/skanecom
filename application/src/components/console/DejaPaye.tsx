import { ChoixPayePar } from "./ChoixPayePar";
import { Icone } from "./Icone";
import { Liste } from "./Liste";
import { formateMontant, formatePrix } from "@/lib/prix";
import { jourLong, parMoyen } from "@/lib/reglement";
import type { ReglementDeCommande } from "@/lib/gestion/reglements";

/* ============================================================================
   « IL A DÉJÀ PAYÉ » (…_il_a_deja_paye ; alpha, Nadia N113) — sur la fiche d'une
   commande qui se paie à la remise : le client est passé payer avant, ou a fait
   un virement. On le note, et le livreur ne demande plus rien. Puis, tant que
   rien n'est livré, ça se défait ; annulée ou devenue moins chère, ce panneau
   dit ce qu'il y a à rendre.
   ========================================================================== */

type Fiche = {
  r: ReglementDeCommande;
  statut: string;
  retrait: boolean;
  prenom: string;
  jour: string;
  action: string;
  cle: string;
};

/** Dans quelle caisse l'argent est entré, ou d'où il sort : à plusieurs magasins, et sans être d'un seul. */
function Caisse({ r, id, legende }: { r: ReglementDeCommande; id: string; legende: string }) {
  if (!r.caisses?.length) return null;
  return (
    <div className="champ dp-caisse">
      <label htmlFor={id}>{legende} <span className="facultatif">(espèces ou carte)</span></label>
      <Liste id={id} name="caisse" defaultValue={r.lieu_id ?? r.caisses[0].id}>{r.caisses.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</Liste>
    </div>
  );
}

function FormPaye({ r, statut, retrait, prenom, jour, action, cle, montant, facture = null }: Fiche & { montant: number; facture?: string | null }) {
  const parti = statut === "expediee" && !retrait;
  return (
    <form action={action} method="post" className="bo-formulaire">
      <input type="hidden" name="action" value="deja-paye" />
      <input type="hidden" name="montant" value={montant} />
      <input type="hidden" name="cle" value={cle} />
      <p className="aide">Toute la somme, {formatePrix(montant)}. {retrait ? "Rien ne lui sera demandé quand il la retire." : parti ? "Le colis est déjà parti : appelez aussi le livreur, son bordereau demande encore l'argent." : "Le livreur ne demandera rien, et ne vous devra rien pour ce colis."}</p>
      <ChoixPayePar legende={`${prenom} a payé`} />
      <div className="champ dp-jour">
        <label htmlFor="dp-recu-le">Le</label>
        <input id="dp-recu-le" type="date" name="recu_le" defaultValue={jour} max={jour} required />
      </div>
      <Caisse r={r} id="dp-caisse" legende="Reçu à la caisse de" />
      <div className="bo-boutons"><button type="submit" className="btn btn-primaire">C&apos;est payé : {formatePrix(montant)}</button></div>
      {facture ? <p className="aide">{facture}</p> : null}
    </form>
  );
}

/** Ce que sa carte a payé : c'est tout ce qu'on peut remettre dessus. */
const parSaCarte = (r: ReglementDeCommande) => r.reglements.filter((x) => x.moyen === "carte" && !x.annule_le).reduce((n, x) => n + x.montant_millimes, 0);

function CommentRendu({ r, id, montant }: { r: ReglementDeCommande; id: string; montant: number }) {
  const parCarte = parSaCarte(r);
  return (
    <>
      <div className="champ dp-caisse">
        <label htmlFor={id}>Rendu</label>
        <Liste id={id} name="par" defaultValue={parCarte ? "carte" : r.moyen === "virement" ? "virement" : "especes"}>
          <option value="especes">En espèces</option>
          {parCarte ? <option value="carte">{parCarte < montant ? `Sur sa carte : ${formatePrix(parCarte)}, le reste ensuite` : "Sur sa carte"}</option> : null}
          <option value="virement">Par virement</option>
          <option value="cheque">Par chèque (ou son chèque rendu)</option>
        </Liste>
      </div>
      <Caisse r={r} id={`${id}-caisse`} legende="Sorti de la caisse de" />
    </>
  );
}

/** Pas encore payée : le geste, replié. */
export function PliDejaPaye({ ouvert = false, facture, ...f }: Fiche & { ouvert?: boolean; /** La facture déjà faite ici : la phrase qui dit qu'elle ne change pas. */ facture: string | null }) {
  if (f.r.avance || !f.r.a_payer_millimes) return null;
  return (
    <details className="bo-pli carte dp-pli" id="deja-paye" open={ouvert ? true : undefined}>
      <summary><Icone nom="billet" /> Il a déjà payé <Icone nom="bas" className="bo-pli-chevron" /></summary>
      <FormPaye {...f} montant={f.r.a_payer_millimes} facture={facture} />
    </details>
  );
}

/** Payée d'avance : ce qui est reçu, ce qui manque, ce qui est à rendre, et de quoi le défaire. */
export function PanneauDejaPaye({ direction, peutNoter, nomDe, ...f }: Fiche & { direction: boolean; peutNoter: boolean; nomDe: (qui: string | null) => string | null }) {
  const { r, statut, retrait, action } = f;
  if (!r.avance) return null;
  const close = statut === "annulee" || statut === "refusee";
  const ouverte = !close && statut !== "livree";
  const manque = r.a_payer_millimes ?? 0;
  const aRendre = r.a_rendre_millimes ?? 0;
  const recus = r.reglements.filter((x) => !x.annule_le);
  return (
    <section className="carte rg-panneau" aria-labelledby="t-reglement" id="deja-paye">
      <div className="carte-tete">
        <div>
          <h2 id="t-reglement" className="carte-titre-icone"><Icone nom="billet" /> {close ? "Payée d'avance" : "Déjà payée"}</h2>
          <p>
            {close ? "La commande ne se fait pas : l'argent est à rendre." : !ouverte ? "Rien n'a été demandé à la remise."
              : retrait ? "Rien à encaisser quand il la retire." : "Le livreur ne demande rien."}
          </p>
        </div>
        {aRendre > 0 ? <span className="ui-etat ui-etat-point ui-etat-rouge">À rendre</span>
          : manque > 0 ? <span className="ui-etat ui-etat-point ui-etat-ambre">Reste {formatePrix(manque)}</span>
          : <span className="ui-etat ui-etat-point ui-etat-vert">Payée</span>}
      </div>

      {aRendre > 0 ? (
        <div className="dp-rendre">
          <div className="message message-attention" role="note"><p><b>{formatePrix(aRendre)} à rendre au client.</b> {close ? "Il avait payé d'avance." : `Il a payé ${formatePrix(r.regle_millimes)}, la commande n'en vaut plus que ${formatePrix(r.total_millimes - r.deduit_millimes)}.`}</p></div>
          {peutNoter ? (
            <form action={action} method="post" className="bo-formulaire">
              <input type="hidden" name="action" value="rendre-avance" />
              <input type="hidden" name="montant" value={aRendre} />
              <CommentRendu r={r} id="dp-rendu" montant={aRendre} />
              <div className="bo-boutons"><button type="submit" className="btn btn-primaire">C&apos;est rendu{parSaCarte(r) > 0 && parSaCarte(r) < aRendre ? "" : ` : ${formatePrix(aRendre)}`}</button></div>
            </form>
          ) : null}
        </div>
      ) : null}

      {manque > 0 ? (
        <div className="dp-rendre">
          <div className="message message-attention" role="note"><p><b>Il manque {formatePrix(manque)}</b> : la commande a changé depuis qu&apos;il a payé. {retrait ? "Demandez-les-lui quand il vient, et notez-les ici." : "Le livreur ne les demandera pas : faites-les payer avant l'envoi."}</p></div>
          <details className="bo-pli">
            <summary><Icone nom="coche" /> Il a payé le reste <Icone nom="bas" className="bo-pli-chevron" /></summary>
            <FormPaye {...f} montant={manque} />
          </details>
        </div>
      ) : null}

      <ul className="dp-recus" role="list">
        {recus.map((x) => (
          <li key={x.id}>
            <span><b className="tabular-nums">{formateMontant(x.montant_millimes)} TND</b> {parMoyen(x.moyen)}{x.reference ? ` (${x.reference})` : ""}, le {jourLong(x.recu_le)}
              <span className="discret">{[x.lieu ? `caisse de ${x.lieu}` : null, x.a_encaisser_le ? (x.encaisse_le ? `porté à la banque le ${jourLong(x.encaisse_le)}` : "à porter à la banque") : null, x.auteur ? `noté par ${nomDe(x.auteur)}` : null].filter(Boolean).join(" · ")}</span></span>
            {(direction || x.de_moi) && !close && (ouverte || direction) ? (
              <details className="bo-pli">
                <summary>Défaire <Icone nom="bas" className="bo-pli-chevron" /></summary>
                <form action={action} method="post" className="bo-formulaire dp-defaire">
                  <input type="hidden" name="action" value="deja-paye-defaire" />
                  <input type="hidden" name="reglement" value={x.id} />
                  <fieldset className="choix">
                    <legend>Pourquoi ?</legend>
                    <label className="choix-carte"><input type="radio" name="motif" value="erreur" required /> <span><b>Noté par erreur</b><small>Cet argent n&apos;est jamais entré : il sort du compte de ce jour-là.</small></span></label>
                    <label className="choix-carte"><input type="radio" name="motif" value="rendu" required /> <span><b>Je lui ai rendu l&apos;argent</b><small>Il était bien entré ce jour-là : il ressort aujourd&apos;hui.</small></span></label>
                    {x.moyen === "cheque" && direction ? <label className="choix-carte"><input type="radio" name="motif" value="impaye" required /> <span><b>Son chèque est revenu impayé</b></span></label> : null}
                  </fieldset>
                  <div className="dp-si-rendu"><CommentRendu r={{ ...r, moyen: x.moyen, reglements: [x] }} id={`dp-d-${x.id}`} montant={x.montant_millimes} /></div>
                  <p className="aide">{!ouverte ? "La commande est livrée : il vous devra cette somme." : recus.length > 1 ? "Cette somme redevient à payer." : retrait ? "Il paiera en la retirant." : `Le livreur fera payer ${formatePrix(r.total_millimes - r.deduit_millimes)} à la livraison.`}</p>
                  <div className="bo-boutons"><button type="submit" className="btn btn-second">Défaire ce paiement</button></div>
                </form>
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

