import Link from "next/link";
import { Icone } from "./Icone";
import { groupesDeStock } from "@/lib/gestion/mots";
import type { Lieu, StockACorriger } from "@/lib/gestion/stock";

/* ============================================================================
   « COMBIEN VOUS EN AVEZ », sur la fiche d'un article — une case par taille,
   le chiffre d'aujourd'hui dedans : on tape le nouveau, on enregistre, et
   l'inventaire fait le mouvement (migration …_stock_en_un_chiffre). Une
   commerçante de l'alpha (23/12) avait 2 S, 4 M, 3 L et devait deviner le
   mot « Inventaire » dans un pli, taille par taille : « Réception », cochée
   d'office, ajoutait son 2 au lieu de le poser.

   Seules les cases changées partent vraiment (`avant.…` à côté de `n.…`) :
   une pièce expédiée pendant qu'on lisait la page n'est pas remise en stock.
   Plusieurs lieux de stock : une rangée par lieu.
   ========================================================================== */

export function StockFiche({ action, slug, labels, variantes, etageres, lieux, plusieurs, reception }: {
  action: string;
  slug: string;
  /** Ce qui change d'une version à l'autre : « Taille », « Couleur ». */
  labels: string[];
  variantes: { id: string; valeurs: string[]; actif: boolean }[];
  etageres: StockACorriger[];
  /** Les lieux où ce membre bouge des pièces ; `plusieurs` : la boutique en a d'autres, on dit donc lequel. */
  lieux: Lieu[];
  plusieurs: boolean;
  /** L'écran de réception, sur ce seul article. */
  reception: string;
}) {
  const rangees = (lieux.length ? lieux.map((l) => ({ lieu: l.id as string | null, nom: plusieurs ? l.nom : null })) : [{ lieu: null as string | null, nom: null as string | null }]).flatMap(({ lieu, nom }) =>
    groupesDeStock(labels, variantes.map((v) => ({ cle: v.id, valeurs: v.valeurs }))).map((g) => ({ lieu, nom, titre: [nom, g.titre].filter(Boolean).join(" · ") || null, cases: g.cases })));
  const enLigne = new Map(etageres.map((e) => [`${e.lieu_id ?? ""}.${e.variante_id}`, e]));
  const vendue = new Map(variantes.map((v) => [v.id, v.actif]));
  const promis = etageres.reduce((n, e) => n + e.promis, 0);
  return (
    <section className="carte" aria-labelledby="t-stock">
      <div className="carte-tete">
        <div>
          <h2 id="t-stock" className="carte-titre-icone"><Icone nom="jauge" /> Combien vous en avez</h2>
          <p>Tapez ce qu&apos;il y a vraiment sur l&apos;étagère : l&apos;écart se note tout seul au journal.</p>
        </div>
      </div>
      <form action={action} method="post" className="formulaire" id="stock-fiche">
        <input type="hidden" name="action" value="compter" />
        <div className="st-groupes">
          {rangees.map((g) => (
            <div key={`${g.lieu ?? ""}-${g.titre ?? ""}`} className="st-groupe" role="group" aria-label={g.titre ?? undefined}>
              {g.titre ? <p className="st-titre">{g.titre}</p> : null}
              <div className="st-cases">
                {g.cases.map((c) => {
                  const cle = `${g.lieu ?? ""}.${c.cle}`;
                  const e = enLigne.get(cle);
                  return (
                    <label key={c.cle} className="st-case" data-hors-vente={vendue.get(c.cle) === false ? "" : undefined}>
                      <span>{c.libelle}</span>
                      <input type="hidden" name={`avant.${cle}`} value={e?.etagere ?? 0} />
                      <input name={`n.${cle}`} inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="off" defaultValue={e?.etagere ?? 0}
                             title="Un nombre de pièces : zéro ou plus, en chiffres." aria-label={`Pièces sur l'étagère : ${[g.titre, labels.length ? c.libelle : null].filter(Boolean).join(" ") || "cet article"}`} />
                      {e?.promis ? <span className="st-promis">dont {e.promis} promise{e.promis > 1 ? "s" : ""}</span> : null}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {promis > 0 ? <p className="aide">« Promise » : déjà commandée, encore chez vous. La vitrine vend le reste.</p> : null}
        <div className="carte-pied">
          <Link className="lien" href={reception}>Noter un arrivage</Link>
          <button type="submit" className="btn btn-primaire">Enregistrer le stock</button>
        </div>
      </form>
      {lieux.length ? <p className="aide st-lieux"><Link className="lien" href={`/gestion/${slug}/stock/lieux`}>Vos lieux de stock</Link></p> : null}
    </section>
  );
}
