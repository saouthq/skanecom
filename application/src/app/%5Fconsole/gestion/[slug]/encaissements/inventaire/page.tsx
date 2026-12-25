import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { PucesLieux } from "@/components/console/PucesLieux";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { boutiqueSansTva } from "@/lib/gestion/achats";
import { joursDemandes, parRayon, quandCompte, sommeFeuille, type FeuilleInventaire } from "@/lib/gestion/inventaire";
import { lieuDemande } from "@/lib/gestion/lieux";
import { enNombre } from "@/lib/gestion/mots";
import { nomsEquipe } from "@/lib/gestion/noms";
import { REGLER, ecranFerme } from "@/lib/gestion/roles";
import { nomDuJour } from "@/lib/gestion/stock-au";
import { formateMontant } from "@/lib/prix";
import { typographie } from "@/lib/typographie";

export const metadata: Metadata = { title: "Feuille d'inventaire" };

/* ============================================================================
   LA FEUILLE D'INVENTAIRE — ce qui a été compté, à donner au comptable
   (alpha, mourad N091) : pour chaque version, attendu, compté, écart, valeur
   au prix d'achat de ce jour-là, qui a compté. Un jour, ou plusieurs quand on
   s'y est pris à plusieurs fois. À l'écran, sur le papier, en tableur ; les
   trois disent les mêmes lignes. La direction, et la comptabilité : au prix
   de vente, sauf si la boutique lui ouvre les prix d'achat.
   (…_comptages.sql)
   ========================================================================== */

const signe = (n: number) => (n > 0 ? `+${enNombre(n)}` : n < 0 ? `−${enNombre(-n)}` : "0");
/** Au-delà, la page serait trop lourde pour un téléphone : le tableur a tout. */
const A_L_ECRAN = 1500;

export default async function PageFeuille({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ du?: string; au?: string; lieu?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!REGLER.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=stock`);
  const maintenant = new Date();
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant);
  const { du, au } = joursDemandes(r.du, r.au, aujourdhui);
  const ici = lieuDemande(r.lieu);
  const sb = await clientSession();
  const [{ data, error }, horsTva, nomDe] = await Promise.all([
    sb.rpc("gestion_feuille_inventaire", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au, p_lieu: ici }),
    boutiqueSansTva(sb, boutique.boutique_id),
    nomsEquipe(boutique.boutique_id),
  ]);
  if (error) throw new Error(`Feuille d'inventaire illisible : ${error.message}`);
  const f = data as FeuilleInventaire;
  const s = sommeFeuille(f.lignes, f.achats);
  const base = `/gestion/${slug}/encaissements/inventaire`;
  const lien = (jours: { du: string; au: string } | null, l = ici) => {
    const q = new URLSearchParams({ ...(jours ?? {}), ...(l ? { lieu: l } : {}) });
    return `${base}${q.size ? `?${q}` : ""}`;
  };
  const unJour = f.du === f.au;
  // Un seul jour : l'heure suffit ; plusieurs : le jour.
  const repere = unJour ? new Date(`${f.du}T12:00:00+01:00`) : new Date(0);
  const periode = unJour ? `du ${nomDuJour(f.du)}` : `du ${nomDuJour(f.du)} au ${nomDuJour(f.au)}`;
  const pl = (n: number, un: string, plusieurs: string) => `${enNombre(n)} ${n > 1 ? plusieurs : un}`;
  const compte = ecranFerme(boutique, `/gestion/${slug}/stock/inventaire`) === null && boutique.role !== "comptable";
  const avecLieu = !f.lieu && f.lignes.some((l) => l.lieu);
  const ht = horsTva ? "" : " HT";
  const prix = (n: number | null | undefined) => (n == null ? "?" : formateMontant(n));

  return (
    <>
      <div className="fi-ecran">
        <EnTetePage
          avant={<Link href={`/gestion/${slug}/encaissements/stock`}><Icone nom="retour" taille={14} /> Stock à une date</Link>}
          titre="Feuille d'inventaire"
          description={boutique.role === "comptable"
            ? "Ce que la boutique a compté, l'écart avec ce qu'elle attendait, et ce que cela vaut."
            : "Ce que vous avez compté, l'écart avec ce que la boutique attendait, et ce que cela vaut : à donner à votre comptable."}
          actions={f.lignes.length ? (
            <>
              <a className="btn btn-second" href={`/gestion/${slug}/export/inventaire?${new URLSearchParams({ du: f.du, au: f.au, ...(ici ? { lieu: ici } : {}) })}`} download>
                <Icone nom="fichier" taille={16} /> Tableur
              </a>
              <BoutonImprimer />
            </>
          ) : undefined}
        />
      </div>
      <div className="pile">
        <section className="carte sa-choix fi-ecran" aria-label="Choisir les jours">
          {f.jours.length ? (
            <nav className="es-etats" aria-label="Les jours où l'on a compté">
              {f.jours.map((j) => (
                <Link key={j.le} className="es-etat" href={lien({ du: j.le, au: j.le })} aria-current={unJour && j.le === f.du ? "true" : undefined}>{nomDuJour(j.le)} · {pl(j.versions, "version", "versions")}</Link>
              ))}
            </nav>
          ) : null}
          <form method="get" className="tb-periode-form">
            {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
            <label className="champ"><span>Du</span><input type="date" name="du" required defaultValue={f.du} max={aujourdhui} /></label>
            <label className="champ"><span>Au</span><input type="date" name="au" required defaultValue={f.au} max={aujourdhui} /></label>
            <button type="submit" className="btn btn-second">Voir</button>
          </form>
        </section>
        <div className="fi-ecran"><PucesLieux lieux={f.lieux} ici={ici} lien={(l) => lien(du ? { du: f.du, au: f.au } : null, l)} /></div>

        {!f.lignes.length ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="coche" taille={20} /></span>
            <strong>Rien de compté {f.jours.length ? (unJour ? "ce jour-là" : "ces jours-là") : "pour l'instant"}{f.lieu ? ` à ${f.lieu.nom}` : ""}</strong>
            <p>{f.jours.length ? "Choisissez un des jours ci-dessus." : "Chaque compte enregistré dans « Faire un inventaire » se retrouve ici, même quand il est juste."}</p>
            {compte ? <Link className="btn btn-second" href={`/gestion/${slug}/stock/inventaire`}>Faire un inventaire</Link> : null}
          </div>
        ) : (
          <section className="carte fi" aria-labelledby="t-fi">
            <div className="fi-tete">
              <p className="fi-boutique">{boutique.nom}</p>
              <h2 id="t-fi">Inventaire {periode}{f.lieu ? `, ${f.lieu.nom}` : ""}</h2>
            </div>
            <dl className="fi-totaux">
              <div><dt>Compté</dt><dd>{pl(s.pieces, "pièce", "pièces")}<span>{pl(s.versions, "version", "versions")}, {enNombre(s.justes)} sans écart</span></dd></div>
              <div><dt>{f.achats ? `Valeur au prix d'achat${ht}` : "Valeur au prix de vente"}</dt><dd>{formateMontant(s.valeur)} TND</dd></div>
              <div data-sens={s.manque ? "moins" : undefined}><dt>Il manquait</dt><dd>{pl(s.manque, "pièce", "pièces")}{s.manque ? <span>{formateMontant(s.valeur_manque)} TND</span> : null}</dd></div>
              <div><dt>En trop</dt><dd>{pl(s.trop, "pièce", "pièces")}{s.trop ? <span>{formateMontant(s.valeur_trop)} TND</span> : null}</dd></div>
            </dl>
            {s.sans_prix ? <p className="message message-attention" role="note"><span><b>{pl(s.sans_prix, "version n'a", "versions n'ont")} pas de prix d&apos;achat</b> : {s.sans_prix > 1 ? "leurs pièces sont comptées, pas leur valeur" : "ses pièces sont comptées, pas sa valeur"}.{boutique.role !== "comptable" ? <> <Link className="fi-ecran" href={`/gestion/${slug}/produits/saisie?manque=achat`}>Compléter les prix d&apos;achat</Link></> : null}</span></p> : null}
            {f.achats_reserves ? <p className="message message-attention fi-ecran" role="note"><span><b>Au prix de vente : les prix d&apos;achat sont réservés à la direction.</b> Pour l&apos;inventaire au prix d&apos;achat, demandez-lui de vous les ouvrir, ou de vous envoyer le tableur.</span></p>
            : !f.achats ? <p className="message message-attention" role="note"><span><b>Sans prix d&apos;achat, l&apos;inventaire est compté au prix de vente.</b> Votre comptable a besoin du prix d&apos;achat{horsTva ? "" : " hors taxe"}.</span></p> : null}
            <table className="fi-table">
              <caption className="sr-only">Les versions comptées {periode}</caption>
              <thead>
                <tr><th scope="col">Article</th><th scope="col">Attendu</th><th scope="col">Compté</th><th scope="col">Écart</th>{f.achats ? <th scope="col">Prix d&apos;achat{ht}</th> : <th scope="col">Prix de vente</th>}<th scope="col">Valeur</th><th scope="col">Compté par</th></tr>
              </thead>
              {parRayon(f.lignes.slice(0, A_L_ECRAN)).map((g) => {
                const t = sommeFeuille(g.lignes, f.achats);
                return (
                  <tbody key={g.nom}>
                    <tr className="fi-rayon"><th scope="rowgroup" colSpan={5}>{g.nom}</th><td>{formateMontant(t.valeur)}</td><td>{pl(t.pieces, "pièce", "pièces")}</td></tr>
                    {g.lignes.map((l, i) => (
                      <tr key={`${l.reference}-${l.lieu}-${i}`} data-ecart={l.ecart ? "" : undefined}>
                        <th scope="row">{l.produit}{l.declinaison ? ` ${l.declinaison}` : ""}<span className="discret">{[l.reference, avecLieu ? l.lieu : null].filter(Boolean).join(" · ")}</span></th>
                        <td data-mot="attendu">{enNombre(l.attendu)}</td>
                        <td data-mot="compté"><b>{enNombre(l.compte)}</b></td>
                        <td data-mot="écart" data-sens={l.ecart < 0 ? "moins" : l.ecart > 0 ? "plus" : undefined}>{signe(l.ecart)}</td>
                        <td data-mot="à">{prix(f.achats ? l.achat : l.vente)}{l.prix_du_jour ? "*" : ""}</td>
                        <td data-mot="valeur">{prix(f.achats ? l.valeur_achat : l.valeur_vente)}</td>
                        <td data-mot="par">{l.compte_par ? nomDe(l.compte_par) : ""}<span className="discret">{quandCompte(l.compte_le, repere).court}</span></td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
              <tfoot>
                <tr><th scope="row">Total</th><td data-mot="attendu">{enNombre(s.attendu)}</td><td data-mot="compté"><b>{enNombre(s.pieces)}</b></td><td data-mot="écart">{signe(s.trop - s.manque)}</td><td className="fi-rien" /><td data-mot="valeur"><b>{formateMontant(s.valeur)}</b></td><td className="fi-rien" /></tr>
              </tfoot>
            </table>
            {f.lignes.length > A_L_ECRAN ? <p className="discret">Les {enNombre(A_L_ECRAN)} premières lignes sur {enNombre(f.lignes.length)} ; les totaux comptent tout, et le tableur a chaque ligne.</p> : null}
            <ul className="fi-notes">
              <li>{typographie("« Attendu » : ce que la boutique croyait avoir sur l'étagère, pièces promises comprises. Attendu et écart font le compte.")}</li>
              {f.achats ? <li>Au prix d&apos;achat moyen{horsTva ? "" : ", hors taxe,"} du jour du comptage.{s.prix_du_jour ? ` (*) Pour ${pl(s.prix_du_jour, "version", "versions")}, le prix d'achat a été écrit après le comptage.` : ""}</li> : null}
              <li>{typographie("Cette feuille ne dit que ce qui a été compté. Tout le stock d'un jour, compté ou non, est dans « Stock à une date ».")}</li>
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
