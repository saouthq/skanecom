import Link from "next/link";
import { Confirmation } from "./Confirmation";
import { FormReglement } from "./FormReglement";
import { Icone } from "./Icone";
import { Liste } from "./Liste";
import { formateMontant } from "@/lib/prix";
import { lienWhatsApp, telephoneLisible } from "@/lib/gestion/libelles";
import { prenomDe, societeACote } from "@/lib/gestion/clients";
import { jourLong, libelleMoyen } from "@/lib/reglement";
import { CLASSES_ECHEANCE, MOTIFS_ANNULATION, aLuiEcrire, ditFerme, etatEcheance, messageRappel, parDate, quandPorter, type ReglementRecu, type ReglementsDus as Dus } from "@/lib/gestion/reglements";

/* ============================================================================
   CE QUE DOIVENT LES CLIENTS PROFESSIONNELS (réglage paiement.echeance) — dans
   Encaissements, à côté de l'argent des livreurs : client par client, ce qui
   est en retard d'abord, avec de quoi noter le chèque ou le virement reçu et
   de quoi le lui écrire ; ou par date, pour voir la semaine et le mois. Puis les
   règlements reçus, et ceux qu'on annule (un chèque revenu impayé).
   ========================================================================== */

/** Pourquoi il y a de l'argent à rendre. */
const SORT: Record<string, string> = { refusee: "refusée", annulee: "annulée" };

const Montant = ({ m }: { m: number }) => <span className="tabular-nums">{formateMontant(m)} <span className="discret">TND</span></span>;

export function ReglementsDus({ dus, slug, boutique, action, saisit, parDates, lien, nomDe, cle }: {
  dus: Dus;
  slug: string;
  boutique: string;
  action: string;
  /** La direction et la comptabilité notent ; la lecture regarde. */
  saisit: boolean;
  parDates: boolean;
  lien: (vue: "client" | "date") => string;
  nomDe: (qui: string | null) => string | null;
  /** Une clé par formulaire (un double envoi ne compte pas deux fois). */
  cle: () => string;
}) {
  const commandes = `/gestion/${slug}/commandes`;
  if (!dus.actif && !dus.clients.length && !dus.reglements.length && !dus.a_rendre.length) return null;
  return (
    <>
      <div className="ec-titre" id="t-dus">
        <h2>{dus.actif ? "Ce que doivent vos clients professionnels" : dus.clients.length ? "Ce que vos clients doivent encore" : "Payé avant ou après la remise"}</h2>
        {dus.clients.length ? (
          <nav className="segments ec-vues" aria-label="Ranger ce qui est dû">
            <Link href={lien("client")} aria-current={parDates ? undefined : "page"}>Par client</Link>
            <Link href={lien("date")} aria-current={parDates ? "page" : undefined}>Par date</Link>
          </nav>
        ) : null}
      </div>

      {dus.a_rendre.length ? (
        <section className="message message-attention ec-a-rendre" role="status">
          <span>
            <b>À rendre :</b> {dus.a_rendre.map((r, i) => (
              <span key={r.numero}>{i ? ", " : ""}{formateMontant(r.montant_millimes)} TND à {r.client} (<Link href={`${commandes}/${encodeURIComponent(r.numero)}${r.avance ? "#deja-paye" : ""}`}>{r.numero}</Link>, {SORT[r.statut] ?? "elle vaut moins depuis"})</span>
            ))}. {dus.a_rendre.some((r) => r.avance) ? "Payée d'avance : rendez-le depuis sa commande. " : ""}{dus.a_rendre.some((r) => !r.avance) ? "Rendu, annulez son règlement ci-dessous : « Je l'ai rendu au client »." : ""}
          </span>
        </section>
      ) : null}

      {dus.clients.length === 0 ? !dus.actif && dus.reglements.every((r) => r.avance) ? null : (
        <div className="vide bo-vide ec-vide">
          <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
          <strong>Personne ne vous doit rien</strong>
          <p>Une commande réglée par chèque, par virement ou plus tard paraît ici dès qu&apos;elle est passée, avec sa date.</p>
        </div>
      ) : parDates ? (
        parDate(dus.clients, dus.jour).map((t) => (
          <section key={t.cle} className="carte ec-groupe" aria-labelledby={`ec-t-${t.cle}`}>
            <div className="carte-tete ec-groupe-tete">
              <h3 id={`ec-t-${t.cle}`} className="carte-titre-icone"><Icone nom="calendrier" /> {t.titre}</h3>
              <p className="ec-groupe-total tabular-nums"><span>{formateMontant(t.total)} <span className="discret">TND</span></span></p>
            </div>
            <ul className="ec-colis ec-colis-lecture">
              {t.commandes.map((c) => {
                const e = etatEcheance(c, dus.jour, dus.jours_fermes);
                return (
                  <li key={c.numero} className="ec-colis-ligne">
                    <span className="ec-colis-qui">
                      <span className="ec-qui-tete"><b>{c.client.nom}</b> <Link className="tabular-nums" href={`${commandes}/${encodeURIComponent(c.numero)}`}>{c.numero}</Link></span>
                      <span className="ec-colis-entier"><span className={CLASSES_ECHEANCE[e.ton]}>{e.texte}</span>{e.ferme !== undefined ? <> · {ditFerme(e.ferme)}</> : null}</span>
                    </span>
                    <span className="ec-colis-montant"><Montant m={c.reste_millimes} /></span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        dus.clients.map((c, i) => {
          const aEcrire = aLuiEcrire(c.commandes);
          return (
            <section key={c.client_id ?? c.commandes[0].numero} className="carte ec-groupe" aria-labelledby={`ec-c-${i}`}>
              <div className="carte-tete ec-groupe-tete">
                <div>
                  <h3 id={`ec-c-${i}`} className="carte-titre-icone"><Icone nom="personne" /> {c.client_id ? <Link href={`/gestion/${slug}/clients/${c.client_id}`}>{c.nom}</Link> : c.nom}</h3>
                  <p className="discret">{[societeACote(c), telephoneLisible(c.telephone)].filter(Boolean).join(" · ")}</p>
                </div>
                <p className="ec-groupe-total tabular-nums">
                  <small>{c.retard_millimes ? <b className="ec-retard">dont {formateMontant(c.retard_millimes)} en retard</b> : "à régler"}</small>
                  <span>{formateMontant(c.du_millimes)} <span className="discret">TND</span></span>
                </p>
              </div>
              {aEcrire ? (
                <p className="ec-rappel">
                  <a className="btn btn-second btn-petit" href={lienWhatsApp(c.telephone, messageRappel(boutique, prenomDe(c), aEcrire.commandes, formateMontant))} target="_blank" rel="noreferrer">
                    <Icone nom="message" taille={14} /> {aEcrire.bouton} sur WhatsApp
                  </a>
                </p>
              ) : null}
              {saisit ? <FormReglement action={action} commandes={c.commandes} base={commandes} jour={dus.jour} fermes={dus.jours_fermes} cle={cle()} /> : (
                <ul className="ec-colis ec-colis-lecture">
                  {c.commandes.map((x) => {
                    const e = etatEcheance(x, dus.jour, dus.jours_fermes);
                    return (
                      <li key={x.numero} className="ec-colis-ligne">
                        <span className="ec-colis-qui"><b>{x.numero}</b><span className="ec-colis-entier"><span className={CLASSES_ECHEANCE[e.ton]}>{e.texte}</span>{e.ferme !== undefined ? <> · {ditFerme(e.ferme)}</> : null}</span></span>
                        <span className="ec-colis-montant"><Montant m={x.reste_millimes} /></span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })
      )}

      {/* Ce qui est dans le tiroir et doit partir à la banque : les chèques tout de suite, les traites à leur échéance (alpha, Mourad N062). */}
      {dus.a_porter?.length ? (
        <section className="carte ec-groupe" aria-labelledby="t-banque">
          <div className="carte-tete ec-groupe-tete">
            <div>
              <h2 id="t-banque" className="carte-titre-icone"><Icone nom="billet" /> À porter à la banque</h2>
              <p className="discret">Les chèques dès qu&apos;ils sont reçus, les traites à leur échéance.</p>
            </div>
            <p className="ec-groupe-total tabular-nums"><span>{formateMontant(dus.a_porter.reduce((t, x) => t + x.montant_millimes, 0))} <span className="discret">TND</span></span></p>
          </div>
          <ul className="ec-colis ec-banque">
            {dus.a_porter.map((x) => {
              const e = quandPorter(x, dus.jour);
              return (
                <li key={x.id} className="ec-colis-ligne">
                  <span className="ec-colis-qui">
                    <span className="ec-qui-tete"><b>{x.client ?? libelleMoyen(x.moyen)}</b> <span>{libelleMoyen(x.moyen)}{x.reference ? ` ${x.reference}` : ""}</span></span>
                    <span><span className={CLASSES_ECHEANCE[e.ton]}>{e.texte}</span></span>
                  </span>
                  <span className="ec-colis-montant"><Montant m={x.montant_millimes} /></span>
                  {saisit ? (
                    <form action={action} method="post">
                      <input type="hidden" name="geste" value="porter" /><input type="hidden" name="reglement" value={x.id} />
                      <button type="submit" className="btn btn-second btn-petit" aria-label={`Porté à la banque : ${libelleMoyen(x.moyen)} ${x.reference ?? ""} de ${formateMontant(x.montant_millimes)} TND`}><Icone nom="coche" taille={14} /> Porté</button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {dus.reglements.length ? (
        <section className="carte" aria-labelledby="t-reglements">
          <div className="carte-tete">
            <h2 id="t-reglements" className="carte-titre-icone"><Icone nom="journal" /> Règlements reçus</h2>
            <p className="discret">Ce que des clients ont payé avant ou après la remise, sans passer par le livreur. Le plus récent d&apos;abord.</p>
          </div>
          <JournalReglements reglements={dus.reglements} commandes={commandes} action={action} saisit={saisit} nomDe={nomDe} />
        </section>
      ) : null}
    </>
  );
}

/** Les règlements reçus, et de quoi en annuler un. Le même sur la fiche d'une commande. */
export function JournalReglements({ reglements, commandes, action, saisit, nomDe }: {
  reglements: ReglementRecu[];
  commandes: string;
  action: string;
  saisit: boolean;
  nomDe: (qui: string | null) => string | null;
}) {
  return (
    <ol className="ec-versements">
      {reglements.map((r) => (
        <li key={r.id} className="ec-versement" data-annule={r.annule_le ? "" : undefined}>
          <div className="ec-versement-tete">
            <span className="ec-versement-quoi">
              <b>{r.client ?? libelleMoyen(r.moyen)}</b>
              <span className="discret">{[r.client ? libelleMoyen(r.moyen) : null, jourLong(r.recu_le), r.reference,
                r.a_encaisser_le && !r.annule_le ? (r.encaisse_le ? `porté à la banque le ${jourLong(r.encaisse_le)}` : r.moyen === "traite" ? `échéance le ${jourLong(r.a_encaisser_le)}` : "à porter à la banque") : null,
                r.auteur ? nomDe(r.auteur) : null].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="ec-versement-montant"><Montant m={r.montant_millimes} /></span>
            {r.annule_le ? <span className="ui-etat ui-etat-rouge">{MOTIFS_ANNULATION.find((m) => m.cle === r.annule_motif)?.fait ?? "Annulé"}</span> : null}
          </div>
          <details className="ec-versement-colis">
            <summary>{r.numeros?.length ? `${r.numeros.length} commande${r.numeros.length > 1 ? "s" : ""}` : "Détail"}{r.note ? ` · ${r.note}` : ""}</summary>
            {r.numeros?.length ? <p className="ec-numeros">{r.numeros.map((n) => <Link key={n} href={`${commandes}/${encodeURIComponent(n)}`}>{n}</Link>)}</p> : null}
            {r.annule_le ? <p className="discret">Annulé{r.annule_par ? ` par ${nomDe(r.annule_par)}` : ""}.</p> : saisit && r.avance && r.numeros?.length === 1 ? (
              <p className="discret">Payé avant la remise : il se défait, ou se rend, <Link className="lien" href={`${commandes}/${encodeURIComponent(r.numeros[0])}#deja-paye`}>depuis sa commande</Link>.</p>
            ) : saisit ? (
              <div className="ec-annuler">
                {/* Porté, coché trop vite : seulement depuis Encaissements, où est la liste. */}
                {r.encaisse_le && r.client !== null ? (
                  <form action={action} method="post"><input type="hidden" name="geste" value="porter" /><input type="hidden" name="fait" value="0" /><input type="hidden" name="reglement" value={r.id} />
                    <button type="submit" className="btn btn-second btn-petit">Pas encore porté à la banque</button></form>
                ) : null}
                <span className="discret">Un chèque revenu impayé, une erreur ? Ses commandes redeviennent à régler ; il reste ici, barré.</span>
                <Confirmation
                  id={`annuler-reglement-${r.id}`} declencheur="Annuler ce règlement" titre="Annuler ce règlement ?"
                  texte={<>{formateMontant(r.montant_millimes)} TND redeviennent dus. S&apos;il est déjà parti dans SkanFact, corrigez-le aussi là-bas.</>}
                  action={action} champs={{ geste: "annuler_reglement", reglement: r.id }} bouton="Oui, l'annuler"
                >
                  <div className="champ">
                    <label htmlFor={`motif-${r.id}`}>Pourquoi</label>
                    <Liste id={`motif-${r.id}`} name="motif" defaultValue="impaye">{MOTIFS_ANNULATION.map((m) => <option key={m.cle} value={m.cle}>{m.libelle}</option>)}</Liste>
                  </div>
                </Confirmation>
              </div>
            ) : null}
          </details>
        </li>
      ))}
    </ol>
  );
}
