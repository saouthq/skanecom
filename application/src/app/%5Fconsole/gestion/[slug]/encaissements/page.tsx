import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Confirmation } from "@/components/console/Confirmation";
import { EnTetePage } from "@/components/console/Coquille";
import { Compteur } from "@/components/console/Compteur";
import { FormVersement } from "@/components/console/FormVersement";
import { ReglementsDus } from "@/components/console/ReglementsDus";
import type { ReglementsDus as Dus } from "@/lib/gestion/reglements";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { formateMontant } from "@/lib/prix";
import { COMPTES, REGLER } from "@/lib/gestion/roles";
import { PucesLieux } from "@/components/console/PucesLieux";
import { lieuDemande } from "@/lib/gestion/lieux";
import { joursDepuis, nomTransporteur, TRESORERIE, type Encaissements } from "@/lib/gestion/encaissements";

export const metadata: Metadata = { title: "Encaissements" };

/* ============================================================================
   LES ENCAISSEMENTS (B12, 2e partie) — « combien Aramex me doit encore ? ».
   En tête, l'argent resté chez les livreurs et ce qui est rentré sur trente
   jours ; puis, livreur par livreur, les colis livrés dont l'argent n'est pas
   encore reversé, la plus ancienne livraison d'abord, avec la saisie du
   versement ; enfin le journal des versements (et leur écart).

   Avec le règlement à échéance (réglage paiement.echeance), ce que doivent les
   clients professionnels : par client ou par date, ce qui est en retard, et
   leurs chèques et virements notés ici (components/console/ReglementsDus.tsx).

   Pour la direction et la comptabilité ; la lecture seule regarde. La base
   revérifie tout (…_encaissements.sql, …_paiement_a_echeance.sql).
   ========================================================================== */

const JOUR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Ecart({ millimes }: { millimes: number }) {
  if (millimes === 0) return <span className="ui-etat ui-etat-vert">Le compte est bon</span>;
  return (
    <span className={`ui-etat ${millimes < 0 ? "ui-etat-rouge" : "ui-etat-bleu"}`}>
      {millimes > 0 ? "+" : ""}{formateMontant(millimes)} TND
    </span>
  );
}

export default async function EncaissementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ fait?: string; n?: string; ecart?: string; erreur?: string; lieu?: string; vue?: string; montant?: string; reste?: string; skanfact?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=encaissements`);
  const sb = await clientSession();
  // Un seul magasin, ou toute la boutique (…_voir_par_magasin).
  const ici = lieuDemande(messages.lieu);
  const [{ data, error }, { data: duBrut, error: erreurDus }] = await Promise.all([
    sb.rpc("gestion_encaissements", { p_boutique_id: boutique.boutique_id, p_lieu: ici }),
    sb.rpc("gestion_reglements_dus", { p_boutique_id: boutique.boutique_id, p_lieu: ici }),
  ]);
  if (error || erreurDus) throw new Error(`Encaissements illisibles : ${(error ?? erreurDus)!.message}`);
  const dus = duBrut as Dus;
  const pros = dus.actif || dus.clients.length > 0 || dus.reglements.length > 0;
  const e = data as Encaissements;
  const saisit = TRESORERIE.includes(boutique.role);
  const action = `/gestion/${slug}/encaissements/action${ici ? `?lieu=${ici}` : ""}`;
  const maintenant = new Date();
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant);

  const chez = e.a_recevoir.reduce((s, g) => s + g.total_millimes, 0);
  const colis = e.a_recevoir.reduce((s, g) => s + g.nombre, 0);
  const plusAncien = e.a_recevoir.reduce((m, g) => Math.max(m, joursDepuis(g.plus_ancienne, maintenant.getTime())), 0);
  const ecartFait = Number(messages.ecart ?? 0);

  return (
    <>
      <EnTetePage
        titre="Encaissements"
        description={pros
          ? "L'argent des colis livrés : ce que les livreurs doivent vous reverser, et ce que vos clients professionnels ont à vous régler."
          : "L'argent des colis livrés : ce que les livreurs ont encaissé pour vous, et ce qu'ils vous ont reversé."}
        // La direction exporte depuis Réglages → Données, que la comptabilité n'ouvre pas : ses tableaux sont ici.
        actions={<>
          <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/tva`}><Icone nom="billet" taille={16} /> TVA du mois</Link>
          {REGLER.includes(boutique.role) ? <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/stock`}><Icone nom="calendrier" taille={16} /> Stock à une date</Link> : null}
          {boutique.role === "comptable" ? (
            ([["versements", "Exporter les versements"], ...(pros ? [["reglements", "Les règlements"]] : []), ["commandes", "Les commandes"], ["articles", "Les articles vendus"]] as [string, string][]).map(([quoi, libelle]) => (
              <a key={quoi} className="btn btn-second" href={`/gestion/${slug}/export/${quoi}`} download title="Dans un tableur">
                <Icone nom="fichier" taille={16} /> {libelle}
              </a>
            ))
          ) : null}
        </>}
      />
      <div className="pile">
        {messages.fait === "verse" ? (
          <p className="message message-succes" role="status">
            Versement enregistré : {messages.n} colis rapproché{Number(messages.n) > 1 ? "s" : ""}
            {ecartFait ? `, écart de ${ecartFait > 0 ? "+" : ""}${formateMontant(ecartFait)} TND.` : ", le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "annule" ? (
          <p className="message message-succes" role="status">Versement annulé : ses colis sont de nouveau à recevoir.</p>
        ) : null}
        {messages.fait === "regle" ? (
          <p className="message message-succes" role="status">
            Règlement noté : {formateMontant(Number(messages.montant) || 0)} TND{Number(messages.n) > 1 ? `, sur ${messages.n} commandes` : ""}
            {Number(messages.reste) > 0 ? `. Il reste ${formateMontant(Number(messages.reste))} TND à recevoir sur ${Number(messages.n) > 1 ? "ces commandes" : "cette commande"}.` : ". Le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "regle_annule" ? (
          <p className="message message-succes" role="status">Règlement annulé : {formateMontant(Number(messages.montant) || 0)} TND redeviennent à recevoir.{messages.skanfact ? " Il était déjà parti dans SkanFact : corrigez-le aussi là-bas." : ""}</p>
        ) : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        <PucesLieux lieux={e.lieux} ici={ici} lien={(l) => `/gestion/${slug}/encaissements${l ? `?lieu=${l}` : ""}`} />

        <section className="tb-chiffres" aria-label="L'argent en un coup d'œil">
          <article className="carte tb-chiffre tb-chiffre-fort">
            <p className="tb-libelle">Chez les livreurs</p>
            <p className="tb-valeur"><Compteur valeur={chez} format="montant" /> <span>TND</span></p>
            <p className="tb-detail">
              {colis ? `${colis} colis livré${colis > 1 ? "s" : ""}, pas encore reversé${colis > 1 ? "s" : ""}` : "tout est reversé"}
              {colis && plusAncien >= 1 ? ` · le plus ancien il y a ${plusAncien} j` : ""}
            </p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Reçu sur 30 jours</p>
            <p className="tb-valeur"><Compteur valeur={e.trente_jours.recu_millimes} format="montant" /> <span>TND</span></p>
            <p className="tb-detail">{e.trente_jours.nombre} versement{e.trente_jours.nombre > 1 ? "s" : ""}</p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Écart sur 30 jours</p>
            <p className="tb-valeur">{formateMontant(e.trente_jours.ecart_millimes)} <span>TND</span></p>
            <p className="tb-detail">
              {e.trente_jours.ecart_millimes < 0 ? "retenu par les livreurs (frais, colis manquants)" : e.trente_jours.ecart_millimes > 0 ? "reçu en plus de l'attendu" : "rien de retenu"}
            </p>
          </article>
          {pros ? (
            <article className="carte tb-chiffre">
              <p className="tb-libelle"><a href="#t-dus">Dû par les professionnels</a></p>
              <p className="tb-valeur"><Compteur valeur={dus.du_millimes} format="montant" /> <span>TND</span></p>
              <p className="tb-detail">
                {dus.retard_millimes ? <b className="ec-retard">{formateMontant(dus.retard_millimes)} en retard</b> : dus.du_millimes ? "rien en retard" : "tout est réglé"}
                {dus.a_livrer_millimes ? ` · ${formateMontant(dus.a_livrer_millimes)} à livrer encore` : ""}
              </p>
            </article>
          ) : null}
        </section>

        {e.a_recevoir.length === 0 ? (
          <div className="vide bo-vide ec-vide">
            <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
            <strong>Rien à recevoir</strong>
            <p>Tous les colis livrés et payés au livreur sont rapprochés d&apos;un versement.</p>
          </div>
        ) : (
          e.a_recevoir.map((g, i) => (
            <section key={g.transporteur ?? "-"} className="carte ec-groupe" aria-labelledby={`ec-groupe-${i}`}>
              <div className="carte-tete ec-groupe-tete">
                <div>
                  <h2 id={`ec-groupe-${i}`} className="carte-titre-icone"><Icone nom="camion" /> {nomTransporteur(g.transporteur)}</h2>
                  <p className="discret">
                    {g.nombre} colis à reverser · livré{g.nombre > 1 ? "s" : ""} depuis le {JOUR.format(g.plus_ancienne ? new Date(g.plus_ancienne) : maintenant)}
                  </p>
                </div>
                <p className="ec-groupe-total tabular-nums"><small>à reverser</small><span>{formateMontant(g.total_millimes)} <span className="discret">TND</span></span></p>
              </div>
              {saisit ? (
                <FormVersement action={action} transporteur={g.transporteur} commandes={g.commandes} aujourdhui={aujourdhui} maintenant={maintenant.getTime()} />
              ) : (
                <ul className="ec-colis ec-colis-lecture">
                  {g.commandes.map((c) => (
                    <li key={c.numero} className="ec-colis-ligne">
                      <span className="ec-colis-qui"><b>{c.numero}</b><span>{c.client}{c.ville ? ` · ${c.ville}` : ""}{c.rendu_millimes ? ` · échange, ${formateMontant(c.rendu_millimes)} TND rendus au client` : ""}</span></span>
                      <span className="ec-colis-montant tabular-nums">{formateMontant(c.total_millimes)} <span className="discret">TND</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        )}

        <ReglementsDus dus={dus} slug={slug} boutique={boutique.nom} action={action} saisit={saisit} parDates={messages.vue === "date"} nomDe={nomDe} cle={() => crypto.randomUUID()}
          lien={(vue) => `/gestion/${slug}/encaissements?${new URLSearchParams({ ...(ici ? { lieu: ici } : {}), ...(vue === "date" ? { vue } : {}) })}#t-dus`} />

        {/* Ce qui ne passe par aucun livreur : le comptoir et les retraits, magasin par magasin. */}
        {e.au_magasin?.length ? (
          <section className="carte" aria-labelledby="t-au-magasin">
            <div className="carte-tete">
              <div>
                <h2 id="t-au-magasin" className="carte-titre-icone"><Icone nom="boutique" /> Payé au magasin</h2>
                <p>Les ventes au comptoir et les commandes retirées : cet argent est déjà dans la caisse du lieu.</p>
              </div>
            </div>
            <table className="tb-table tb-lieux">
              <caption className="sr-only">Payé au magasin, par lieu</caption>
              <thead>
                <tr><th scope="col">Lieu</th><th scope="col">Comptoir</th><th scope="col">Retraits</th><th scope="col">Aujourd&apos;hui (TND)</th><th scope="col">30 jours (TND)</th></tr>
              </thead>
              <tbody>
                {e.au_magasin.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">{m.nom}</th>
                    <td>{m.ventes}</td>
                    <td>{m.retraits}</td>
                    <td>{formateMontant(m.jour_millimes)}</td>
                    <td>{formateMontant(m.trente_millimes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        <section className="carte" aria-labelledby="t-versements">
          <div className="carte-tete">
            <h2 id="t-versements" className="carte-titre-icone"><Icone nom="journal" /> Versements reçus</h2>
            <p className="discret">Chaque versement, les colis qu&apos;il couvre, et son écart avec l&apos;attendu.</p>
          </div>
          {e.versements.length === 0 ? (
            <p className="discret">Aucun versement enregistré pour le moment.</p>
          ) : (
            <>
              {[e.versements.slice(0, 8), e.versements.slice(8)].map((liste, k) => liste.length === 0 ? null : k === 0 ? (
                <ol key={k} className="ec-versements">
              {liste.map((v) => (
                  <li key={v.id} className="ec-versement" data-annule={v.annule_le ? "" : undefined}>
                    <div className="ec-versement-tete">
                      <span className="ec-versement-quoi">
                        <b>{nomTransporteur(v.transporteur)}</b>
                        <span className="discret">
                          {JOUR.format(new Date(v.recu_le))}{v.reference ? ` · ${v.reference}` : ""}{v.auteur ? ` · ${nomDe(v.auteur)}` : ""}
                        </span>
                      </span>
                      <span className="ec-versement-montant tabular-nums">{formateMontant(v.recu_millimes)} <span className="discret">TND</span></span>
                      {v.annule_le ? <span className="ui-etat">Annulé</span> : <Ecart millimes={v.ecart_millimes} />}
                    </div>
                    <details className="ec-versement-colis">
                      <summary>{v.numeros.length} colis · attendu {formateMontant(v.attendu_millimes)} TND{v.part ? ` · dont ${v.part.nombre} de ce lieu (${formateMontant(v.part.attendu)} TND)` : ""}</summary>
                      <p className="ec-numeros">
                        {v.numeros.map((n) => (
                          <Link key={n} href={`/gestion/${slug}/commandes/${encodeURIComponent(n)}`}>{n}</Link>
                        ))}
                      </p>
                      {saisit && !v.annule_le ? (
                        <div className="ec-annuler">
                          <span className="discret">Une erreur de saisie ? Ses colis redeviendront à recevoir ; il reste au journal.</span>
                          <Confirmation
                            id={`annuler-versement-${v.id}`}
                            declencheur="Annuler ce versement"
                            titre="Annuler ce versement ?"
                            texte={<>Le versement de <b>{nomTransporteur(v.transporteur)}</b> est annulé : ses colis redeviennent « à recevoir », et il reste au journal, barré. Vous pourrez le ressaisir.</>}
                            action={action}
                            champs={{ geste: "annuler", versement: v.id }}
                            bouton="Oui, annuler le versement"
                          />
                        </div>
                      ) : null}
                      {v.annule_le ? <p className="discret">Annulé{v.annule_par ? ` par ${nomDe(v.annule_par)}` : ""}.</p> : null}
                    </details>
                  </li>
                ))}
                  </ol>
              ) : (
                <details key={k} className="ec-plus-anciens">
                  <summary>Les {liste.length} versements plus anciens</summary>
                  <ol className="ec-versements">
              {liste.map((v) => (
                    <li key={v.id} className="ec-versement" data-annule={v.annule_le ? "" : undefined}>
                      <div className="ec-versement-tete">
                        <span className="ec-versement-quoi">
                          <b>{nomTransporteur(v.transporteur)}</b>
                          <span className="discret">
                            {JOUR.format(new Date(v.recu_le))}{v.reference ? ` · ${v.reference}` : ""}{v.auteur ? ` · ${nomDe(v.auteur)}` : ""}
                          </span>
                        </span>
                        <span className="ec-versement-montant tabular-nums">{formateMontant(v.recu_millimes)} <span className="discret">TND</span></span>
                        {v.annule_le ? <span className="ui-etat">Annulé</span> : <Ecart millimes={v.ecart_millimes} />}
                      </div>
                      <details className="ec-versement-colis">
                        <summary>{v.numeros.length} colis · attendu {formateMontant(v.attendu_millimes)} TND{v.part ? ` · dont ${v.part.nombre} de ce lieu (${formateMontant(v.part.attendu)} TND)` : ""}</summary>
                        <p className="ec-numeros">
                          {v.numeros.map((n) => (
                            <Link key={n} href={`/gestion/${slug}/commandes/${encodeURIComponent(n)}`}>{n}</Link>
                          ))}
                        </p>
                        {saisit && !v.annule_le ? (
                          <div className="ec-annuler">
                            <span className="discret">Une erreur de saisie ? Ses colis redeviendront à recevoir ; il reste au journal.</span>
                            <Confirmation
                              id={`annuler-versement-${v.id}`}
                              declencheur="Annuler ce versement"
                              titre="Annuler ce versement ?"
                              texte={<>Le versement de <b>{nomTransporteur(v.transporteur)}</b> est annulé : ses colis redeviennent « à recevoir », et il reste au journal, barré. Vous pourrez le ressaisir.</>}
                              action={action}
                              champs={{ geste: "annuler", versement: v.id }}
                              bouton="Oui, annuler le versement"
                            />
                          </div>
                        ) : null}
                        {v.annule_le ? <p className="discret">Annulé{v.annule_par ? ` par ${nomDe(v.annule_par)}` : ""}.</p> : null}
                      </details>
                    </li>
                  ))}
                      </ol>
                </details>
              ))}
            </>
          )}
        </section>
      </div>
    </>
  );
}
