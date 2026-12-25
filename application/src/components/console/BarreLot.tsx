"use client";

import { useEffect, useState } from "react";
import { Icone } from "./Icone";
import { LivreeLe } from "./JourLivraison";
import { jourTunis } from "@/lib/jours";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   LES GESTES GROUPÉS DE LA LISTE — « À préparer » : les colis remis au
   livreur ; « Expédiées » : le point du livreur, ceux qu'il a livrés. Chaque
   ligne a sa case (input form="<formulaire>" name="n") ; la barre compte les
   cases cochées, coche ou décoche tout, et envoie le formulaire (Retours.tsx
   l'envoie en place, la liste revient à jour). Sans script, les cases et le
   bouton suffisent.
   ========================================================================== */

/** `transporteur` : le transporteur habituel de la boutique (Réglages → Livraison), déjà écrit — comme sur la fiche. */
/** `connus` : les transporteurs déjà utilisés par la boutique, proposés au lieu de retaper (et de mal orthographier). */
/** `avant` : ce que les clients ont écrit, ou l'appel qu'ils attendent (…_avant_de_partir ; clients N072) : la barre
 *  montre ceux des colis cochés, et le bouton dit « quand même ». `phrase` est composée par la page. */
export type AvantLot = { numero: string; cle: string; phrase: string; message: string | null; attend: boolean };

export function BarreLot({ formulaire, geste, transporteur = "", connus = [], avant = [] }: { formulaire: string; geste: "expedier" | "livrer"; transporteur?: string; connus?: string[]; avant?: AvantLot[] }) {
  const [n, setN] = useState(0);
  const [coches, setCoches] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  // Le point du livreur : ce qu'il doit pour les colis cochés (data-encaisser,
  // en millimes ; rien pour une commande déjà payée en ligne).
  const [du, setDu] = useState(0);

  useEffect(() => {
    const cases = () => [...document.querySelectorAll<HTMLInputElement>(`input[form="${formulaire}"][name="n"]`)];
    const compte = () => {
      const toutes = cases();
      setTotal(toutes.length);
      setN(toutes.filter((c) => c.checked).length);
      setCoches((avant_) => {
        const apres = toutes.filter((c) => c.checked).map((c) => c.value);
        return avant_.join() === apres.join() ? avant_ : apres;
      });
      setDu(toutes.filter((c) => c.checked).reduce((somme, c) => somme + (Number(c.dataset.encaisser) || 0), 0));
    };
    compte();
    document.addEventListener("change", compte);
    // La liste revient du serveur après le geste (envoi en place) : les cases ont changé.
    const regard = new MutationObserver(compte);
    regard.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("change", compte);
      regard.disconnect();
    };
  }, [formulaire]);

  if (total === 0) return null;
  const tout = (coche: boolean) => {
    const toutes = [...document.querySelectorAll<HTMLInputElement>(`input[form="${formulaire}"][name="n"]`)];
    for (const c of toutes) c.checked = coche;
    setN(coche ? total : 0);
    setCoches(coche ? toutes.map((c) => c.value) : []);
    setDu(coche ? toutes.reduce((somme, c) => somme + (Number(c.dataset.encaisser) || 0), 0) : 0);
  };
  // Rien à encaisser sur ce qui est coché (payé en ligne, réglé à échéance) : on ne dit pas « payées ».
  const aDire = avant.filter((x) => coches.includes(x.numero));
  const attend = aDire.some((x) => x.attend);
  const libelle = geste === "expedier"
    ? `Remettre au livreur${attend ? " quand même" : ""}${n ? ` (${n})` : ""}`
    : `Marquer livrées${n && !du ? "" : ", payées"}${n ? ` (${n})` : ""}`;

  return (
    <div className="bo-lot" data-vide={n === 0 ? "" : undefined} role="group" aria-label={geste === "expedier" ? "Remettre plusieurs colis au livreur" : "Le point du livreur"}>
      {aDire.length ? (
        <ul className="bo-avant bo-lot-avant" data-calme={attend ? undefined : ""} aria-label="Avant de partir" aria-live="polite">
          {aDire.map((x) => (
            <li key={x.cle}>
              <b>{x.phrase}</b> <span className="bo-numero">{x.numero}</span>
              {x.message ? <q>{x.message}</q> : null}
              <input type="hidden" form={formulaire} name="vu" value={x.cle} />
            </li>
          ))}
        </ul>
      ) : null}
      <label className="opt bo-lot-tout">
        <input type="checkbox" checked={n === total} ref={(c) => { if (c) c.indeterminate = n > 0 && n < total; }}
               onChange={(e) => tout(e.target.checked)} aria-label="Tout cocher" />
        <span aria-live="polite">
          {n ? `${n} cochée${n > 1 ? "s" : ""} sur ${total}` : "Tout cocher"}
          {geste === "livrer" && n ? <span className="bo-lot-du"> · {formateMontant(du)} TND à encaisser</span> : null}
        </span>
      </label>
      {geste === "expedier" ? (
        <input form={formulaire} name="transporteur" className="entree bo-lot-transporteur" maxLength={80} autoComplete="off"
               defaultValue={transporteur} placeholder="Transporteur (facultatif)" aria-label="Transporteur"
               list={connus.length ? "lot-transporteurs" : undefined} />
      ) : null}
      {geste === "expedier" && connus.length ? (
        <datalist id="lot-transporteurs">{connus.map((t) => <option key={t} value={t} />)}</datalist>
      ) : null}
      {/* Toutes le même jour ; celle qui est partie après reste en route, et la liste la nomme. */}
      {geste === "livrer" ? <LivreeLe key={total} max={jourTunis()} nombre={n} formulaire={formulaire} /> : null}
      <button type="submit" form={formulaire} className="btn btn-primaire" disabled={n === 0}>
        <Icone nom={geste === "expedier" ? "camion" : "coche"} taille={16} /> {libelle}
      </button>
    </div>
  );
}
