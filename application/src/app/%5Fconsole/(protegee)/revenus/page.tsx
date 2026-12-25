import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { dateJournal, jourTunis, LIBELLES_STATUT, POUR_EQUIPE } from "@/lib/console/libelles";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { SEUIL_RETARD_JOURS, montant } from "@/lib/console/skanfact";
import { formateMontant } from "@/lib/prix";
import { facturesDuMois, moisVoisin, type Echeance } from "@/lib/console/factures-du-mois";
import { bilanRevenus, limitesDuLivre, phraseVendu, retardDit, slugsPourEquipe, type DonneesRevenus, type LivreDesMois } from "@/lib/console/revenus";
import { payeeDite } from "@/lib/console/relance";
import { jourEntier } from "@/lib/console/depart";
import { CANAUX, coutDepassement, niveauQuota, nomMois, type DonneesConsommation } from "@/lib/console/consommation";

export const metadata: Metadata = { title: "Revenus" };

/* ============================================================================
   LES REVENUS DE SKANECOM (migrations …_console_revenus,
   …_vendu_facture_encaisse_relance) — trois nombres, chacun avec sa règle :
   · vendu : les boutiques dont un contrat d'abonnement court, à leur prix ;
     sans contrat, suspendue ou sur le départ, une boutique ne compte pas,
     et sa ligne dit pourquoi (alpha, console N107) ;
   · facturé et encaissé ce mois : ce que SkanFact a daté de ce mois ;
   puis ce que SkanFact a dit à la dernière lecture : le reste à encaisser,
   l'échu, les retards.
   ========================================================================== */

const tnd = (millimes: number) => `${formateMontant(millimes)} TND`;
const dt = (texte: string | null) => montant(texte ?? "0", "TND", "TND");
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const enMois = (nom: string) => `en ${nom}`;
const jourDit = (instant: string) => jourEntier(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(instant)));
const nul = (texte: string | null) => !texte || /^0+(\.0+)?$/.test(texte);

export default async function Revenus({ searchParams }: { searchParams: Promise<{ carte?: string; ok?: string; erreur?: string }> }) {
  const { user, role } = await exigeAdmin();
  const messages = await searchParams;
  const [{ data, error }, { data: dc }, { data: dm }, { data: de }, { data: dl }] = await Promise.all([
    clientService().rpc("console_revenus", { p_acteur: user.id }),
    clientService().rpc("console_consommation", { p_acteur: user.id }),
    clientService().rpc("console_maintenance", { p_acteur: user.id }),
    clientService().rpc("console_echeances", { p_acteur: user.id }),
    clientService().rpc("console_revenus_mois", { p_acteur: user.id }),
  ]);
  if (error) throw new Error(`Revenus illisibles : ${error.message}`);
  const r = data as DonneesRevenus;
  const seuil = r.seuil_retard ?? SEUIL_RETARD_JOURS;
  // Les dépassements de quota du mois (la page Consommation) : chiffrés seulement si la formule en fixe le prix.
  const conso = (dc ?? null) as DonneesConsommation | null;
  const prixQuota = new Map((conso?.formules ?? []).map((f) => [f.code, f]));
  const depasses = (conso?.boutiques ?? []).filter((b) => !b.demonstration).flatMap((b) => CANAUX
    .filter(({ cle }) => niveauQuota(b[cle].envoyes, b[cle].quota) === "depasse")
    .map(({ cle }) => ({ id: b.id, cout: coutDepassement(b[cle], cle, prixQuota.get(b.formule ?? "")) })));
  const auDela = new Set(depasses.map((x) => x.id)).size;
  const surplus = depasses.reduce((n, x) => n + (x.cout ?? 0), 0);

  // « Ouverte pour l'équipe » : active en base, mais pas encore au public — elle compte à l'ouverture.
  const v = bilanRevenus(r, slugsPourEquipe((dm as { boutiques: { slug: string; message: string | null }[] } | null)?.boutiques), jourTunis());
  const m = r.mois ?? { mois: `${jourTunis().slice(0, 7)}-01`, facture: 0, factures: 0, encaisse: 0, reglements: 0, annulees: 0 };
  const ceMois = nomMois(m.mois);
  // (une base d'avant ne les dit pas : la page se passe d'eux)
  const livre = (dl ?? null) as LivreDesMois | null;
  const aPart = r.a_part ?? { mis_de_cote: [], dites_payees: [] };

  // Le mois prochain, d'après ce que la console sait déjà (sans attendre SkanFact) : qui sera facturé, qui ne le sera pas.
  const mois = moisVoisin(jourTunis().slice(0, 7));
  const fm = facturesDuMois((de ?? []) as Echeance[], null, mois);

  return (
    <>
      <EnTetePage
        titre="Revenus"
        description={"Ce qui est vendu, ce qui est facturé, ce qui est rentré\u00a0: trois nombres différents. Les démonstrations n'y sont pas."}
        actions={<Link href="/formules" className="btn btn-second btn-petit"><Icone nom="billet" taille={14} /> Les formules et leurs prix</Link>}
      />

      <ul className="tbp-chiffres rv-chiffres" role="list">
        <li className="carte">
          <span className="tbp-libelle">Vendu, par mois</span>
          <b className="tbp-valeur">{v.aucunPrix ? "Prix à fixer" : `${tnd(v.mensuel)} HT`}</b>
          <span className="aide">
            {v.aucunPrix ? "Aucune formule n'a encore de prix."
              : phraseVendu(v.vendues, v.clientes)}
          </span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">Facturé {enMois(ceMois)}</span>
          <b className="tbp-valeur">{m.factures ? tnd(m.facture) : "—"}</b>
          <span className="aide">
            {m.factures ? `${pluriel(m.factures, "facture datée", "factures datées")} de ce mois-ci, TVA et timbre compris.` : "Aucune facture datée de ce mois-ci."}
            {m.annulees ? ` ${pluriel(m.annulees, "facture à ne pas payer n'y est pas", "factures à ne pas payer n'y sont pas")}.` : ""}
          </span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">Encaissé {enMois(ceMois)}</span>
          <b className="tbp-valeur">{m.reglements ? tnd(m.encaisse) : "—"}</b>
          <span className="aide">{m.reglements ? `${pluriel(m.reglements, "règlement daté", "règlements datés")} de ce mois-ci, quel que soit le mois de la facture.` : "Aucun règlement daté de ce mois-ci."}</span>
        </li>
        {v.aSigner ? (
          <li className="carte" data-niveau="attention">
            <span className="tbp-libelle">Pas encore vendu</span>
            <b className="tbp-valeur">{tnd(v.aSignerMensuel)} HT</b>
            <span className="aide">{pluriel(v.aSigner, "boutique a un prix, mais pas de contrat : rien ne la facture", "boutiques ont un prix, mais pas de contrat : rien ne les facture")}. Ce qu&apos;{v.aSigner > 1 ? "elles rapporteraient" : "elle rapporterait"} par mois.</span>
          </li>
        ) : null}
        <li className="carte">
          <span className="tbp-libelle">Dépassements{conso ? ` · ${nomMois(conso.mois)}` : ""}</span>
          <b className="tbp-valeur">{surplus ? `+ ${tnd(surplus)}` : "—"}</b>
          <span className="aide">
            {!auDela ? "Aucune boutique au-delà de son quota d'envois." : (
              <>{auDela > 1 ? `${auDela} boutiques au-delà de leur quota` : "Une boutique au-delà de son quota"}{depasses.some((x) => x.cout === null) ? ", dépassement sans prix fixé" : ""} · <Link href="/consommation">voir</Link></>
            )}
          </span>
        </li>
        <li className="carte" data-niveau={r.skanfact.en_retard ? "attention" : undefined}>
          <span className="tbp-libelle">Reste à encaisser</span>
          <b className="tbp-valeur">{r.skanfact.lues ? dt(r.skanfact.reste) : "—"}</b>
          <span className="aide">
            {!r.skanfact.reliees ? "Aucune boutique reliée à SkanFact."
              : !r.skanfact.lues ? "Situations pas encore lues dans SkanFact."
              : <>dont {dt(r.skanfact.echu)} échu{r.skanfact.en_retard ? `, ${pluriel(r.skanfact.en_retard, "client en retard", "clients en retard")}` : ""}. <a href="#t-retard">Signalé {retardDit(seuil)}</a>.</>}
            {r.fermees ? ` En plus, ${tnd(r.fermees)} dus par des boutiques fermées, comptés dans «\u00a0Mois par mois\u00a0».` : ""}
          </span>
        </li>
      </ul>

      {aPart.mis_de_cote.length || aPart.dites_payees.length ? (
        <section className="carte rv-a-part" aria-labelledby="t-a-part">
          <h2 id="t-a-part">À finir dans SkanFact</h2>
          <ul role="list">
            {aPart.mis_de_cote.map((f) => (
              <li key={`c-${f.numero}`}>
                <span className="ui-etat ui-etat-point ui-etat-bleu">Mis de côté</span>
                <b className="tabular-nums">{montant(f.reste, f.devise ?? "TND")}</b>
                <span><Link href={`/boutiques/${f.slug}/facturation`}>{f.numero}, {f.nom}</Link> : vous avez dit de ne pas la payer{f.le ? `, le ${jourDit(f.le)}` : ""}. L&apos;avoir reste à faire : sans lui, SkanFact la réclame encore.</span>
              </li>
            ))}
            {aPart.dites_payees.map((f) => (
              <li key={`p-${f.numero}`}>
                <span className="ui-etat ui-etat-point ui-etat-ambre">Dite payée</span>
                <b className="tabular-nums">{montant(f.reste, f.devise ?? "TND")}</b>
                <span><Link href={`/boutiques/${f.slug}/facturation`}>{f.numero}, {f.nom}</Link> : il dit l&apos;avoir {payeeDite(f)}. Vérifiez votre relevé, puis saisissez le règlement. Elle reste comptée dans « Reste à encaisser ».</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {livre ? <MoisParMois livre={livre} deCote={aPart.mis_de_cote.length > 0} /> : null}

      <Link href="/revenus/factures" className="carte rv-prochain" data-niveau={fm.soucis ? "attention" : undefined}>
        <Icone nom={fm.soucis ? "alerte" : "billet"} taille={18} />
        <span>
          <b>Factures {/^[aeiouéâ]/i.test(nomMois(`${mois}-01`)) ? "d'" : "de "}{nomMois(`${mois}-01`)}</b>
          <span className="aide">
            {fm.partent.n ? `${pluriel(fm.partent.n, "facture partira", "factures partiront")}, ${tnd(fm.partent.a_payer)} à payer, timbre compris` : "Aucune facture ne partira"}
            {fm.manquent.n ? ` ; ${pluriel(fm.manquent.n, "boutique ouverte n'en aura pas", "boutiques ouvertes n'en auront pas")}` : ""}.
          </span>
        </span>
        <Icone nom="droite" taille={16} />
      </Link>

      <section className="carte carte-plate rv-bloc" aria-labelledby="t-formules">
        <header className="rv-tete">
          <h2 id="t-formules">Par formule</h2>
          {v.aucunPrix ? <p className="aide">Les prix se fixent dans <Link href="/formules">Formules</Link> : tant qu&apos;une formule est « prix à fixer », ses boutiques ne comptent pas.</p> : null}
        </header>
        <div className="defile">
          <table className="tableau rv-tableau">
            <thead>
              <tr><th>Formule</th><th>Prix mensuel HT</th><th className="rv-n">Ouvertes</th><th className="rv-n">En préparation</th><th className="rv-n">Suspendues</th><th className="rv-n">Sous contrat</th><th className="rv-n">Vendu par mois HT</th></tr>
            </thead>
            <tbody>
              {v.formules.map((f) => (
                <tr key={f.code}>
                  <td className="font-medium">{f.nom}</td>
                  <td>{f.prix === null ? <span className="discret">Prix à fixer</span> : tnd(f.prix)}</td>
                  <td className="rv-n">{f.actives}</td>
                  <td className="rv-n">{f.en_preparation}</td>
                  <td className="rv-n">{f.suspendues}</td>
                  <td className="rv-n">{f.vendues}</td>
                  <td className="rv-n">{f.revenu ? tnd(f.revenu) : <span className="discret">—</span>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th><td />
                <td className="rv-n">{v.totaux.actives}</td><td className="rv-n">{v.totaux.en_preparation}</td><td className="rv-n">{v.totaux.suspendues}</td><td className="rv-n">{v.totaux.vendues}</td>
                <td className="rv-n font-medium">{v.vendues ? tnd(v.mensuel) : <span className="discret">—</span>}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="carte carte-plate rv-bloc" aria-labelledby="t-boutiques">
        <header className="rv-tete">
          <h2 id="t-boutiques">Par boutique</h2>
          <p className="aide">Les boutiques clientes (hors démonstration et fermées), ouvertes d&apos;abord. « Vendue » : son contrat d&apos;abonnement est en cours.{r.skanfact.lue_le ? ` SkanFact lu au plus tôt le ${dateJournal(r.skanfact.lue_le)}.` : ""}</p>
        </header>
        {v.boutiques.length === 0 ? <p className="discret rv-vide">Aucune boutique cliente pour l&apos;instant.</p> : (
          <div className="defile">
            <table className="tableau rv-tableau">
              <thead>
                <tr><th>Boutique</th><th>Statut</th><th>Formule</th><th className="rv-n">Par mois HT</th><th>Vendue</th><th>SkanFact</th></tr>
              </thead>
              <tbody>
                {v.boutiques.map((b) => (
                  <tr key={b.slug}>
                    <td className="font-medium"><Link href={`/boutiques/${b.slug}`}>{b.nom}</Link></td>
                    <td><span className={`statut statut-${b.pour_equipe ? "en_preparation" : b.statut}`}>{b.pour_equipe ? POUR_EQUIPE : LIBELLES_STATUT[b.statut] ?? b.statut}</span></td>
                    <td>
                      {b.formule_nom ?? (b.prix !== null || b.personnalisee ? "Sur mesure" : <Link href={`/boutiques/${b.slug}#formule`} className="rv-a-faire">Choisir sa formule</Link>)}
                      {b.personnalisee ? <Link href={`/boutiques/${b.slug}/droits`} className="aide rv-propre">personnalisée</Link> : null}
                    </td>
                    <td className="rv-n">
                      {b.prix !== null ? <span className={b.pas_vendue ? "discret" : undefined}>{tnd(b.prix)}</span> : <span className="discret">{b.formule ? "Prix à fixer" : "—"}</span>}
                      {b.prix !== null && b.prix_propre ? <span className="aide rv-propre">son prix</span> : null}
                    </td>
                    <td>{b.pas_vendue ? <span className="ui-etat ui-etat-point">Non : {b.pas_vendue.charAt(0).toLowerCase()}{b.pas_vendue.slice(1)}</span> : <span className="ui-etat ui-etat-point ui-etat-vert">Oui</span>}</td>
                    <td>
                      {!b.skanfact ? <Link href={`/boutiques/${b.slug}/facturation`} className="discret">Non reliée</Link>
                        : !b.skanfact.lue_le ? <span className="discret">Reliée, pas encore lue</span>
                        : nul(b.skanfact.reste) ? <span className="ui-etat ui-etat-point ui-etat-vert">À jour</span>
                        : (
                          <span className="rv-skanfact">
                            {dt(b.skanfact.reste)} à payer
                            {b.skanfact.retard ? <span className="ui-etat ui-etat-point ui-etat-rouge">{b.skanfact.retard} j de retard</span>
                              : !nul(b.skanfact.echu) ? <span className="ui-etat ui-etat-point ui-etat-ambre">{dt(b.skanfact.echu)} échu</span> : null}
                          </span>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="carte rv-retard" aria-labelledby="t-retard">
        <h2 id="t-retard">Quand un client est en retard</h2>
        {messages.carte === "retard" && messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {messages.carte === "retard" && messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        <p className="aide">Son retard se compte ici dès le lendemain de l&apos;échéance. Il est signalé {retardDit(seuil)}, sur l&apos;accueil et sur sa fiche : de quoi le relancer sans le presser pour deux jours.</p>
        {role === "super_admin" ? (
          <form action="/revenus/retard" method="post" className="formulaire rv-retard-form">
            <div className="champ">
              <label htmlFor="rt-jours">Le signaler après, en jours</label>
              <input id="rt-jours" name="jours" type="number" inputMode="numeric" min={0} max={90} required defaultValue={seuil} />
            </div>
            <button type="submit" className="btn btn-second">Enregistrer</button>
          </form>
        ) : null}
      </section>
    </>
  );
}

/** « Combien m'a rapporté janvier ? » (alpha, console N093) : le plus récent en haut, un an d'un coup d'œil, le reste replié. */
function MoisParMois({ livre, deCote }: { livre: LivreDesMois; deCote: boolean }) {
  const lignes = (l: LivreDesMois["mois"], enCours: boolean) => l.map((x, i) => (
    <tr key={x.mois}>
      <td className="font-medium"><Link href={`/revenus/factures?mois=${x.mois.slice(0, 7)}`}>{nomMois(x.mois)}</Link>{enCours && i === 0 ? <span className="aide rv-propre">en cours</span> : null}</td>
      <td className="rv-n">{x.facture ? formateMontant(x.facture) : <span className="discret">—</span>}{x.annulees ? <span className="aide rv-propre">sans {pluriel(x.annulees, "facture à ne pas payer", "factures à ne pas payer")}</span> : null}</td>
      <td className="rv-n">{x.encaisse ? formateMontant(x.encaisse) : <span className="discret">—</span>}</td>
      <td className="rv-n">{x.du ? formateMontant(x.du) : <span className="discret">—</span>}{x.inconnues ? <span className="aide rv-propre">sans {pluriel(x.inconnues, "facture", "factures")}, règlement pas vu</span> : null}</td>
    </tr>
  ));
  const tete = <thead><tr><th>Mois</th><th className="rv-n">Facturé</th><th className="rv-n">Encaissé</th><th className="rv-n">Reste dû le dernier soir</th></tr></thead>;
  return (
    <section className="carte carte-plate rv-bloc" aria-labelledby="t-mois">
      <header className="rv-tete">
        <h2 id="t-mois">Mois par mois</h2>
        <p className="aide">{limitesDuLivre(livre)}{deCote ? " Ce que vous avez mis de côté n'y est pas." : ""}</p>
      </header>
      <div className="defile"><table className="tableau rv-tableau rv-serre">{tete}<tbody>{lignes(livre.mois.slice(0, 12), true)}</tbody></table></div>
      {livre.mois.length > 12 ? (
        <details className="rv-avant">
          <summary>Les mois d&apos;avant</summary>
          <div className="defile"><table className="tableau rv-tableau rv-serre">{tete}<tbody>{lignes(livre.mois.slice(12), false)}</tbody></table></div>
        </details>
      ) : null}
    </section>
  );
}
