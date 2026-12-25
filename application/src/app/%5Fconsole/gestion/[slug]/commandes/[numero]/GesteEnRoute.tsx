import { Icone } from "@/components/console/Icone";
import { formateMontant } from "@/lib/prix";
import { suiteDuGeste, type PrixEnRoute } from "@/lib/gestion/geste-en-route";

/* ============================================================================
   ACCORDER UNE REMISE, COLIS EN ROUTE (…_un_geste_en_route ; alpha, Nadia
   N099 et N115) — la même remise et la même livraison offerte qu'avant le
   départ (ModifierCommande.tsx), sans les articles, qui sont dans le colis.
   Un formulaire ordinaire : il marche sans JavaScript. Direction seule.
   ========================================================================== */

export function GesteEnRoute({ action, p, total, prenom, retrait, echeance, avance, erreur }: {
  action: string; p: PrixEnRoute; total: number; prenom: string; retrait: boolean; echeance: boolean; avance: boolean; erreur: string | null;
}) {
  if (p.remise_millimes === null && p.livraison_offerte === null) return null;
  const mots = p.livraison_offerte === null ? "Accorder une remise" : p.remise_millimes === null ? "Offrir la livraison" : "Accorder une remise, offrir la livraison";
  return (
    <details className="bo-pli bo-geste-route" id="geste" open={erreur ? true : undefined}>
      <summary><Icone nom="etiquette" /> {mots} <Icone nom="bas" className="bo-pli-chevron" /></summary>
      <form action={action} method="post" className="bo-formulaire">
        <input type="hidden" name="action" value="geste-en-route" />
        <input type="hidden" name="total" value={total} />
        {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        {p.remise_millimes === null ? <p className="aide">Le code {p.code} porte déjà une remise : une commande n&apos;en a qu&apos;une.</p> : (
          <div className="champ">
            <label htmlFor="geste-remise">Remise accordée <span className="facultatif">(TND)</span></label>
            <input id="geste-remise" name="remise" inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0,000" defaultValue={p.remise_millimes ? formateMontant(p.remise_millimes) : ""} aria-describedby="geste-remise-aide" />
            <p id="geste-remise-aide" className="aide">Retirée du prix des articles.</p>
          </div>
        )}
        {p.livraison_offerte === null ? null : (
          <>
            <input type="hidden" name="livraison" value="dite" />
            <label className="opt"><input type="checkbox" name="offerte" value="oui" defaultChecked={p.livraison_offerte} /> <span>Livraison offerte</span></label>
          </>
        )}
        <p className="aide">{suiteDuGeste({ prenom, total, retrait, echeance, avance })}</p>
        <div className="bo-boutons"><button type="submit" className="btn btn-second btn-petit">Changer le prix</button></div>
      </form>
    </details>
  );
}
