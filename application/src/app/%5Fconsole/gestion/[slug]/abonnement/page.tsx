import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { BoutonsAppeler } from "@/components/console/Appeler";
import { contactSkanEcom } from "@/lib/console/joindre";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { GROUPES_DROITS, SANS_FORMULE, fermeesDites, prixDit, type Offre } from "@/lib/console/formules";
import { jourLisible, joursDepuis, montant } from "@/lib/console/skanfact";
import { quand } from "@/lib/gestion/libelles";
import { compteSms, type SmsDuMois } from "@/lib/gestion/sms";
import { typographie } from "@/lib/typographie";
import { DIRECTION } from "@/lib/gestion/tableau";
import { formateMontant } from "@/lib/prix";
import { prochaineFactureDite, ribLisible, timbreDit, toutCompris, type Paiement } from "@/lib/console/payer";
import { auSoir, demandeArret, SUJET_ARRET } from "@/lib/console/depart";
import { consigneDite, payeeDite, type Consigne, type DitePayee } from "@/lib/console/relance";
import type { EtatArret } from "@/components/console/BandeauSuspension";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { Confirmation } from "@/components/console/Confirmation";
import { PIECES, pieceDite, type GenrePiece, type Piece } from "@/lib/identite";
import { dateFr } from "@/lib/dates";
import { deNom } from "@/lib/de-nom";

export const metadata: Metadata = { title: "Abonnement" };

type Abonnement = {
  formule: { code: string; nom: string; description: string | null } | null;
  prix: number | null;
  personnalisee: boolean;
  demonstration: boolean;
  contact: string | null;
  /** Où payer ses factures SkanEcom ; null tant que la console ne l'a pas réglé. */
  payer: Paiement | null;
  droits: { code: string; groupe: string; libelle: string; description: string | null; ouvert: boolean; requise: string | null; jusqu_au?: string | null }[];
  offre: Offre | null;
  /** Les formules qui ajoutent quelque chose à la sienne. */
  formules: { nom: string; description: string | null; prix: number | null; ttc?: number | null; en_plus: string[] }[];
  facturation: {
    raison_sociale: string;
    lue_le: string | null;
    soldes: { devise: string; reste: string; echu: string; facturesAPayer: number; facturesEchues: number }[];
    retard: { depuis: string; jours: number; numero: string | null } | null;
    dernier_reglement: { date: string; montant: string; devise: string; facture: string | null } | null;
    factures: { numero: string | null; date: string; echeance: string | null; devise: string; net: string; reste: string; objet: string | null;
      /** Ce que SkanEcom a dit d'en faire (« ne la payez pas »), et le nom de son PDF, s'il est là. */
      consigne?: Consigne | null; pdf?: string | null; dite_payee?: DitePayee | null }[];
  } | null;
  envois: { mois: string; email: { envoyes: number; quota: number | null }; sms: SmsDuMois };
};

const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });
const LE = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const JOUR_TUNIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
const nombre = (n: number) => n.toLocaleString("fr-FR");

/* ============================================================================
   L'ABONNEMENT DU COMMERÇANT (migration …_gestion_abonnement) — ce qu'il
   paie à SkanEcom, en lecture : sa formule (ou « sur mesure »), son prix,
   ce qu'elle ouvre et ce qui vient avec une formule supérieure ; ses
   factures SkanEcom à payer, telles que la console les a lues dans SkanFact ;
   ses envois du mois face à ce qui est compris. Rien ne se paie ni ne se
   saisit ici : aucune carte n'est demandée sur SkanEcom.
   La direction de la boutique.
   ========================================================================== */
export default async function PageAbonnement({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; champ?: string; nom?: string; genre?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  // Les autres rôles : vers les Réglages (sa place au menu), avec l'avis « réservé ».
  if (!DIRECTION.includes(boutique.role)) redirect(`/gestion/${slug}/reglages?reserve=abonnement`);
  const sb = await clientSession();
  // Sa pièce d'identité, s'il n'a pas de matricule : le propriétaire seul la donne et la voit.
  const proprietaire = boutique.role === "proprietaire" && !boutique.support_jusqu_a;
  const [{ data, error }, { data: di }, contact, { data: arret }, { data: tickets }] = await Promise.all([
    sb.rpc("gestion_abonnement", { p_boutique_id: boutique.boutique_id }),
    proprietaire ? sb.rpc("gestion_identite", { p_boutique_id: boutique.boutique_id }) : Promise.resolve({ data: null }),
    contactSkanEcom(),
    sb.rpc("gestion_suspension", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_tickets", { p_boutique_id: boutique.boutique_id, p_vue: "en_cours", p_limite: 200, p_decalage: 0 }),
  ]);
  const fermeLe = (arret as EtatArret | null)?.ferme_le ?? null;
  const demande = ((tickets as { tickets?: { numero: number; sujet: string }[] } | null)?.tickets ?? []).find((t) => t.sujet === SUJET_ARRET) ?? null;
  const identite = di as { matricule: string | null; piece: Piece | null } | null;
  if (error) throw new Error(`Abonnement illisible : ${error.message}`);
  const a = data as Abonnement;
  const maintenant = new Date();
  const ouverts = a.droits.filter((d) => d.ouvert).length;
  const f = a.facturation;
  const prix = prixDit(a.offre ?? { prix: a.prix });
  const ecrire = (sujet: string) => (a.contact ? `mailto:${a.contact}?subject=${encodeURIComponent(`${sujet} — ${boutique.nom}`)}` : null);
  const moisLu = MOIS.format(new Date(`${a.envois.mois}T00:00:00Z`));
  // « Envois d'octobre », « Envois de mai ».
  const duMois = `${/^[aeiouéâ]/i.test(moisLu) ? "d'" : "de "}${moisLu}`;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/reglages`}><Icone nom="retour" taille={14} /> Réglages</Link>}
        titre="Abonnement"
        description="Votre formule SkanEcom, ce qu'elle ouvre, et vos factures à payer. Aucune carte bancaire n'est demandée sur SkanEcom."
      />
      <div className="grille-2 ab-grille">
        {/* Ce qui est à payer d'abord (téléphone, lecture) ; sur grand écran, à droite. */}
        <div className="pile ab-col-factures">
          <section className="carte" aria-labelledby="t-ab-factures">
            <div className="carte-tete">
              <div>
                <h2 id="t-ab-factures" className="carte-titre-icone"><Icone nom="fichier" /> Factures à payer</h2>
                <p>
                  {a.demonstration ? "Une boutique de démonstration n'est pas facturée."
                    : !f ? "Vos factures SkanEcom paraîtront ici, dès que SkanEcom aura relié votre boutique à sa facturation."
                    : f.lue_le ? `Au nom ${deNom(f.raison_sociale)} · situation lue ${quand(f.lue_le, maintenant)}.`
                    : `Au nom ${deNom(f.raison_sociale)} · pas encore lue.`}
                </p>
              </div>
            </div>
            {f && f.lue_le ? (
              <div className="pile">
                {f.soldes.length === 0 ? (
                  <p className="fa-ajour"><span className="ui-etat ui-etat-point ui-etat-vert">À jour</span> Rien à payer.</p>
                ) : (
                  f.soldes.map((d) => (
                    <dl key={d.devise} className="chiffres-cles fa-chiffres ab-chiffres">
                      <div className="chiffre-cle">
                        <dt>Reste à payer</dt>
                        <dd>{montant(d.reste, d.devise)}</dd>
                        <p className="aide">{d.facturesAPayer} facture{d.facturesAPayer > 1 ? "s" : ""}</p>
                      </div>
                      <div className={`chiffre-cle${d.facturesEchues ? " fa-echu" : ""}`}>
                        <dt>Dont échu</dt>
                        <dd>{montant(d.echu, d.devise)}</dd>
                        <p className="aide">{d.facturesEchues ? `${d.facturesEchues} facture${d.facturesEchues > 1 ? "s" : ""} échue${d.facturesEchues > 1 ? "s" : ""}` : "rien d'échu"}</p>
                      </div>
                    </dl>
                  ))
                )}
                {f.retard ? (
                  <p className="fa-retard">
                    <Icone nom="alerte" taille={16} />
                    <span>En retard depuis <b>{f.retard.jours} jour{f.retard.jours > 1 ? "s" : ""}</b> : <span className="whitespace-nowrap">{f.retard.numero ?? "une facture"}</span>, échue le {jourLisible(f.retard.depuis)}.</span>
                  </p>
                ) : null}
                {f.factures.length ? (
                  <ul className="ab-factures" role="list" aria-label="Factures à payer">
                    {f.factures.map((x, k) => {
                      // « Ne la payez pas » : elle n'est plus en retard, quoi que dise son échéance (alpha, mourad N066).
                      const j = x.echeance && x.consigne?.genre !== "ne_pas_payer" ? joursDepuis(x.echeance, maintenant.getTime()) : null;
                      const consigne = consigneDite(x.consigne, x.echeance);
                      return (
                        <li key={`${x.numero ?? "sans"}-${k}`} className="ab-facture">
                          <span className="ab-facture-tete">
                            <b className="fa-numero">{x.numero ?? "Sans numéro"}</b>
                            <b className="tabular-nums whitespace-nowrap">{montant(x.reste, x.devise)}</b>
                          </span>
                          <span className="ab-facture-detail discret">
                            {x.objet ? `${x.objet} · ` : ""}émise le {jourLisible(x.date)}
                            {x.reste !== x.net ? ` · reste sur ${montant(x.net, x.devise)}` : ""}
                          </span>
                          <span className="ab-facture-echeance">
                            <span className="discret">Échéance le <span className="tabular-nums">{jourLisible(x.echeance)}</span></span>
                            {j === null ? null : j > 0 ? (
                              <span className={`ui-etat ui-etat-point ${x.dite_payee ? "ui-etat-ambre" : "ui-etat-rouge"}`}>échue depuis {j} j</span>
                            ) : j === 0 ? (
                              <span className="ui-etat ui-etat-point ui-etat-ambre">échoit aujourd&apos;hui</span>
                            ) : (
                              <span className="discret">dans {-j} j</span>
                            )}
                          </span>
                          {consigne ? <span className="ab-facture-consigne"><Icone nom="message" taille={14} /> <span>{consigne}</span></span> : null}
                          {x.dite_payee ? <span className="ab-facture-consigne"><Icone nom="coche" taille={14} /> <span>Vous nous avez dit l&apos;avoir {payeeDite(x.dite_payee)}. C&apos;est noté : elle quitte cette liste dès que nous voyons votre paiement.</span></span> : null}
                          {x.pdf && x.numero ? (
                            <a className="btn-lien ab-facture-pdf" href={`/gestion/${slug}/abonnement/facture?${new URLSearchParams({ numero: x.numero })}`} download>
                              <Icone nom="telecharger" taille={14} /> Télécharger la facture en PDF
                            </a>
                          ) : x.numero && x.consigne?.genre !== "ne_pas_payer" && !boutique.support_jusqu_a ? (
                            // SkanFact ne donne le PDF à personne d'autre qu'à SkanEcom (06-facturation-skanfact.md, § 6 bis) : il se demande.
                            <Link className="btn-lien ab-facture-pdf" href={`/gestion/${slug}/assistance/nouveau?${new URLSearchParams({
                              categorie: "abonnement", sujet: `Ma facture ${x.numero} en PDF`, depuis: `/gestion/${slug}/abonnement`,
                              texte: `Bonjour, il me faut la facture ${x.numero} en PDF pour ma comptabilité.`,
                            })}`}>
                              <Icone nom="message" taille={14} /> Demander cette facture en PDF
                            </Link>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {f.dernier_reglement ? (
                  <p className="aide">
                    Dernier règlement : <b className="tabular-nums">{montant(f.dernier_reglement.montant, f.dernier_reglement.devise)}</b> le {jourLisible(f.dernier_reglement.date)}
                    {f.dernier_reglement.facture ? `, sur ${f.dernier_reglement.facture}` : ""}.
                  </p>
                ) : null}
              </div>
            ) : null}
            {f && a.payer ? (
              <div className="ab-payer">
                <h3>Payer par virement</h3>
                <dl>
                  <div><dt>Titulaire</dt><dd>{a.payer.titulaire}</dd></div>
                  {a.payer.banque ? <div><dt>Banque</dt><dd>{a.payer.banque}</dd></div> : null}
                  <div className="ab-payer-rib"><dt>RIB</dt><dd className="ab-rib"><span>{ribLisible(a.payer.rib)}</span> <BoutonCopier texte={a.payer.rib} libelle="Copier" classe="btn btn-second btn-petit" /></dd></div>
                </dl>
                <p className="aide">Écrivez le numéro de la facture dans le motif du virement. Elle quitte cette liste dès que SkanEcom a noté votre paiement.</p>
              </div>
            ) : null}
            {f ? (
              <div className="carte-pied ab-pied">
                <p className="aide">{a.payer ? "Le PDF d'une facture n'arrive pas encore tout seul : demandez-le, SkanEcom le joint sur cette page. Une question ? Écrivez à SkanEcom." : "Le PDF d'une facture n'arrive pas encore tout seul : demandez-le, SkanEcom le joint sur cette page. Pour la régler, ou pour une question, écrivez à SkanEcom."}</p>
                {ecrire("Facture") ? (
                  <a href={ecrire("Facture")!} className="btn btn-second btn-petit"><Icone nom="courriel" taille={14} /> Écrire à SkanEcom</a>
                ) : null}
                <BoutonsAppeler contact={contact} />
              </div>
            ) : null}
          </section>

          {identite && !a.demonstration ? (
            <section className="carte" aria-labelledby="t-ab-identite">
              <div className="carte-tete">
                <div>
                  <h2 id="t-ab-identite" className="carte-titre-icone"><Icone nom="bouclier" /> Qui est facturé</h2>
                  <p>Ce que la loi demande d&apos;écrire sur vos factures SkanEcom.</p>
                </div>
              </div>
              {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
              {identite.piece ? (
                <div className="ab-piece">
                  <p><b>{identite.piece.nom}</b><br />{pieceDite(identite.piece)}</p>
                  <p className="aide">Donnée le {LE.format(new Date(identite.piece.donnee_le))}. {identite.piece.lue_le ? `SkanEcom l'a lue le ${LE.format(new Date(identite.piece.lue_le))}, pour votre facture.` : "SkanEcom ne l'a pas encore lue."}</p>
                  <Confirmation id="retirer-piece" declencheur="Retirer" classeDeclencheur="btn btn-fantome btn-petit" titre="Retirer votre pièce d'identité ?"
                    texte="Son numéro est effacé pour de bon. Sans matricule ni pièce d'identité, SkanEcom ne peut pas établir votre prochaine facture."
                    action={`/gestion/${slug}/abonnement/identite`} champs={{ geste: "retirer" }} bouton="Retirer" />
                </div>
              ) : identite.matricule ? (
                <p>Matricule fiscal <b className="whitespace-nowrap">{identite.matricule}</b> <span className="discret">(<Link href={`/gestion/${slug}/reglages/legal`} className="btn-lien">Informations légales</Link>)</span></p>
              ) : (
                <p>Votre matricule fiscal n&apos;est pas noté&nbsp;: écrivez-le dans <Link href={`/gestion/${slug}/reglages/legal`} className="btn-lien">Informations légales</Link>. Vous n&apos;en avez pas&nbsp;? Donnez votre pièce d&apos;identité ici.</p>
              )}
              <details className="ab-piece-pli" open={Boolean(v.erreur) || undefined}>
                <summary className="btn btn-second btn-petit">{identite.piece ? "Changer la pièce" : "Je n'ai pas de matricule fiscal"}</summary>
                <form action={`/gestion/${slug}/abonnement/identite`} method="post" className="formulaire" autoComplete="off">
                  <fieldset className="champ">
                    <legend>Votre pièce</legend>
                    <div className="tk-apres-choix">
                      {(Object.keys(PIECES) as GenrePiece[]).map((g) => (
                        <label key={g} className="tk-puce"><input type="radio" name="genre" value={g} defaultChecked={(v.genre ?? identite.piece?.genre ?? "cin") === g} /> <span>{PIECES[g].titre}</span></label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="champ">
                    <label htmlFor="ab-nom">Nom et prénom, comme sur la pièce</label>
                    <input id="ab-nom" name="nom" className="entree" required minLength={3} maxLength={120} defaultValue={v.nom ?? identite.piece?.nom ?? ""} />
                  </div>
                  <div className="champ">
                    <label htmlFor="ab-numero">Son numéro</label>
                    <input id="ab-numero" name="numero" className="entree" required maxLength={24} spellCheck={false} aria-describedby="ab-numero-aide" />
                    <span className="aide" id="ab-numero-aide">Il est chiffré dès l&apos;envoi. Vous seul et le responsable de SkanEcom pouvez y accéder ; il ne part dans aucun e-mail, et chaque lecture se voit ici.</span>
                  </div>
                  <div><button type="submit" className="btn btn-primaire">Enregistrer</button></div>
                </form>
              </details>
            </section>
          ) : null}

          <section className="carte" aria-labelledby="t-ab-envois">
            <div className="carte-tete">
              <div>
                <h2 id="t-ab-envois" className="carte-titre-icone"><Icone nom="message" /> Envois {duMois}</h2>
                <p>Les e-mails et les SMS partis pour votre boutique : codes de connexion, suivi des commandes, lettre.</p>
              </div>
            </div>
            <ul className="ab-envois" role="list">
              {([["email", "E-mails", a.envois.email], ["sms", "SMS", a.envois.sms]] as const).map(([cle, titre, e]) => {
                const part = e.quota ? Math.min(100, Math.round((e.envoyes / e.quota) * 100)) : null;
                return (
                  <li key={cle} className="ab-envoi" data-plein={part !== null && part >= 90 ? "" : undefined}>
                    <span className="ab-envoi-tete">
                      <b>{titre}</b>
                      <span className="tabular-nums">
                        {nombre(e.envoyes)}{e.quota !== null ? <span className="discret"> sur {nombre(e.quota)} compris</span> : <span className="discret"> envoyé{e.envoyes > 1 ? "s" : ""}, sans limite fixée</span>}
                      </span>
                    </span>
                    {part !== null ? (
                      <span className="ab-jauge" role="meter" aria-label={`${titre} : ${part} % de ce qui est compris`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={part}>
                        <span style={{ inlineSize: `${part}%` }} />
                      </span>
                    ) : null}
                    {cle === "sms" && a.envois.sms.quota !== null ? <span className="aide">{typographie(compteSms(a.envois.sms))}</span> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <div className="pile ab-col-formule">
          <section className="carte" aria-labelledby="t-ab-formule">
            <div className="carte-tete">
              <div>
                <h2 id="t-ab-formule" className="carte-titre-icone"><Icone nom="cle" /> Votre formule</h2>
                <p>
                  {!a.droits.length || ouverts === a.droits.length
                    ? `Toutes les fonctions sont ouvertes à ${boutique.nom}.`
                    : `${ouverts} fonction${ouverts > 1 ? "s" : ""} sur ${a.droits.length} ouverte${ouverts > 1 ? "s" : ""} à ${boutique.nom} ; ${fermeesDites(a.droits.filter((d) => !d.ouvert).map((d) => d.requise))}.`}
                </p>
              </div>
            </div>
            <div className="ab-formule">
              <p className="ab-formule-nom">
                <b>{a.formule?.nom ?? SANS_FORMULE}</b>
                {a.personnalisee ? <span className="ui-etat ui-etat-point ui-etat-bleu">ajustée pour votre boutique</span> : null}
              </p>
              {prix ? (
                <p className="ab-formule-prix"><b className="tabular-nums">{prix.montant}</b> <span className="discret">par mois, {prix.suite}</span></p>
              ) : null}
              {prix && !a.demonstration ? <p className="ab-a-virer">{timbreDit(a.offre ?? { prix: a.prix })}</p> : null}
              {a.formule?.description ? <p className="aide">{a.formule.description}</p> : null}
              {a.demonstration ? null : (
                <p className="aide">
                  {prochaineFactureDite(a.offre, JOUR_TUNIS.format(maintenant))}{" "}
                  Les règles de paiement et d&apos;arrêt sont dans les <Link href={`/gestion/${slug}/conditions`}>conditions de service</Link>.
                </p>
              )}
            </div>
            {GROUPES_DROITS.map((g) => {
              const droits = a.droits.filter((d) => d.groupe === g.cle);
              if (!droits.length) return null;
              return (
                <div key={g.cle} className="ab-groupe">
                  <h3 className="ab-groupe-titre">{g.titre}</h3>
                  <ul className="ab-droits" role="list">
                    {droits.map((d) => (
                      <li key={d.code} id={`droit-${d.code}`} className="ab-droit" data-ouvert={d.ouvert ? "" : undefined}>
                        <Icone nom={d.ouvert ? "coche" : "cle"} taille={14} />
                        <span>
                          {d.libelle}
                          {d.ouvert ? null : <span className="ab-droit-requise">{d.requise ? `Formule ${d.requise}` : "Fermé, sur demande"}</span>}
                          {d.ouvert && d.jusqu_au ? <span className="ab-droit-requise">Offert jusqu&apos;au {jourLisible(d.jusqu_au)}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            <div className="carte-pied ab-pied">
              <p className="aide">SkanEcom change la formule, ou ouvre une fonction, sur demande.</p>
              {ecrire("Formule") ? (
                <a href={ecrire("Formule")!} className="btn btn-second btn-petit"><Icone nom="courriel" taille={14} /> Écrire à SkanEcom</a>
              ) : null}
              <BoutonsAppeler contact={contact} />
            </div>
            {a.demonstration ? null : (
              <div className="carte-pied ab-arret" id="arreter">
                {fermeLe ? <p>Votre boutique ferme <b>{auSoir(fermeLe)}</b>. D&apos;ici là, elle marche comme d&apos;habitude.</p>
                  : demande ? <p>Votre demande d&apos;arrêt est chez SkanEcom : <Link href={`/gestion/${slug}/assistance/${demande.numero}`} className="btn-lien">la suivre</Link>. D&apos;ici là, rien ne change.</p>
                  : (
                    <>
                      <p className="aide">Vous voulez vous arrêter ? Dites-nous votre dernier jour : SkanEcom vous répond, et vous gardez vos données. Rien ne s&apos;arrête sans votre accord.</p>
                      {boutique.support_jusqu_a ? null : <Link href={demandeArret(slug, boutique.nom)} className="btn btn-second btn-petit">Arrêter mon abonnement</Link>}
                    </>
                  )}
              </div>
            )}
          </section>

          {a.formules.length ? (
            <section className="carte" aria-labelledby="t-ab-autres">
              <div className="carte-tete">
                <div>
                  <h2 id="t-ab-autres" className="carte-titre-icone"><Icone nom="etiquette" /> Pour aller plus loin</h2>
                  <p>Ce que les autres formules ajoutent à la vôtre. Rien ne change sans votre accord.</p>
                </div>
              </div>
              <ul className="ab-autres" role="list">
                {a.formules.map((x) => (
                  <li key={x.nom}>
                    <p className="ab-autre-tete"><b>{x.nom}</b> <span className="tabular-nums">{x.prix !== null ? `${formateMontant(x.prix)} TND HT par mois` : "prix sur demande"}</span></p>
                    {x.prix ? <p className="aide">{toutCompris(x.prix, x.ttc)}</p> : null}
                    <details>
                      <summary>{x.en_plus.length} fonction{x.en_plus.length > 1 ? "s" : ""} de plus</summary>
                      <ul className="ab-autre-plus">{x.en_plus.map((p) => <li key={p}>{p}</li>)}</ul>
                    </details>
                    <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/assistance/nouveau?${new URLSearchParams({ sujet: `Passer à la formule ${x.nom}`, categorie: "abonnement", texte: `Bonjour, je voudrais en savoir plus sur la formule ${x.nom} pour ${boutique.nom}.` })}`}>Demander {x.nom}</Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
