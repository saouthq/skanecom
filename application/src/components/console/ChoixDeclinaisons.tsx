"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Icone } from "./Icone";
import { couleurDeColoris } from "@/lib/coloris";
import { valeursSaisies } from "@/lib/gestion/valeurs";

/* ============================================================================
   LES DÉCLINAISONS D'UN PRODUIT NEUF — on ne tape plus « 35, 36, 37 » dans un
   champ : on touche « Pointure », puis « 35 → 41 », et les sept pointures sont
   là, en pastilles qu'on retire d'un geste. Une couleur montre sa teinte. On
   peut toujours taper une valeur à soi (Entrée ou virgule l'ajoute).

   Le formulaire envoie les mêmes champs qu'avant (axe_nom_<i>, axe_valeurs_<i>,
   valeurs séparées par des virgules) ; les cases du stock (StockDepart)
   relisent le formulaire à chaque geste.
   ========================================================================== */

type Axe = { nom: string; valeurs: string[]; saisie: string };

const MAX_AXES = 3;
export const sansAccent = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const suite = (de: number, a: number, pas = 1) => Array.from({ length: Math.floor((a - de) / pas) + 1 }, (_, i) => String(de + i * pas));

/** Les séries prêtes d'un axe, d'après son nom : une touche pose toute la série. */
export function series(nom: string): { libelle: string; valeurs: string[] }[] {
  const n = sansAccent(nom);
  if (/pointure/.test(n)) return [
    { libelle: "35 → 41", valeurs: suite(35, 41) },
    { libelle: "39 → 46", valeurs: suite(39, 46) },
    { libelle: "Enfant 24 → 34", valeurs: suite(24, 34) },
  ];
  if (/^taille|^size/.test(n)) return [
    { libelle: "XS → XL", valeurs: ["XS", "S", "M", "L", "XL"] },
    { libelle: "S → XXL", valeurs: ["S", "M", "L", "XL", "XXL"] },
    { libelle: "36 → 46", valeurs: suite(36, 46, 2) },
    { libelle: "Taille unique", valeurs: ["Taille unique"] },
  ];
  return [];
}

export const COULEURS = ["Noir", "Blanc", "Gris", "Beige", "Camel", "Marron", "Bleu marine", "Bleu", "Rouge", "Bordeaux", "Vert olive", "Rose"];
export const estCouleur = (nom: string) => /couleur|coloris|teinte/.test(sansAccent(nom));

export function ChoixDeclinaisons({ titre, exemples, defauts = [] }: {
  /** « Tailles et couleurs », « Versions et diamètres » : les mots du métier de la boutique. */
  titre: string;
  /** Les axes que le métier de la boutique emploie d'ordinaire, et des valeurs d'exemple pour chacun. */
  exemples: { axes: string[]; valeurs: string[] };
  /** Ce qui était saisi (retour après une erreur). */
  defauts?: { nom: string; valeurs: string }[];
}) {
  const [axes, setAxes] = useState<Axe[]>(() => defauts
    .filter((d) => d.nom.trim() || d.valeurs.trim())
    .map((d) => ({ nom: d.nom, valeurs: [...new Set(valeursSaisies(d.valeurs))], saisie: "" })));
  const racine = useRef<HTMLFieldSetElement>(null);
  const viser = useRef<string | null>(null);

  // Les cases du stock relisent le formulaire à chaque « input » : un geste sur une pastille doit le lui dire aussi.
  useEffect(() => {
    racine.current?.closest("form")?.dispatchEvent(new Event("input", { bubbles: true }));
    if (viser.current) { document.getElementById(viser.current)?.focus(); viser.current = null; }
  }, [axes]);

  const change = (i: number, f: (a: Axe) => Axe) => setAxes((avant) => avant.map((a, k) => (k === i ? f(a) : a)));
  const ajouteValeurs = (i: number, nouvelles: string[]) =>
    change(i, (a) => ({ ...a, valeurs: [...new Set([...a.valeurs, ...nouvelles.map((x) => x.trim().slice(0, 80)).filter(Boolean)])].slice(0, 40) }));
  const bascule = (i: number, valeur: string) =>
    change(i, (a) => ({ ...a, valeurs: a.valeurs.some((x) => sansAccent(x) === sansAccent(valeur)) ? a.valeurs.filter((x) => sansAccent(x) !== sansAccent(valeur)) : [...a.valeurs, valeur] }));
  /** Pose en pastilles ce qui est tapé. `tout` (Entrée, sortie du champ) : tout ce qui est dans le champ.
   *  Sinon (une virgule vient d'être tapée) : seulement les valeurs FERMÉES par une virgule — ce qui se
   *  tape déjà derrière reste dans le champ (« S, M, XXL » tapé vite ne se coupe pas en « X » et « XL »). */
  const valide = (i: number, tout = true) => change(i, (a) => {
    // (une virgule décimale, « 38,5 » ou « 1,5 m », reste dans sa valeur)
    const parts = a.saisie.replace(/(\d),(\d)(?!\d)/g, "$1\u0000$2").split(/[,;\n]/).map((x) => x.replace(/\u0000/g, ","));
    const reste = tout ? "" : (parts.pop() ?? "").replace(/^\s+/, "");
    const morceaux = parts.map((x) => x.trim()).filter(Boolean);
    if (!morceaux.length) return tout || reste === a.saisie ? a : { ...a, saisie: reste };
    return { ...a, valeurs: [...new Set([...a.valeurs, ...morceaux.map((x) => x.slice(0, 80))])].slice(0, 40), saisie: reste };
  });
  const clavier = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    // Entrée ajoute la valeur ; elle n'envoie jamais le formulaire à moitié rempli.
    if (e.key === "Enter") { e.preventDefault(); valide(i); }
    else if (e.key === "Backspace" && !axes[i].saisie && axes[i].valeurs.length) change(i, (a) => ({ ...a, valeurs: a.valeurs.slice(0, -1) }));
  };
  /** Pose en pastilles ce qui est resté dans un champ (tapé sans Entrée). */
  const range = (l: Axe[]) => l.map((a) => (a.saisie.trim()
    ? { ...a, valeurs: [...new Set([...a.valeurs, ...valeursSaisies(a.saisie).map((x) => x.slice(0, 80))])].slice(0, 40), saisie: "" } : a));
  const ajouteAxe = (nom: string) => {
    if (axes.length >= MAX_AXES) return;
    viser.current = nom ? `axe-val-${axes.length}` : `axe-nom-${axes.length}`;
    setAxes((avant) => [...range(avant), { nom, valeurs: [], saisie: "" }]);
  };

  const pris = new Set(axes.map((a) => sansAccent(a.nom)));
  const propositions = [...new Set([...exemples.axes, "Taille", "Couleur", "Pointure"])].filter((n) => n && !pris.has(sansAccent(n))).slice(0, 5);

  /* Toucher un bouton pendant qu'on tape une valeur : le champ perdait le focus au moment d'appuyer, posait sa
     pastille, la page bougeait et le doigt retombait à côté — « + Couleur » ne marchait qu'au second appui
     (alpha, 23/12). Le champ garde le focus jusqu'au clic ; la valeur en cours se pose avec lui. */
  const gardeLeFocus = (e: MouseEvent<HTMLFieldSetElement>) => {
    if ((e.target as HTMLElement).closest("button")) e.preventDefault();
  };

  return (
    <fieldset className="choix decl" ref={racine} onMouseDown={gardeLeFocus}>
      <legend>{titre} <span className="facultatif">(facultatif)</span></legend>
      <p className="aide">
        {axes.length === 0
          ? "Il existe en plusieurs tailles, couleurs ou versions ? Touchez ce qui change. Sinon, passez."
          : "Pour en retirer une, touchez-la."}
      </p>

      {axes.map((a, i) => {
        const prets = series(a.nom);
        const couleur = estCouleur(a.nom);
        // La saisie en cours compte déjà : « S, M, L » tapé sans Entrée part quand même.
        const envoyees = [...new Set([...a.valeurs, ...valeursSaisies(a.saisie)])];
        const exemple = exemples.valeurs[exemples.axes.findIndex((n) => sansAccent(n) === sansAccent(a.nom))];
        return (
          <div key={i} className="decl-axe" data-axe={i}>
            <input type="hidden" name={`axe_valeurs_${i}`} value={envoyees.join(", ")} />
            <div className="decl-tete">
              <label htmlFor={`axe-nom-${i}`} className="sr-only">Ce qui change ({i + 1})</label>
              <input id={`axe-nom-${i}`} name={`axe_nom_${i}`} className="decl-nom" maxLength={40} value={a.nom} placeholder="Ce qui change : Taille, Couleur…"
                     onChange={(e) => change(i, (x) => ({ ...x, nom: e.target.value }))}
                     onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById(`axe-val-${i}`)?.focus(); } }} />
              <button type="button" className="btn-icone" aria-label={`Retirer ${a.nom || "cette ligne"}`} title="Retirer"
                      onClick={() => setAxes((avant) => avant.filter((_, k) => k !== i))}>
                <Icone nom="corbeille" />
              </button>
            </div>

            {prets.length ? (
              <p className="decl-series">
                <span className="discret">En un geste :</span>
                {prets.map((s) => (
                  <button key={s.libelle} type="button" className="decl-serie" onClick={() => ajouteValeurs(i, s.valeurs)}>{s.libelle}</button>
                ))}
              </p>
            ) : null}
            {couleur ? (
              <p className="decl-series" aria-label="Couleurs courantes">
                {COULEURS.map((c) => {
                  const choisie = a.valeurs.some((x) => sansAccent(x) === sansAccent(c));
                  return (
                    <button key={c} type="button" className="decl-teinte" aria-pressed={choisie} onClick={() => bascule(i, c)}>
                      <span className="decl-pastille" style={{ background: couleurDeColoris(c) }} aria-hidden="true" />{c}
                    </button>
                  );
                })}
              </p>
            ) : null}

            <div className="decl-valeurs" onClick={(e) => { if (e.target === e.currentTarget) document.getElementById(`axe-val-${i}`)?.focus(); }}>
              {a.valeurs.map((v) => (
                <button key={v} type="button" className="decl-valeur" aria-label={`Retirer ${v}`} title="Retirer" onClick={() => change(i, (x) => ({ ...x, valeurs: x.valeurs.filter((y) => y !== v) }))}>
                  {couleur ? <span className="decl-pastille" style={{ background: couleurDeColoris(v) }} aria-hidden="true" /> : null}
                  {v}<Icone nom="croix" taille={12} />
                </button>
              ))}
              <label htmlFor={`axe-val-${i}`} className="sr-only">Ajouter une valeur{a.nom ? ` : ${a.nom}` : ""}</label>
              <input id={`axe-val-${i}`} className="decl-saisie" maxLength={200} autoComplete="off" value={a.saisie}
                     placeholder={a.valeurs.length ? "Une autre, puis Entrée" : exemple ? `${exemple}…` : "Tapez une valeur, puis Entrée"}
                     onChange={(e) => {
                       const t = e.target.value;
                       // Une virgule ferme la valeur : « S, M, L » se pose en trois pastilles au fil de la frappe.
                       if (/[,;]\s*$/.test(t) && !/\d,$/.test(t)) { change(i, (x) => ({ ...x, saisie: t })); window.setTimeout(() => valide(i, false), 0); }
                       else change(i, (x) => ({ ...x, saisie: t }));
                     }}
                     onKeyDown={(e) => clavier(e, i)} onBlur={() => valide(i)} />
            </div>
          </div>
        );
      })}

      {axes.length < MAX_AXES ? (
        <p className="decl-ajouts">
          <span className="discret">{axes.length ? "Autre chose change aussi ?" : "Ce qui change :"}</span>
          {propositions.map((n) => (
            <button key={n} type="button" className="decl-ajout" onClick={() => ajouteAxe(n)}><Icone nom="plus" taille={13} /> {n}</button>
          ))}
          <button type="button" className="decl-ajout decl-ajout-libre" onClick={() => ajouteAxe("")}><Icone nom="plus" taille={13} /> Autre…</button>
        </p>
      ) : null}
    </fieldset>
  );
}
