import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { jourTunis } from "@/lib/console/libelles";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { accueilSkanFact, configSkanFact, contratsDesClients, jourLisible } from "@/lib/console/skanfact";
import { facturesDuMois, moisVoisin, type Echeance, type LigneFacture } from "@/lib/console/factures-du-mois";
import { nomMois } from "@/lib/console/consommation";
import { formateMontant } from "@/lib/prix";
import { ribLisible } from "@/lib/console/payer";
import { paiementSkanEcom } from "@/lib/console/payer-serveur";

export const metadata: Metadata = { title: "Factures du mois" };

/* ============================================================================
   LES FACTURES DU MOIS (public.console_echeances, et les contrats lus dans
   SkanFact à l'ouverture) — qui sera facturé, combien, hors taxe, TVA, tout
   compris ; et ce qui cloche : une boutique payante que rien ne facture, une
   boutique suspendue ou fermée dont le contrat court toujours, un contrat qui
   n'est pas au prix convenu. Ce qui cloche passe devant. Le mois en cours dit
   aussi ce qui est déjà parti ; un mois passé se lit dans SkanFact, et la page
   le dit au lieu d'en montrer un autre (alpha, console N093).
   ========================================================================== */

const ETAT: Record<LigneFacture["genre"], string> = {
  part: "ui-etat ui-etat-point ui-etat-vert", brouillon: "ui-etat ui-etat-point ui-etat-bleu",
  partie: "ui-etat ui-etat-point ui-etat-vert", manque: "ui-etat ui-etat-point ui-etat-rouge", rien: "ui-etat ui-etat-point",
};
const tnd = (n: number) => formateMontant(n);
const leMois = (nom: string) => `${/^[aeiouéâ]/i.test(nom) ? "d'" : "de "}${nom}`;
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** La console prévoit : ce qui a été facturé et payé les autres mois, c'est le livre de SkanFact. */
function MoisPasse({ mois, ceMois }: { mois: string; ceMois: string }) {
  const nom = `${nomMois(`${mois}-01`)}${mois.slice(0, 4) === ceMois.slice(0, 4) ? "" : ` ${mois.slice(0, 4)}`}`;
  const config = configSkanFact();
  return (
    <>
      <EnTetePage avant={<Link href="/revenus"><Icone nom="retour" taille={14} /> Revenus</Link>} titre={`Factures ${leMois(nom)}`} />
      <section className="carte pile">
        <p>Ce mois est passé : ses factures, payées ou non, se lisent dans SkanFact. La console, elle, montre le mois en cours et ceux qui viennent ; ce qui reste à encaisser est dans Revenus.</p>
        <div className="ce-gestes">
          <Link href={`/revenus/factures?mois=${ceMois}`} className="btn btn-primaire">Les factures {leMois(nomMois(`${ceMois}-01`))}</Link>
          {config ? <a href={accueilSkanFact(config)} target="_blank" rel="noopener" className="btn btn-second">Ouvrir SkanFact <Icone nom="externe" taille={14} /></a> : null}
        </div>
      </section>
    </>
  );
}

export default async function FacturesDuMois({ searchParams }: { searchParams: Promise<{ mois?: string; carte?: string; ok?: string; erreur?: string; champ?: string; titulaire?: string; banque?: string }> }) {
  const { user, role } = await exigeAdmin();
  const m = await searchParams;
  const demande = m.mois ?? "";
  const ceMois = jourTunis().slice(0, 7);
  const loin = moisVoisin(ceMois, 12);
  const lisible = /^20\d{2}-(0[1-9]|1[0-2])$/.test(demande);
  if (lisible && demande < ceMois) return <MoisPasse mois={demande} ceMois={ceMois} />;
  const mois = lisible ? (demande > loin ? loin : demande) : moisVoisin(ceMois);
  const [{ data, error }, paiement] = await Promise.all([clientService().rpc("console_echeances", { p_acteur: user.id }), paiementSkanEcom()]);
  const peutRegler = role === "super_admin";
  const enErreur = m.carte === "paiement" && Boolean(m.erreur);
  if (error) throw new Error(`Échéances illisibles : ${error.message}`);
  const boutiques = (data ?? []) as Echeance[];
  const config = configSkanFact();
  const lus = config ? await contratsDesClients(config, boutiques.flatMap((b) => (b.contrat && b.client ? [b.client] : []))) : null;
  const f = facturesDuMois(boutiques, lus?.ok ? lus.donnees : null, mois);
  const nom = nomMois(`${mois}-01`);

  return (
    <>
      <EnTetePage
        avant={<Link href="/revenus"><Icone nom="retour" taille={14} /> Revenus</Link>}
        titre={`Factures ${leMois(nom)}`}
        description={mois === ceMois ? "Ce que SkanFact a déjà facturé ce mois-ci, ce qui partira encore, et ce qui manque pour que chaque boutique cliente le soit."
          : "Ce que SkanFact facturera à chaque boutique cliente ce mois-là, et ce qui manque pour que toutes le soient."}
        actions={(
          <span className="fm-mois">
            {mois > ceMois ? <Link href={`/revenus/factures?mois=${moisVoisin(mois, -1)}`} className="btn btn-second btn-petit"><Icone nom="gauche" taille={14} /> {nomMois(`${moisVoisin(mois, -1)}-01`)}</Link> : null}
            {mois < loin ? <Link href={`/revenus/factures?mois=${moisVoisin(mois)}`} className="btn btn-second btn-petit">{nomMois(`${moisVoisin(mois)}-01`)} <Icone nom="droite" taille={14} /></Link> : null}
          </span>
        )}
      />
      {!config ? <p className="message message-attention" role="note">SkanFact n&apos;est pas branché sur cette console : aucune facture ne part d&apos;elle-même.</p>
        : lus && !lus.ok ? <p className="message message-erreur" role="alert">{lus.raison}. Ci-dessous, ce que la console savait à sa dernière lecture : les montants sont ceux qu&apos;on a convenus.</p> : null}

      <ul className="tbp-chiffres rv-chiffres" role="list">
        {mois === ceMois ? (
          <li className="carte">
            <span className="tbp-libelle">Déjà parties</span>
            <b className="tbp-valeur">{f.parties.n ? <>{tnd(f.parties.a_payer)} <small>TND</small></> : "—"}</b>
            <span className="aide">{f.parties.n ? `${pluriel(f.parties.n, "facture", "factures")}${f.parties.reste ? `, reste ${tnd(f.parties.reste)} à payer` : ", tout est payé"}` : "Aucune facture n'est encore partie ce mois-ci."}</span>
          </li>
        ) : null}
        <li className="carte">
          <span className="tbp-libelle">{f.partent.n > 1 ? "Partiront" : "Partira"}{mois === ceMois ? " encore" : ""}</span>
          <b className="tbp-valeur">{f.partent.n ? <>{tnd(f.partent.a_payer)} <small>TND à payer</small></> : "—"}</b>
          <span className="aide">{f.partent.n ? `${pluriel(f.partent.n, "facture", "factures")} · ${tnd(f.partent.ht)} HT, ${tnd(f.partent.tva)} de TVA, ${tnd(f.partent.timbre)} de timbre` : "Aucune facture prévue."}</span>
        </li>
        <li className="carte" data-niveau={f.manquent.n ? "attention" : undefined}>
          <span className="tbp-libelle">Ne partira pas</span>
          <b className="tbp-valeur">{f.manquent.n ? <>{tnd(f.manquent.a_payer)} <small>TND à payer</small></> : "—"}</b>
          <span className="aide">{f.manquent.n ? `${pluriel(f.manquent.n, "boutique payante que rien ne facture", "boutiques payantes que rien ne facture")}` : "Chaque boutique payante a sa facture."}</span>
        </li>
        <li className="carte" data-niveau={f.soucis ? "attention" : undefined}>
          <span className="tbp-libelle">À régler avant</span>
          <b className="tbp-valeur">{f.soucis || "—"}</b>
          <span className="aide">{f.soucis ? "En haut de la liste, avec quoi faire." : "Rien ne cloche."}</span>
        </li>
      </ul>

      <section className="carte carte-plate rv-bloc" aria-label={`Les factures de ${nom}`}>
        {f.lignes.length === 0 ? <p className="discret rv-vide fm-vide">Aucune boutique cliente pour l&apos;instant.</p> : (
          <div className="defile">
            <table className="tableau rv-tableau fm-tableau">
              <thead><tr><th>Boutique</th><th className="rv-n">HT</th><th className="rv-n">TVA</th><th className="rv-n">Timbre</th><th className="rv-n">À payer</th><th>Le</th><th>Ce qui se passe</th></tr></thead>
              <tbody>
                {f.lignes.map((l) => (
                  <tr key={`${l.slug}-${l.genre}-${l.etat}`} data-souci={l.souci ? "" : undefined}>
                    <td className="font-medium"><Link href={`/boutiques/${l.slug}`}>{l.nom}</Link></td>
                    {l.a_payer !== null ? (
                      <>
                        <td className="rv-n" data-titre="HT" data-attendu={l.genre === "manque" ? "" : undefined}>{l.montant ? tnd(l.montant.ht) : "—"}</td>
                        <td className="rv-n" data-titre="TVA" data-attendu={l.genre === "manque" ? "" : undefined}>{l.montant ? tnd(l.montant.tva) : "—"}</td>
                        <td className="rv-n" data-titre="Timbre" data-attendu={l.genre === "manque" ? "" : undefined}>{l.montant ? tnd(l.timbre) : "—"}</td>
                        <td className="rv-n" data-titre="À payer" data-attendu={l.genre === "manque" ? "" : undefined}>
                          <b>{tnd(l.a_payer)}</b>
                          {l.montant?.arrondi ? <span className="aide rv-propre">arrondi compris ({tnd(l.montant.arrondi)})</span> : null}
                        </td>
                      </>
                    ) : <><td className="rv-n discret fm-rien">—</td><td className="rv-n discret fm-rien">—</td><td className="rv-n discret fm-rien">—</td><td className="rv-n discret fm-rien">—</td></>}
                    <td className={l.le ? "tabular-nums" : "fm-rien"} data-titre="Le">{l.le ? jourLisible(l.le) : <span className="discret">—</span>}</td>
                    <td className="fm-etat">
                      <span className={ETAT[l.genre]}>{l.etat}</span>
                      {l.detail ? <span className="fm-detail aide">{l.detail}</span> : null}
                      {l.souci ? <span className="fm-souci">{l.souci} <Link href={l.href} className="lien">Le régler</Link></span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="aide">« À payer » : ce que le commerçant doit virer, timbre fiscal compris (SkanFact l&apos;ajoute à chaque facture). En gris : ce qu&apos;une boutique devrait payer, mais que rien ne facturera. Les démonstrations n&apos;y sont pas ; une boutique fermée n&apos;y paraît que si son contrat court encore.</p>

      <section className="carte" aria-labelledby="t-paiement-titre" id="t-paiement">
        <div className="carte-tete">
          <div>
            <h2 id="t-paiement-titre" className="carte-titre-icone"><Icone nom="billet" /> Où vos clients vous paient</h2>
            <p>Le compte montré à chaque commerçant avec ses factures à payer, et dans l&apos;e-mail qui part à chaque facture émise.</p>
          </div>
          <span className={paiement ? "ui-etat ui-etat-point ui-etat-vert" : "ui-etat ui-etat-point ui-etat-ambre"}>{paiement ? "Montré" : "Pas réglé"}</span>
        </div>
        {m.carte === "paiement" && m.ok ? <p className="message message-succes ce-retour" role="status">{m.ok}</p> : null}
        {enErreur ? <p className="message message-erreur ce-retour" role="alert">{m.erreur}</p> : null}
        <form action="/revenus/factures/paiement" method="post" className="ce-form fm-paiement" autoComplete="off">
          <div className="champ">
            <label htmlFor="fp-titulaire">Titulaire du compte</label>
            <input id="fp-titulaire" name="titulaire" className="entree" maxLength={120} defaultValue={enErreur ? m.titulaire : paiement?.titulaire ?? ""} disabled={!peutRegler}
              aria-invalid={enErreur && m.champ === "titulaire" ? true : undefined} />
          </div>
          <div className="champ">
            <label htmlFor="fp-banque">Banque <span className="discret">(facultatif)</span></label>
            <input id="fp-banque" name="banque" className="entree" maxLength={80} defaultValue={enErreur ? m.banque : paiement?.banque ?? ""} disabled={!peutRegler} />
          </div>
          <div className="champ">
            <label htmlFor="fp-rib">RIB, vingt chiffres</label>
            <input id="fp-rib" name="rib" className="entree tabular-nums" inputMode="numeric" maxLength={40} defaultValue={paiement ? ribLisible(paiement.rib) : ""} disabled={!peutRegler}
              aria-describedby="fp-rib-aide" aria-invalid={enErreur && m.champ === "rib" ? true : undefined} />
            <span className="aide" id="fp-rib-aide">Ses deux derniers chiffres vérifient les autres : un RIB mal recopié est refusé. Tout vide : plus rien n&apos;est montré.</span>
          </div>
          {peutRegler ? <div className="ce-gestes"><button type="submit" className="btn btn-primaire">Enregistrer</button></div> : <p className="aide">Un super-administrateur le règle.</p>}
        </form>
      </section>
    </>
  );
}
