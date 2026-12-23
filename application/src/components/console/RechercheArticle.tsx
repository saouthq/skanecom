"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import Image from "@/components/ImageFichier";
import { Icone } from "./Icone";
import { ScanCode, type Lecture } from "./ScanCode";
import { adresseDesCodes, useArticleDuCode } from "./CodesBarres";
import { urlFichier } from "@/lib/photos";
import { formatePrix } from "@/lib/prix";
import { enNombre } from "@/lib/gestion/mots";

/* ============================================================================
   CHERCHER UN ARTICLE — la recherche au clavier de « Saisir une commande » et
   de « Nouveau devis » : nom, marque, référence, version ou code-barres, ↓ ↑
   pour choisir, Entrée ajoute et vide la recherche pour l'article suivant ;
   « Scanner » ajoute une pièce à chaque lecture.

   `epuisees` : une commande ne prend pas une version épuisée ; un devis, si
   (on chiffre ce qu'on fera venir).
   ========================================================================== */

export type VersionCherchee = { id: string; sku: string; libelle: string | null; stock: number; prix_millimes: number; image: string | null };
export type ProduitCherche<V extends VersionCherchee> = { id: string; nom: string; marque: string | null; image: string | null; en_vitrine?: boolean; variantes: V[] };
export type Trouvee<V extends VersionCherchee, P extends ProduitCherche<V>> = { produit: P; declinaison: V };

/** Le stock d'une version, dit autrement que le total de la boutique : ce qu'un magasin en a, et où sont les autres. */
export type StockDit = { nombre: number; texte: string; ou: string };

const normalise = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function RechercheArticle<V extends VersionCherchee, P extends ProduitCherche<V>>({ id, base, produits, epuisees = false, ajoute, scanne, stockDit }: {
  /** L'identifiant du champ : l'écran y ramène le curseur (une ligne retirée). */
  id: string;
  /** Une adresse du backoffice de la boutique (/gestion/<slug>/…) : ses codes-barres s'y lisent. */
  base: string;
  produits: P[];
  epuisees?: boolean;
  ajoute: (t: Trouvee<V, P>) => void;
  /** Un code lu : ce que l'écran en a fait (null : aucun article ne le porte, la phrase est déjà dite). */
  scanne: (t: Trouvee<V, P>) => Lecture;
  /** Plusieurs magasins : le stock vu de celui où l'on vend. Absent : le total de la boutique. */
  stockDit?: (declinaison: V) => StockDit;
}) {
  const [recherche, setRecherche] = useState("");
  const [active, setActive] = useState(0);
  // Les codes-barres de la boutique : lus par la caméra (« Scanner ») ou tapés par une douchette dans la recherche.
  const references = useMemo(() => new Map(produits.flatMap((p) => p.variantes.map((d) => [d.sku.toUpperCase(), d.id] as const))), [produits]);
  const articleDuCode = useArticleDuCode(adresseDesCodes(base), references);
  const trouve = (varianteId: string | null): Trouvee<V, P> | null => {
    for (const p of varianteId ? produits : []) {
      const d = p.variantes.find((x) => x.id === varianteId);
      if (d) return { produit: p, declinaison: d };
    }
    return null;
  };

  // Nom, marque, référence, version — ou son code-barres, en entier.
  const mots = normalise(recherche.trim()).split(/\s+/).filter(Boolean);
  const resultats = useMemo(() => {
    if (mots.length === 0) return [] as Trouvee<V, P>[];
    const duCode = mots.length === 1 ? trouve(articleDuCode(recherche)) : null;
    const r: Trouvee<V, P>[] = duCode ? [duCode] : [];
    for (const p of produits) {
      for (const d of p.variantes) {
        if (d.id === duCode?.declinaison.id) continue;
        const texte = normalise(`${p.nom} ${p.marque ?? ""} ${d.sku} ${d.libelle ?? ""}`);
        if (mots.every((m) => texte.includes(m))) r.push({ produit: p, declinaison: d });
        if (r.length >= 8) return r;
      }
    }
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recherche, produits]);
  const ouverte = mots.length > 0;

  const prend = (t: Trouvee<V, P>) => {
    if (!epuisees && t.declinaison.stock <= 0) return;
    ajoute(t);
    setRecherche("");
    setActive(0);
    document.getElementById(id)?.focus();
  };
  const clavier = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && resultats.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % resultats.length);
    } else if (e.key === "ArrowUp" && resultats.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + resultats.length) % resultats.length);
    } else if (e.key === "Enter") {
      // Entrée ajoute l'article choisi ; elle n'envoie jamais le formulaire.
      e.preventDefault();
      if (resultats[active]) prend(resultats[active]);
    } else if (e.key === "Escape" && recherche) {
      e.preventDefault();
      setRecherche("");
    }
  };

  return (
    <div className="sc-recherche">
      <span className="bo-recherche-champ">
        <Icone nom="recherche" />
        <input
          id={id}
          type="search"
          className="entree"
          role="combobox"
          aria-expanded={ouverte}
          aria-controls={`${id}-resultats`}
          aria-autocomplete="list"
          aria-activedescendant={ouverte && resultats[active] ? `${id}-r-${resultats[active].declinaison.id}` : undefined}
          aria-label="Chercher un article"
          placeholder="Nom, marque, référence ou code-barres"
          autoComplete="off"
          value={recherche}
          onChange={(e) => { setRecherche(e.target.value); setActive(0); }}
          onKeyDown={clavier}
        />
      </span>
      <ScanCode continu libelle="Scanner" onCode={(code) => {
        const t = trouve(articleDuCode(code));
        return t ? scanne(t) : { ok: false, texte: `« ${code} » : aucun article ne porte ce code.` };
      }} />
      {ouverte ? (
        <ul id={`${id}-resultats`} role="listbox" className="sc-resultats" aria-label="Articles trouvés">
          {resultats.length === 0 ? (
            <li className="sc-rien" role="presentation">Aucun article ne correspond à « {recherche.trim()} ».</li>
          ) : resultats.map((t, i) => {
            const epuise = t.declinaison.stock <= 0;
            const s: StockDit = epuise || !stockDit ? { nombre: t.declinaison.stock, texte: `${enNombre(t.declinaison.stock)} en stock`, ou: "" } : stockDit(t.declinaison);
            return (
              <li
                key={t.declinaison.id}
                id={`${id}-r-${t.declinaison.id}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={(epuise && !epuisees) || undefined}
                className="sc-resultat"
                data-active={i === active ? "" : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => prend(t)}
              >
                <Vignette image={t.declinaison.image ?? t.produit.image} />
                <span className="sc-quoi">
                  <b>{t.produit.nom}</b>
                  <span className="discret">{t.declinaison.libelle ? `${t.declinaison.libelle} · ` : ""}<span className="sc-sku">{t.declinaison.sku}</span>{t.produit.en_vitrine === false ? " · pas en vitrine" : ""}</span>
                </span>
                <span className={`sc-stock${s.nombre <= 0 ? " sc-stock-epuise" : s.nombre <= 2 ? " sc-stock-bas" : ""}`}>
                  {epuise ? "Épuisée" : s.texte}
                  {s.ou ? <span className="sc-stock-ou">{s.ou}</span> : null}
                </span>
                <span className="sc-prix tabular-nums">{formatePrix(t.declinaison.prix_millimes)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function Vignette({ image }: { image: string | null }) {
  return (
    <span className="rc-vignette sc-vignette" aria-hidden="true">
      {image ? <Image src={urlFichier(image)} alt="" fill sizes="40px" /> : <Icone nom="colis" taille={16} />}
    </span>
  );
}

/** Le nom complet d'une version : « Gaine 25 mm, Grise ». */
export const nomComplet = (t: { produit: { nom: string }; declinaison: { libelle: string | null } }) =>
  `${t.produit.nom}${t.declinaison.libelle ? `, ${t.declinaison.libelle}` : ""}`;
