import { Icone } from "@/components/console/Icone";

/* ============================================================================
   LE RETOUR D'UN CLIENT — sur une commande livrée : les pièces qui reviennent,
   pourquoi, et si elles sont remises en vente. Remise en vente : le stock
   remonte, au journal, lié à la commande. Abîmée : on le note, le stock ne
   bouge pas. Le remboursement ou l'échange restent l'affaire de la boutique.
   Un formulaire ordinaire (il marche sans JavaScript) : q_<ligne> la quantité
   qui revient, v_<ligne> coché si elle est remise en vente.
   ========================================================================== */

export type RetoursCommande = {
  possible: boolean;
  lignes: { ligne_id: string; nom: string; libelle: string | null; sku: string | null; quantite: number; retournees: number; en_catalogue: boolean }[];
  retours: { nom: string; libelle: string | null; quantite: number; remis_en_stock: boolean; raison: string; note: string | null; le: string; auteur: string | null }[];
};

export const RAISONS_RETOUR: [string, string][] = [
  ["taille", "La taille ne va pas"],
  ["defaut", "Un défaut, une pièce abîmée"],
  ["erreur", "Ce n'est pas le bon article"],
  ["avis", "Le client a changé d'avis"],
  ["autre", "Autre"],
];

const JOUR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export function RetourClient({ action, retours, peutRetourner }: { action: string; retours: RetoursCommande; peutRetourner: boolean }) {
  const restantes = retours.lignes.filter((l) => l.quantite - l.retournees > 0);
  return (
    <div className="bo-retour-client">
      {retours.retours.length ? (
        <ul className="bo-retours" role="list" aria-label="Pièces revenues">
          {retours.retours.map((r, i) => (
            <li key={i}>
              <Icone nom="rendre" taille={14} />
              <span>
                <b>{r.quantite} × {r.nom}{r.libelle ? ` · ${r.libelle}` : ""}</b>{" "}
                {r.remis_en_stock ? "revenue, remise en vente" : "revenue, pas remise en vente"}
                <span className="discret">
                  {" · "}{RAISONS_RETOUR.find(([c]) => c === r.raison)?.[1] ?? r.raison}{r.note ? ` : ${r.note}` : ""}
                  {" · "}{JOUR.format(new Date(r.le))}{r.auteur ? `, ${r.auteur}` : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {peutRetourner && retours.possible && restantes.length ? (
        <details className="bo-pli bo-retour-pli">
          <summary className="btn btn-second"><Icone nom="rendre" taille={15} /> Le client rapporte {retours.retours.length ? "une autre pièce" : "une pièce"}</summary>
          <form action={action} method="post" className="bo-retour-form">
            <input type="hidden" name="action" value="retour-client" />
            <p className="aide">Indiquez ce qui revient. Une pièce remise en vente retourne au stock ; une pièce abîmée est notée sans y revenir. Le remboursement ou l&apos;échange se règlent avec le client.</p>
            <ul className="bo-retour-lignes" role="list">
              {restantes.map((l) => {
                const max = l.quantite - l.retournees;
                return (
                  <li key={l.ligne_id}>
                    <span className="bo-retour-nom">
                      <b>{l.nom}{l.libelle ? ` · ${l.libelle}` : ""}</b>
                      <span className="discret">{l.sku ? `${l.sku} · ` : ""}{max} livrée{max > 1 ? "s" : ""}{l.retournees ? `, ${l.retournees} déjà revenue${l.retournees > 1 ? "s" : ""}` : ""}</span>
                    </span>
                    <label className="bo-retour-qte">
                      <span>Revient</span>
                      {/* Une seule pièce possible : elle est déjà comptée, il reste à dire pourquoi. */}
                      <input name={`q_${l.ligne_id}`} type="number" inputMode="numeric" min={0} max={max} defaultValue={restantes.length === 1 ? 1 : 0} aria-label={`Pièces qui reviennent : ${l.nom}`} />
                    </label>
                    <label className="bo-retour-vente" title={l.en_catalogue ? undefined : "Sa fiche a été supprimée : la pièce ne peut plus être remise en vente"}>
                      <input type="checkbox" name={`v_${l.ligne_id}`} defaultChecked={l.en_catalogue} disabled={!l.en_catalogue} /> remettre en vente
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="bo-retour-bas">
              <label className="champ">
                <span>Pourquoi</span>
                <select name="raison" defaultValue="taille" required>
                  {RAISONS_RETOUR.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
                </select>
              </label>
              <label className="champ bo-retour-note">
                <span>Note <span className="facultatif">(facultatif)</span></span>
                <input name="note_retour" maxLength={300} placeholder="Échange contre un 42, talon décollé…" />
              </label>
              <button type="submit" className="btn btn-primaire">Enregistrer le retour</button>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}
