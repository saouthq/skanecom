import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Dits } from "@/components/console/Dits";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { jourFacture } from "@/lib/factures";
import { ditEcartTva, type LigneRegistre, type Rapprochement, type RegistreFactures } from "@/lib/gestion/factures";
import { enNombre } from "@/lib/gestion/mots";
import { COMPTES, REGLER } from "@/lib/gestion/roles";
import { duMois, moisDeTva } from "@/lib/gestion/tva-mois";
import { formateMontant, formatePrix } from "@/lib/prix";
import { typographie } from "@/lib/typographie";

export const metadata: Metadata = { title: "Factures" };
const PAR_PAGE = 50;

/* ============================================================================
   LES FACTURES DU MOIS — celles faites dans la boutique et leurs avoirs, dans
   l'ordre de leurs numéros ; ce qu'elles totalisent, les avoirs qui manquent,
   comment on va d'elles à la TVA du mois, et le tableur du comptable. Une
   recherche passe tous les mois.
   La direction et la comptabilité (migration …_facture_simple).
   ========================================================================== */
export default async function Factures({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mois?: string; q?: string; page?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=factures`);
  const mois = moisDeTva(r.mois, new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()));
  const q = (r.q ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number.parseInt(r.page ?? "1", 10) || 1);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_factures", {
    p_boutique_id: boutique.boutique_id, p_mois: q ? null : mois.du, p_recherche: q || null, p_limite: PAR_PAGE, p_decalage: (page - 1) * PAR_PAGE,
  });
  if (error) throw new Error(`Factures illisibles : ${error.message}`);
  const f = data as RegistreFactures;
  const base = `/gestion/${slug}/encaissements/factures`;
  const pages = Math.max(1, Math.ceil(f.nombre / PAR_PAGE));
  const lien = (p: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : { mois: mois.cle }), page: String(p) })}`;
  const document = (d: Pick<LigneRegistre, "commande" | "numero">) => `/gestion/${slug}/commandes/${d.commande}/facture/${d.numero}`;
  // Aucune facture, jamais : dire où elles se font, sans calendrier vide.
  const jamais = !f.mois.length;
  const dernier = f.mois.find((m) => m < mois.cle);

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/encaissements`}><Icone nom="retour" taille={14} /> Encaissements</Link>}
        titre={q || jamais ? "Factures" : `Factures ${duMois(mois.nom)}`}
        description="Les factures faites depuis vos commandes, et leurs avoirs. Les numéros se suivent : rien ne s'efface, une erreur se corrige par un avoir."
        actions={jamais || q ? null : <>
          <nav className="tva-mois" aria-label="Le mois">
            <Link className="btn btn-second" href={`${base}?mois=${mois.avant}`}><Icone nom="gauche" taille={15} /> Mois d&apos;avant</Link>
            {mois.apres ? <Link className="btn btn-second" href={`${base}?mois=${mois.apres}`}>Mois d&apos;après <Icone nom="droite" taille={15} /></Link> : null}
          </nav>
          {REGLER.includes(boutique.role) && f.nombre ? (
            <a className="btn btn-primaire" href={`/gestion/${slug}/export/factures?${new URLSearchParams({ du: mois.du, au: mois.au })}`} download>
              <Icone nom="fichier" taille={16} /> Le mois, dans un tableur
            </a>
          ) : null}
        </>}
      />
      <div className="pile">
        {f.a_faire.length ? (
          <section className="carte" aria-labelledby="t-avoirs">
            <h2 id="t-avoirs" className="carte-titre-icone"><Icone nom="alerte" /> {f.a_faire.length > 1 ? `${f.a_faire.length} avoirs à faire` : "Un avoir à faire"}</h2>
            <ul className="bo-facture-docs" role="list">
              {f.a_faire.map((a, i) => (
                <li key={i}>
                  <Link className="lien" href={`/gestion/${slug}/commandes/${a.commande}#facture`}>{a.commande}</Link>
                  <Prix millimes={a.montant_millimes} />
                  <span className="bo-facture-dit">
                    <Dits dits={[a.client, `${a.raison === "rendu" ? `rendus le ${jourFacture(a.le)}` : a.raison === "annulee" ? "commande annulée" : "commande refusée"}, sur la facture ${a.facture}`]} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {jamais ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="fichier" taille={20} /></span>
            <strong>Pas encore de facture</strong>
            <p>{typographie("Un client en demande une ? Ouvrez sa commande, puis « Faire la facture ». Elle s'imprime, ou part par WhatsApp et par e-mail.")}</p>
            <Link className="btn btn-second" href={`/gestion/${slug}/commandes`}>Voir les commandes</Link>
          </div>
        ) : (
          <>
            <form className="fc-recherche" action={base} role="search">
              <label className="sr-only" htmlFor="fc-q">Chercher une facture</label>
              <input id="fc-q" name="q" type="search" className="entree" defaultValue={q} maxLength={80} placeholder="Un numéro, un client, un matricule" />
              <button type="submit" className="btn btn-second"><Icone nom="recherche" taille={16} /> Chercher</button>
              {q ? <Link className="btn btn-fantome" href={base}>Tout voir</Link> : null}
            </form>
            {f.nombre ? (<>
              <section className="carte" aria-labelledby="t-factures">
                <div className="carte-tete">
                  <div>
                    <h2 id="t-factures" className="carte-titre-icone"><Icone nom="fichier" /> {resume(f)}</h2>
                    <p>
                      {formatePrix(f.total_millimes)}{f.ht_millimes !== f.total_millimes ? `, dont ${formatePrix(f.total_millimes - f.ht_millimes)} de TVA` : ""}{f.avoirs ? ", avoirs déduits" : ""}.
                      {f.timbre_millimes ? ` Timbres fiscaux, à votre charge : ${formatePrix(f.timbre_millimes)}.` : ""}
                    </p>
                  </div>
                </div>
                <ul className="bo-facture-docs fc-liste" role="list">
                  {f.documents.map((d) => (
                    <li key={d.numero}>
                      <Link className="lien" href={document(d)}>{d.genre === "avoir" ? "Avoir" : "Facture"} {d.numero}</Link>
                      <Prix millimes={d.genre === "avoir" ? -d.total_millimes : d.total_millimes} />
                      <span className="bo-facture-dit">
                        {/* Le timbre est à la charge de la boutique : il se lit à part, le montant est celui de la commande. */}
                        <Dits dits={[jourFacture(d.emise_le), d.client, d.matricule_fiscal, d.commande,
                          d.timbre_millimes ? `timbre ${formatePrix(d.timbre_millimes)}` : null,
                          d.annulee_par ? `annulée par l'avoir ${d.annulee_par}` : d.genre === "avoir" ? `sur la facture ${d.facture}` : null]} />
                      </span>
                    </li>
                  ))}
                </ul>
                {pages > 1 ? (
                  <nav className="fc-pages" aria-label="Pages">
                    {page > 1 ? <Link className="btn btn-second btn-petit" href={lien(page - 1)}>Plus récentes</Link> : null}
                    <span className="discret">Page {page} sur {pages}</span>
                    {page < pages ? <Link className="btn btn-second btn-petit" href={lien(page + 1)}>Plus anciennes</Link> : null}
                  </nav>
                ) : null}
              </section>
              {f.rapprochement ? <VersLaTva r={f.rapprochement} f={f} mois={mois} slug={slug} document={document} /> : null}
            </>) : (
              <div className="vide">
                <span className="vide-icone"><Icone nom="fichier" taille={20} /></span>
                <strong>{q ? `Rien pour « ${q} »` : `Aucune facture en ${mois.nom}`}</strong>
                {!q && dernier ? <Link className="btn btn-second" href={`${base}?mois=${dernier}`}>Voir les dernières</Link> : null}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function resume(f: RegistreFactures): string {
  const dit = (n: number, mot: string) => `${enNombre(n)} ${mot}${n > 1 ? "s" : ""}`;
  return [f.factures ? dit(f.factures, "facture") : null, f.avoirs ? dit(f.avoirs, "avoir") : null].filter(Boolean).join(", ");
}

/** Du total des factures à la TVA du mois : une facture porte la date où elle est faite, la TVA suit la livraison.
 *  Les lignes tombent juste au millime ; rien à rapprocher à la main (alpha, Mourad N077). */
function VersLaTva({ r, f, mois, slug, document }: { r: Rapprochement; f: RegistreFactures; mois: { cle: string; nom: string }; slug: string; document: (d: { commande: string; numero: string }) => string }) {
  const PLACE = 8;
  return (
    <section className="carte" id="rapprochement" aria-labelledby="t-rapprochement">
      <div className="carte-tete">
        <div>
          <h2 id="t-rapprochement" className="carte-titre-icone"><Icone nom="billet" /> Des factures à la TVA</h2>
          <p>
            {r.lignes.length ? `Une facture compte le jour où elle est faite, la TVA le jour où la vente est livrée. Voici ce qui les sépare ${duMois(mois.nom)}, en dinars.`
              : `Vos factures et votre TVA ${duMois(mois.nom)} disent la même chose, au millime.`}
          </p>
        </div>
      </div>
      <table className="tb-table tva-table fc-tva">
        <caption className="sr-only">Des factures {duMois(mois.nom)} à la TVA du même mois</caption>
        <thead><tr><th scope="col"><span className="sr-only">Ce qui les sépare</span></th><th scope="col">TTC</th><th scope="col">Dont TVA</th></tr></thead>
        <tbody>
          <tr><th scope="row">Factures du mois{f.avoirs ? <span className="fc-detail">Avoirs déduits.</span> : null}</th><td>{formateMontant(f.total_millimes)}</td><td>{formateMontant(f.total_millimes - f.ht_millimes)}</td></tr>
          {r.lignes.map((l) => {
            const { quoi, detail } = ditEcartTva(l, mois.cle);
            return (
              <tr key={`${l.genre}${l.mois ?? ""}`}>
                <th scope="row">
                  {typographie(quoi)}
                  {detail ? <span className="fc-detail">{typographie(detail)}</span> : null}
                  {l.documents.length ? (
                    <span className="fc-detail">
                      {l.documents.slice(0, PLACE).map((d, i) => (
                        <span key={i}>{i ? ", " : ""}{d.numero ? <Link className="lien" href={document({ commande: d.commande, numero: d.numero })}>{d.numero}</Link>
                          : <Link className="lien" href={`/gestion/${slug}/commandes/${d.commande}`}>{d.commande}</Link>}</span>
                      ))}
                      {l.documents.length > PLACE ? ` et ${enNombre(l.documents.length - PLACE)} de plus` : ""}
                    </span>
                  ) : null}
                </th>
                <td>{signe(l.ttc)}</td><td>{signe(l.tva)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><th scope="row"><Link className="lien" href={`/gestion/${slug}/encaissements/tva?mois=${mois.cle}`}>TVA {duMois(mois.nom)}</Link></th><td>{formateMontant(r.ttc)}</td><td className="tva-montant">{formateMontant(r.tva)}</td></tr>
        </tfoot>
      </table>
    </section>
  );
}

/** Ce qui s'ajoute et ce qui se retire, signe compris. */
const signe = (m: number) => `${m > 0 ? "+ " : m < 0 ? "− " : ""}${formateMontant(Math.abs(m))}`;
