import Link from "next/link";
import { Icone } from "./Icone";
import { Confirmation } from "./Confirmation";
import { ChoixFichier } from "./ChoixFichier";
import { Liste } from "./Liste";
import { enumere, jourEntier } from "@/lib/console/depart";
import { numeroFixe, numeroLisible } from "@/lib/legal";
import { formateMontant } from "@/lib/prix";
import { montant } from "@/lib/console/skanfact";
import { commentPayee, echues, messageConsigne, messageRelance, MOYENS, payeeDite, relanceDite, type Canal, type Consigne, type FactureSuivie, type RelanceLue } from "@/lib/console/relance";
import type { Paiement } from "@/lib/console/payer";

/* ============================================================================
   RELANCER UN CLIENT (…_vendu_facture_encaisse_relance ; alpha, console N108)
   — sous ce qu'il doit : l'e-mail prêt, relu et corrigé avant de partir ; le
   même texte pour WhatsApp ; un appel qu'on note. Rien ne part tout seul, et
   chaque relance garde sa date et son auteur.
   ========================================================================== */

export type AQui = { nom: string | null; telephone: string | null; whatsapp: string | null; email: string | null };
export type RelanceGardee = RelanceLue & { numeros: string[]; montant: number; a_qui: string | null };

export function Relancer({ base, slug, nom, factures, courriels, contact, paiement, relances, maintenant, repris }: {
  base: string; slug: string; nom: string;
  factures: FactureSuivie[];
  /** Les propriétaires, qui reçoivent l'e-mail ; sans eux, celui de la fiche. */
  courriels: string[]; contact: AQui | null; paiement: Paiement | null; relances: RelanceGardee[]; maintenant: number;
  /** Un envoi refusé rend ce qui avait été écrit. */
  repris?: { sujet?: string; texte?: string };
}) {
  const echu = echues(factures, maintenant);
  // Il dit les avoir payées : on ne les réclame plus, on vérifie le relevé (alpha, console N123).
  const dites = factures.filter((f) => f.dite_payee && f.consigne?.genre !== "ne_pas_payer");
  if (!echu && relances.length === 0 && dites.length === 0) return null;
  const adresses = courriels.length ? courriels : contact?.email ? [contact.email] : [];
  const mobile = contact?.whatsapp ?? (contact?.telephone && !numeroFixe(contact.telephone) ? contact.telephone : null);
  const m = echu ? messageRelance({ nom, contact: contact?.nom ?? null, echu, paiement }) : null;
  return (
    <section className="carte" aria-labelledby="t-relancer" id="relancer">
      <div className="carte-tete">
        <div>
          <h2 id="t-relancer" className="carte-titre-icone"><Icone nom="cloche" /> Relancer</h2>
          <p>{echu
            ? <><b>{formateMontant(echu.total)} TND</b> échus : {enumere(echu.factures.map((f) => `${f.numero}, depuis ${f.jours} jour${f.jours > 1 ? "s" : ""}`))}. Rien ne part sans vous.</>
            : dites.length ? "Rien à relancer pour l'instant." : "Plus rien d'échu. Ce qui a été fait :"}</p>
        </div>
      </div>
      {dites.map((f) => (
        <p key={f.numero} className="message" role="note"><span><b>{f.numero}</b>, {montant(f.reste, f.devise ?? "TND")} : il dit l&apos;avoir {payeeDite(f.dite_payee!)}. Vérifiez votre relevé, puis saisissez le règlement dans SkanFact. Elle reste due d&apos;ici là.</span></p>
      ))}
      {relances.length ? (
        <ul className="fa-relances" role="list" aria-label="Relances déjà faites">
          {relances.map((r) => (
            <li key={r.le}><Icone nom="coche" taille={14} /> <span>{relanceDite(r, maintenant)} : {enumere(r.numeros)}, {formateMontant(r.montant)} TND{r.a_qui ? <span className="discret"> · {r.a_qui}</span> : null}</span></li>
          ))}
        </ul>
      ) : echu ? <p className="aide">Pas encore relancée.</p> : null}
      {!echu || !m ? null : adresses.length === 0 && !contact?.telephone && !mobile ? (
        <p className="message message-attention" role="note">
          <span><b>Personne à relancer :</b> cette boutique n&apos;a ni propriétaire, ni téléphone, ni e-mail. <Link href={`/boutiques/${slug}#client`}>Notez qui appeler</Link>.</span>
        </p>
      ) : (
        <div className="fa-relancer">
          {paiement ? null : (
            <p className="message message-attention" role="note"><span>Votre RIB n&apos;est pas saisi : le message ne peut pas dire où payer. <Link href="/revenus/factures#t-paiement">Le saisir</Link>.</span></p>
          )}
          {adresses.length ? (
            <details className="mt-appliquer fa-pli" data-reste-ouvert open={Boolean(repris?.texte) || undefined}>
              <summary className="btn btn-primaire"><Icone nom="courriel" taille={16} /> Préparer l&apos;e-mail</summary>
              <form action={`${base}/relance`} method="post" className="formulaire" aria-label="L'e-mail de relance, à relire">
                <input type="hidden" name="canal" value="email" />
                <p className="aide">À {enumere(adresses)}. Relisez, corrigez, puis envoyez. Un bouton vers ses factures s&apos;ajoute sous le texte.</p>
                <div className="champ">
                  <label htmlFor="rl-sujet">Sujet</label>
                  <input id="rl-sujet" name="sujet" className="entree" required maxLength={150} defaultValue={repris?.sujet ?? m.sujet} />
                </div>
                <div className="champ">
                  <label htmlFor="rl-texte">Message</label>
                  <textarea id="rl-texte" name="texte" className="entree" required minLength={20} maxLength={3000} rows={13} defaultValue={repris?.texte ?? m.texte} />
                </div>
                <div><button type="submit" className="btn btn-primaire">Envoyer et noter la relance</button></div>
              </form>
            </details>
          ) : <p className="aide">Aucun e-mail connu : ni propriétaire, ni adresse sur sa fiche.</p>}
          {mobile ? (
            <Geste canal="whatsapp" base={base} a={mobile} bouton="C'est envoyé : le noter">
              <a href={`https://wa.me/${mobile.replace(/\D/g, "")}?text=${encodeURIComponent(m.texte)}`} target="_blank" rel="noopener noreferrer" className="btn btn-second"
                aria-label={`Ouvrir WhatsApp au ${numeroLisible(mobile)}, le message écrit d'avance (nouvel onglet)`}><Icone nom="message" taille={16} /> Ouvrir WhatsApp, message prêt</a>
            </Geste>
          ) : null}
          {contact?.telephone ? (
            <Geste canal="appel" base={base} a={contact.telephone} bouton="Je l'ai eu : le noter">
              <a href={`tel:${contact.telephone}`} className="btn btn-second"><Icone nom="telephone" taille={16} /> Appeler le {numeroLisible(contact.telephone)}</a>
            </Geste>
          ) : <p className="aide">Aucun téléphone noté : <Link href={`/boutiques/${slug}#client`}>l&apos;ajouter à sa fiche</Link>.</p>}
        </div>
      )}
    </section>
  );
}

/** Ouvrir WhatsApp ou appeler n'est pas avoir relancé : c'est la personne qui le dit, d'un second geste. */
function Geste({ canal, base, a, bouton, children }: { canal: Canal; base: string; a: string; bouton: string; children: React.ReactNode }) {
  return (
    <form action={`${base}/relance`} method="post" className="fa-geste">
      <input type="hidden" name="canal" value={canal} />
      <input type="hidden" name="a_qui" value={a} />
      {children}
      <button type="submit" className="btn btn-fantome btn-petit">{bouton}</button>
    </form>
  );
}

/** Ce qui attend d'être relu avant de partir : la consigne choisie, et le mot qui l'accompagne (alpha, console N124). */
export type ARelire = { numero: string; genre: "" | Consigne["genre"]; echeance: string | null; mot: string; sujet?: string; texte?: string;
  /** Déjà écrite chez le commerçant : seul l'e-mail n'est pas parti. */
  enregistree?: boolean };

/** Une facture qu'on a dit de ne pas payer, ou dont on repousse l'échéance, et son PDF (alpha, mourad N066) ; ce que le client dit en
 *  avoir payé (console N123). `aRelire` : le message prêt, qui ne part qu'une fois relu. */
export function SuiviFacture({ base, nom, contact, facture: f, aujourdhui, peutConsigner, courriels, aRelire }: {
  base: string; nom: string; contact: string | null; facture: FactureSuivie; aujourdhui: string;
  /** Dire de ne pas payer engage SkanEcom : le super-administrateur seul. */
  peutConsigner: boolean; courriels: string[]; aRelire: ARelire | null;
}) {
  if (!f.numero) return null;
  const id = f.numero.replace(/[^A-Za-z0-9-]/g, "");
  const c = f.consigne, d = f.dite_payee;
  return (
    <div className="fa-consigne" id={`suivi-${id}`}>
      {c ? <p><span className="ui-etat ui-etat-point ui-etat-bleu">{c.genre === "ne_pas_payer" ? "Dit : ne pas la payer" : `Repoussée au ${jourEntier(f.echeance!)}`}</span>{c.mot ? <span> «&nbsp;{c.mot}&nbsp;»</span> : null}{c.genre === "ne_pas_payer" ? <span className="aide"> Elle reste due dans SkanFact tant que vous n&apos;y faites pas l&apos;avoir.</span> : null}</p> : null}
      {d ? (
        <form action={`${base}/paye`} method="post" className="fa-dite">
          <input type="hidden" name="numero" value={f.numero} />
          <p><span className="ui-etat ui-etat-point ui-etat-ambre">Il dit l&apos;avoir payée</span> <span>{commentPayee(d)}.</span> <span className="aide">Plus de relance. Elle reste due jusqu&apos;au règlement saisi dans SkanFact{d.par ? ` (noté par ${d.par})` : ""}.</span></p>
          <button type="submit" name="annuler" value="1" className="btn btn-fantome btn-petit">Finalement, il n&apos;a pas payé</button>
        </form>
      ) : null}
      {f.pdf ? <p className="aide">Son PDF : <a href={`${base}/document?${new URLSearchParams({ numero: f.numero })}`} download>{f.pdf}</a>, chez le commerçant aussi.</p> : null}
      {aRelire && peutConsigner ? <MotARelire base={base} nom={nom} contact={contact} facture={f} courriels={courriels} m={aRelire} id={id} /> : null}
      <div className="fa-suites">
        {c?.genre === "ne_pas_payer" ? null : (
          <details className="mt-appliquer fa-pli">
            <summary className="btn btn-fantome btn-petit">{d ? "Corriger ce qu'il dit avoir payé…" : "Il dit avoir payé…"}</summary>
            <form action={`${base}/paye`} method="post" className="formulaire" aria-label={`Il dit avoir payé ${f.numero}`}>
              <input type="hidden" name="numero" value={f.numero} />
              <div className="champ">
                <label htmlFor={`dp-le-${id}`}>Payée le, d&apos;après lui</label>
                <input id={`dp-le-${id}`} name="le" type="date" className="entree" required max={aujourdhui} defaultValue={d?.le ?? aujourdhui} />
              </div>
              <div className="champ">
                <label htmlFor={`dp-moyen-${id}`}>Comment</label>
                <Liste id={`dp-moyen-${id}`} name="moyen" className="entree" defaultValue={d?.moyen ?? "virement"}>
                  {Object.entries(MOYENS).map(([cle, dit]) => <option key={cle} value={cle}>{dit.charAt(0).toUpperCase()}{dit.slice(1)}</option>)}
                </Liste>
              </div>
              <div className="champ">
                <label htmlFor={`dp-ref-${id}`}>Référence <span className="discret">(facultatif)</span></label>
                <input id={`dp-ref-${id}`} name="reference" className="entree" maxLength={80} defaultValue={d?.reference ?? ""} autoComplete="off" placeholder="Numéro du virement ou du chèque" />
                <span className="aide">La relance s&apos;arrête. La facture reste due jusqu&apos;à ce que vous saisissiez son règlement dans SkanFact ; le client lit sur sa page Abonnement que c&apos;est noté.</span>
              </div>
              <div><button type="submit" className="btn btn-second">Noter</button></div>
            </form>
          </details>
        )}
        {peutConsigner ? (
          <details className="mt-appliquer fa-pli">
            <summary className="btn btn-fantome btn-petit">{c || f.pdf ? "Changer…" : "Ne pas payer, repousser, joindre le PDF…"}</summary>
            <div className="fa-consigne-forms">
              <form action={`${base}/consigne`} method="post" className="formulaire" aria-label={`Ce que le client doit faire de ${f.numero}`}>
                <input type="hidden" name="numero" value={f.numero} />
                <div className="champ">
                  <label htmlFor={`cg-genre-${id}`}>Ce que le client doit faire</label>
                  <Liste id={`cg-genre-${id}`} name="genre" className="entree" defaultValue={c?.genre ?? ""}>
                    <option value="">La payer, comme prévu</option>
                    <option value="ne_pas_payer">Ne pas la payer</option>
                    <option value="repoussee">La payer plus tard</option>
                  </Liste>
                  <span className="aide">Il le lit sur sa page Abonnement ; ici, elle n&apos;est plus en retard. L&apos;avoir qui l&apos;annule se fait dans SkanFact.</span>
                </div>
                <div className="champ">
                  <label htmlFor={`cg-jour-${id}`}>Sa nouvelle échéance <span className="discret">(pour « plus tard »)</span></label>
                  <input id={`cg-jour-${id}`} name="echeance" type="date" className="entree" min={aujourdhui} defaultValue={c?.genre === "repoussee" ? f.echeance ?? "" : ""} />
                </div>
                <div className="champ">
                  <label htmlFor={`cg-mot-${id}`}>Un mot <span className="discret">(facultatif)</span></label>
                  <input id={`cg-mot-${id}`} name="mot" className="entree" maxLength={300} defaultValue={c?.mot ?? ""} placeholder="Elle est en double, nous l'annulons." />
                </div>
                {courriels.length ? null : <p className="aide">Pas de propriétaire à qui l&apos;écrire : il le lira sur sa page Abonnement.</p>}
                <div className="fa-geste">
                  {courriels.length ? <button type="submit" name="etape" value="relire" className="btn btn-second">Relire l&apos;e-mail avant l&apos;envoi</button> : null}
                  <button type="submit" name="etape" value="sans" className={courriels.length ? "btn btn-fantome" : "btn btn-second"}>{courriels.length ? "Enregistrer sans écrire" : "Enregistrer"}</button>
                </div>
              </form>
              <form action={`${base}/pdf`} method="post" encType="multipart/form-data" className="formulaire" aria-label={`Le PDF de ${f.numero}`}>
                <input type="hidden" name="numero" value={f.numero} />
                <div className="champ">
                  <label htmlFor={`cg-pdf-${id}`}>La facture en PDF</label>
                  <ChoixFichier id={`cg-pdf-${id}`} name="fichier" accept="application/pdf,.pdf" required aideId={`cg-pdf-aide-${id}`} />
                  <span className="aide" id={`cg-pdf-aide-${id}`}>Prenez-la dans SkanFact. Le commerçant la télécharge depuis sa page Abonnement.</span>
                </div>
                <div><button type="submit" className="btn btn-second">{f.pdf ? "Remplacer le PDF" : "Joindre le PDF"}</button></div>
              </form>
              {f.pdf ? (
                <Confirmation id={`retirer-pdf-${id}`} declencheur="Retirer le PDF" classeDeclencheur="btn btn-fantome btn-petit" titre={`Retirer le PDF de ${f.numero} ?`}
                  texte="Le commerçant ne pourra plus le télécharger. La facture, elle, ne change pas." action={`${base}/pdf`} champs={{ numero: f.numero, retirer: "1" }} bouton="Retirer" />
              ) : null}
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

/** L'e-mail tel qu'il partira, à corriger. La page dit ce qui est fait : rien encore, ou la consigne sans son e-mail (l'envoi a échoué). */
function MotARelire({ base, nom, contact, facture: f, courriels, m, id }: { base: string; nom: string; contact: string | null; facture: FactureSuivie; courriels: string[]; m: ARelire; id: string }) {
  const consigne = m.genre ? { genre: m.genre, mot: m.mot || null } : null;
  const pret = messageConsigne({ nom, contact, numero: f.numero!, reste: f.reste, devise: f.devise, consigne, echeance: m.echeance, deja: Boolean(f.consigne) });
  return (
    <form action={`${base}/consigne`} method="post" className="formulaire fa-a-relire" aria-label={`L'e-mail au sujet de ${f.numero}, à relire`}>
      <input type="hidden" name="numero" value={f.numero!} />
      <input type="hidden" name="genre" value={m.genre} />
      <input type="hidden" name="echeance" value={m.echeance ?? ""} />
      <input type="hidden" name="mot" value={m.mot} />
      <p><b>{m.enregistree ? "La consigne est enregistrée, l'e-mail n'est pas parti." : "À relire : rien n'est encore enregistré ni parti."}</b> <span className="aide">L&apos;e-mail ira à {enumere(courriels)}, avec un bouton vers ses factures.</span></p>
      <div className="champ">
        <label htmlFor={`cr-sujet-${id}`}>Sujet</label>
        <input id={`cr-sujet-${id}`} name="sujet" className="entree" required maxLength={150} defaultValue={m.sujet ?? pret.sujet} />
      </div>
      <div className="champ">
        <label htmlFor={`cr-texte-${id}`}>Message</label>
        <textarea id={`cr-texte-${id}`} name="texte" className="entree" required minLength={20} maxLength={3000} rows={9} defaultValue={m.texte ?? pret.texte} />
      </div>
      <div className="fa-geste">
        <button type="submit" name="etape" value="envoyer" className="btn btn-primaire">{m.enregistree ? "Réessayer l'envoi" : "Enregistrer et envoyer"}</button>
        {m.enregistree ? null : <button type="submit" name="etape" value="sans" formNoValidate className="btn btn-second">Enregistrer sans écrire</button>}
        <Link href={base} className="btn btn-fantome">{m.enregistree ? "Ne pas écrire" : "Ne rien faire"}</Link>
      </div>
    </form>
  );
}
