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
import { bilanRevenus, retardDit, slugsPourEquipe, type DonneesRevenus } from "@/lib/console/revenus";
import { CANAUX, coutDepassement, niveauQuota, nomMois, type DonneesConsommation } from "@/lib/console/consommation";

export const metadata: Metadata = { title: "Revenus" };

/* ============================================================================
   LES REVENUS DE SKANECOM (migration …_console_revenus) — ce que les
   boutiques rapportent, sans rien estimer :
   · le revenu mensuel attendu, du prix de la formule de chaque boutique
     ouverte (hors démonstration) ; une formule « prix à fixer » ne compte
     pas, et la page dit combien de boutiques restent ainsi hors du compte ;
   · ce que SkanFact a dit à la dernière lecture : le reste à encaisser,
     l'échu, les retards. Les montants de SkanFact restent en texte décimal.
   ========================================================================== */

const tnd = (millimes: number) => `${formateMontant(millimes)} TND`;
const dt = (texte: string | null) => montant(texte ?? "0", "TND", "TND");
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const nul = (texte: string | null) => !texte || /^0+(\.0+)?$/.test(texte);

export default async function Revenus({ searchParams }: { searchParams: Promise<{ carte?: string; ok?: string; erreur?: string }> }) {
  const { user, role } = await exigeAdmin();
  const messages = await searchParams;
  const [{ data, error }, { data: dc }, { data: dm }, { data: de }] = await Promise.all([
    clientService().rpc("console_revenus", { p_acteur: user.id }),
    clientService().rpc("console_consommation", { p_acteur: user.id }),
    clientService().rpc("console_maintenance", { p_acteur: user.id }),
    clientService().rpc("console_echeances", { p_acteur: user.id }),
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
  const v = bilanRevenus(r, slugsPourEquipe((dm as { boutiques: { slug: string; message: string | null }[] } | null)?.boutiques));

  // Le mois prochain, d'après ce que la console sait déjà (sans attendre SkanFact) : qui sera facturé, qui ne le sera pas.
  const mois = moisVoisin(jourTunis().slice(0, 7));
  const fm = facturesDuMois((de ?? []) as Echeance[], null, mois);

  return (
    <>
      <EnTetePage
        titre="Revenus"
        description="Ce que rapportent les boutiques : le prix de leur formule, et ce que SkanFact a facturé. Rien n'est estimé : une formule sans prix ne compte pas."
        actions={<Link href="/formules" className="btn btn-second btn-petit"><Icone nom="billet" taille={14} /> Les formules et leurs prix</Link>}
      />

      <ul className="tbp-chiffres rv-chiffres" role="list">
        <li className="carte">
          <span className="tbp-libelle">Revenu mensuel attendu</span>
          <b className="tbp-valeur">{v.aucunPrix ? "Prix à fixer" : tnd(v.mensuel)}</b>
          <span className="aide">{v.payantes ? `HT, soit ${tnd(v.mensuel * 12)} par an` : v.aucunPrix ? "Aucune formule n'a encore de prix." : v.ouvertes ? "Aucune boutique ouverte sur une formule à prix." : "Aucune boutique ouverte au public pour l'instant."}</span>
        </li>
        <li className="carte" data-niveau={v.ouvertes && v.payantes < v.ouvertes ? "attention" : undefined}>
          <span className="tbp-libelle">Boutiques payantes</span>
          <b className="tbp-valeur">{v.payantes} <small>sur {pluriel(v.ouvertes, "ouverte", "ouvertes")}</small></b>
          <span className="aide">
            {[v.aFixer ? `${v.aFixer} sur une formule à prix à fixer` : null, v.sansFormule ? pluriel(v.sansFormule, "sans formule", "sans formule") : null].filter(Boolean).join(", ") || (v.ouvertes ? "Toutes comptent." : "—")}
          </span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">À l&apos;ouverture</span>
          <b className="tbp-valeur">{v.aVenir ? `+ ${tnd(v.aVenir)}` : "—"}</b>
          <span className="aide">{v.aOuvrir ? `${pluriel(v.aOuvrir, "boutique", "boutiques")} pas encore ouverte${v.aOuvrir > 1 ? "s" : ""} au public` : "Aucune boutique en préparation"}{v.enPause ? ` · ${tnd(v.enPause)} en pause (suspendues)` : ""}</span>
        </li>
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
          </span>
        </li>
      </ul>

      <Link href="/revenus/factures" className="carte rv-prochain" data-niveau={fm.soucis ? "attention" : undefined}>
        <Icone nom={fm.soucis ? "alerte" : "billet"} taille={18} />
        <span>
          <b>Factures {/^[aeiouéâ]/i.test(nomMois(`${mois}-01`)) ? "d'" : "de "}{nomMois(`${mois}-01`)}</b>
          <span className="aide">
            {fm.partent.n ? `${pluriel(fm.partent.n, "facture partira", "factures partiront")}, ${tnd(fm.partent.a_payer)} à payer, timbre compris` : "Aucune facture ne partira"}
            {fm.manquent.n ? ` ; ${pluriel(fm.manquent.n, "boutique payante n'en aura pas", "boutiques payantes n'en auront pas")}` : ""}.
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
              <tr><th>Formule</th><th>Prix mensuel HT</th><th className="rv-n">Ouvertes</th><th className="rv-n">En préparation</th><th className="rv-n">Suspendues</th><th className="rv-n">Revenu mensuel HT</th></tr>
            </thead>
            <tbody>
              {v.formules.map((f) => (
                <tr key={f.code}>
                  <td className="font-medium">{f.nom}</td>
                  <td>{f.prix === null ? <span className="discret">Prix à fixer</span> : tnd(f.prix)}</td>
                  <td className="rv-n">{f.actives}</td>
                  <td className="rv-n">{f.en_preparation}</td>
                  <td className="rv-n">{f.suspendues}</td>
                  <td className="rv-n">{f.revenu ? tnd(f.revenu) : <span className="discret">—</span>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th><td />
                <td className="rv-n">{v.totaux.actives}</td><td className="rv-n">{v.totaux.en_preparation}</td><td className="rv-n">{v.totaux.suspendues}</td>
                <td className="rv-n font-medium">{v.payantes ? tnd(v.mensuel) : <span className="discret">—</span>}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="carte carte-plate rv-bloc" aria-labelledby="t-boutiques">
        <header className="rv-tete">
          <h2 id="t-boutiques">Par boutique</h2>
          <p className="aide">Les boutiques clientes (hors démonstration et fermées), ouvertes d&apos;abord.{r.skanfact.lue_le ? ` SkanFact lu au plus tôt le ${dateJournal(r.skanfact.lue_le)}.` : ""}</p>
        </header>
        {v.boutiques.length === 0 ? <p className="discret rv-vide">Aucune boutique cliente pour l&apos;instant.</p> : (
          <div className="defile">
            <table className="tableau rv-tableau">
              <thead>
                <tr><th>Boutique</th><th>Statut</th><th>Formule</th><th className="rv-n">Par mois HT</th><th>SkanFact</th></tr>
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
                      {b.prix !== null ? <>{tnd(b.prix)}{b.prix_propre ? <span className="aide rv-propre">son prix</span> : null}</> : <span className="discret">{b.formule ? "Prix à fixer" : "—"}</span>}
                    </td>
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
                      {b.skanfact && !b.skanfact.contrat ? <span className="aide rv-sans-contrat">Sans contrat d&apos;abonnement</span> : null}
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
