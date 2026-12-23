"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { Icone } from "./Icone";
import { COULEURS, estCouleur, sansAccent, series } from "./ChoixDeclinaisons";
import { couleurDeColoris } from "@/lib/coloris";
import { valeursSaisies } from "@/lib/gestion/valeurs";

/* ============================================================================
   AJOUTER DES DÉCLINAISONS — le parcours le plus simple, pré-proposé selon le
   cas (Skander, 04/12). On SÉLECTIONNE plutôt qu'on ne tape : la
   « bibliothèque », c'est ce que la boutique emploie déjà (les valeurs de ses
   autres produits, les axes du même rayon d'abord), plus les séries toutes
   prêtes (XS → XL, 35 → 41) et les couleurs courantes. Une valeur tapée une
   fois rejoint la bibliothèque : la prochaine fois, c'est une pastille.

   · Un produit à déclinaison unique : « Qu'est-ce qui change ? » (Couleur,
     Longueur…), ce qu'est celle qui existe (deviné quand on peut : sa
     caractéristique, une couleur dans son nom), puis les nouvelles.
   · Un produit qui a des axes : ses valeurs sont déjà cochées ; on touche
     ce qui s'ajoute (« Rouge ») et toutes les combinaisons manquantes se
     créent (Rouge en S, M, L). « Autre chose change aussi ? » ajoute un axe.
   L'aperçu dit ce qui sera créé ; les références se calculent seules.
   ========================================================================== */

type Axe = { cle: string; label: string; valeurs: string[] };
const NOUVEL = "__nouvel";
const egal = (a: string, b: string) => sansAccent(a) === sansAccent(b);
const unique = (l: string[]) => l.filter((v, i) => l.findIndex((x) => egal(x, v)) === i);

/** Toutes les combinaisons (produit cartésien). */
function croise(axes: { cle: string; vals: string[] }[]): Record<string, string>[] {
  return axes.reduce<Record<string, string>[]>((acc, a) => acc.flatMap((o) => a.vals.map((v) => ({ ...o, [a.cle]: v }))), [{}]);
}

export function AjoutDeclinaisons({ axes, existantes, propositions, indices, prix, action }: {
  axes: Axe[];
  /** Les valeurs des déclinaisons qui existent (pour ne pas les recréer). */
  existantes: Record<string, string>[];
  propositions: { axes: string[]; valeurs: Record<string, string[]> };
  /** De quoi deviner ce qu'est la déclinaison qui existe : le nom du produit, ses caractéristiques, sa référence. */
  indices: { nom: string; caracteristiques: Record<string, string>; reference: string | null };
  prix: string;
  action: string;
}) {
  const [nouvelAxe, setNouvelAxe] = useState<string | null>(null);
  const [libre, setLibre] = useState(false);
  const [actuelle, setActuelle] = useState("");
  const [choix, setChoix] = useState<Record<string, string[]>>(() => Object.fromEntries(axes.map((a) => [a.cle, [...a.valeurs]])));
  const [saisie, setSaisie] = useState<Record<string, string>>({});

  const valeursDe = (label: string) => propositions.valeurs[sansAccent(label)] ?? [];

  /** Ce qu'est probablement la déclinaison qui existe, pour cet axe. */
  const devine = (label: string): string => {
    const car = Object.entries(indices.caracteristiques).find(([k]) => egal(k, label))?.[1];
    if (car) return car;
    const nom = sansAccent(indices.nom);
    const candidats = [...valeursDe(label), ...(estCouleur(label) ? COULEURS : [])];
    return candidats.find((c) => new RegExp(`(^|[^a-z0-9])${sansAccent(c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(nom)) ?? "";
  };

  const choisitAxe = (label: string) => {
    setNouvelAxe(label);
    setLibre(false);
    setActuelle(devine(label));
    setChoix((c) => ({ ...c, [NOUVEL]: [] }));
  };
  const retireAxe = () => { setNouvelAxe(null); setLibre(false); setActuelle(""); setChoix((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== NOUVEL))); };

  const bascule = (cle: string, v: string) => setChoix((c) => {
    const l = c[cle] ?? [];
    return { ...c, [cle]: l.some((x) => egal(x, v)) ? l.filter((x) => !egal(x, v)) : [...l, v] };
  });
  const ajoute = (cle: string, vals: string[]) => setChoix((c) => ({ ...c, [cle]: unique([...(c[cle] ?? []), ...vals.map((v) => v.trim().slice(0, 60)).filter(Boolean)]) }));
  const valideSaisie = (cle: string) => {
    const t = saisie[cle] ?? "";
    ajoute(cle, valeursSaisies(t));
    setSaisie((s) => ({ ...s, [cle]: "" }));
  };
  const clavier = (e: KeyboardEvent<HTMLInputElement>, cle: string) => {
    if (e.key === "Enter") { e.preventDefault(); valideSaisie(cle); }
  };

  // Ce qui sera créé : toutes les combinaisons des valeurs cochées, moins celles qui existent.
  const lignes = useMemo(() => {
    const parties = [
      ...axes.map((a) => ({ cle: a.cle, vals: choix[a.cle] ?? [] })),
      ...(nouvelAxe !== null ? [{ cle: NOUVEL, vals: choix[NOUVEL] ?? [] }] : []),
    ];
    if (!parties.length || parties.some((p) => !p.vals.length)) return [];
    const deja = existantes.map((o) => (nouvelAxe !== null ? { ...o, [NOUVEL]: actuelle } : o));
    return croise(parties).filter((o) => !deja.some((d) => Object.keys(o).every((k) => egal(d[k] ?? "", o[k]))));
  }, [axes, choix, existantes, nouvelAxe, actuelle]);

  const ordre = [...axes.map((a) => a.cle), ...(nouvelAxe !== null ? [NOUVEL] : [])];
  const libelle = (o: Record<string, string>) => ordre.map((k) => o[k]).join(" · ");
  const manqueAxe = axes.length === 0 && nouvelAxe === null;
  const manqueActuelle = nouvelAxe !== null && !actuelle.trim();
  const pret = !manqueAxe && !manqueActuelle && lignes.length > 0 && (nouvelAxe === null || nouvelAxe.trim() !== "");

  /** Les pastilles d'un axe : ses valeurs (cochées), la bibliothèque de la boutique, les séries, les couleurs, et la saisie. */
  const pastilles = (cle: string, label: string, siennes: string[]) => {
    const coches = choix[cle] ?? [];
    const couleur = estCouleur(label);
    const biblio = unique([...siennes, ...coches, ...valeursDe(label), ...(couleur ? COULEURS : [])]);
    const prets = series(label);
    return (
      <>
        <div className="decl-series ad-biblio" role="group" aria-label={`${label || "Valeurs"} : touchez pour choisir`}>
          {biblio.map((v) => {
            const pris = coches.some((x) => egal(x, v));
            return (
              <button key={v} type="button" className="decl-teinte" aria-pressed={pris} onClick={() => bascule(cle, v)}>
                {couleur ? <span className="decl-pastille" style={{ background: couleurDeColoris(v) }} aria-hidden="true" /> : null}
                {v}
              </button>
            );
          })}
        </div>
        {prets.length ? (
          <p className="decl-series">
            <span className="discret">En un geste :</span>
            {prets.map((s) => <button key={s.libelle} type="button" className="decl-serie" onClick={() => ajoute(cle, s.valeurs)}>{s.libelle}</button>)}
          </p>
        ) : null}
        <div className="ad-saisie">
          <label htmlFor={`ad-val-${cle}`} className="sr-only">Une autre valeur{label ? ` : ${label}` : ""}</label>
          <input id={`ad-val-${cle}`} className="decl-saisie" maxLength={200} autoComplete="off" value={saisie[cle] ?? ""}
                 placeholder="Une autre ? Tapez-la, puis Entrée"
                 onChange={(e) => setSaisie((s) => ({ ...s, [cle]: e.target.value }))}
                 onKeyDown={(e) => clavier(e, cle)} onBlur={() => valideSaisie(cle)} />
        </div>
      </>
    );
  };

  const axesProposes = propositions.axes.filter((n) => !axes.some((a) => egal(a.label, n)));

  return (
    /* Un bouton touché pendant qu'on tape une valeur ne prend pas le focus : la page ne bouge pas sous le doigt (ChoixDeclinaisons). */
    <form action={action} method="post" className="formulaire ad" onMouseDown={(e) => { if ((e.target as HTMLElement).closest("button[type=button]")) e.preventDefault(); }}>
      <input type="hidden" name="action" value="ajouter-declinaisons" />
      <input type="hidden" name="nouvel_axe" value={nouvelAxe ?? ""} />
      <input type="hidden" name="valeur_actuelle" value={nouvelAxe !== null ? actuelle : ""} />
      <input type="hidden" name="lignes" value={JSON.stringify(lignes.map((o) => ({ options: o })))} />

      {axes.map((a) => (
        <fieldset key={a.cle} className="ad-axe">
          <legend>{a.label}</legend>
          {pastilles(a.cle, a.label, a.valeurs)}
        </fieldset>
      ))}

      {nouvelAxe === null ? (
        <fieldset className="ad-axe">
          <legend>{axes.length ? "Autre chose change aussi ?" : "Qu'est-ce qui change ?"}</legend>
          <p className="decl-ajouts">
            {axesProposes.map((n) => (
              <button key={n} type="button" className="decl-ajout" onClick={() => choisitAxe(n)}><Icone nom="plus" taille={13} /> {n}</button>
            ))}
            <button type="button" className="decl-ajout decl-ajout-libre" onClick={() => { setLibre(true); setNouvelAxe(""); setActuelle(""); setChoix((c) => ({ ...c, [NOUVEL]: [] })); }}>
              <Icone nom="plus" taille={13} /> Autre…
            </button>
          </p>
        </fieldset>
      ) : (
        <fieldset className="ad-axe ad-nouvel">
          <legend className="ad-legende">
            {libre ? (
              <>
                <label htmlFor="ad-axe-nom" className="sr-only">Ce qui change</label>
                <input id="ad-axe-nom" className="decl-nom" maxLength={40} autoFocus value={nouvelAxe} placeholder="Ce qui change : Longueur, Version…"
                       onChange={(e) => setNouvelAxe(e.target.value)} onBlur={() => { if (nouvelAxe.trim() && !actuelle) setActuelle(devine(nouvelAxe)); }} />
              </>
            ) : <span>{nouvelAxe}</span>}
            <button type="button" className="btn-icone" aria-label={`Retirer ${nouvelAxe || "ce qui change"}`} title="Retirer" onClick={retireAxe}>
              <Icone nom="corbeille" />
            </button>
          </legend>
          <div className="champ ad-actuelle">
            <label htmlFor="ad-actuelle">
              {existantes.length > 1 ? "Celles qui existent sont en" : "Celle qui existe est en"}
              {indices.reference && existantes.length === 1 ? <span className="facultatif"> ({indices.reference})</span> : null}
            </label>
            <input id="ad-actuelle" maxLength={60} required value={actuelle} onChange={(e) => setActuelle(e.target.value)}
                   placeholder={estCouleur(nouvelAxe) ? "Noir" : "Ce qu'elle est aujourd'hui"} aria-describedby="ad-actuelle-aide" />
            <span id="ad-actuelle-aide" className="aide">Elle garde son stock, son prix, ses ventes et son code-barres.</span>
          </div>
          {/* La même bibliothèque, en choix unique : on touche plutôt qu'on ne tape. */}
          {nouvelAxe.trim() ? (
            <div className="decl-series ad-biblio" role="radiogroup" aria-label={existantes.length > 1 ? "Celles qui existent sont en" : "Celle qui existe est en"}>
              {unique([...(actuelle.trim() ? [actuelle.trim()] : []), ...valeursDe(nouvelAxe), ...(estCouleur(nouvelAxe) ? COULEURS : [])]).slice(0, 12).map((v) => (
                <button key={v} type="button" role="radio" className="decl-teinte" aria-checked={egal(actuelle, v)}
                        onClick={() => setActuelle(v)}>
                  {estCouleur(nouvelAxe) ? <span className="decl-pastille" style={{ background: couleurDeColoris(v) }} aria-hidden="true" /> : null}
                  {v}
                </button>
              ))}
            </div>
          ) : null}
          <p className="ad-sous-titre">{existantes.length ? "Les nouvelles" : "Ses valeurs"}</p>
          {pastilles(NOUVEL, nouvelAxe, [])}
        </fieldset>
      )}

      <div className="champ ad-prix">
        <label htmlFor="ad-prix">Prix <span className="facultatif">TND</span></label>
        <input id="ad-prix" name="prix" inputMode="decimal" required defaultValue={prix} aria-describedby="ad-prix-aide" />
        <span id="ad-prix-aide" className="aide">Le même pour toutes ; il se change ensuite sur chacune.</span>
      </div>

      <div className="carte-pied ad-pied">
        <p className="ad-apercu" aria-live="polite">
          {manqueAxe ? "Touchez ce qui change d'une pièce à l'autre."
            : manqueActuelle ? "Dites ce qu'est celle qui existe déjà."
            : lignes.length === 0 ? "Touchez au moins une nouvelle valeur."
            : <>
                <b>{lignes.length === 1 ? "1 version à créer" : `${lignes.length} versions à créer`}</b>
                {" : "}{lignes.slice(0, 6).map(libelle).join(", ")}{lignes.length > 6 ? `… (+${lignes.length - 6})` : ""}. Sans stock : vous direz ensuite combien vous en avez.
              </>}
        </p>
        <button type="submit" className="btn btn-primaire" disabled={!pret}>
          {lignes.length > 1 ? `Ajouter les ${lignes.length} versions` : "Ajouter cette version"}
        </button>
      </div>
    </form>
  );
}
