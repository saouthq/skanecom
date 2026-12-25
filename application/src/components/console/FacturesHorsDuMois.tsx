import Link from "next/link";
import { Icone } from "@/components/console/Icone";
import { jourFacture } from "@/lib/factures";
import { phraseHorsDuMois, quandElleCompte, type HorsDuMois } from "@/lib/gestion/tva-mois";
import { formateMontant } from "@/lib/prix";
import { typographie } from "@/lib/typographie";

/** Au-delà, la page des factures les montre toutes. */
const PLACE = 10;

/* ============================================================================
   FACTURÉ CE MOIS-CI, PAS DANS SA TVA — une facture porte la date où elle est
   faite, la TVA de l'écran suit la livraison. Lesquelles, combien, et quand
   elles compteront ; la règle fiscale, elle, se demande au comptable (alpha,
   Nadia N110 : deux factures de janvier, 56,042 de TVA, et rien ne le disait).
   ========================================================================== */
export function FacturesHorsDuMois({ h, mois, slug }: { h: HorsDuMois; mois: { cle: string; nom: string }; slug: string }) {
  return (
    <section className="carte" id="hors-du-mois" aria-labelledby="t-hors">
      <div className="carte-tete">
        <div>
          <h2 id="t-hors" className="carte-titre-icone"><Icone nom="fichier" /> Facturé ce mois-ci, pas compté ici</h2>
          <p>{typographie(phraseHorsDuMois(h, mois.nom))}</p>
        </div>
      </div>
      <ul className="bo-facture-docs fc-liste" role="list">
        {h.documents.slice(0, PLACE).map((d) => (
          <li key={d.numero}>
            <Link className="lien" href={`/gestion/${slug}/commandes/${encodeURIComponent(d.commande)}/facture/${encodeURIComponent(d.numero)}`}>{d.genre === "avoir" ? "Avoir" : "Facture"} {d.numero}</Link>
            <span className="tabular-nums">{formateMontant(d.ttc)} <span className="discret">dont {formateMontant(d.tva)} de TVA</span></span>
            <span className="bo-facture-dit">{[jourFacture(d.emise_le), d.client, d.commande].filter(Boolean).join(" · ")}<br />{typographie(quandElleCompte(d, mois.cle))}</span>
          </li>
        ))}
      </ul>
      {h.nombre > PLACE ? <p className="discret"><Link className="lien" href={`/gestion/${slug}/encaissements/factures?mois=${mois.cle}`}>Toutes les factures {mois.nom}</Link></p> : null}
      <p className="discret tva-question">
        {typographie("Ici, une vente compte le jour où elle est livrée. À demander à votre comptable : une facture faite avant la livraison se déclare-t-elle le mois de la facture, ou le mois de la livraison ?")}
      </p>
    </section>
  );
}
