import Link from "next/link";
import { Icone } from "@/components/console/Icone";
import { Liste } from "@/components/console/Liste";
import { etatPieceRendue, modesDeRendre, phraseEcart, piecesEnClair, type EchangeLu } from "@/lib/gestion/echange";
import { libelleStatut } from "@/lib/gestion/libelles";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   LES ÉCHANGES D'UNE COMMANDE — sur la commande d'origine, la liste de ceux
   qu'on y a faits ; sur la commande d'échange, d'où elle vient, ce que le
   client rend et l'écart de prix. La pièce que le livreur rapporte se range
   d'un geste. Annuler remet tout, ou garde la pièce et rend l'argent
   (formulaires ordinaires : ils marchent sans JavaScript).
   ========================================================================== */

const adresse = (slug: string, numero: string) => `/gestion/${slug}/commandes/${encodeURIComponent(numero)}`;

/** Les pièces que le client rend, et le geste quand elles arrivent. */
function PiecesRendues({ e, slug, ici, peutRanger }: { e: EchangeLu; slug: string; ici: string; peutRanger: boolean }) {
  return (
    <ul className="bo-echange-rendues" role="list">
      {e.rendues.map((p) => (
        <li key={p.id} data-attendue={p.attendue ? "" : undefined}>
          <span><b>{p.quantite} × {p.nom}{p.libelle ? ` · ${p.libelle}` : ""}</b> <span className="discret">: {etatPieceRendue(p, e.statut)}</span></span>
          {p.attendue && peutRanger && e.statut === "livree" ? (
            <form action={`${adresse(slug, ici)}/action`} method="post" className="bo-echange-gestes">
              <input type="hidden" name="action" value="piece-echange" />
              <input type="hidden" name="retour_id" value={p.id} />
              {p.en_catalogue ? <button type="submit" name="sort" value="remettre" className="btn btn-primaire btn-petit">Revenue : remettre en vente</button> : null}
              <button type="submit" name="sort" value="abimee" className="btn btn-second btn-petit">Revenue abîmée</button>
              <button type="submit" name="sort" value="jamais" className="btn-lien text-petit">Elle ne reviendra pas</button>
            </form>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Tout remettre comme avant, ou garder la pièce rendue et rendre l'argent. */
function SuiteEchange({ e, slug, ici, id }: { e: EchangeLu; slug: string; ici: string; id: string }) {
  const chezElle = e.rendues.every((p) => p.attendue || p.gardee);
  // La vente d'origine se règle plus tard : on déduit de ce qu'il doit, on ne rend que de l'argent reçu.
  const modes = modesDeRendre(e.doit);
  const du = e.doit?.du_millimes ?? 0;
  return (
    <form action={`${adresse(slug, e.numero)}/action`} method="post" className="bo-suite-echange">
      <input type="hidden" name="action" value="annuler-echange" />
      <input type="hidden" name="vers" value={ici} />
      <label className="bo-suite-choix">
        <input type="radio" name="suite" value="comme_avant" defaultChecked />
        <span><b>Tout remettre comme avant</b> <span className="aide">{piecesEnClair(e.nouvelles)} revient en vente ; le client {chezElle ? "garde" : "reprend"} {piecesEnClair(e.rendues)}{e.rendu ? (e.rendu.mode === "deduit" ? ` ; il doit de nouveau ces ${formateMontant(e.rendu.montant_millimes)} TND` : ` ; les ${formateMontant(e.rendu.montant_millimes)} TND rendus reviennent dans vos chiffres`) : ""}.</span></span>
      </label>
      {chezElle ? null : (
        <>
          <label className="bo-suite-choix">
            <input type="radio" name="suite" value="rendre" />
            <span><b>{modes.includes("especes") ? "Garder la pièce rendue et rendre l'argent" : "Garder la pièce rendue : il n'a plus à la payer"}</b> <span className="aide">L&apos;échange devient un retour.</span></span>
          </label>
          <div className="bo-suite-rendre">
            <label className="champ"><span>Montant rendu <span className="facultatif">(TND)</span></span>
              <input className="entree" name="montant" inputMode="decimal" autoComplete="off" maxLength={14} defaultValue={formateMontant(du > 0 ? Math.min(e.credit_millimes, du) : e.credit_millimes)} aria-label="Montant rendu au client" />
              {du > 0 ? <span className="aide">Il doit encore {formateMontant(du)} TND sur la commande {e.origine}.</span> : null}
            </label>
            <label className="champ"><span>Comment</span>
              <Liste name="mode" defaultValue={modes[0]} className="entree" aria-label="Comment l'argent est rendu">
                {modes.includes("deduit") ? <option value="deduit">Déduit de ce qu&apos;il doit encore</option> : null}
                {modes.includes("especes") ? <option value="especes">En espèces</option> : null}
                {modes.includes("virement") ? <option value="virement">Par virement</option> : null}
                {modes.includes("avoir") ? <option value="avoir">En avoir</option> : null}
                <option value="aucun">Rien n&apos;est rendu</option>
              </Liste>
            </label>
          </div>
        </>
      )}
      <button type="submit" className="btn btn-danger bo-danger" id={id}>{e.a_regler ? "Enregistrer" : "Annuler l'échange"}</button>
    </form>
  );
}

/** Sur la commande d'échange : d'où elle vient, ce qui revient, l'argent. */
export function CarteEchange({ e, slug, peutRanger, peutAnnuler }: { e: EchangeLu; slug: string; peutRanger: boolean; peutAnnuler: boolean }) {
  const fini = e.rendues.length === 0;
  return (
    <section className="carte bo-carte-echange" aria-labelledby="t-echange" data-regler={e.a_regler ? "" : undefined}>
      <h2 id="t-echange" className="carte-titre-icone"><Icone nom="echange" /> Échange de la commande <Link href={adresse(slug, e.origine)}>{e.origine}</Link></h2>
      {fini ? <p className="aide">Il a été annulé : le client garde sa première pièce, ou elle lui a été remboursée. La commande d&apos;origine le raconte.</p> : (
        <>
          <p className="bo-echange-ligne"><span className="discret">{e.rendues.every((p) => p.gardee) ? "Remplacée" : "Le client rend"}</span></p>
          <PiecesRendues e={e} slug={slug} ici={e.numero} peutRanger={peutRanger} />
          <p className="bo-echange-ligne"><span className="discret">Et l&apos;argent</span> {phraseEcart(e)}</p>
        </>
      )}
      {e.a_regler && peutAnnuler ? (
        <div className="bo-echange-regler">
          <p><b>L&apos;échange n&apos;a pas abouti, et la pièce rendue est chez vous.</b> Dites ce qu&apos;elle devient :</p>
          <SuiteEchange e={e} slug={slug} ici={e.numero} id="regler-echange" />
        </div>
      ) : e.annulable && peutAnnuler ? (
        <details className="bo-pli">
          <summary><Icone nom="croix" /> Annuler l&apos;échange <Icone nom="bas" className="bo-pli-chevron" /></summary>
          <SuiteEchange e={e} slug={slug} ici={e.numero} id="annuler-echange" />
        </details>
      ) : null}
    </section>
  );
}

/** Sur la commande d'origine : les échanges faits. */
export function EchangesFaits({ echanges, slug, ici, peutRanger, peutAnnuler }: { echanges: EchangeLu[]; slug: string; ici: string; peutRanger: boolean; peutAnnuler: boolean }) {
  if (!echanges.length) return null;
  return (
    <ul className="bo-echanges-faits" role="list" aria-label="Échanges">
      {echanges.map((e) => (
        <li key={e.numero} data-regler={e.a_regler ? "" : undefined}>
          <p className="bo-echange-ligne">
            <Icone nom="echange" taille={14} />
            <span>
              <b>{piecesEnClair(e.rendues)}</b> contre <b>{piecesEnClair(e.nouvelles)}</b>{" "}
              <Link href={adresse(slug, e.numero)} className="lien">{e.numero}</Link>{" "}
              <span className={`bo-statut bo-statut-${e.statut}`}>{e.sur_place && e.statut === "livree" ? "Remis sur place" : libelleStatut(e.statut, e.mode_livraison)}</span>
              <span className="discret bo-echange-argent">{phraseEcart(e)}</span>
            </span>
          </p>
          {e.rendues.some((p) => p.attendue) ? <PiecesRendues e={e} slug={slug} ici={ici} peutRanger={peutRanger} /> : null}
          {e.a_regler && peutAnnuler ? (
            <div className="bo-echange-regler">
              <p><b>L&apos;échange n&apos;a pas abouti, et la pièce rendue est chez vous.</b> Dites ce qu&apos;elle devient :</p>
              <SuiteEchange e={e} slug={slug} ici={ici} id={`regler-${e.numero}`} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
