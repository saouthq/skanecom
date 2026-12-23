"use client";

import { useEffect, useRef, useState } from "react";
import { Icone } from "./Icone";
import { Liste } from "@/components/console/Liste";
import { enNombre } from "@/lib/gestion/mots";

/* ============================================================================
   LES GESTES GROUPÉS DU CATALOGUE — chaque ligne a sa case (input
   form="<formulaire>" name="p") ; cette barre compte les cases cochées, coche
   ou décoche la page, propose de prendre toute la liste filtrée (au-delà de la
   page), et envoie le geste : en vitrine, brouillon ; « Plus » : mise en avant,
   rayon, marque, prix, suppression. Rien de coché : elle ne se montre pas.
   Maj + clic coche une plage, comme dans un tableur.
   ========================================================================== */

export type RayonChoix = { id: string; nom: string };

export function BarreCatalogue({ formulaire, total, rayons, marques }: {
  formulaire: string;
  /** Les produits de toute la liste filtrée (toutes pages). */
  total: number;
  rayons: RayonChoix[];
  marques: string[];
}) {
  const [n, setN] = useState(0);
  const [surPage, setSurPage] = useState(0);
  const [tous, setTous] = useState(false);
  const dernier = useRef<number | null>(null);

  useEffect(() => {
    const cases = () => [...document.querySelectorAll<HTMLInputElement>(`input[form="${formulaire}"][name="p"]`)];
    const compte = () => {
      const toutes = cases();
      setSurPage(toutes.length);
      const k = toutes.filter((c) => c.checked).length;
      setN(k);
      if (k < toutes.length) setTous(false);
    };
    // Maj + clic : toute la plage depuis la case d'avant prend son état.
    const clic = (e: MouseEvent) => {
      const c = e.target as HTMLInputElement;
      if (!(c instanceof HTMLInputElement) || c.getAttribute("form") !== formulaire || c.name !== "p") return;
      const toutes = cases();
      const i = toutes.indexOf(c);
      if (e.shiftKey && dernier.current !== null && dernier.current !== i) {
        const [de, a] = dernier.current < i ? [dernier.current, i] : [i, dernier.current];
        for (let k = de; k <= a; k++) toutes[k].checked = c.checked;
      }
      dernier.current = i;
      compte();
    };
    // « Plus » s'ouvre juste au-dessus de son bouton, aligné à droite (au téléphone : une feuille en bas, par la feuille de style).
    const menu = document.getElementById("cl-plus");
    const place = (e: Event) => {
      if ((e as ToggleEvent).newState !== "open" || !menu || window.matchMedia("(max-width: 639px)").matches) return;
      const bouton = document.querySelector<HTMLElement>(".cl-plus-btn");
      if (!bouton) return;
      const r = bouton.getBoundingClientRect();
      const h = menu.offsetHeight;
      const haut = r.top - h - 8 >= 8 ? r.top - h - 8 : Math.min(r.bottom + 8, window.innerHeight - h - 8);
      menu.style.inset = `${Math.max(8, haut)}px auto auto ${Math.max(8, r.right - menu.offsetWidth)}px`;
    };
    menu?.addEventListener("toggle", place);
    compte();
    document.addEventListener("change", compte);
    document.addEventListener("click", clic);
    return () => {
      document.removeEventListener("change", compte);
      document.removeEventListener("click", clic);
      menu?.removeEventListener("toggle", place);
    };
  }, [formulaire]);

  const toutCocher = (coche: boolean) => {
    for (const c of document.querySelectorAll<HTMLInputElement>(`input[form="${formulaire}"][name="p"]`)) c.checked = coche;
    setN(coche ? surPage : 0);
    if (!coche) setTous(false);
  };
  const choisis = tous ? total : n;
  const produits = `${choisis} produit${choisis > 1 ? "s" : ""}`;
  const fermer = (id: string) => (document.getElementById(id) as HTMLElement | null)?.hidePopover?.();
  // Un geste du menu qui demande une précision : le menu se ferme, sa boîte s'ouvre seule (pas l'une sur l'autre).
  const ouvrir = (id: string) => {
    fermer("cl-plus");
    const boite = document.getElementById(id) as HTMLElement | null;
    boite?.showPopover?.();
    boite?.querySelector<HTMLElement>("select, input:not([type=hidden])")?.focus();
  };

  return (
    <>
      <div className="cl-barre" data-vide={n === 0 ? "" : undefined} role="group" aria-label="Gestes sur les produits cochés" hidden={n === 0}>
        <input type="hidden" form={formulaire} name="tous" value={tous ? "1" : ""} />
        <div className="cl-compte">
          <label className="opt cl-tout">
            <input type="checkbox" checked={n > 0 && n === surPage} ref={(c) => { if (c) c.indeterminate = n > 0 && n < surPage; }}
                   onChange={(e) => toutCocher(e.target.checked)} aria-label="Cocher toute la page" />
            <span aria-live="polite"><b>{produits}</b> {tous ? "— toute la liste" : `coché${n > 1 ? "s" : ""}`}</span>
          </label>
          {n === surPage && total > surPage ? (
            tous
              ? <button type="button" className="btn-lien" onClick={() => setTous(false)}>Seulement les {surPage} de la page</button>
              : <button type="button" className="btn-lien" onClick={() => setTous(true)}>Prendre les {enNombre(total)} produits de la liste</button>
          ) : null}
          <button type="button" className="btn-lien cl-vider" onClick={() => toutCocher(false)}>Tout décocher</button>
        </div>
        <div className="cl-gestes">
          <button type="submit" form={formulaire} name="geste" value="publier" className="btn btn-second">
            <Icone nom="oeil" taille={16} /> En vitrine
          </button>
          <button type="submit" form={formulaire} name="geste" value="brouillon" className="btn btn-second">
            <Icone nom="crayon" taille={16} /> Brouillon
          </button>
          <button type="button" popoverTarget="cl-plus" className="btn btn-primaire cl-plus-btn" aria-haspopup="menu">
            Plus <Icone nom="haut" taille={14} />
          </button>
        </div>
      </div>

      {/* « Plus » : les autres gestes, au-dessus de la barre. */}
      <div id="cl-plus" popover="auto" className="cl-menu" role="menu" aria-label={`Gestes sur ${produits}`}>
        <p className="cl-menu-titre">{produits}</p>
        <button type="submit" form={formulaire} name="geste" value="avant" role="menuitem"><Icone nom="etoile" taille={16} /> Mettre en avant</button>
        <button type="submit" form={formulaire} name="geste" value="pas_avant" role="menuitem"><Icone nom="moins" taille={16} /> Ne plus mettre en avant</button>
        <button type="button" onClick={() => ouvrir("cl-rayon")} role="menuitem"><Icone nom="boutique" taille={16} /> Ranger dans un rayon…</button>
        <button type="button" onClick={() => ouvrir("cl-marque")} role="menuitem"><Icone nom="marque" taille={16} /> Changer la marque…</button>
        <button type="submit" form={formulaire} name="geste" value="prix" role="menuitem"><Icone nom="etiquette" taille={16} /> Changer les prix…</button>
        <hr />
        <button type="button" onClick={() => ouvrir("cl-supprimer")} role="menuitem" className="cl-menu-danger"><Icone nom="corbeille" taille={16} /> Supprimer…</button>
      </div>

      <div id="cl-rayon" popover="auto" className="confirmation" role="dialog" aria-labelledby="cl-rayon-titre">
        <p id="cl-rayon-titre" className="confirmation-titre">Ranger {produits} dans un rayon</p>
        <label className="champ">
          <span className="sr-only">Rayon</span>
          <Liste name="valeur_rayon" form={formulaire} defaultValue="" className="entree">
            <option value="" disabled>Choisir le rayon…</option>
            {rayons.map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
            <option value="__sans">Sans rayon</option>
          </Liste>
        </label>
        <p className="confirmation-texte">Le geste s&apos;annule pendant 24 heures.</p>
        <div className="confirmation-gestes">
          <button type="button" className="btn btn-second btn-petit" onClick={() => fermer("cl-rayon")}>Annuler</button>
          <button type="submit" form={formulaire} name="geste" value="rayon" className="btn btn-primaire btn-petit">Ranger</button>
        </div>
      </div>

      <div id="cl-marque" popover="auto" className="confirmation" role="dialog" aria-labelledby="cl-marque-titre">
        <p id="cl-marque-titre" className="confirmation-titre">La marque de {produits}</p>
        <label className="champ">
          <span className="sr-only">Marque</span>
          <input name="valeur_marque" form={formulaire} className="entree" maxLength={80} autoComplete="off" list="cl-marques" placeholder="DeWalt, Samsonite…"
                 enterKeyHint="done"
                 onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById("cl-marque-poser")?.click(); } }} />
          <datalist id="cl-marques">{marques.map((m) => <option key={m} value={m} />)}</datalist>
        </label>
        <p className="confirmation-texte">Une marque déjà connue garde son écriture. Laissée vide, la marque est retirée. Le geste s&apos;annule pendant 24 heures.</p>
        <div className="confirmation-gestes">
          <button type="button" className="btn btn-second btn-petit" onClick={() => fermer("cl-marque")}>Annuler</button>
          <button type="submit" id="cl-marque-poser" form={formulaire} name="geste" value="marque" className="btn btn-primaire btn-petit">Poser la marque</button>
        </div>
      </div>

      <div id="cl-supprimer" popover="auto" className="confirmation" role="dialog" aria-labelledby="cl-supprimer-titre">
        <p id="cl-supprimer-titre" className="confirmation-titre">Supprimer {produits} ?</p>
        <p className="confirmation-texte">
          Ils quittent le catalogue avec leurs versions, leurs photos et leur stock. Les commandes passées gardent leurs lignes.
          Un produit encore engagé (commande ou devis en cours, lot) est gardé.
        </p>
        <p className="confirmation-texte cl-avertir">La suppression ne s&apos;annule pas. Pour ne plus vendre, « Brouillon » suffit.</p>
        <div className="confirmation-gestes">
          <button type="button" className="btn btn-second btn-petit" onClick={() => fermer("cl-supprimer")}>Annuler</button>
          <button type="submit" form={formulaire} name="geste" value="supprimer" className="btn btn-danger btn-petit">Oui, supprimer {produits}</button>
        </div>
      </div>
    </>
  );
}
