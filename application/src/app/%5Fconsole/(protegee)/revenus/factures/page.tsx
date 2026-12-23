import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { jourTunis } from "@/lib/console/libelles";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { configSkanFact, contratsDesClients, jourLisible } from "@/lib/console/skanfact";
import { facturesDuMois, moisVoisin, type Echeance, type LigneFacture } from "@/lib/console/factures-du-mois";
import { nomMois } from "@/lib/console/consommation";
import { formateMontant } from "@/lib/prix";

export const metadata: Metadata = { title: "Factures du mois" };

/* ============================================================================
   LES FACTURES DU MOIS (public.console_echeances, et les contrats lus dans
   SkanFact à l'ouverture) — qui sera facturé, combien, hors taxe, TVA, tout
   compris ; et ce qui cloche : une boutique payante que rien ne facture, une
   boutique suspendue ou fermée dont le contrat court toujours, un contrat qui
   n'est pas au prix convenu. Ce qui cloche passe devant.
   ========================================================================== */

const ETAT: Record<LigneFacture["genre"], string> = {
  part: "ui-etat ui-etat-point ui-etat-vert", brouillon: "ui-etat ui-etat-point ui-etat-bleu",
  manque: "ui-etat ui-etat-point ui-etat-rouge", rien: "ui-etat ui-etat-point",
};
const tnd = (n: number) => formateMontant(n);
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

export default async function FacturesDuMois({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const { user } = await exigeAdmin();
  const demande = (await searchParams).mois ?? "";
  const ceMois = jourTunis().slice(0, 7);
  const mois = /^20\d{2}-(0[1-9]|1[0-2])$/.test(demande) && demande >= ceMois && demande <= moisVoisin(ceMois, 12) ? demande : moisVoisin(ceMois);
  const { data, error } = await clientService().rpc("console_echeances", { p_acteur: user.id });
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
        titre={`Factures ${/^[aeiouéâ]/i.test(nom) ? "d'" : "de "}${nom}`}
        description="Ce que SkanFact facturera à chaque boutique cliente ce mois-là, et ce qui manque pour que toutes le soient."
        actions={(
          <span className="fm-mois">
            {mois > ceMois ? <Link href={`/revenus/factures?mois=${moisVoisin(mois, -1)}`} className="btn btn-second btn-petit"><Icone nom="gauche" taille={14} /> {nomMois(`${moisVoisin(mois, -1)}-01`)}</Link> : null}
            <Link href={`/revenus/factures?mois=${moisVoisin(mois)}`} className="btn btn-second btn-petit">{nomMois(`${moisVoisin(mois)}-01`)} <Icone nom="droite" taille={14} /></Link>
          </span>
        )}
      />
      {!config ? <p className="message message-attention" role="note">SkanFact n&apos;est pas branché sur cette console : aucune facture ne part d&apos;elle-même.</p>
        : lus && !lus.ok ? <p className="message message-erreur" role="alert">{lus.raison}. Ci-dessous, ce que la console savait à sa dernière lecture : les montants sont ceux qu&apos;on a convenus.</p> : null}

      <ul className="tbp-chiffres rv-chiffres" role="list">
        <li className="carte">
          <span className="tbp-libelle">{f.partent.n > 1 ? "Partiront" : "Partira"}</span>
          <b className="tbp-valeur">{tnd(f.partent.ttc)} <small>TND TTC</small></b>
          <span className="aide">{pluriel(f.partent.n, "facture", "factures")} · {tnd(f.partent.ht)} HT, {tnd(f.partent.tva)} de TVA</span>
        </li>
        <li className="carte" data-niveau={f.manquent.n ? "attention" : undefined}>
          <span className="tbp-libelle">Ne partira pas</span>
          <b className="tbp-valeur">{f.manquent.n ? <>{tnd(f.manquent.ttc)} <small>TND TTC</small></> : "—"}</b>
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
              <thead><tr><th>Boutique</th><th className="rv-n">HT</th><th className="rv-n">TVA</th><th className="rv-n">TTC</th><th>Le</th><th>Ce qui se passe</th></tr></thead>
              <tbody>
                {f.lignes.map((l) => (
                  <tr key={l.slug} data-souci={l.souci ? "" : undefined}>
                    <td className="font-medium"><Link href={`/boutiques/${l.slug}`}>{l.nom}</Link></td>
                    {l.montant ? (
                      <>
                        <td className="rv-n" data-titre="HT" data-attendu={l.genre === "manque" ? "" : undefined}>{tnd(l.montant.ht)}</td>
                        <td className="rv-n" data-titre="TVA" data-attendu={l.genre === "manque" ? "" : undefined}>{tnd(l.montant.tva)}</td>
                        <td className="rv-n" data-titre="TTC" data-attendu={l.genre === "manque" ? "" : undefined}>
                          <b>{tnd(l.montant.ttc)}</b>
                          {l.montant.arrondi ? <span className="aide rv-propre">arrondi compris ({tnd(l.montant.arrondi)})</span> : null}
                        </td>
                      </>
                    ) : <><td className="rv-n discret fm-rien">—</td><td className="rv-n discret fm-rien">—</td><td className="rv-n discret fm-rien">—</td></>}
                    <td className={l.le ? "tabular-nums" : "fm-rien"} data-titre="Le">{l.le ? jourLisible(l.le) : <span className="discret">—</span>}</td>
                    <td className="fm-etat">
                      <span className={ETAT[l.genre]}>{l.etat}</span>
                      {l.souci ? <span className="fm-souci">{l.souci} <Link href={l.href} className="lien">Le régler</Link></span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="aide">En gris : ce qu&apos;une boutique devrait payer, mais que rien ne facturera. Les démonstrations n&apos;y sont pas ; une boutique fermée n&apos;y paraît que si son contrat court encore.</p>
    </>
  );
}
