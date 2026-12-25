import { Icone } from "@/components/console/Icone";
import { formateMontant } from "@/lib/prix";
import type { Caisse, JourDeCaisse, MaCaisse } from "@/lib/gestion/encaissements";

/* ============================================================================
   LA CAISSE DU SOIR — les espèces entrées moins celles rendues ; la carte, le
   chèque et le virement à part. Dans Encaissements, une carte par magasin,
   pour la direction et la comptabilité ; dans Aujourd'hui, « Votre caisse ce
   soir » pour le vendeur et le préparateur : ce qu'ils ont encaissé et rendu
   eux-mêmes, ou tout le tiroir quand la boutique l'a réglé (alpha, Mourad N082).
   ========================================================================== */

function Compte({ c, dit }: { c: JourDeCaisse; dit: string }) {
  const ailleurs = ([["carte", "par carte"], ["cheque", "par chèque"], ["virement", "par virement"]] as const).filter(([k]) => c[k]);
  const rang = (quoi: string, v: number, signe = "") => <div><dt>{quoi}</dt><dd className="tabular-nums">{signe}{formateMontant(v)}</dd></div>;
  return (
    <>
      <p className="ec-caisse-fort"><span>{dit}</span><b className="tabular-nums">{formateMontant(c.dans_la_caisse)} <small>TND</small></b></p>
      <dl>
        {rang("Espèces reçues", c.especes)}
        {c.reglements ? rang("Réglé par des professionnels", c.reglements) : null}
        {c.rendu ? rang("Rendu à des clients", c.rendu, "− ") : null}
      </dl>
      {ailleurs.length || c.carte_rendue ? (
        <p className="ec-caisse-ailleurs">
          Pas dans la caisse : {ailleurs.map(([k, par], i) => <span key={k}>{i ? ", " : ""}<b className="tabular-nums">{formateMontant(c[k])}</b> {par}</span>)}
          {/* Ce que le terminal a rendu : son total du soir en est diminué, pas le tiroir (alpha, Mourad N086). */}
          {c.carte_rendue ? <span>{ailleurs.length ? ", et " : ""}<b className="tabular-nums">{formateMontant(c.carte_rendue)}</b> rendus sur des cartes</span> : null}.
        </p>
      ) : null}
    </>
  );
}

/** La caisse d'un magasin, ce soir, hier, et sur trente jours. */
export function CaisseDuSoir({ m }: { m: Caisse }) {
  const n = m.ventes + m.retraits;
  return (
    <article className="ec-caisse">
      {m.nom ? <h3>{m.nom}</h3> : null}
      <Compte c={m.caisse} dit="À trouver en espèces ce soir" />
      <p className="ec-caisse-pied">Hier : <b className="tabular-nums">{formateMontant(m.hier.dans_la_caisse)}</b> en espèces. Sur 30 jours : <b className="tabular-nums">{formateMontant(m.trente_millimes)}</b>{n ? `, ${[m.ventes ? `${m.ventes} vente${m.ventes > 1 ? "s" : ""}` : "", m.retraits ? `${m.retraits} retrait${m.retraits > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et ")}` : ""}.</p>
    </article>
  );
}

/** Celle de la personne qui regarde (public.gestion_ma_caisse). */
export function VotreCaisse({ m }: { m: MaCaisse }) {
  const partagee = m.d_autres && !m.magasin;
  return (
    <section className="carte ec-ma-caisse" aria-labelledby="t-ma-caisse">
      <div className="carte-tete">
        <div>
          <h2 id="t-ma-caisse" className="carte-titre-icone"><Icone nom="billet" /> Votre caisse ce soir</h2>
          <p>{m.nom ? `${m.nom} : ` : ""}{m.magasin ? "toute la caisse, vos collègues compris," : "ce que vous avez encaissé et rendu vous-même,"} en plus du fond de caisse.</p>
        </div>
      </div>
      <div className="ec-caisse">
        <Compte c={m.magasin ?? m.caisse} dit={partagee ? "En espèces, par vous" : "À trouver en espèces ce soir"} />
        {m.magasin && m.d_autres ? <p className="ec-caisse-pied">Dont par vous : <b className="tabular-nums">{formateMontant(m.caisse.dans_la_caisse)}</b> en espèces.</p> : null}
        {partagee ? <p className="ec-caisse-pied">D&apos;autres que vous ont encaissé ou rendu de l&apos;argent aujourd&apos;hui : la direction a le total de la caisse.</p> : null}
        <p className="ec-caisse-pied">Par vous, hier : <b className="tabular-nums">{formateMontant(m.hier.dans_la_caisse)}</b> en espèces.</p>
      </div>
    </section>
  );
}
