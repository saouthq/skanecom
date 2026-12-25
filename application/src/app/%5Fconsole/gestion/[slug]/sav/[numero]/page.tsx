import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "@/components/ImageFichier";
import { Prix } from "@/components/Prix";
import { urlFichier } from "@/lib/photos";
import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { AvoirADonner, type AQui } from "@/components/console/AvoirADonner";
import { Liste } from "@/components/console/Liste";
import { CompteRendu, PhraseDuCompte } from "@/components/console/CompteRendu";
import { formateMontant } from "@/lib/prix";
import { clientSession, exigeMembre, type Role } from "@/lib/console/session";
import { age, lienAppel, lienWhatsApp, quand, telephoneLisible } from "@/lib/gestion/libelles";
import {
  ISSUES_REFUS,
  ISSUES_RESOLUE,
  SOUHAITS_SAV,
  LIBELLES_STATUT_SAV,
  etapeSavDe,
  direFait,
  libelleIssue,
  messageSav,
  modeDepart, modesAuSav,
  valeurAuSav,
  type RetourSav,
  type StatutSav,
  PEUT_TRAITER_SAV,
} from "@/lib/gestion/sav";
import { compteDuRendu, modesDeRendre, parAvoirDe, plafondRendu, sortiDe } from "@/lib/gestion/rendre";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LA FICHE D'UNE DEMANDE DE SAV — en tête, le geste du moment :
   · nouvelle : rappeler le client (ou WhatsApp, message prêt : « envoyez-
     nous une photo »), puis la prendre en charge ;
   · en cours : la clore, résolue (réparé, échangé, remboursé, conseil) ou
     refusée (hors garantie, mauvaise utilisation, défaut non constaté) ;
     remboursée, elle dit combien et comment : c'est le retour de la commande,
     écrit du même geste (…_sav_rembourse) ;
   · close : ce qui a été fait, et la rouvrir si le problème revient.
   Puis la demande (l'article, le numéro de série, ce que dit le client, la
   commande, la garantie), le client, et l'historique, où chacun ajoute une
   note. Chaque formulaire envoie l'étape affichée : la base refuse un geste
   qu'un collègue a déjà fait, au lieu de le rejouer.
   ========================================================================== */

type Fiche = {
  numero: string;
  statut: StatutSav;
  issue: string | null;
  cree_le: string;
  cloturee_le: string | null;
  produit_nom: string;
  variante_libelle: string | null;
  sku: string | null;
  numero_serie: string | null;
  description: string;
  /** Ce que le client souhaite, s'il l'a dit. */
  souhait?: string | null;
  /** Combien de pièces sont touchées, et les photos que le client a jointes. */
  quantite: number;
  photos: string[];
  ligne: { id: string; quantite: number; prix_unitaire_millimes: number } | null;
  /** Ce qui reste à rendre pour cet article, et ce qui l'a déjà été. */
  retour: RetourSav | null;
  commande: { numero: string; cree_le: string; livree_le: string | null; mode_livraison: string; total_millimes: number };
  client: { id: string; nom: string; telephone: string; compte: boolean; nb_commandes: number; nb_refus: number; niveau_risque: string; sav: number;
    /** Un mot part-il aussi par e-mail : oui, ou pourquoi non. */ courriel?: "part" | "eteint" | "sans_adresse" } | null;
  garantie: { mois: number; sous_garantie: boolean | null };
  historique: { le: string; statut_avant: StatutSav | null; statut_apres: StatutSav; issue: string | null; note: string | null; /** Écrit au client. */ mot?: string | null; par_client: boolean; auteur: string | null }[];
};

const FAIT: Record<string, string> = {
  prendre: "Demande prise en charge.",
  resoudre: "Demande close : résolue.",
  refuser: "Demande close : refusée.",
  rouvrir: "Demande rouverte.",
  noter: "Note ajoutée à l'historique.",
  ecrire: "Mot envoyé au client.",
};

const AGIR: Role[] = PEUT_TRAITER_SAV;
const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

function libelleEvenement(e: Fiche["historique"][number]): string {
  if (e.statut_avant === null) return "Demande faite depuis la boutique en ligne";
  if (e.statut_avant === e.statut_apres) return e.note ? "Note" : "Écrit au client";
  if (e.statut_apres === "en_cours") return e.statut_avant === "nouvelle" ? "Prise en charge" : "Rouverte";
  const issue = libelleIssue(e.statut_apres, e.issue);
  return `${LIBELLES_STATUT_SAV[e.statut_apres]}${issue ? ` — ${issue.toLowerCase()}` : ""}`;
}

/** « Remboursé » : combien, comment, et si la pièce se revend. Montré par la feuille de style quand la
 *  réponse est cochée (sans JavaScript) ; un navigateur qui ne sait pas le faire le montre toujours. */
function ArgentRendu({ r, quantite }: { r: RetourSav; quantite: number }) {
  const pieces = Math.min(Math.max(quantite, 1), Math.max(r.reste, 1));
  const propose = valeurAuSav(r, quantite);
  const modes = modesAuSav(r, propose);
  const parAvoir = parAvoirDe(r.rendre, r.par_avoir_millimes);
  const depart = modeDepart(modes, modesDeRendre(r.rendre, propose || null));
  if (r.reste <= 0) {
    return (
      <div className="sav-argent">
        <p className="aide">{r.faits.some((x) => x.montant_millimes > 0 && !x.echange)
          ? "Cet article est déjà revenu et remboursé sur la commande : la demande se clôt sans rien rendre une seconde fois."
          : "Cet article est déjà revenu en entier sur la commande, sans argent rendu. Annulez ce retour sur la commande si vous le remboursez."}</p>
      </div>
    );
  }
  // Tout ce qu'il avait donné est déjà ressorti.
  if (!modes.length) {
    return <div className="sav-argent"><PhraseDuCompte c={compteDuRendu(r.rendre, propose) ?? { refuse: false, texte: "Il n'y a rien à lui rendre sur cette commande." }} /></div>;
  }
  return (
    <div className="sav-argent">
      <div className="sav-argent-champs">
        <label className="champ">
          <span>Rendu au client</span>
          <Liste name="mode_remboursement" defaultValue={depart}>
            {modes.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
          </Liste>
        </label>
        <label className="champ">
          <span>Montant rendu <span className="facultatif">(TND)</span></span>
          <input name="montant_rendu" inputMode="decimal" autoComplete="off" maxLength={14} defaultValue={propose > 0 ? formateMontant(propose) : ""}
                 placeholder={`au plus ${formateMontant(Math.min(r.max_millimes, plafondRendu(r.rendre) ?? Infinity))}`} aria-describedby="sav-argent-aide" />
        </label>
        {r.reste > 1 ? (
          <label className="champ sav-argent-qte">
            <span>Pièces reprises</span>
            <input name="quantite" type="number" inputMode="numeric" min={1} max={r.reste} defaultValue={pieces} />
          </label>
        ) : null}
      </div>
      {r.en_catalogue ? (
        <label className="case">
          <input type="checkbox" name="remettre" /> <span>La pièce se revend : la remettre au stock</span>
        </label>
      ) : null}
      <CompteRendu rendre={r.rendre ?? null} montant="montant_rendu" mode="mode_remboursement" depart={{ montant: propose, mode: depart }} />
      <p className="aide" id="sav-argent-aide">
        {pieces > 1 ? `Vendue ${formateMontant(r.prix_millimes)} TND la pièce. ` : ""}
        {parAvoir > 0 && modes.length > 1 ? `Il en a réglé ${formateMontant(parAvoir)} TND avec un avoir : rendez plutôt cette part en avoir. ` : ""}
        Le retour s&apos;inscrit tout seul sur la commande, et la somme sort de vos chiffres.
      </p>
    </div>
  );
}

/** Ce qui a été rendu ou échangé pour cet article, avec le code de l'avoir à donner au client. */
function FaitsRetour({ faits, commandes, a, commande }: { faits: RetourSav["faits"]; commandes: string; a: AQui; commande: string }) {
  return (
    <ul className="bo-retours" role="list" aria-label="Ce qui a été rendu pour cet article">
      {faits.map((x, i) => (
        <li key={i}>
          <Icone nom={x.montant_millimes > 0 && !x.echange ? "billet" : "rendre"} taille={14} />
          <span>
            <b>{direFait(x)}</b>
            <span className="discret">
              {x.gardee ? ` · ${x.quantite} pièce${x.quantite > 1 ? "s" : ""} remplacée${x.quantite > 1 ? "s" : ""}, le client garde l'ancienne`
                : ` · ${x.quantite} pièce${x.quantite > 1 ? "s" : ""} reprise${x.quantite > 1 ? "s" : ""}${x.autres ? ", avec d'autres articles" : ""}`}
              {x.remis_en_stock ? ", remise au stock" : ""}{` · ${JOUR.format(new Date(x.le))}`}
            </span>
            {x.echange ? <> · <Link className="lien" href={`${commandes}/${x.echange}`}>commande {x.echange}</Link></> : null}
            {x.avoir ? <AvoirADonner avoir={x.avoir} montant={sortiDe(x)} a={a} commande={commande} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Cassée à l'arrivée, elle se remplace : le geste d'abord, la demande se clôt avec. */
function Remplacer({ vers }: { vers: string }) {
  return (
    <div className="sav-remplacer">
      <Link href={vers} className="btn btn-second"><Icone nom="echange" /> Envoyer une pièce neuve</Link>
      <p className="aide">Avec ou sans reprise de l&apos;ancienne. La demande se clôt toute seule : « échangé ».</p>
    </div>
  );
}

type ParCourriel = NonNullable<Fiche["client"]>["courriel"];

/** Le mot au client, distinct de la note de l'équipe (alpha, clients N050) : « elle vous attend au magasin » restait ici. */
function MotAuClient({ id, courriel, seul = false, exemple }: { id: string; courriel: ParCourriel; seul?: boolean; exemple: string }) {
  return (
    <div className="champ">
      <label htmlFor={id} className={seul ? "sr-only" : undefined}>Un mot au client {seul ? null : <span className="facultatif">(facultatif)</span>}</label>
      <textarea id={id} name="mot" rows={2} maxLength={1000} required={seul} placeholder={exemple} aria-describedby={`${id}-aide`} />
      <p className="aide" id={`${id}-aide`}>
        {courriel === "part" ? "Il le reçoit par e-mail et le relit dans « Mes commandes »."
          : courriel === "sans_adresse" ? "Il le lit dans « Mes commandes » : nous n'avons pas son adresse e-mail."
          : "Il le lit dans « Mes commandes ». Par e-mail aussi si vous allumez « Les e-mails au client » dans Réglages, Commandes."}
      </p>
    </div>
  );
}

/** Les deux façons de clore, pliées : on ouvre celle qui s'applique. Une erreur rouvre la sienne, le message dedans. */
function Clore({ action, statut, retour, quantite, courriel, erreur }: { action: string; statut: StatutSav; retour: RetourSav | null; quantite: number; courriel: ParCourriel;
  erreur: { geste: string; issue: string | null; message: string } | null }) {
  const rate = (geste: string) => (erreur?.geste === geste ? erreur : null);
  return (
    <div className="sav-clore" id="clore">
      <details className="bo-pli" open={rate("resoudre") ? true : undefined}>
        <summary><Icone nom="succes" /> Résolue <Icone nom="bas" className="bo-pli-chevron" /></summary>
        <form action={action} method="post" className="bo-formulaire sav-resolue">
          {rate("resoudre") ? <p className="message message-erreur" role="alert">{erreur!.message}</p> : null}
          <input type="hidden" name="geste" value="resoudre" />
          <input type="hidden" name="statut" value={statut} />
          <fieldset className="choix bo-origines">
            <legend>Comment ?</legend>
            {Object.entries(ISSUES_RESOLUE).map(([cle, libelle]) => (
              <label key={cle} className="choix-carte">
                <input type="radio" name="issue" value={cle} required defaultChecked={rate("resoudre")?.issue === cle} /> <span><b>{libelle}</b></span>
              </label>
            ))}
          </fieldset>
          {retour ? <ArgentRendu r={retour} quantite={quantite} /> : null}
          <div className="champ">
            <label htmlFor="note-resolue">Note pour l&apos;équipe <span className="facultatif">(obligatoire pour « Autre »)</span></label>
            <input id="note-resolue" name="note" maxLength={1000} placeholder="Roue changée, rendue au client le 3 octobre" />
          </div>
          <MotAuClient id="mot-resolue" courriel={courriel} exemple="Votre article est réparé, il vous attend au magasin." />
          <p className="aide">Le client lit « réparé », « échangé »… sur sa page « Mes commandes » ; la note reste à l&apos;équipe. Échangé : la fiche vous mène ensuite à l&apos;échange, sur la commande.</p>
          <div className="bo-boutons">
            <button type="submit" className="btn btn-succes"><Icone nom="coche" /> Enregistrer : résolue</button>
          </div>
        </form>
      </details>
      <details className="bo-pli" open={rate("refuser") ? true : undefined}>
        <summary><Icone nom="croix" /> Refusée <Icone nom="bas" className="bo-pli-chevron" /></summary>
        <form action={action} method="post" className="bo-formulaire">
          {rate("refuser") ? <p className="message message-erreur" role="alert">{erreur!.message}</p> : null}
          <input type="hidden" name="geste" value="refuser" />
          <input type="hidden" name="statut" value={statut} />
          <fieldset className="choix bo-origines">
            <legend>Pourquoi ?</legend>
            {Object.entries(ISSUES_REFUS).map(([cle, libelle]) => (
              <label key={cle} className="choix-carte">
                <input type="radio" name="issue" value={cle} required defaultChecked={rate("refuser")?.issue === cle} /> <span><b>{libelle}</b></span>
              </label>
            ))}
          </fieldset>
          <div className="champ">
            <label htmlFor="note-refusee">Note pour l&apos;équipe <span className="facultatif">(obligatoire pour « Autre »)</span></label>
            <input id="note-refusee" name="note" maxLength={1000} placeholder="Chute visible sur la coque : non couvert" />
          </div>
          <MotAuClient id="mot-refusee" courriel={courriel} exemple="La coque porte la marque d'une chute, que la garantie ne couvre pas." />
          <p className="aide">Le client lit le motif sur sa page « Mes commandes » ; la note reste à l&apos;équipe.</p>
          <div className="bo-boutons">
            <button type="submit" className="btn btn-danger bo-danger">Enregistrer : refusée</button>
          </div>
        </form>
      </details>
    </div>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: (await params).numero };
}

export default async function FicheSav({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; numero: string }>;
  searchParams: Promise<{ fait?: string; erreur?: string; issue?: string; geste?: string }>;
}) {
  const [{ slug, numero }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_sav", { p_boutique_id: boutique.boutique_id, p_numero: numero });
  if (error) throw new Error(`Demande illisible : ${error.message}`);
  if (!data) notFound();
  const f = data as Fiche;
  // Le numéro de la commande est-il celui d'un compte SMS confirmé ? (un compte e-mail ne l'a pas prouvé)
  const { data: verifiees } = f.client?.compte
    ? await sb.rpc("gestion_numeros_verifies", { p_boutique_id: boutique.boutique_id, p_commandes: [f.commande.numero] })
    : { data: [] };
  const numeroVerifie = ((verifiees as string[] | null) ?? []).includes(f.commande.numero);

  const maintenant = new Date();
  const action = `/gestion/${slug}/sav/${f.numero}/action`;
  const commandes = `/gestion/${slug}/commandes`;
  const rateClore = messages.erreur && (messages.geste === "resoudre" || messages.geste === "refuser")
    ? { geste: messages.geste, issue: messages.issue ?? null, message: messages.erreur } : null;
  // Close « remboursé » ou « échangé » : ce qui est inscrit sur la commande pour cet article, ou rien encore.
  const faits = f.retour?.faits ?? [];
  const rembourse = faits.some((x) => x.montant_millimes > 0 && !x.echange);
  const echangee = faits.some((x) => x.echange);
  const manque = f.statut !== "resolue" || !f.retour?.possible || f.retour.reste <= 0 ? null
    : f.issue === "remboursement" && !rembourse ? "remboursement"
    : f.issue === "echange" && !echangee && !rembourse ? "echange" : null;
  const agit = AGIR.includes(boutique.role);
  // La même pièce, neuve : l'échange s'ouvre sur la commande, déjà rempli ; l'enregistrer clôt cette demande (bêta, Slim S012).
  const remplacer = f.ligne ? `${commandes}/${encodeURIComponent(f.commande.numero)}?remplacer=${f.ligne.id}&combien=${f.quantite}#echange` : `${commandes}/${encodeURIComponent(f.commande.numero)}#echange`;
  const remplacable = Boolean(f.retour?.possible && f.retour.reste > 0) && PEUT_SAISIR.includes(boutique.role);
  const nom = f.client?.nom ?? "Le client";
  const prenom = nom.trim().split(/\s+/)[0] ?? nom;
  const telephone = f.client?.telephone ?? null;
  const issue = libelleIssue(f.statut, f.issue);
  const article = `${f.produit_nom}${f.variante_libelle ? ` (${f.variante_libelle})` : ""}`;
  const whatsapp = telephone ? lienWhatsApp(telephone, messageSav({ prenom, boutique: boutique.nom, numero: f.numero, produit: f.produit_nom, photos: f.photos.length > 0 })) : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/sav?etape=${etapeSavDe(f.statut)}`}><Icone nom="retour" taille={14} /> Service après-vente</Link>}
        titre={
          <span className="bo-fiche-tete">
            <span>{f.numero}</span>
            <span className={`bo-statut sav-statut-${f.statut}`}>{LIBELLES_STATUT_SAV[f.statut]}</span>
            {f.garantie.sous_garantie === true ? <span className="ui-etat ui-etat-vert"><Icone nom="bouclier" taille={12} /> Sous garantie</span> : null}
            {f.garantie.sous_garantie === false ? <span className="ui-etat ui-etat-ambre">Hors garantie</span> : null}
          </span>
        }
        description={<>Signalée {quand(f.cree_le, maintenant)} · {age(f.cree_le, maintenant)} · {article}</>}
      />

      <div className="pile">
        {messages.fait && FAIT[messages.fait] ? (
          <p className="message message-succes bo-message" role="status">
            <span>{FAIT[messages.fait]} <Link href={`/gestion/${slug}/sav`}>Nouvelles demandes</Link></span>
          </p>
        ) : null}
        {messages.erreur && !rateClore ? <p className="message message-erreur bo-message" role="alert">{messages.erreur}</p> : null}

        <div className="grille-2 bo-fiche">
          <div className="pile bo-fiche-principal">
            {/* ---------------- Le geste du moment ---------------- */}
            {f.statut === "nouvelle" ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="telephone" /></span>
                  <div>
                    <p className="bo-action-sur">Nouvelle demande</p>
                    <h2 id="action-titre">Rappeler {prenom}</h2>
                  </div>
                </div>
                {agit ? (
                  <>
                    <p className="bo-action-aide">
                      {f.photos.length ? "Convenez" : "Demandez une photo du problème et convenez"} de la suite (dépôt au magasin, envoi, échange), puis prenez la demande en charge.
                    </p>
                    {telephone ? (
                      <div className="bo-contact">
                        <a className="btn btn-primaire btn-grand" href={lienAppel(telephone)} aria-label={`Appeler ${nom} au ${telephoneLisible(telephone)}`}>
                          <Icone nom="telephone" /> Appeler {prenom}
                        </a>
                        {whatsapp ? (
                          <a className="btn btn-second btn-grand bo-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">
                            <Icone nom="message" /> WhatsApp
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                    <form action={action} method="post" className="bo-resultats">
                      <input type="hidden" name="geste" value="prendre" />
                      <input type="hidden" name="statut" value={f.statut} />
                      <div className="champ">
                        <label htmlFor="note-prise" className="sr-only">Note (facultatif)</label>
                        <input id="note-prise" name="note" maxLength={1000} placeholder="Note pour l'équipe (facultatif) : dépose l'article samedi au magasin" />
                      </div>
                      <MotAuClient id="mot-prise" courriel={f.client?.courriel} exemple="Apportez-nous l'article au magasin, nous le regardons devant vous." />
                      <div className="bo-boutons">
                        <button type="submit" className="btn btn-primaire"><Icone nom="coche" /> Prendre en charge</button>
                      </div>
                    </form>
                    {remplacable ? <Remplacer vers={remplacer} /> : null}
                    <p className="ui-etiquette sav-ou">Ou la clore tout de suite</p>
                    <Clore action={action} statut={f.statut} retour={f.retour} quantite={f.quantite} courriel={f.client?.courriel} erreur={rateClore} />
                  </>
                ) : (
                  <p className="bo-action-aide">Le traitement revient au propriétaire, à l&apos;administrateur, à la confirmation ou à la préparation.</p>
                )}
              </section>
            ) : f.statut === "en_cours" ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="outil" /></span>
                  <div>
                    <p className="bo-action-sur">En cours de traitement</p>
                    <h2 id="action-titre">Clore la demande</h2>
                  </div>
                </div>
                {/* Ce qui a été convenu (la dernière note de l'équipe) : qui reprend la demande le lit ici,
                    sans descendre à l'historique. */}
                {(() => {
                  const convenu = [...f.historique].reverse().find((e) => e.note && !e.par_client);
                  return convenu ? (
                    <p className="bo-convenu">
                      <b>Dernière note :</b> {convenu.note}
                      <span className="bo-convenu-meta"> — {nomDe(convenu.auteur) ?? "équipe"}, {quand(convenu.le, maintenant)}</span>
                    </p>
                  ) : null;
                })()}
                {agit ? (
                  <>
                    {remplacable ? <Remplacer vers={remplacer} /> : null}
                    <details className="bo-pli sav-ecrire">
                      <summary><Icone nom="message" /> Écrire à {prenom} <Icone nom="bas" className="bo-pli-chevron" /></summary>
                      <form action={action} method="post" className="bo-formulaire">
                        <input type="hidden" name="geste" value="ecrire" />
                        <input type="hidden" name="statut" value={f.statut} />
                        <MotAuClient id="mot-seul" courriel={f.client?.courriel} seul exemple="La pièce est arrivée : passez la prendre quand vous voulez." />
                        <div className="bo-boutons"><button type="submit" className="btn btn-primaire"><Icone nom="message" /> Envoyer</button></div>
                      </form>
                    </details>
                    <p className="bo-action-aide">Une fois le problème réglé (ou la demande écartée), dites comment : le client le lit sur son compte.</p>
                    <Clore action={action} statut={f.statut} retour={f.retour} quantite={f.quantite} courriel={f.client?.courriel} erreur={rateClore} />
                  </>
                ) : (
                  <p className="bo-action-aide">Le traitement revient au propriétaire, à l&apos;administrateur, à la confirmation ou à la préparation.</p>
                )}
              </section>
            ) : (
              <section className={`carte bo-action bo-cloture sav-cloture-${f.statut}`} aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom={f.statut === "resolue" ? "succes" : "croix"} /></span>
                  <div>
                    <p className="bo-action-sur">Demande close</p>
                    <h2 id="action-titre">{LIBELLES_STATUT_SAV[f.statut]}{issue ? ` : ${issue.toLowerCase()}` : ""}</h2>
                  </div>
                </div>
                {/* Tant que rien n'est inscrit sur la commande, la fiche le dit : oublié, les chiffres et la TVA
                    compteraient encore la vente entière. */}
                {manque ? (
                  <p className="message bo-message sav-suite">
                    <Icone nom="rendre" taille={16} />
                    <span>
                      {manque === "echange" ? "La pièce défectueuse revient, une autre part ?" : `Aucun argent rendu n'est noté sur la commande ${f.commande.numero} : vos chiffres comptent encore cette vente.`}{" "}
                      {manque === "echange"
                        ? <><Link href={remplacer}>Échangez-la sur la commande {f.commande.numero}</Link> : la nouvelle pièce y est réservée, le stock et l&apos;écart de prix suivent.</>
                        : <Link href={`${commandes}/${f.commande.numero}#retour`}>Notez ce que vous avez rendu</Link>}
                    </span>
                  </p>
                ) : null}
                {faits.length ? <FaitsRetour faits={faits} commandes={commandes} a={{ prenom, telephone: telephone ?? "", boutique: boutique.nom }} commande={f.commande.numero} /> : null}
                <p className="bo-action-aide">
                  Close {f.cloturee_le ? quand(f.cloturee_le, maintenant) : ""}. Si le problème revient, rouvrez-la plutôt que d&apos;attendre une nouvelle demande.
                </p>
                {agit ? (
                  <form action={action} method="post" className="bo-boutons">
                    <input type="hidden" name="geste" value="rouvrir" />
                    <input type="hidden" name="statut" value={f.statut} />
                    <button type="submit" className="btn btn-second"><Icone nom="refus" /> Rouvrir la demande</button>
                  </form>
                ) : null}
              </section>
            )}

            {/* ---------------- La demande ---------------- */}
            <section className="carte" aria-labelledby="demande-titre">
              <div className="carte-tete">
                <div>
                  <h2 id="demande-titre" className="carte-titre-icone"><Icone nom="colis" /> La demande</h2>
                </div>
              </div>
              <div className="sav-article">
                <span className="sav-article-nom">{f.produit_nom}</span>
                <span className="text-petit discret">
                  {[f.variante_libelle, f.sku ? `Réf. ${f.sku}` : null, f.ligne && f.ligne.quantite > 1 ? `${f.ligne.quantite} achetés` : null].filter(Boolean).join(" · ")}
                </span>
              </div>
              <blockquote className="sav-description">{f.description}</blockquote>
              {f.photos.length ? (
                <ul className="sav-photos" role="list" aria-label="Photos jointes par le client">
                  {f.photos.map((p, i) => (
                    <li key={p}>
                      <a href={urlFichier(p)} target="_blank" rel="noopener noreferrer" aria-label={`Agrandir la photo ${i + 1} sur ${f.photos.length} (nouvel onglet)`}>
                        <Image src={urlFichier(p)} alt={`Le défaut, photo ${i + 1}`} fill sizes="112px" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <dl className="liste-def sav-faits">
                {f.ligne && f.ligne.quantite > 1 ? (
                  <div>
                    <dt>Pièces touchées</dt>
                    <dd><b>{f.quantite} sur {f.ligne.quantite}</b></dd>
                  </div>
                ) : null}
                <div>
                  <dt>Souhait du client</dt>
                  <dd>{f.souhait ? <b>{SOUHAITS_SAV[f.souhait] ?? f.souhait}</b> : <span className="discret">non précisé</span>}</dd>
                </div>
                <div>
                  <dt>Numéro de série</dt>
                  <dd>{f.numero_serie ?? <span className="discret">non donné</span>}</dd>
                </div>
                <div>
                  <dt>Commande</dt>
                  <dd><Link href={`/gestion/${slug}/commandes/${f.commande.numero}`} className="lien">{f.commande.numero}</Link></dd>
                </div>
                <div>
                  <dt>{f.commande.mode_livraison === "retrait" ? "Retirée le" : "Livrée le"}</dt>
                  <dd>{f.commande.livree_le ? JOUR.format(new Date(f.commande.livree_le)) : "—"}</dd>
                </div>
                {f.ligne ? (
                  <div>
                    <dt>Prix payé</dt>
                    <dd><Prix millimes={f.ligne.prix_unitaire_millimes} /></dd>
                  </div>
                ) : null}
                <div>
                  <dt>Garantie</dt>
                  <dd>
                    {f.garantie.mois > 0
                      ? `${f.garantie.mois} mois annoncés : ${f.garantie.sous_garantie ? "encore couvert" : "échue"}`
                      : <span className="discret">aucune durée annoncée (Réglages)</span>}
                  </dd>
                </div>
              </dl>
            </section>

            {/* ---------------- L'historique ---------------- */}
            <section className="carte" aria-labelledby="historique-titre">
              <div className="carte-tete">
                <div>
                  <h2 id="historique-titre" className="carte-titre-icone"><Icone nom="journal" /> Historique</h2>
                </div>
              </div>
              <ol className="bo-journal">
                {f.historique.map((e, i) => (
                  <li key={`${e.le}-${i}`}>
                    <span className="bo-journal-point" aria-hidden="true" />
                    <span className="bo-journal-texte">
                      {libelleEvenement(e)}
                      {e.note ? <span className="bo-journal-detail"> — {e.note}</span> : null}
                      {e.mot ? <span className="bo-journal-detail">{e.statut_avant === e.statut_apres && !e.note ? " — " : " — au client : "}« {e.mot} »</span> : null}
                    </span>
                    <span className="bo-journal-meta">
                      <span className="bo-journal-auteur">{e.par_client ? "le client" : (nomDe(e.auteur) ?? "équipe")}</span> ·{" "}
                      <span className="bo-journal-quand">{quand(e.le, maintenant)}</span>
                    </span>
                  </li>
                ))}
              </ol>
              {agit ? (
                <form action={action} method="post" className="bo-formulaire mt-4 sav-noter">
                  <input type="hidden" name="geste" value="noter" />
                  <input type="hidden" name="statut" value={f.statut} />
                  <div className="champ flex-1">
                    <label htmlFor="note-historique" className="sr-only">Ajouter une note</label>
                    <input id="note-historique" name="note" required maxLength={1000} placeholder="Ajouter une note : pièce commandée, rappel prévu…" />
                  </div>
                  <button type="submit" className="btn btn-second">Ajouter</button>
                </form>
              ) : null}
            </section>
          </div>

          <aside className="pile bo-fiche-cote">
            {/* ---------------- Le client ---------------- */}
            <section className="carte" aria-labelledby="client-titre">
              <h2 id="client-titre" className="sr-only">Client</h2>
              <div className="bo-client">
                <span className="avatar avatar-l" style={styleAvatar(nom)} aria-hidden="true">{initiales(nom)}</span>
                <span className="bo-client-texte">
                  <span className="bo-client-nom">{nom}</span>
                  {telephone ? <a className="lien" href={lienAppel(telephone)}>{telephoneLisible(telephone)}</a> : null}
                </span>
              </div>
              {f.client ? (
                <>
                  <p className="ui-etats mt-3">
                    {f.client.compte && numeroVerifie ? <span className="ui-etat ui-etat-vert"><Icone nom="bouclier" taille={12} /> Numéro vérifié par SMS</span> : null}
                    <span className="ui-etat">{f.client.nb_commandes} commande{f.client.nb_commandes > 1 ? "s" : ""}</span>
                    {f.client.sav > 1 ? <span className="ui-etat ui-etat-ambre">{f.client.sav} demandes de SAV</span> : null}
                    {f.client.nb_refus > 0 ? <span className="ui-etat ui-etat-rouge">{f.client.nb_refus} refus à la livraison</span> : null}
                  </p>
                  <p className="text-petit discret mt-3 bo-client-depuis">
                    <Link href={`/gestion/${slug}/clients/${f.client.telephone.replace(/\D/g, "")}`} className="lien">Voir sa fiche <Icone nom="droite" taille={12} /></Link>
                  </p>
                </>
              ) : null}
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
