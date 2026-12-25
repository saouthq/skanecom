"use client";


import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { couleurDeColoris } from "@/lib/coloris";
import { champ, t } from "@/lib/i18n";
import { millimesVersDinars } from "@/lib/prix";
import { cheminFiltres, nombre, normalise, rayonDe, versCriteres, type Filtres } from "@/lib/filtres";
import { ordreNaturel, tranches } from "@/lib/ordre-valeurs";
export { ordreNaturel, tranches };
import { noteReprise, reprends } from "@/lib/reprise";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import type { Liste, OptionAxe } from "@/lib/catalogue";
import { valeurAvecUnite } from "@/lib/caracteristiques";

/* ============================================================================
   LE FORMULAIRE DE FILTRES

   Un vrai <form method="get"> vers /filtrer, qui redirige vers l'adresse
   canonique de la liste (lib/filtres.ts) : sans JavaScript, on coche et on
   valide, la page revient filtrée.

   Avec JavaScript, cocher mène DIRECTEMENT à l'adresse canonique, sans
   recharger la page : le focus reste sur la case (clavier), la page ne
   remonte pas, la feuille de filtres du mobile reste ouverte pour cocher la
   suivante. Les cases suivent l'état du formulaire, qui suit l'adresse :
   retirer une puce ou revenir en arrière les remet d'accord.

   Les axes ne sont PAS écrits ici : ce sont ceux des variantes du rayon
   (couleur, taille, version, conditionnement…), renvoyés par la base avec
   leur libellé. Une option qui ne laisserait AUCUN résultat s'affiche éteinte
   et ne se coche pas : on prévient l'erreur au lieu de l'annoncer après.
   ========================================================================== */

/** Demande de fermeture du tiroir de filtres (« Voir les résultats »). */
export const FERMER_FEUILLE = "skanecom:filtres-fermer";

export function libelleAxe(cle: string, axes: OptionAxe[]): string {
  const axe = axes.find((a) => a.cle === cle);
  return (axe && champ(axe, "label")) || t.catalogue.axes[cle] || cle.charAt(0).toUpperCase() + cle.slice(1).replace(/_/g, " ");
}

export function FormulaireFiltres({
  base,
  facettes,
  valeurs,
  prefixe,
  avecRayons,
  resultats,
  boutiqueId,
}: {
  /** L'adresse de la liste sans filtres : /catalogue ou /categorie/<slug>. */
  base: string;
  facettes: Liste["facettes"];
  valeurs: Filtres;
  /** Le formulaire est rendu deux fois (colonne desktop + feuille mobile) :
   *  les identifiants doivent rester uniques dans la page. */
  prefixe: string;
  avecRayons: boolean;
  /** Nombre de résultats de la liste courante, dit sur le bouton. */
  resultats?: number;
  /** Pour compter les résultats d'un prix pendant qu'on le tape. */
  boutiqueId: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const canonique = cheminFiltres(base, valeurs);

  // La liste vient d'être remontée par un filtre : le focus revient où il était.
  useEffect(() => reprends(`filtres-${prefixe}`, form.current), [prefixe]);
  const [choix, setChoix] = useState(valeurs);
  const [min, setMin] = useState(valeurs.minDinars?.toString() ?? "");
  const [max, setMax] = useState(valeurs.maxDinars?.toString() ?? "");

  // L'adresse a changé ailleurs (puce retirée, retour arrière) : on la suit,
  // pendant le rendu (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [suivie, setSuivie] = useState(canonique);
  if (suivie !== canonique) {
    setSuivie(canonique);
    setChoix(valeurs);
    setMin(valeurs.minDinars?.toString() ?? "");
    setMax(valeurs.maxDinars?.toString() ?? "");
  }

  /** Applique un état : les bornes de prix saisies voyagent avec lui, même
   *  si on n'a pas encore cliqué sur « Appliquer ». */
  const applique = (f: Filtres, declencheur?: EventTarget | null) => {
    const suivant = { ...f, minDinars: nombre(min), maxDinars: nombre(max), page: 1 };
    setChoix(suivant);
    if (declencheur instanceof HTMLElement && declencheur.hasAttribute("data-voir")) {
      // « Voir les résultats » : on veut la liste, pas le tiroir.
      window.dispatchEvent(new CustomEvent(FERMER_FEUILLE));
    } else {
      noteReprise(`filtres-${prefixe}`, form.current, declencheur);
    }
    router.push(cheminFiltres(base, suivant), { scroll: false });
  };

  /* Une case cochée change la liste, et son compte ; un prix se tape chiffre après chiffre : changer de page à chaque
     frappe fermerait le clavier. Le bouton gardait donc l'ancien compte (« Voir les 4 résultats », et l'on en trouvait
     deux ; testeurs du 23/12, N012). On demande seulement le nombre, une fois la frappe posée ; d'ici là, il n'en dit pas. */
  const bornes = { minDinars: nombre(min), maxDinars: nombre(max) };
  const prixEnAttente = bornes.minDinars !== valeurs.minDinars || bornes.maxDinars !== valeurs.maxDinars;
  const demande = prixEnAttente ? JSON.stringify(versCriteres(normalise({ ...choix, ...bornes }), rayonDe(base))) : null;
  const [compte, setCompte] = useState<{ demande: string; total: number } | null>(null);
  useEffect(() => {
    if (!demande || resultats === undefined) return;
    let actif = true;
    const attente = setTimeout(() => {
      void supabaseNavigateur().rpc("liste_produits", { p_boutique_id: boutiqueId, p_filtres: JSON.parse(demande), p_tri: "nouveautes", p_page: 1, p_par_page: 1 })
        .then(({ data }) => { if (actif && data) setCompte({ demande, total: (data as { total: number }).total }); });
    }, 350);
    return () => { actif = false; clearTimeout(attente); };
  }, [demande, boutiqueId, resultats]);
  const annonce = demande === null ? resultats : compte?.demande === demande ? compte.total : undefined;

  const bascule = (cle: string, valeur: string, coche: boolean, declencheur: EventTarget) => {
    const liste = choix.options[cle] ?? [];
    applique({ ...choix, options: { ...choix.options, [cle]: coche ? [...liste, valeur] : liste.filter((v) => v !== valeur) } }, declencheur);
  };

  const envoie = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    applique(choix, (e.nativeEvent as SubmitEvent).submitter);
  };

  // Les axes déclarés d'abord, dans leur ordre ; puis ceux sans déclaration.
  const cles = [
    ...facettes.axes.map((a) => a.cle).filter((c) => c in facettes.options),
    ...Object.keys(facettes.options).filter((c) => !facettes.axes.some((a) => a.cle === c)),
  ];

  // Le prix, première question de qui a un budget : tout en haut de la feuille (au téléphone, il était sous dix rayons,
  // les pointures, les tailles et les couleurs ; alpha, clients N075), juste après les rayons dans la colonne.
  const enTete = prefixe !== "bureau";
  const prix = facettes.prix ? (
    <div className="groupe">
      <h3>{t.catalogue.prixTnd}</h3>
      <div className="prix-bornes">
        <input type="number" name="min" inputMode="numeric" min={0}
          placeholder={String(Math.floor(millimesVersDinars(facettes.prix.min)))}
          value={min} onChange={(e) => setMin(e.target.value)} aria-label={t.catalogue.prixMin} id={`${prefixe}-min`} />
        <span className="text-encre-doux" aria-hidden="true">—</span>
        <input type="number" name="max" inputMode="numeric" min={0}
          placeholder={String(Math.ceil(millimesVersDinars(facettes.prix.max)))}
          value={max} onChange={(e) => setMax(e.target.value)} aria-label={t.catalogue.prixMax} id={`${prefixe}-max`} />
      </div>
    </div>
  ) : null;

  return (
    <form ref={form} action="/filtrer" method="get" className="filtres-form" onSubmit={envoie}>
      <input type="hidden" name="base" value={base} />
      {/* Le tri voyage avec les filtres : filtrer ne défait pas le tri. */}
      {valeurs.tri !== "nouveautes" ? <input type="hidden" name="tri" value={valeurs.tri} /> : null}

      {enTete ? prix : null}
      {avecRayons && facettes.rayons.length > 1 ? (
        <div className="groupe">
          <h3>{t.catalogue.rayon}</h3>
          {facettes.rayons.map((r) => (
            <Link
              key={r.slug}
              className={`opt${r.compte === 0 ? " eteint" : ""}`}
              href={cheminFiltres(`/categorie/${r.slug}`, { ...valeurs, page: 1 })}
            >
              {champ(r, "nom")}
              <span className="n">{r.compte}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {enTete ? null : prix}
      {cles.map((cle) => {
        const options = ordreNaturel(facettes.options[cle] ?? []);
        const choisies = choix.options[cle] ?? [];
        if (options.length < 2 && choisies.length === 0) return null;
        // Un axe dont plus rien ne reste (les pointures, une fois la taille M
        // cochée) : un bloc entier d'options éteintes n'aide pas, il s'efface.
        if (choisies.length === 0 && options.every((o) => o.compte === 0)) return null;
        const estCouleur = cle === "couleur";
        const axe = facettes.axes.find((a) => a.cle === cle);
        const chiffrees = axe?.type === "nombre" && options.length > 6
          && options.every((o) => Number.isFinite(Number.parseFloat(o.valeur.replace(",", "."))));
        if (chiffrees) {
          const unite = (v: number) => valeurAvecUnite(String(v), axe);
          return (
            <div className="groupe" key={cle}>
              <h3>{libelleAxe(cle, facettes.axes)}</h3>
              {tranches(options).map((tr) => {
                const valeursTr = tr.options.map((o) => o.valeur);
                const coche = valeursTr.every((v) => choisies.includes(v));
                const compte = tr.options.reduce((nb, o) => nb + o.compte, 0);
                const eteint = compte === 0 && !coche;
                const libelle = tr.premiere ? t.catalogue.trancheMoins(unite(tr.a))
                  : tr.derniere ? t.catalogue.tranchePlus(unite(tr.de))
                  : t.catalogue.trancheEntre(unite(tr.de), unite(tr.a));
                // Sans script, la tranche part en un seul champ, ses valeurs liées
                // par « ~ » comme dans l'adresse : /filtrer les sépare (lib/filtres.ts).
                return (
                  <label key={tr.de} className={`opt${eteint ? " eteint" : ""}`}>
                    <input type="checkbox" name={`a.${cle}`} value={valeursTr.join("~")} checked={coche} disabled={eteint}
                      onChange={(e) => {
                        const reste = choisies.filter((v) => !valeursTr.includes(v));
                        applique({ ...choix, options: { ...choix.options, [cle]: e.target.checked ? [...reste, ...valeursTr] : reste } }, e.target);
                      }} />
                    {libelle}
                    <span className="n">{compte}</span>
                  </label>
                );
              })}
            </div>
          );
        }
        return (
          <div className="groupe" key={cle}>
            <h3>{libelleAxe(cle, facettes.axes)}</h3>
            <div className={estCouleur ? "pastilles-couleur" : undefined}>
              {options.map((o) => {
                const coche = choisies.includes(o.valeur);
                const eteint = o.compte === 0 && !coche;
                return estCouleur ? (
                  <label
                    key={o.valeur}
                    className={`pc${coche ? " pc-active" : ""}${eteint ? " eteint" : ""}`}
                    title={`${o.valeur} — ${o.compte}`}
                  >
                    <input type="checkbox" name={`a.${cle}`} value={o.valeur} checked={coche}
                      disabled={eteint} onChange={(e) => bascule(cle, o.valeur, e.target.checked, e.target)} className="sr-only" />
                    <i style={{ background: couleurDeColoris(o.valeur) }} aria-hidden="true" />
                    <span className="sr-only">{o.valeur}</span>
                  </label>
                ) : (
                  <label key={o.valeur} className={`opt${eteint ? " eteint" : ""}`}>
                    <input type="checkbox" name={`a.${cle}`} value={o.valeur} checked={coche}
                      disabled={eteint} onChange={(e) => bascule(cle, o.valeur, e.target.checked, e.target)} />
                    {valeurAvecUnite(o.valeur, axe)}
                    <span className="n">{o.compte}</span>
                  </label>
                );
              })}
            </div>
            {estCouleur ? (
              <p className="legende mt-2">{choisies.length > 0 ? choisies.join(", ") : t.catalogue.aucuneValeur}</p>
            ) : null}
          </div>
        );
      })}

      <div className="groupe">
        <h3>{t.catalogue.disponibilite}</h3>
        <label className="opt">
          <input type="checkbox" name="stock" value="1" checked={choix.enStock}
            onChange={(e) => applique({ ...choix, enStock: e.target.checked }, e.target)} />
          {t.catalogue.enStockSeulement}
        </label>
      </div>

      <div className="filtres-actions">
        {/* Sans JavaScript, c'est ce bouton qui applique les filtres ; avec, il
            sert aux bornes de prix (on ne soumet pas à chaque frappe) et
            referme le tiroir. */}
        <button type="submit" className="btn btn-primaire btn-bloc" data-voir>
          <span aria-live="polite">{annonce !== undefined ? t.catalogue.voirResultats(annonce) : t.catalogue.appliquer}</span>
        </button>
        <Link className="btn btn-second btn-bloc" href={base} scroll={false}>
          {t.catalogue.toutEffacer}
        </Link>
      </div>
    </form>
  );
}
