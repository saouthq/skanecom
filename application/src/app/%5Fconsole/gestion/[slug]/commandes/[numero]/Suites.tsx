import { Icone } from "@/components/console/Icone";
import { quandAVenir } from "@/lib/gestion/expiration";
import { lienAppel, lienWhatsApp, quand } from "@/lib/gestion/libelles";
import { TITRE_SUJET, dejaPrevenu, pourquoiRien, recoitDesMessages, type EtatSujet, type Prevenir } from "@/lib/gestion/prevenir";

/* ============================================================================
   CE QUI SUIT LA COMMANDE, CÔTÉ BOUTIQUE — prévenir le client (sa commande
   est prête, elle a changé, on lui a répondu) et répondre à ce qu'il a dit
   depuis son compte ou le suivi. Formulaires ordinaires vers …/action.
   ========================================================================== */

type NomDe = (qui: string | null | undefined) => string | null | undefined;

/** Prévenir ce client-là : ce qui est parti tout seul, sinon le geste qui
 *  l'atteint (WhatsApp s'il a un mobile, l'appel sinon), et « c'est fait ». */
export function PrevenirClient({ p, s, action, prenom, telephone, texte, nomDe, maintenant, peutAgir }: {
  p: Prevenir; s: EtatSujet; action: string; prenom: string; telephone: string; texte: string; nomDe: NomDe; maintenant: Date; peutAgir: boolean;
}) {
  const fait = dejaPrevenu(s, nomDe, maintenant);
  const mobile = recoitDesMessages(telephone);
  const whatsapp = (classe: string, mot: React.ReactNode) => (
    <a className={classe} href={lienWhatsApp(telephone, texte)} target="_blank" rel="noopener noreferrer">{mot}</a>
  );
  const appeler = (classe: string) => <a className={classe} href={lienAppel(telephone)}><Icone nom="telephone" taille={14} /> Appeler</a>;
  if (fait) {
    return (
      <div className="bo-prevenir" data-fait="">
        <Icone nom="coche" taille={16} />
        <p>{fait}{peutAgir ? <> {mobile ? whatsapp("lien", "Lui réécrire sur WhatsApp") : null}</> : null}</p>
      </div>
    );
  }
  return (
    <div className="bo-prevenir" role="group" aria-label={TITRE_SUJET[s.sujet](prenom)}>
      <Icone nom="message" taille={16} />
      <div className="bo-prevenir-corps">
        <p><b>{TITRE_SUJET[s.sujet](prenom)}</b> <span className="discret">{pourquoiRien(p, s)}</span></p>
        {peutAgir ? (
          <>
            <div className="bo-boutons">
              {mobile ? whatsapp("btn btn-primaire btn-petit bo-whatsapp", <><Icone nom="message" taille={14} /> Lui écrire sur WhatsApp</>) : null}
              {appeler(mobile ? "btn btn-second btn-petit" : "btn btn-primaire btn-petit")}
            </div>
            <form action={action} method="post" className="bo-prevenir-note">
              <input type="hidden" name="action" value="prevenu" />
              <input type="hidden" name="sujet" value={s.sujet} />
              <span className="discret">C&apos;est fait ? Notez-le :</span>
              {mobile ? <button type="submit" name="canal" value="whatsapp" className="btn-lien">prévenu sur WhatsApp</button> : null}
              <button type="submit" name="canal" value="appel" className="btn-lien">prévenu au téléphone</button>
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}

export type DemandeLue = {
  id: string; genre: "relance" | "non_recue" | "retard" | "echange" | "message" | "correction"; message: string | null; cree_le: string; traitee_le: string | null; issue: "acceptee" | "refusee" | null;
  reponse: string | null; auteur: string | null; ligne_id: string | null; variante_id: string | null; quantite: number | null;
  piece: string | null; voulue: string | null; voulue_stock: number | null; echange: string | null; courriel: boolean;
};

const TITRE: Record<DemandeLue["genre"], string> = {
  relance: "Le client vous relance", non_recue: "Le client n'a pas reçu ce colis", retard: "Le client trouve que ce colis tarde", echange: "Le client demande un échange",
  message: "Le client vous écrit", correction: "Le client a corrigé sa commande",
};
const TITRE_FAIT: Record<DemandeLue["genre"], string> = {
  relance: "Le client vous avait relancé", non_recue: "Colis dit non reçu : vous avez répondu", retard: "Colis en retard : vous avez répondu", echange: "Échange demandé : vous avez répondu",
  message: "Message du client : lu", correction: "Corrigée par le client : vu",
};
const EXEMPLE: Record<DemandeLue["genre"], string> = {
  relance: "Pardon pour l'attente. Je vous appelle cet après-midi, après 15 h.",
  non_recue: "Pardon pour ce colis. Je vois avec le livreur et je vous rappelle avant ce soir.",
  retard: "Le livreur a votre colis, il passe demain matin.",
  echange: "C'est d'accord, je vous garde la taille 40. Le livreur vous l'apporte jeudi et reprend l'autre.",
  message: "C'est noté, le livreur vous appellera avant de venir.",
  correction: "C'est noté, la commande part à la nouvelle adresse.",
};

/** Un message, une correction : les lire suffit, y répondre est facultatif (public.gestion_demande_vue). */
const aLire = (g: DemandeLue["genre"]) => g === "message" || g === "correction";
const ICONE: Record<DemandeLue["genre"], "echange" | "telephone" | "camion" | "message" | "crayon"> = {
  relance: "telephone", non_recue: "camion", retard: "camion", echange: "echange", message: "message", correction: "crayon",
};

/** « Le client vous relançait : vous avez répondu », « Message du client : lu ». */
const titreFait = (d: DemandeLue) => d.reponse && d.genre === "relance" ? "Le client vous relançait : vous avez répondu"
  : d.reponse && d.genre === "message" ? "Message du client : vous avez répondu"
  : d.reponse && d.genre === "correction" ? "Corrigée par le client : vous avez répondu" : TITRE_FAIT[d.genre];

/** Où le client lira la réponse : jamais un e-mail promis à qui n'a pas donné d'adresse. */
const ouLue = (courriel: boolean) => courriel ? "Il la lit sur sa commande, et la reçoit par e-mail." : "Il la lit sur sa commande. Il n'a pas donné d'adresse e-mail : prévenez-le ensuite d'un message ou d'un appel.";

/** La case « Votre réponse », avec ce qu'elle devient. */
export function CaseReponse({ id, courriel, exemple, facultatif }: { id: string; courriel: boolean; exemple: string; facultatif?: boolean }) {
  return (
    <div className="champ">
      <label htmlFor={id}>Votre réponse {facultatif ? <span className="facultatif">(facultatif)</span> : null}</label>
      <textarea id={id} name="reponse" rows={2} maxLength={1000} required={!facultatif} data-brouillon="" placeholder={exemple} aria-describedby={`${id}-aide`} />
      <p id={`${id}-aide`} className="aide">{ouLue(courriel)}</p>
    </div>
  );
}

/** Relancée, sans appel ni réponse un jour plus tard : le client annule lui-même (private.annulable_des). */
function phraseAnnulation(relance: string, maintenant: Date): string {
  const des = new Date(new Date(relance).getTime() + 86_400_000);
  return des <= maintenant ? "Il peut maintenant annuler lui-même." : `Sans l'un ni l'autre, il pourra annuler lui-même ${quandAVenir(des.toISOString(), maintenant)}.`;
}

/** Ce que le client a dit de sa commande : en tête de la fiche tant qu'on ne lui a pas répondu. */
export function DemandesClient({ demandes, action, peutRepondre, nomDe, maintenant, transporteur, suivi, echangeable, aAppeler, annuleSeul, auLivreur, colisParti }: {
  demandes: DemandeLue[]; action: string; peutRepondre: boolean; nomDe: NomDe; maintenant: Date; transporteur: string | null; suivi: string | null; echangeable: boolean;
  /** Pas encore confirmée ; et rien de payé : relancé, le client annule lui-même un jour plus tard. */
  aAppeler: boolean; annuleSeul: boolean;
  /** Livrée à domicile : ce qu'il a dit peut se recopier pour le livreur ; colis parti, il faut aussi l'appeler. */
  auLivreur: boolean; colisParti: boolean;
}) {
  return demandes.map((d) => (
    <section key={d.id} className="carte bo-retractation bo-demande" id={`demande-${d.id}`} data-traitee={d.traitee_le ? "" : undefined} aria-labelledby={`t-${d.id}`}>
      <span className="bo-retractation-icone" aria-hidden="true"><Icone nom={ICONE[d.genre]} /></span>
      <div className="bo-retractation-texte">
        <h2 id={`t-${d.id}`}>{d.traitee_le ? titreFait(d) : TITRE[d.genre]}</h2>
        <p className="discret">
          {d.genre === "message" ? "Écrit" : d.genre === "correction" ? "Corrigée" : "Dit"} {quand(d.cree_le, maintenant)}{d.traitee_le ? ` · ${d.reponse || !(aLire(d.genre) || d.genre === "relance") ? "répondu" : aLire(d.genre) ? "vu" : "réglé"} ${quand(d.traitee_le, maintenant)}${d.auteur ? ` par ${nomDe(d.auteur)}` : ""}` : ""}.
        </p>
        {d.genre === "echange" ? (
          <p>
            <b>{d.quantite ?? 1} × {d.piece}</b>{d.voulue ? <>, contre <b>{d.voulue}</b> <span className="discret">({d.voulue_stock ? `${d.voulue_stock} en stock` : "épuisée"})</span></> : ", contre autre chose"}
            {d.issue === "refusee" ? " : refusé." : d.issue === "acceptee" ? " : accepté." : ""}
          </p>
        ) : null}
        {d.message ? <p className="bo-retractation-mot">{d.genre === "correction" ? d.message : `« ${d.message} »`}</p> : null}
        {d.reponse ? <p className="bo-reponse"><b>Votre réponse</b> {d.reponse}</p> : null}
        {!d.traitee_le && d.genre === "relance" ? (
          <p className="aide">
            {aAppeler ? "Il attend toujours votre appel : appelez-le, ou répondez-lui ici." : "Sa commande est confirmée et n'est pas encore prête : dites-lui quand elle le sera."}
            {annuleSeul ? ` ${phraseAnnulation(d.cree_le, maintenant)}` : ""}
          </p>
        ) : null}
        {!d.traitee_le && (d.genre === "non_recue" || d.genre === "retard") ? (
          <p className="aide">{transporteur ? `Voyez avec ${transporteur}${suivi ? ` (suivi ${suivi})` : ""}` : "Voyez avec le livreur"}, puis répondez-lui.</p>
        ) : null}
        {!d.traitee_le && d.genre === "echange" && echangeable ? (
          <p className="aide">D&apos;accord ? <a href="#echange">Enregistrez l&apos;échange</a> : la pièce demandée y est déjà choisie, et le client le lit sur sa commande. Sinon, répondez-lui ici.</p>
        ) : null}
        {!d.traitee_le && peutRepondre ? (
          <form action={action} method="post" className="bo-formulaire bo-demande-form">
            <input type="hidden" name="action" value="repondre" />
            <input type="hidden" name="demande" value={d.id} />
            <CaseReponse id={`reponse-${d.id}`} courriel={d.courriel} exemple={EXEMPLE[d.genre]} facultatif={aLire(d.genre)} />
            {["message", "retard", "relance"].includes(d.genre) && d.message && auLivreur ? (
              <label className="bo-echange-case">
                {colisParti ? <input type="hidden" name="parti" value="1" /> : null}
                <input type="checkbox" name="au_livreur" value="1" /> Le dire aussi au livreur : {colisParti ? "dans la tournée. Le colis est parti, appelez-le aussi" : "imprimé sur le bordereau"}
              </label>
            ) : null}
            <div className="bo-boutons">
              {d.genre === "echange" ? (
                <>
                  <button type="submit" name="issue" value="acceptee" className="btn btn-second btn-petit">Répondre : c&apos;est d&apos;accord</button>
                  <button type="submit" name="issue" value="refusee" className="btn btn-second btn-petit">Répondre : ce n&apos;est pas possible</button>
                </>
              ) : <button type="submit" className="btn btn-primaire btn-petit"><Icone nom="message" taille={14} /> Répondre</button>}
              {aLire(d.genre) ? <button type="submit" name="vu" value="1" className="btn btn-second btn-petit"><Icone nom="coche" taille={14} /> C&apos;est vu, sans répondre</button> : null}
            </div>
          </form>
        ) : null}
      </div>
    </section>
  ));
}
