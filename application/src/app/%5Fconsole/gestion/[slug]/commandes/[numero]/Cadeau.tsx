import Link from "next/link";
import { Icone } from "@/components/console/Icone";

/* ============================================================================
   C'EST UN CADEAU — coché par le client à la commande, ou par l'équipe : au
   téléphone, dans une note, on le lui a dit (…_cadeau ; alpha, Nadia N106).
   ========================================================================== */

export function Cadeau({ action, cadeau, mot, jePaie, aEncaisser, recu, parLivreur, parti, peutChanger }: {
  action: string;
  cadeau: boolean;
  mot: string | null;
  /** « C'est moi qui paie », coché à la commande, et rien n'est encore reçu : son prénom (…_c_est_moi_qui_paie). */
  jePaie: string | null;
  /** Le livreur encaisse à la porte ; déjà payée, ou rien à payer, il n'a pas de montant à lire (alpha, Nadia N106 et N113). */
  aEncaisser: boolean;
  /** L'adresse du reçu : sans les prix, c'est le papier à mettre dans le colis. */
  recu: string;
  /** Un livreur porte le colis : il y a une étiquette, et une tournée. */
  parLivreur: boolean;
  parti: boolean;
  peutChanger: boolean;
}) {
  if (!cadeau && !peutChanger) return null;
  return (
    <>
      {cadeau ? (
        <div className="bo-note-client bo-cadeau">
          <strong>C&apos;est un cadeau</strong>
          <p>{parLivreur ? `L'étiquette ne dit ni le prix, ni ce qu'il y a dans le colis. ${aEncaisser ? "Le livreur lit le montant sur sa tournée." : "Le livreur n'a rien à demander."}` : "Remettez-le avec le papier sans prix."}</p>
          {jePaie ? (
            <p className="bo-cadeau-paie"><b>« C&apos;est moi qui paie »</b> : {jePaie} l&apos;a coché et veut payer avant l&apos;envoi, à la boutique ou comme vous en conviendrez au téléphone. Rien n&apos;est encore reçu{peutChanger && !parti ? <> : <a className="lien" href="#deja-paye">notez-le quand il a payé</a></> : ""}. Sinon le livreur fera payer la personne qui reçoit.</p>
          ) : null}
          {mot ? <p className="bo-cadeau-mot">{`Mot à joindre : «\u00a0${mot}\u00a0»`}</p> : null}
          <Link href={`${recu}?prix=non`} className="lien"><Icone nom="fichier" taille={14} /> Imprimer le papier sans prix</Link>
        </div>
      ) : null}
      {peutChanger ? (
        <details className="bo-pli mt-2">
          <summary>{cadeau ? <><Icone nom="crayon" /> Changer le mot, ou ôter le cadeau</> : <><Icone nom="cadeau" /> C&apos;est un cadeau ?</>} <Icone nom="bas" className="bo-pli-chevron" /></summary>
          <form action={action} method="post" className="bo-formulaire">
            <input type="hidden" name="action" value="cadeau" />
            {parti ? <input type="hidden" name="parti" value="1" /> : null}
            <div className="champ">
              <label htmlFor="cadeau-mot">Un mot à joindre (facultatif)</label>
              <textarea id="cadeau-mot" name="mot" rows={2} maxLength={300} defaultValue={mot ?? ""} placeholder="Ex. Joyeux anniversaire Rim ! Karim" aria-describedby="cadeau-aide" />
              <p id="cadeau-aide" className="aide">
                {parti ? "Le colis est déjà parti avec son étiquette : appelez le livreur."
                  : cadeau ? "Il s'imprime sur le papier sans prix, à mettre dans le colis."
                  : parLivreur ? `L'étiquette ne dira ni le prix, ni ce qu'il y a dans le colis.${aEncaisser ? " Le livreur aura le montant sur sa tournée." : ""}`
                  : "Le papier à joindre n'aura pas de prix."}
              </p>
            </div>
            <div className="bo-boutons">
              <button type="submit" name="cadeau" value="oui" className="btn btn-second btn-petit">{cadeau ? "Enregistrer le mot" : "Marquer comme cadeau"}</button>
              {cadeau ? <button type="submit" name="cadeau" value="non" className="btn-lien">Ce n&apos;est pas un cadeau</button> : null}
            </div>
          </form>
        </details>
      ) : null}
    </>
  );
}
