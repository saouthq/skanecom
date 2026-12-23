"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Habit } from "@/lib/site-habillage";
import { ApercuVivant } from "@/components/site/ApercuVivant";

/* ============================================================================
   L'OUVERTURE CHANGE DE TENUE (site public de SkanEcom) — « Vous vendez
   quoi ? » : au choix d'un métier, l'ouverture prend la photo et la lettre de
   la démonstration de ce métier, et sa vraie vitrine se charge dans le
   téléphone. Ce que Google lit, plus bas, suit aussi.
   Le rendu du serveur porte déjà la première tenue : sans JavaScript, la page
   est entière.

   Le changement est un fondu (View Transitions) quand le navigateur sait le
   faire et que la personne n'a pas demandé moins de mouvement ; la police et
   la photo sont chargées avant, pour que rien ne saute.
   ========================================================================== */

type Contexte = { habits: Habit[]; i: number; choisir: (i: number) => void };
const TAILLES_SCENE = "100vw";
const Tenue = createContext<Contexte | null>(null);

export function PageHabillee({ habits, children }: { habits: Habit[]; children: React.ReactNode }) {
  const [i, setI] = useState(0);
  const demande = useRef(0);
  async function choisir(n: number) {
    if (n === demande.current) return;
    demande.current = n;
    const pile = habits[n].variables["--h-titres"];
    const famille = /"([^"]+)"/.exec(pile)?.[1];
    const photo = matchMedia("(max-width: 799px)").matches ? habits[n].portrait : habits[n].photos[0];
    const image = photo ? Object.assign(new Image(), { sizes: TAILLES_SCENE, srcset: photo.jeu ?? "", src: photo.src }) : null;
    // Sept dixièmes de seconde au plus : au-delà, la page change, la police et la photo suivent.
    await Promise.race([
      Promise.allSettled([
        ...(famille ? [document.fonts.load(`1em "${famille}"`), document.fonts.load(`1em "${famille} Variable"`)] : []),
        image?.decode() ?? null,
      ]),
      new Promise((r) => setTimeout(r, 700)),
    ]);
    if (demande.current !== n) return;
    const d = document as Document & { startViewTransition?: (f: () => void) => unknown };
    if (d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(() => flushSync(() => setI(n)));
    else setI(n);
  }
  return (
    <Tenue.Provider value={{ habits, i, choisir }}>
      <div className="sp-page" data-tenue={habits[i]?.slug} style={habits[i]?.variables as React.CSSProperties | undefined}>{children}</div>
    </Tenue.Provider>
  );
}

const useTenue = () => useContext(Tenue)!;

/** « Vous vendez… » : les métiers des démonstrations, un seul choisi (des boutons radio, au clavier aussi). */
export function ChoixMetier() {
  const { habits, i, choisir } = useTenue();
  const rail = useRef<HTMLDivElement>(null);
  // Au téléphone la rangée défile : le métier choisi vient au milieu.
  useEffect(() => {
    const r = rail.current;
    const vise = r?.querySelector<HTMLElement>("label:has(input:checked)");
    if (r && vise) r.scrollTo({ left: vise.offsetLeft - (r.clientWidth - vise.offsetWidth) / 2, behavior: "smooth" });
  }, [i]);
  if (habits.length < 2) return null;
  return (
    <fieldset className="sp-choix">
      <legend>Vous vendez quoi&nbsp;?</legend>
      <div className="sp-choix-rail" ref={rail}>
        {habits.map((h, n) => (
          <label key={h.slug}>
            <input type="radio" name="tenue" value={h.slug} checked={n === i} onChange={() => choisir(n)} />
            <span>{h.metier}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** La scène de l'ouverture : la photo de la boutique d'un bord à l'autre ; sur ordinateur, sa vraie vitrine dans un téléphone. */
export function SceneBoutique() {
  const { habits, i } = useTenue();
  const h = habits[i];
  if (!h) return null;
  const p = h.photos[0];
  return (
    <div className="sp-scene">
      {p ? (
        <picture key={h.slug}>
          {h.portrait ? <source media="(max-width: 799px)" srcSet={h.portrait.jeu ?? h.portrait.src} sizes="100vw" /> : null}
          { }
          <img className="sp-scene-photo" src={p.src} srcSet={p.jeu} sizes={TAILLES_SCENE} alt={p.alt} fetchPriority="high" />
        </picture>
      ) : null}
      <div className="sp-telephone">
        <div className="sp-telephone-ecran" style={h.portrait ? { backgroundImage: `url("${h.portrait.src}")` } : undefined}>
          <ApercuVivant key={h.slug} url={h.url} nom={h.nom} appareil="telephone" />
        </div>
      </div>
    </div>
  );
}

/** Ce que Google lit de la boutique choisie : son nom, son adresse, son titre et son résumé. */
export function CeQueGoogleLit() {
  const { habits, i } = useTenue();
  const h = habits[i];
  if (!h) return null;
  return (
    <figure className="sp-recherche" aria-label={`Ce qu'un moteur de recherche lit de la démonstration ${h.nom}`}>
      <div className="sp-recherche-champ" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
        <span>{h.nom.toLocaleLowerCase("fr")}</span>
      </div>
      <div className="sp-recherche-reponse">
        <p className="sp-recherche-adresse"><b>{h.nom}</b> <span>{h.hote}</span></p>
        <p className="sp-recherche-titre">{h.titre}</p>
        {h.resume ? <p>{h.resume}</p> : null}
      </div>
    </figure>
  );
}
