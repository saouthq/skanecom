import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { AccordDevis } from "@/components/console/AccordDevis";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { FormDevis } from "@/components/console/FormDevis";
import { TotauxTva } from "@/components/TotauxTva";
import { ventilation } from "@/lib/tva";
import { adresseVitrine } from "@/lib/console/libelles";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { lienAppel, lienWhatsApp, quand, telephoneLisible } from "@/lib/gestion/libelles";
import { libelleTaux, tauxMarge } from "@/lib/gestion/achats";
import { nomOuNumero, prenomDe, societeACote } from "@/lib/gestion/clients";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { finProche } from "@/lib/devis-lien";
import { direReglement } from "@/lib/reglement";
import { formateMontant, formatePrix } from "@/lib/prix";
import {
  CLASSES_STATUT_DEVIS, direJournal, jourDevis, libelleStatutDevis, lienDevis, manqueDe, margeDevis, messageDevisPret, ordreJournal, phraseStock, PEUT_CHIFFRER, PEUT_PREPARER, type FicheDevis,
} from "@/lib/gestion/devis";

export const metadata: Metadata = { title: "Devis" };

/* ============================================================================
   LA FICHE D'UN DEVIS — qui le demande, ou pour qui on l'a fait (ses
   commandes, ses refus, son compte pro, ce qu'il doit), ce qu'il a écrit, et
   la liste (FormDevis). Une fois envoyé : son lien, le message WhatsApp prêt,
   et l'accord que l'équipe note quand il le donne au téléphone. Accepté : la
   commande qu'il est devenu.
   Chiffrer, envoyer, annuler : propriétaire et administrateur ; la personne
   aux appels prépare un brouillon et note un accord ; les autres lisent.
   ========================================================================== */
export default async function FicheDevisBackoffice({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; numero: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const [{ slug, numero }, messages] = await Promise.all([params, searchParams]);
  if (!/^DEV-\d{5,}$/.test(numero)) notFound();
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [nomDe, { data, error }, cadre, { data: gouvernorats }, hoteConsole] = await Promise.all([
    nomsEquipe(boutique.boutique_id),
    sb.rpc("gestion_devis", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    cadreDeGestion(sb, boutique.boutique_id),
    sb.from("gouvernorats").select("code, nom_fr").eq("actif", true).order("position"),
    headers().then((h) => h.get("host")),
  ]);
  // La boutique a fermé cet écran au rôle Préparation (réglage equipe.preparation_restreinte).
  if (error?.hint === "role") redirect(`/gestion/${slug}/aujourdhui?reserve=devis`);
  if (error) throw new Error(`Devis illisible : ${error.message}`);
  if (!data) notFound();
  const d = data as FicheDevis;
  const direction = PEUT_CHIFFRER.includes(boutique.role);
  const attend = d.statut === "demande" || d.statut === "envoye";
  // Expiré, il se renvoie : mêmes prix ou d'autres, une nouvelle date.
  const ouvert = attend || d.statut === "expire";
  const ecrit = ouvert && (direction || (PEUT_PREPARER.includes(boutique.role) && d.origine === "equipe" && d.statut === "demande" && d.a_moi === true));
  const base = `/gestion/${slug}/devis`;
  const action = `${base}/${d.numero}/action`;
  const maintenant = new Date();
  const total = d.total_millimes !== null ? d.total_millimes + (d.frais_livraison_millimes ?? 0) : null;
  const chiffre = d.lignes.length > 0 && d.lignes.every((l) => l.prix_devis_millimes !== null);
  const horsTaxe = total !== null && chiffre ? ventilation([
    ...d.lignes.map((l) => ({ ttc: (l.prix_devis_millimes ?? 0) * l.quantite, tva: l.tva })),
    ...(d.frais_livraison_millimes ? [{ ttc: d.frais_livraison_millimes, tva: d.tva_livraison }] : []),
  ]) : null;
  const marge = d.marge && chiffre ? margeDevis(d.lignes.map((l) => ({ prix: l.prix_devis_millimes ?? 0, quantite: l.quantite, achat: l.achat_millimes, tva: l.tva }))) : null;
  const hote = cadre?.boutique.hote_principal ?? null;
  const lien = d.vitrine_ouverte && d.statut === "envoye" ? lienDevis(hote ? adresseVitrine(hote, hoteConsole) : null, d.jeton) : null;
  const prenom = prenomDe(d.client);
  const pret = d.statut === "envoye" && d.total_millimes !== null && d.valide_jusqu_au
    ? messageDevisPret({ numero: d.numero, articles: d.total_millimes, frais: d.frais_livraison_millimes, valide: d.valide_jusqu_au }, { prenom, boutique: boutique.nom }, lien)
    : null;
  const messageWhatsApp = pret ?? `Bonjour${prenom ? ` ${prenom}` : ""}, ici ${boutique.nom}, à propos ${d.origine === "equipe" ? "du" : "de votre demande de"} devis ${d.numero}.`;
  const accordable = d.remise && (d.statut === "envoye" || (d.statut === "demande" && direction && chiffre));
  const manque = d.lignes.reduce((n, l) => n + manqueDe(l), 0);
  const societe = societeACote(d.client);
  const fin = finProche(d.statut === "envoye" ? d.valide_jusqu_au : null, maintenant);
  const reglement = d.reglement ?? (d.client.echeance && d.client.pro ? d.client.reglement : null);

  return (
    <>
      <EnTetePage
        avant={<Link href={base}><Icone nom="retour" taille={14} /> Devis</Link>}
        titre={
          <>
            {d.numero}
            <span className={CLASSES_STATUT_DEVIS[d.statut]}>{libelleStatutDevis(d)}</span>
          </>
        }
        description={
          <>
            <Link href={`/gestion/${slug}/clients/${d.client.id}`}>{nomOuNumero(d.client)}</Link>
            {societe ? ` · ${societe}` : ""}
            {d.client.nom ? <>{" · "}<span className="tabular-nums">{telephoneLisible(d.client.telephone)}</span></> : null}
            {d.client.pro ? <> · <span className="ui-etat ui-etat-violet">Pro</span></> : null}
            {d.origine === "equipe" ? ` · fait ${quand(d.cree_le, maintenant)}` : ` · demandé ${quand(d.cree_le, maintenant)}`}
          </>
        }
        actions={
          <>
            {chiffre ? <Link className="btn btn-second" href={`${base}/${d.numero}/imprimer`}><Icone nom="fichier" /> Imprimer</Link> : null}
            <a className="btn btn-second" href={lienWhatsApp(d.client.telephone, messageWhatsApp)} target="_blank" rel="noreferrer">
              <Icone nom="message" /> WhatsApp
            </a>
            <a className="btn btn-primaire" href={lienAppel(d.client.telephone)}><Icone nom="telephone" /> Appeler</a>
          </>
        }
      />

      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        {d.message ? (
          <section className="carte dv-demande" aria-label="Ce que le client a écrit">
            <Icone nom="note" />
            <blockquote>« {d.message} »</blockquote>
            <span className="aide">
              {d.client.commandes ? `Déjà ${d.client.commandes} commande${d.client.commandes > 1 ? "s" : ""} chez vous` : "Aucune commande encore chez vous"}
              {d.client.refus > 0 ? <span className="pro-refus"> · {d.client.refus} refus</span> : null}
            </span>
          </section>
        ) : null}
        {d.client.du && ouvert ? (
          <p className="message">Il doit déjà {formatePrix(d.client.du.du_millimes)}{d.client.du.retard_millimes ? `, dont ${formatePrix(d.client.du.retard_millimes)} en retard` : ""}.</p>
        ) : null}

        {d.statut === "accepte" && d.commande ? (
          <p className="message message-succes">
            {d.accord?.par === "equipe" ? "Accepté, accord noté par l'équipe" : "Accepté par le client"} : c&apos;est la commande <Link href={`/gestion/${slug}/commandes/${d.commande}`}>{d.commande}</Link>.
          </p>
        ) : null}
        {d.statut === "expire" && d.valide_jusqu_au ? (
          <p className="message">Il n&apos;est plus valable depuis le {jourDevis(d.valide_jusqu_au)}, et son lien ne s&apos;ouvre plus. {direction ? "Renvoyez-le : une nouvelle date, les mêmes prix ou d'autres." : ""}</p>
        ) : null}

        {d.statut === "envoye" && d.valide_jusqu_au ? (
          <section className="carte dv-envoi" aria-labelledby="t-envoi" id="envoi">
            <div className="carte-tete">
              <div>
                <h2 id="t-envoi" className="carte-titre-icone"><Icone nom="lien" /> Chez le client</h2>
                <p>
                  Envoyé {d.envoye_le ? quand(d.envoye_le, maintenant) : ""}{d.envoye_par ? ` par ${nomDe(d.envoye_par) ?? d.envoye_par}` : ""}, valable jusqu&apos;au {jourDevis(d.valide_jusqu_au)}{fin ? <b className="dv-fin"> : il expire {fin}</b> : null}.
                  {lien ? " Avec son lien, il le lit, l'accepte ou le refuse sans compte." : ""}{d.client.compte ? " Il le trouve aussi dans « Mes commandes »." : ""}
                </p>
              </div>
            </div>
            {lien && pret ? (
              <>
                <input className="entree dv-lien" readOnly value={lien} aria-label="Le lien du client" />
                <div className="dv-envoi-gestes">
                  <a className="btn btn-primaire" href={lienWhatsApp(d.client.telephone, pret)} target="_blank" rel="noreferrer"><Icone nom="message" /> L&apos;envoyer sur WhatsApp</a>
                  <BoutonCopier texte={lien} classe="btn btn-second" />
                </div>
                <p className="aide">Le lien est à ce client : qui l&apos;a peut répondre à sa place. Il s&apos;éteint avec le devis.</p>
              </>
            ) : direction && !d.vitrine_ouverte ? (
              <p className="aide">Votre boutique en ligne n&apos;est pas ouverte : le lien du client viendra avec elle. En attendant, imprimez le devis.</p>
            ) : null}
          </section>
        ) : null}

        {accordable && d.remise ? (
          <details className="carte dv-accord-carte" id="accord">
            <summary className="carte-titre-icone"><Icone nom="coche" /> Il dit oui : noter son accord</summary>
            <AccordDevis
              action={action} cle={crypto.randomUUID()} version={d.version} manque={manque} remise={d.remise}
              contact={{ nom: d.client.nom, telephone: telephoneLisible(d.client.telephone), email: d.client.email }}
              adresse={d.client.adresse}
              gouvernorats={((gouvernorats ?? []) as { code: string; nom_fr: string }[]).map((g) => ({ code: g.code, nom: g.nom_fr }))}
            />
          </details>
        ) : null}

        <section className="carte carte-plate dv-carte" aria-labelledby="t-chiffrage" id="chiffrage">
          <div className="carte-tete">
            <div>
              <h2 id="t-chiffrage" className="carte-titre-icone"><Icone nom="billet" /> {ecrit ? "Les articles et les prix" : "Lignes du devis"}</h2>
              <p>
                {ecrit
                  ? `${d.origine === "client" || d.client.pro ? "Le prix pro est proposé quand il existe. " : ""}Le stock n'est pas réservé : il le sera à la commande.`
                  : `${d.lignes.length} article${d.lignes.length > 1 ? "s" : ""}.`}
              </p>
            </div>
          </div>
          {ecrit ? (
            <FormDevis
              key={d.version} action={action} base={base} lignes={d.lignes} frais={d.frais_livraison_millimes} tvaLivraison={d.tva_livraison} // Qui demande un devis en ligne se présente en professionnel, même sans compte encore ouvert : on part du prix pro, comme avant.
              prixPro={d.origine === "client" || Boolean(d.client.pro)}
              note={d.note} version={d.version} envoye={d.statut !== "demande"} direction={direction} marge={d.marge}
              echeance={d.client.echeance && Boolean(d.client.pro)} reglement={reglement}
              aujourdhui={new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant)} lienTva={lienReglages(slug, "tva")}
            />
          ) : (
            <ul className="dv-lignes dv-lecture" role="list">
              {d.lignes.map((l) => (
                <li key={l.id} className="dv-ligne">
                  <span className="dv-ligne-quoi">
                    <span className="dv-ligne-nom">
                      <b>{l.produit_nom}</b>
                      <span className="discret">{[l.variante_libelle, l.sku].filter(Boolean).join(" · ")} · × {l.quantite}</span>
                      {attend && manqueDe(l) ? <span className="dv-manque">Il manque {manqueDe(l)}. {phraseStock(l)}</span> : null}
                    </span>
                  </span>
                  <span className="discret tabular-nums">{l.prix_devis_millimes !== null ? `${formateMontant(l.prix_devis_millimes)} TND` : "—"}</span>
                  <span className="dv-ligne-total">{l.prix_devis_millimes !== null ? <Prix millimes={l.prix_devis_millimes * l.quantite} /> : null}</span>
                </li>
              ))}
            </ul>
          )}
          {!ecrit && total !== null && chiffre ? (
            <dl className="dv-totaux dv-totaux-lecture">
              <div><dt>Transport</dt><dd>{d.frais_livraison_millimes === null ? "selon la zone" : d.frais_livraison_millimes === 0 ? "offert" : <Prix millimes={d.frais_livraison_millimes} />}</dd></div>
              {horsTaxe ? <TotauxTva v={horsTaxe} /> : null}
              <div className="dv-total"><dt>Total{horsTaxe ? " TTC" : ""}</dt><dd><Prix millimes={total} /></dd></div>
              {marge && marge.sansAchat < marge.lignes ? (
                <div className="dv-marge" data-perte={marge.marge < 0 ? "" : undefined}><dt>Marge {marge.sansTva ? "sur prix TTC" : "hors taxe"}{marge.sansAchat ? ` (${marge.sansAchat} sans prix d'achat)` : ""}</dt><dd>{formateMontant(marge.marge)} TND · {libelleTaux(tauxMarge(marge.base, marge.cout))}</dd></div>
              ) : null}
            </dl>
          ) : null}
          {!ecrit && (d.note || reglement) ? (
            <div className="dv-lecture-mots">
              {d.note ? <p><span className="discret">Le mot au client</span>{d.note}</p> : null}
              {reglement ? <p><span className="discret">Règlement</span>{direReglement(reglement)}</p> : null}
            </div>
          ) : null}
        </section>

        {direction && attend ? (
          <details className="carte dv-annuler">
            <summary className="carte-titre-icone"><Icone nom="croix" /> Annuler ce devis</summary>
            <form action={action} method="post" className="dv-annuler-form">
              <input type="hidden" name="action" value="annuler" />
              {d.statut === "demande" && d.origine === "equipe" ? <p className="aide">Le client n&apos;a rien reçu : aucune explication à donner.</p> : (
                <div className="champ">
                  <label htmlFor="dv-motif">Pourquoi <span className="discret">(le client le lira)</span></label>
                  <input id="dv-motif" name="motif" maxLength={300} required placeholder="Ex. Article plus fabriqué, remplacé par un autre modèle" />
                </div>
              )}
              <button className="btn btn-danger">Annuler le devis</button>
            </form>
          </details>
        ) : null}

        {d.motif && (d.statut === "annule" || d.statut === "refuse") ? (
          <p className="message">{d.statut === "refuse" ? "Le client l'a refusé" : "Annulé"} : {d.motif}</p>
        ) : null}

        {d.journal.length > 0 ? (
          <section className="carte" aria-labelledby="t-journal">
            <h2 id="t-journal" className="carte-titre-icone"><Icone nom="journal" /> Journal</h2>
            <ol className="bo-journal mt-3">
              {ordreJournal(d.journal).map((j, i) => (
                <li key={`${j.le}-${i}`}>
                  <span className="bo-journal-point" aria-hidden="true" />
                  <span className="bo-journal-texte">{direJournal(j)}</span>
                  <span className="bo-journal-meta">{j.auteur ? nomDe(j.auteur) ?? j.auteur : j.apres?.par === "client" || j.action === "devis.refus" ? "Le client" : "SkanEcom"} · {quand(j.le, maintenant)}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </>
  );
}
