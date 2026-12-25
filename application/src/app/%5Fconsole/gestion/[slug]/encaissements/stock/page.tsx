import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { PucesLieux } from "@/components/console/PucesLieux";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { boutiqueSansTva } from "@/lib/gestion/achats";
import { lieuDemande } from "@/lib/gestion/lieux";
import { enNombre } from "@/lib/gestion/mots";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { REGLER, ecranFerme } from "@/lib/gestion/roles";
import { jourDeStock, nomDuJour, type StockAu } from "@/lib/gestion/stock-au";
import { formateMontant } from "@/lib/prix";

export const metadata: Metadata = { title: "Stock à une date" };

/* ============================================================================
   LE STOCK À UNE DATE — l'inventaire que le comptable demande au 31 décembre,
   en janvier : combien de pièces ce soir-là, et leur valeur d'achat hors
   taxe, rayon par rayon. Le détail, version par version, se télécharge ; la
   somme de ses colonnes est celle de l'écran. La direction et la
   comptabilité. (…_stock_au.sql)
   ========================================================================== */

export default async function StockAUneDate({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ le?: string; lieu?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!REGLER.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=stock`);
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date());
  const { le, choix } = jourDeStock(r.le, aujourdhui);
  const ici = lieuDemande(r.lieu);
  const sb = await clientSession();
  const [{ data, error }, horsTva] = await Promise.all([
    sb.rpc("gestion_stock_au", { p_boutique_id: boutique.boutique_id, p_le: le, p_lieu: ici }),
    boutiqueSansTva(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Stock illisible : ${error.message}`);
  const s = data as StockAu;
  const base = `/gestion/${slug}/encaissements/stock`;
  const lien = (jour: string, l = ici) => `${base}?${new URLSearchParams({ le: jour, ...(l ? { lieu: l } : {}) })}`;
  const avant = !s.depuis || le < s.depuis;
  const regle = ecranFerme(boutique, `/gestion/${slug}/reglages`) === null;
  const fiches = ecranFerme(boutique, `/gestion/${slug}/produits`) === null;
  const pl = (n: number, un: string, plusieurs: string) => `${enNombre(n)} ${n > 1 ? plusieurs : un}`;
  // Ce qui n'est pas « à vendre » se dit : le total ne se retrouve pas sur l'écran du stock sans ça.
  const dont = [
    s.promises ? `${pl(s.promises, "vendue mais pas encore partie", "vendues mais pas encore parties")}` : null,
    s.en_livraison ? `${enNombre(s.en_livraison)} en livraison` : null,
  ].filter(Boolean);

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/encaissements`}><Icone nom="retour" taille={14} /> Encaissements</Link>}
        titre={le === aujourdhui ? "Stock d'aujourd'hui" : `Stock au ${nomDuJour(le)}`}
        description={`${le === aujourdhui ? "Vos pièces en ce moment" : "Vos pièces au soir de ce jour-là"}, et ce qu'elles ${s.achats ? "vous ont coûté" : "valent"} : l'inventaire que demande le comptable en fin d'année.`}
        actions={
          <>
            {/* Ce que le logiciel dit ici, ce que les rayons disent là : le comptable demande les deux. */}
            <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/inventaire`}><Icone nom="etiquette" taille={16} /> Feuille d&apos;inventaire</Link>
            {s.pieces ? (
              <a className="btn btn-primaire" href={`/gestion/${slug}/export/stock-au?${new URLSearchParams({ le, ...(ici ? { lieu: ici } : {}) })}`} download>
                <Icone nom="fichier" taille={16} /> Le détail, dans un tableur
              </a>
            ) : null}
          </>
        }
      />
      <div className="pile">
        <section className="carte sa-choix" aria-label="Choisir le jour">
          <nav className="es-etats" aria-label="Les jours les plus demandés">
            {choix.map((c) => <Link key={c.le} className="es-etat" href={lien(c.le)} aria-current={c.le === le ? "true" : undefined}>{c.libelle}</Link>)}
          </nav>
          <form method="get" className="tb-periode-form">
            {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
            <label className="champ"><span>Un autre jour</span><input type="date" name="le" required defaultValue={le} max={aujourdhui} /></label>
            <button type="submit" className="btn btn-second">Voir</button>
          </form>
        </section>
        <PucesLieux lieux={s.lieux} ici={ici} lien={(l) => lien(le, l)} />

        {!s.pieces ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="colis" taille={20} /></span>
            <strong>Aucune pièce ce jour-là</strong>
            <p>{!s.depuis ? "Votre boutique n'a encore reçu aucun stock." : avant ? `Votre stock est suivi ici depuis le ${nomDuJour(s.depuis)}.` : s.lieu ? `Rien à ${s.lieu.nom}.` : "Tout était vendu."}</p>
          </div>
        ) : (
          <>
            {s.achats_reserves ? (
              <p className="message message-attention" role="note">
                <span><b>Au prix de vente : les prix d&apos;achat sont réservés à la direction.</b> Pour l&apos;inventaire au prix d&apos;achat, demandez-lui de les ouvrir à la comptabilité, dans Réglages, ou de vous envoyer le tableur.</span>
              </p>
            ) : !s.achats ? (
              <p className="message message-attention" role="note">
                <span><b>Sans prix d&apos;achat, le stock est compté au prix de vente.</b> Votre comptable a besoin du prix d&apos;achat{horsTva ? "" : " hors taxe"}.{" "}
                  {regle ? <Link href={lienReglages(slug, "stock")}>Allumer le suivi des achats</Link> : "La direction peut allumer le suivi des achats."}</span>
              </p>
            ) : null}
            {s.sans_prix ? (
              <p className="message message-attention" role="note">
                <span><b>{pl(s.sans_prix, "version n'a", "versions n'ont")} pas de prix d&apos;achat</b> : {s.sans_prix > 1 ? "leurs pièces sont comptées, pas leur valeur" : "ses pièces sont comptées, pas sa valeur"}.{" "}
                  {fiches ? <Link href={`/gestion/${slug}/produits/saisie?manque=achat`}>Compléter les prix d&apos;achat</Link> : null}</span>
              </p>
            ) : null}

            <section className="carte" aria-labelledby="t-stock-au">
              <div className="carte-tete">
                <div>
                  <h2 id="t-stock-au" className="carte-titre-icone"><Icone nom="colis" /> {s.valeur_achat !== null ? `${formateMontant(s.valeur_achat)} TND${horsTva ? " au prix d'achat" : " hors taxe"}` : `${formateMontant(s.valeur_vente)} TND au prix de vente`}</h2>
                  <p>{pl(s.pieces, "pièce", "pièces")}{s.lieu ? ` à ${s.lieu.nom}` : ""}, {pl(s.versions, "version", "versions")}{dont.length ? ` (dont ${dont.join(" et ")})` : ""}.</p>
                </div>
              </div>
              <div className="mg-table-cadre">
                <table className="mg-table sa-table">
                  <caption className="sr-only">Le stock au {nomDuJour(le)}, rayon par rayon</caption>
                  <thead>
                    <tr><th scope="col">Rayon</th><th scope="col">Pièces</th>{s.achats ? <th scope="col">Valeur d&apos;achat{horsTva ? "" : " HT"}</th> : null}<th scope="col">Au prix de vente{horsTva ? "" : " TTC"}</th></tr>
                  </thead>
                  <tbody>
                    {s.rayons.map((x) => (
                      <tr key={x.nom}>
                        <th scope="row">{x.nom}{x.sans_prix ? <span className="discret"> · {x.sans_prix} sans prix d&apos;achat</span> : null}</th>
                        <td>{enNombre(x.pieces)}</td>{s.achats ? <td><b>{formateMontant(x.valeur_achat ?? 0)}</b></td> : null}<td>{formateMontant(x.valeur_vente)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><th scope="row">Total</th><td>{enNombre(s.pieces)}</td>{s.achats ? <td><b>{formateMontant(s.valeur_achat ?? 0)}</b></td> : null}<td>{formateMontant(s.valeur_vente)}</td></tr>
                  </tfoot>
                </table>
              </div>
              <details className="tva-calcul">
                <summary>Comment c&apos;est compté</summary>
                <ul className="tva-regles">
                  <li>Le stock d&apos;aujourd&apos;hui, et tous les mouvements d&apos;après cette date défaits un à un.</li>
                  <li>Une pièce vendue mais pas encore livrée est toujours à vous : sur l&apos;étagère ou chez le livreur, elle compte.</li>
                  {s.achats ? <li>Au prix d&apos;achat moyen de ce jour-là, le même que dans vos marges : un arrivage reçu depuis n&apos;y change rien.{s.prix_actuel ? ` Pour ${pl(s.prix_actuel, "version", "versions")}, il n'était pas encore noté : c'est le premier que vous avez écrit ensuite.` : ""}</li> : null}
                  <li>Un inventaire enregistré plus tard ne corrige pas cette date : comptez vos étagères le jour même.</li>
                </ul>
              </details>
            </section>
          </>
        )}
      </div>
    </>
  );
}
