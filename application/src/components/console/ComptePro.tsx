import Link from "next/link";
import { ChampsSiege } from "./ChampsSiege";
import { ChoixReglement } from "./ChoixReglement";
import { Icone } from "./Icone";
import { quand } from "@/lib/gestion/libelles";
import { CLASSES_STATUT_PRO, LIBELLES_STATUT_PRO, accesDe, type FicheComptePro } from "@/lib/gestion/pro";
import { direReglement, type Reglement } from "@/lib/reglement";

/* ============================================================================
   LA CARTE « COMPTE PROFESSIONNEL » DE LA FICHE CLIENT (module comptes_pro)
   — où en est son compte, ce qu'il a écrit, et le geste qui vaut à cette
   étape : valider ou refuser une demande, retirer un compte ouvert, rouvrir
   un compte refusé ou retiré, ou ouvrir d'emblée celui d'un client que la
   boutique connaît (clients/pros/ouvrir). Ouvert : comment il se connecte, de
   quoi le lui dire, et ses conditions de règlement quand la boutique fait des
   échéances (réglage paiement.echeance). Chaque formulaire dit l'étape vue
   (statut_vu) : la base refuse un geste périmé.
   ========================================================================== */
export function CarteComptePro({ fiche, ouvrir, enLigne, whatsapp, aDire, action, decide, maintenant }: {
  fiche: FicheComptePro;
  /** Où lui ouvrir un compte. */
  ouvrir: string;
  /** Il a déjà un compte sur la vitrine. */
  enLigne: boolean;
  /** Le message prêt : « votre compte est ouvert ». */
  whatsapp: string;
  /** Sa demande vient d'être décidée, et aucun message n'a pu partir : celui qu'on lui envoie soi-même. */
  aDire?: string | null;
  action: string;
  decide: boolean;
  maintenant: Date;
}) {
  const c = fiche.compte;
  const ouvert = c?.statut === "valide";
  const acces = accesDe(fiche.verification, c?.acces_email);
  const reglement: Reglement | null = c?.reglement_moyen ? { moyen: c.reglement_moyen, delai: c.reglement_delai } : null;
  const cache = (decision: string) => (
    <>
      <input type="hidden" name="action" value="compte_pro" />
      <input type="hidden" name="decision" value={decision} />
      <input type="hidden" name="statut_vu" value={c?.statut ?? "aucun"} />
    </>
  );

  return (
    <section className="carte" aria-labelledby="t-pro" id="compte-pro">
      <div className="carte-tete">
        <div>
          <h2 id="t-pro" className="carte-titre-icone"><Icone nom="etoile" /> Compte professionnel</h2>
          <p>
            {fiche.actif
              ? "Ouvert, le client voit ses prix pro dans la boutique en ligne et commande à ces prix."
              : "Le module est coupé : aucun prix pro ne s'applique."}
          </p>
        </div>
      </div>

      {c ? (
        <>
          <div className="pro-fiche-etat">
            <span className={CLASSES_STATUT_PRO[c.statut]}>{LIBELLES_STATUT_PRO[c.statut]}</span>
            <span className="aide">
              {c.statut === "demande"
                ? `Demandé ${quand(c.demande_le, maintenant)}${c.relance_le ? `, relancé ${quand(c.relance_le, maintenant)}` : ""}`
                : `${c.origine === "equipe" && ouvert ? "Ouvert par vous, " : ""}${quand(c.decide_le ?? c.demande_le, maintenant)}${c.decide_par ? ` · ${c.decide_par}` : ""}`}
            </span>
          </div>
          <dl className="pro-fiche-faits">
            <div><dt>Raison sociale</dt><dd>{c.raison_sociale}</dd></div>
            <div><dt>Matricule fiscal</dt><dd className="tabular-nums">{c.matricule_fiscal ?? <span className="discret">non donné</span>}</dd></div>
            {c.adresse ? <div><dt>Siège</dt><dd>{c.adresse.ligne1}, {c.adresse.code_postal ? `${c.adresse.code_postal} ` : ""}{c.adresse.ville}</dd></div>
              : ouvert ? <div><dt>Siège</dt><dd><span className="discret">non donné</span></dd></div> : null}
            {c.metier ? <div><dt>Métier</dt><dd>{c.metier}</dd></div> : null}
            {ouvert && fiche.echeance ? <div><dt>Règlement</dt><dd>{reglement ? direReglement(reglement) : "à la livraison"}</dd></div> : null}
          </dl>
          {ouvert && !enLigne ? (
            <div className="pro-acces-dit">
              <p className="aide">{acces
                ? `Il ne s'est pas encore connecté : ses prix pro s'afficheront dès qu'il le fera, ${acces}.`
                : "Votre boutique se connecte par e-mail, et vous n'avez pas le sien : il ne pourra pas voir ses prix pro en ligne. Notez-le, puis rouvrez son compte."}</p>
              <a className="btn btn-second btn-petit" href={whatsapp} target="_blank" rel="noreferrer"><Icone nom="message" taille={14} /> Le lui dire sur WhatsApp</a>
            </div>
          ) : aDire ? (
            <div className="pro-acces-dit">
              <a className="btn btn-second btn-petit" href={aDire} target="_blank" rel="noreferrer"><Icone nom="message" taille={14} /> Le lui dire sur WhatsApp</a>
            </div>
          ) : null}
          {c.message ? <blockquote className="pro-ligne-message mt-3">« {c.message} »</blockquote> : null}
          {c.motif && (c.statut === "refuse" || c.statut === "retire") ? <p className="aide mt-3">Motif, lu par le client : {c.motif}</p> : null}
        </>
      ) : (
        <p className="text-petit discret mt-3">Pas de compte professionnel.</p>
      )}

      {decide && fiche.actif ? (
        <div className="pro-fiche-gestes">
          {!c ? (
            <Link href={ouvrir} className="btn btn-second"><Icone nom="etoile" taille={15} /> Ouvrir un compte pro</Link>
          ) : c.statut === "valide" ? (
            <>
            {fiche.echeance ? (
              <form action={action} method="post" className="pro-conditions">
                <input type="hidden" name="action" value="conditions" />
                <p className="pro-conditions-titre">Ses conditions de règlement</p>
                <ChoixReglement key={JSON.stringify(reglement)} initial={reglement} avecDate={false} />
                <button className="btn btn-second">Enregistrer ses conditions</button>
                <p className="aide">D&apos;office sur ses prochaines commandes et ses devis ; vous pouvez en changer une à la fois.</p>
              </form>
            ) : null}
            <details className="bo-pli">
              <summary><Icone nom={c.adresse ? "crayon" : "plus"} /> {c.adresse ? "Corriger son siège" : "Noter l'adresse de son siège"} <Icone nom="bas" className="bo-pli-chevron" /></summary>
              <form action={action} method="post" className="bo-formulaire bo-facture-form">
                <input type="hidden" name="action" value="siege" />
                <ChampsSiege id="pro-siege" titre="Adresse du siège" facultatif="(vide : aucune)" adresse={c.adresse}
                  aide="Écrite sur ses prochaines factures, à la place de l'adresse de livraison." />
                <div className="bo-boutons"><button className="btn btn-second btn-petit">Enregistrer le siège</button></div>
              </form>
            </details>
            <form action={action} method="post">
              {cache("retire")}
              <div className="champ">
                <label htmlFor="pro-motif">Pourquoi le retirer <span className="discret">(le client le lira)</span></label>
                <input id="pro-motif" name="motif" maxLength={300} required placeholder="Ex. Plus d'activité professionnelle" />
              </div>
              <button className="btn btn-danger">Retirer le compte</button>
            </form>
            </>
          ) : (
            <>
              <form action={action} method="post">
                {cache("valide")}
                <button className="btn btn-primaire"><Icone nom="coche" taille={16} /> {c.statut === "demande" ? "Valider la demande" : "Rouvrir le compte"}</button>
              </form>
              {c.statut === "demande" ? (
                <form action={action} method="post">
                  {cache("refuse")}
                  <div className="champ">
                    <label htmlFor="pro-motif">Ou la refuser, en disant pourquoi <span className="discret">(le client le lira)</span></label>
                    <input id="pro-motif" name="motif" maxLength={300} required placeholder="Ex. Pas d'activité professionnelle vérifiée" />
                  </div>
                  <button className="btn btn-danger">Refuser</button>
                </form>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {fiche.journal.length > 0 ? (
        <ol className="bo-journal mt-3">
          {fiche.journal.map((j, i) => (
            <li key={`${j.le}-${i}`}>
              <span className="bo-journal-point" aria-hidden="true" />
              <span className="bo-journal-texte">
                {j.avant ? `${LIBELLES_STATUT_PRO[j.avant.statut]} → ${j.apres ? LIBELLES_STATUT_PRO[j.apres.statut] : "?"}` : "Ouvert d'emblée par la boutique"}
                {j.apres?.motif ? <span className="bo-journal-detail"> — {j.apres.motif}</span> : null}
              </span>
              <span className="bo-journal-meta">{j.auteur ?? "SkanEcom"} · {quand(j.le, maintenant)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
