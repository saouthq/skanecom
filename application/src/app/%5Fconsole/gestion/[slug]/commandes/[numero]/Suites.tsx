import { Icone } from "@/components/console/Icone";
import { lienAppel, lienSms, lienWhatsApp, quand, telephoneLisible } from "@/lib/gestion/libelles";
import { quiRepond } from "@/lib/gestion/avant-de-partir";
import { effetDit, ouLaReponse, phraseAnnulation, type EffetCorrection } from "@/lib/gestion/demandes-suivi";
import { partieDuCompte, redemandee } from "@/lib/suites";
import { TITRE_SUJET, dejaPrevenu, pourquoiRien, recoitDesMessages, type EtatSujet, type Prevenir } from "@/lib/gestion/prevenir";

/* ============================================================================
   CE QUI SUIT LA COMMANDE, CÔTÉ BOUTIQUE — prévenir le client (sa commande
   est prête, elle a changé, on lui a répondu) et répondre à ce qu'il a dit
   depuis son compte ou le suivi. Formulaires ordinaires vers …/action.
   ========================================================================== */

type NomDe = (qui: string | null | undefined) => string | null | undefined;

/** Prévenir ce client-là : ce qui est parti tout seul, sinon le geste qui
 *  l'atteint (WhatsApp ou SMS s'il a un mobile, l'appel sinon), et « c'est fait ».
 *  Le SMS ne s'écrit que depuis un téléphone : ailleurs, son bouton s'efface. */
export function PrevenirClient({ p, s, action, prenom, telephone, texte, nomDe, maintenant, peutAgir, peutAjouter = false }: {
  p: Prevenir; s: EtatSujet; action: string; prenom: string; telephone: string; texte: string; nomDe: NomDe; maintenant: Date; peutAgir: boolean;
  /** Il n'a laissé aucun numéro, et cette personne peut l'ajouter (« Ajouter son numéro », carte Client). */
  peutAjouter?: boolean;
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
  // Ni appel ni message possibles : le dire, plutôt qu'un bouton « Appeler » qui n'appelle personne (alpha, Mourad N104).
  if (!telephone) {
    return (
      <div className="bo-prevenir">
        <Icone nom="message" taille={16} />
        <p>
          <b>Personne à prévenir : il n&apos;a pas laissé de numéro.</b>{" "}
          <span className="discret">{peutAjouter ? <>S&apos;il vous en donne un, <a className="lien" href="#contact">ajoutez-le</a>. Sinon, il repassera de lui-même.</> : "Il repassera de lui-même."}</span>
        </p>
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
              {mobile ? <a className="btn btn-second btn-petit bo-sms" href={lienSms(telephone, texte)}><Icone nom="message" taille={14} /> Par SMS</a> : null}
              {appeler(mobile ? "btn btn-second btn-petit" : "btn btn-primaire btn-petit")}
            </div>
            <form action={action} method="post" className="bo-prevenir-note">
              <input type="hidden" name="action" value="prevenu" />
              <input type="hidden" name="sujet" value={s.sujet} />
              <span className="discret">C&apos;est fait ? Notez-le :</span>
              {mobile ? <button type="submit" name="canal" value="whatsapp" className="btn-lien">prévenu sur WhatsApp</button> : null}
              {mobile ? <button type="submit" name="canal" value="sms" className="btn-lien">prévenu par SMS</button> : null}
              <button type="submit" name="canal" value="appel" className="btn-lien">prévenu au téléphone</button>
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}

export type DemandeLue = {
  id: string; genre: "relance" | "non_recue" | "retard" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "plus_voulue" | "boutique"; message: string | null; cree_le: string; traitee_le: string | null;
  /** `retiree` : il a changé d'avis, sans qu'on ait répondu (…_la_voie_se_dit_partout). */
  issue: "acceptee" | "refusee" | "retiree" | null;
  reponse: string | null; auteur: string | null; ligne_id: string | null; variante_id: string | null; quantite: number | null;
  piece: string | null; voulue: string | null; voulue_stock: number | null; echange: string | null; courriel: boolean;
  /** Il a un compte : il y lira la réponse. Dit au suivi, avec le numéro et le téléphone : à vérifier (clients N062). */
  compte: boolean; voie: "compte" | "suivi" | null;
  /** a_corriger : ce que l'appliquer changerait. */
  effet: EffetCorrection | null;
};

const TITRE: Record<DemandeLue["genre"], string> = {
  relance: "Le client vous relance", non_recue: "Le client n'a pas reçu ce colis", retard: "Le client trouve que ce colis tarde", plus_voulue: "Le client n'en veut plus", echange: "Le client demande un échange",
  message: "Le client vous écrit", correction: "Le client a corrigé sa commande",
  a_corriger: "Une correction est demandée au suivi : appelez avant de l'appliquer", a_annuler: "L'annulation est demandée au suivi : appelez avant d'annuler",
  boutique: "Vous lui avez écrit",
};
/** Écrit au suivi, avec le numéro de la commande et le téléphone : jamais « le client », on n'en sait rien (clients N079). */
const TITRE_SUIVI: Partial<Record<DemandeLue["genre"], string>> = {
  relance: "On vous relance depuis le suivi, sans se connecter", non_recue: "Ce colis est dit non reçu, au suivi, sans se connecter", retard: "Ce colis est dit en retard, au suivi, sans se connecter",
  plus_voulue: "« Je n'en veux plus », dit au suivi, sans se connecter", echange: "Un échange est demandé au suivi, sans se connecter", message: "Un message est laissé au suivi, sans se connecter",
};
const FAIT_SUIVI: Partial<Record<DemandeLue["genre"], string>> = {
  relance: "Relance faite au suivi, sans se connecter", non_recue: "Colis dit non reçu au suivi, sans se connecter", retard: "Colis dit en retard au suivi, sans se connecter",
  plus_voulue: "« Je n'en veux plus », dit au suivi, sans se connecter", echange: "Échange demandé au suivi, sans se connecter", message: "Message laissé au suivi, sans se connecter",
};
const RETIREE: Partial<Record<DemandeLue["genre"], string>> = {
  plus_voulue: "Il n'en voulait plus : il a changé d'avis, il la garde", a_annuler: "Annulation demandée, puis retirée : il garde sa commande", a_corriger: "Correction demandée, puis retirée : ne corrigez rien", echange: "Échange demandé, puis retiré : il garde sa pièce",
};
/** Redemandée ensuite : « ne corrigez rien » contredirait la correction qui attend juste au-dessus. */
const REDEMANDEE: Partial<Record<DemandeLue["genre"], string>> = {
  plus_voulue: "« Je n'en veux plus » : dit, retiré, puis redit", a_annuler: "Annulation demandée, puis retirée, puis redemandée", a_corriger: "Correction demandée, puis retirée, puis redemandée", echange: "Échange demandé, puis retiré, puis redemandé",
};
const TITRE_FAIT: Record<DemandeLue["genre"], string> = {
  relance: "Le client vous avait relancé", non_recue: "Colis dit non reçu : vous avez répondu", retard: "Colis en retard : vous avez répondu", plus_voulue: "Il n'en voulait plus : vous avez répondu", echange: "Échange demandé : vous avez répondu",
  message: "Message du client : lu", correction: "Corrigée par le client : vu",
  a_corriger: "Correction demandée au suivi : classée", a_annuler: "Annulation demandée au suivi : classée",
  boutique: "Vous lui avez écrit",
};
const EXEMPLE: Record<DemandeLue["genre"], string> = {
  relance: "Pardon pour l'attente. Je vous appelle cet après-midi, après 15 h.",
  non_recue: "Pardon pour ce colis. Je vois avec le livreur et je vous rappelle avant ce soir.",
  retard: "Le livreur a votre colis, il passe demain matin.",
  plus_voulue: "C'est noté, je rappelle le colis : vous ne devez rien. Si le livreur passe quand même, refusez-le.",
  echange: "C'est d'accord, je vous garde la taille 40. Le livreur vous l'apporte jeudi et reprend l'autre.",
  message: "C'est noté, le livreur vous appellera avant de venir.",
  correction: "C'est noté, la commande part à la nouvelle adresse.",
  a_corriger: "Je n'ai pas réussi à vous joindre : rappelez-nous pour que je corrige l'adresse.",
  a_annuler: "Je n'ai pas réussi à vous joindre : rappelez-nous pour que j'annule la commande.",
  boutique: "Bonjour, avez-vous bien reçu votre colis ?",
};

/** L'annulation demandée, et le colis parti entre-temps. */
const tropTard = "La commande est déjà partie, ou prête au magasin. Vérifiez où elle en est, puis « Annuler la commande », plus bas : ce n'est pas un refus.";
/** Demandé au suivi sans compte : un geste l'applique, une fois le client rappelé (public.gestion_appliquer_demande). */
const aAppliquer = (g: DemandeLue["genre"]) => g === "a_corriger" || g === "a_annuler";
/** Un message, une correction : les lire suffit, y répondre est facultatif (public.gestion_demande_vue). */
const aLire = (g: DemandeLue["genre"]) => g === "message" || g === "correction" || aAppliquer(g);
const ICONE: Record<DemandeLue["genre"], "echange" | "telephone" | "camion" | "message" | "crayon" | "croix"> = {
  relance: "telephone", non_recue: "camion", retard: "camion", plus_voulue: "croix", echange: "echange", message: "message", correction: "crayon", a_corriger: "crayon", a_annuler: "croix", boutique: "message",
};

/** « Le client vous relançait : vous avez répondu », « Message du client : lu ». */
const titreFait = (d: DemandeLue, toutes: DemandeLue[]) => d.issue === "retiree" ? (redemandee(d, toutes) ? REDEMANDEE : RETIREE)[d.genre] ?? "Demande retirée"
  : d.voie === "suivi" && FAIT_SUIVI[d.genre] ? `${FAIT_SUIVI[d.genre]} : ${d.reponse ? "vous avez répondu" : d.genre === "message" ? "lu" : "classé"}`
  : d.reponse && d.genre === "relance" ? "Le client vous relançait : vous avez répondu"
  : d.reponse && d.genre === "message" ? "Message du client : vous avez répondu"
  : aAppliquer(d.genre) && d.issue === "acceptee" ? (d.genre === "a_corriger" ? "Correction demandée au suivi : appliquée" : "Annulation demandée au suivi : faite")
  : d.reponse && d.genre === "correction" ? "Corrigée par le client : vous avez répondu" : TITRE_FAIT[d.genre];

/** La case « Votre réponse », avec ce qu'elle devient. */
export function CaseReponse({ id, courriel, compte = true, telephone, exemple, facultatif, premier = false }: { id: string; courriel: boolean; compte?: boolean; telephone?: Prevenir["reponse_par"]; exemple: string; facultatif?: boolean; /** C'est la boutique qui écrit la première. */ premier?: boolean }) {
  return (
    <div className="champ">
      <label htmlFor={id}>{premier ? "Votre message" : "Votre réponse"} {facultatif ? <span className="facultatif">(facultatif)</span> : null}</label>
      <textarea id={id} name="reponse" rows={2} maxLength={1000} required={!facultatif} data-brouillon="" placeholder={exemple} aria-describedby={`${id}-aide`} />
      <p id={`${id}-aide`} className="aide">{ouLaReponse({ compte, courriel, telephone }, premier)}</p>
    </div>
  );
}

/** Écrire la première (alpha, idée de Nadia) : « qui paie le cadeau ? », sans attendre qu'il écrive. Le client le lit
 *  sur sa commande et par e-mail ; sans compte ni adresse, il ne le lirait nulle part, et ce geste ne se propose pas. */
export function EcrireAuClient({ action, prenom, courriel, compte, telephone }: { action: string; prenom: string; courriel: boolean; compte: boolean; telephone?: Prevenir["reponse_par"] }) {
  return (
    <details className="bo-pli mt-3" id="ecrire">
      <summary><Icone nom="message" /> Écrire à {prenom} <Icone nom="bas" className="bo-pli-chevron" /></summary>
      <form action={action} method="post" className="bo-formulaire">
        <input type="hidden" name="action" value="ecrire" />
        <CaseReponse id="ecrire-message" courriel={courriel} compte={compte} telephone={telephone} exemple={EXEMPLE.boutique} premier />
        <div className="bo-boutons"><button type="submit" className="btn btn-primaire btn-petit"><Icone nom="message" taille={14} /> Envoyer</button></div>
      </form>
    </details>
  );
}

/** Ce que le client a dit de sa commande : en tête de la fiche tant qu'on ne lui a pas répondu. */
export function DemandesClient({ demandes, action, peutRepondre, peutAppliquer, nomDe, maintenant, transporteur, suivi, echangeable, aAppeler, annuleSeul, annulable, peutAnnuler, auLivreur, colisParti, cadeau, telephone, reponsePar, prenom }: {
  demandes: DemandeLue[]; action: string;
  /** Le magasin répond aux clients de ses commandes ; corriger ou annuler, demandé au suivi, reste à ceux qui confirment. */
  peutRepondre: boolean; peutAppliquer: boolean;
  nomDe: NomDe; maintenant: Date; transporteur: string | null; suivi: string | null; echangeable: boolean;
  /** Pas encore confirmée ; et rien de payé : relancé, le client annule lui-même un jour plus tard. */
  aAppeler: boolean; annuleSeul: boolean;
  /** Pas encore partie : l'annulation demandée au suivi s'applique d'un geste. */
  annulable: boolean;
  /** « Annuler la commande », plus bas, est montré à cette personne. */
  peutAnnuler: boolean;
  /** Livrée à domicile : ce qu'il a dit peut se recopier pour le livreur ; colis parti, il faut aussi l'appeler. */
  auLivreur: boolean; colisParti: boolean;
  /** L'étiquette d'un cadeau se tait : c'est la tournée qui le dit. */
  cadeau: boolean;
  /** Celui de la commande : c'est lui qu'on rappelle avant d'appliquer ce qui vient du suivi. */
  telephone: string; prenom: string;
  /** Pas d'e-mail : la réponse part par ce canal. */
  reponsePar?: Prevenir["reponse_par"];
}) {
  const agit = (g: DemandeLue["genre"]) => (aAppliquer(g) ? peutAppliquer : peutRepondre);
  return demandes.map((d) => (
    <section key={d.id} className="carte bo-retractation bo-demande" id={`demande-${d.id}`} data-traitee={d.traitee_le ? "" : undefined} aria-labelledby={`t-${d.id}`}>
      <span className="bo-retractation-icone" aria-hidden="true"><Icone nom={d.issue === "retiree" ? "coche" : ICONE[d.genre]} /></span>
      <div className="bo-retractation-texte">
        <h2 id={`t-${d.id}`}>{d.traitee_le ? titreFait(d, demandes) : d.voie === "suivi" && partieDuCompte(d) ? "Un message est laissé, en partie au suivi, sans se connecter" : (d.voie === "suivi" ? TITRE_SUIVI[d.genre] : undefined) ?? TITRE[d.genre]}</h2>
        <p className="discret">
          {d.genre === "message" || d.genre === "boutique" ? "Écrit" : d.genre === "correction" ? "Corrigée" : aAppliquer(d.genre) ? "Demandé" : "Dit"} {quand(d.cree_le, maintenant)}{d.genre === "boutique" ? d.auteur ? ` par ${nomDe(d.auteur)}` : "" : d.traitee_le ? ` · ${d.issue === "retiree" ? "retiré" : d.reponse || !(aLire(d.genre) || d.genre === "relance") ? "répondu" : aAppliquer(d.genre) ? (d.issue === "acceptee" ? "appliqué" : "classé") : aLire(d.genre) ? "vu" : "réglé"} ${quand(d.traitee_le, maintenant)}${d.auteur ? ` par ${nomDe(d.auteur)}` : ""}` : ""}.
        </p>
        {d.genre === "echange" ? (
          <p>
            <b>{d.quantite ?? 1} × {d.piece}</b>{d.voulue ? <>, contre <b>{d.voulue}</b> <span className="discret">({d.voulue_stock ? `${d.voulue_stock} en stock` : "épuisée"})</span></> : ", contre autre chose"}
            {d.issue === "refusee" ? " : refusé." : d.issue === "acceptee" ? " : accepté." : ""}
          </p>
        ) : null}
        {d.message ? <p className="bo-retractation-mot">{d.genre === "correction" || d.genre === "a_corriger" ? d.message : `« ${d.message} »`}</p> : null}
        {d.reponse ? <p className="bo-reponse"><b>{d.genre === "boutique" ? "Votre message" : "Votre réponse"}</b> {d.reponse}</p> : null}
        {!d.traitee_le && d.genre === "a_annuler" && !annulable ? <p className="aide"><b>{tropTard}</b></p> : !d.traitee_le && aAppliquer(d.genre) ? (
          <p className="aide">
            {d.effet ? <b>{effetDit(d.effet)} </b> : null}
            Le numéro de la commande et un téléphone suffisent à l&apos;écrire, et d&apos;autres que {prenom} les connaissent : appelez le {telephoneLisible(telephone)} avant de changer quoi que ce soit.
          </p>
        ) : d.voie === "suivi" && d.issue !== "retiree" ? (
          // Avant et après la réponse : répondu, le mot n'est pas plus sûr qu'avant (Nadia N114).
          <p className="aide">{{ apres: "Ce qui suit « (Depuis le compte) » est écrit depuis son compte, le reste", avant: "Ce qui précède « (Au suivi, sans se connecter) » est écrit depuis son compte, le reste", tout: "Écrit" }[partieDuCompte(d) ?? "tout"]} depuis « Suivre ma commande », sans se connecter : le numéro de la commande et un téléphone suffisent, et rien ne prouve que c&apos;était {prenom}. {d.traitee_le ? null
            : <>Si cela change la commande, <a href={lienAppel(telephone)}>appelez le {telephoneLisible(telephone)}</a> avant de vous y fier.</>}</p>
        ) : null}
        {!d.traitee_le && aAppliquer(d.genre) && peutAppliquer ? (
          <form action={action} method="post" className="bo-boutons bo-demande-appliquer">
            <input type="hidden" name="action" value="appliquer-demande" />
            <input type="hidden" name="demande" value={d.id} />
            <input type="hidden" name="vue_le" value={d.cree_le} />
            {d.effet?.total_millimes !== undefined ? <input type="hidden" name="total" value={d.effet.total_millimes} /> : null}
            <a className="btn btn-primaire btn-petit" href={lienAppel(telephone)}><Icone nom="telephone" taille={14} /> Appeler {prenom}</a>
            {d.effet?.ok === false || (d.genre === "a_annuler" && !annulable) ? null : (
              <button type="submit" className="btn btn-second btn-petit"><Icone nom="coche" taille={14} /> {d.genre === "a_corriger" ? "Vérifié : appliquer la correction" : "Vérifié : annuler la commande"}</button>
            )}
          </form>
        ) : null}
        {!d.traitee_le && !agit(d.genre) ? <p className="aide"><b>{quiRepond(d.genre)}</b></p> : null}
        {!d.traitee_le && peutRepondre && d.genre === "relance" ? (
          <p className="aide">
            {aAppeler ? "Il attend toujours votre appel : appelez-le, ou répondez-lui ici." : "Sa commande est confirmée et n'est pas encore prête : dites-lui quand elle le sera."}
            {annuleSeul ? ` ${phraseAnnulation(d.cree_le, d.compte, maintenant)}` : ""}
          </p>
        ) : null}
        {!d.traitee_le && peutRepondre && (d.genre === "non_recue" || d.genre === "retard") ? (
          <p className="aide">{transporteur ? `Voyez avec ${transporteur}${suivi ? ` (suivi ${suivi})` : ""}` : "Voyez avec le livreur"}, puis répondez-lui.</p>
        ) : null}
        {!d.traitee_le && d.genre === "plus_voulue" ? (
          <p className="aide">
            {annulable ? "Elle n'est pas encore partie : annulez-la, plus bas dans cette page, ou appelez-le pour la garder."
              : `Rien n'est annulé : arrêtez le colis ${transporteur ? `chez ${transporteur}` : "chez le livreur"}, ${peutAnnuler ? "puis « Annuler la commande », plus bas : ce n'est pas un refus" : "et demandez à qui confirme les commandes de l'annuler : ce n'est pas un refus"}. Ou appelez ${prenom} pour le garder.`} Dans les deux cas, dites-le-lui.
          </p>
        ) : null}
        {!d.traitee_le && d.genre === "echange" && echangeable ? (
          <p className="aide">D&apos;accord ? <a href="#echange">Enregistrez l&apos;échange</a> : la pièce demandée y est déjà choisie, et le client le lit sur sa commande. Sinon, répondez-lui ici.</p>
        ) : null}
        {!d.traitee_le && agit(d.genre) ? (
          <form action={action} method="post" className="bo-formulaire bo-demande-form">
            <input type="hidden" name="action" value="repondre" />
            <input type="hidden" name="demande" value={d.id} />
            <CaseReponse id={`reponse-${d.id}`} courriel={d.courriel} compte={d.compte} telephone={reponsePar} exemple={EXEMPLE[d.genre]} facultatif={aLire(d.genre)} />
            {["message", "retard", "relance"].includes(d.genre) && d.message && auLivreur ? (
              <label className="bo-echange-case">
                {colisParti ? <input type="hidden" name="parti" value="1" /> : null}
                <input type="checkbox" name="au_livreur" value="1" /> Le dire aussi au livreur{colisParti ? ". Le colis est parti : appelez-le aussi." : cadeau ? " : dans sa tournée, pas sur l'étiquette" : " : imprimé sur le bordereau"}
              </label>
            ) : null}
            <div className="bo-boutons">
              {d.genre === "echange" ? (
                <>
                  <button type="submit" name="issue" value="acceptee" className="btn btn-second btn-petit">Répondre : c&apos;est d&apos;accord</button>
                  <button type="submit" name="issue" value="refusee" className="btn btn-second btn-petit">Répondre : ce n&apos;est pas possible</button>
                </>
              ) : <button type="submit" className={`btn btn-petit ${aAppliquer(d.genre) ? "btn-second" : "btn-primaire"}`}><Icone nom="message" taille={14} /> Répondre</button>}
              {aLire(d.genre) ? <button type="submit" name="vu" value="1" className="btn btn-second btn-petit">{aAppliquer(d.genre) ? "Classer sans rien changer" : <><Icone nom="coche" taille={14} /> C&apos;est vu, sans répondre</>}</button> : null}
            </div>
          </form>
        ) : null}
      </div>
    </section>
  ));
}
