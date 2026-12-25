"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProduitSaisie } from "@/lib/gestion/saisie";
import { Icone } from "@/components/console/Icone";
import { ScanCode, type Lecture } from "@/components/console/ScanCode";
import { useArticleDuCode } from "@/components/console/CodesBarres";
import { factureDAbord } from "@/lib/gestion/facture-ou";
import { chercheVersions } from "@/lib/gestion/recherche-articles";
import { codePerdu, origineDuPrix, prixDeLaLigne, type LigneChiffree, type LigneConvenue, type PrixDemande } from "@/lib/gestion/prix-convenu";
import { formateMontant, formatePrix } from "@/lib/prix";
import { enNombre } from "@/lib/gestion/mots";
import { typographie } from "@/lib/typographie";
import { millimes } from "@/lib/console/import";

/* ============================================================================
   MODIFIER LES ARTICLES D'UNE COMMANDE PAS ENCORE PARTIE — à l'appel de
   confirmation : une autre taille, une autre quantité, une ligne en moins,
   un article en plus (cherché dans le catalogue, chargé à la demande).
   « Voir le nouveau total » chiffre sans rien écrire (le stock vérifié) ;
   « Enregistrer » écrit au total vu, puis la page se relit (route …/modifier
   → public.gestion_modifier_commande).
   Ce qui est commandé garde son prix, ce qui s'ajoute est au prix du jour ;
   chaque ligne le dit, et un prix du jour plus bas se donne d'un geste
   (alpha, Nadia N103 ; lib/gestion/prix-convenu).
   La direction y accorde aussi une remise et offre la livraison, comme à la
   saisie (alpha, Nadia N099) : seules, elles laissent les articles à leur prix.
   ========================================================================== */

export type LigneModifiable = Omit<LigneConvenue, "choix"> & {
  ligne_id: string;
  produit: string;
  choix: { variante_id: string; libelle: string; disponible: number; prix_millimes: number }[];
};
/** La remise et la livraison telles qu'elles sont ; `remise_millimes` null : un code s'y applique déjà ; `livraison_offerte`
 *  null : rien à offrir (retrait, ou son code l'offre). Direction seule. */
export type AjustementsLus = { remise_millimes: number | null; livraison_offerte: boolean | null };
/** Le code de la commande : sa remise se recompte sur les nouveaux articles. */
export type CodeLu = { code: string; avoir: boolean; livraison: boolean };
type Choix = { variante_id: string; quantite: number; retiree: boolean; prix: PrixDemande };
type Ajout = { variante_id: string; quantite: number; nom: string; libelle: string | null; stock: number; prix_millimes: number };
type Chiffrage = {
  ok: boolean; raison?: string; enregistree?: boolean; total_change?: boolean;
  lignes?: LigneChiffree[]; code?: string | null; code_perdu?: { code: string | null; minimum_millimes: number } | null;
  sous_total_millimes?: number; frais_livraison_millimes?: number; remise_millimes?: number; total_millimes?: number; total_avant_millimes?: number;
};

const REFUS: Record<string, string> = {
  stock: "Pas assez de stock pour une des lignes : baissez la quantité ou choisissez une autre version.",
  facturee: "Sa facture est déjà faite : la modifier la rendrait fausse. Annulez la commande et ressaisissez-la.",
  devis: "Elle vient d'un devis accepté (prix et frais négociés) : la modifier les remettrait au tarif du jour. Annulez-la et ressaisissez-la.",
  ligne_retiree: "Un article de la commande n'est plus au catalogue : la modifier le ferait disparaître. Annulez-la et ressaisissez-la.",
  partie: "La commande est partie entre-temps : elle ne se modifie plus.",
  payee: "Payée en ligne : le montant reçu ne change pas. Annulez-la et ressaisissez-la si besoin.",
  code_remise: "Un code promo s'y applique : une commande n'a qu'une remise.",
  change: "La commande a changé entre-temps : rechargez la page, puis recommencez.",
  precommande: "Une ligne attend un arrivage : annulez-la et ressaisissez-la pour la changer.",
  vide: "Il faut garder au moins un article : pour tout retirer, annulez la commande.",
  remise: "La remise dépasse le prix des articles : baissez-la.",
  hors_zone: "Aucun tarif de livraison pour ce gouvernorat : laissez la livraison offerte, ou réglez ce tarif dans Livraison.",
  echange: "C'est un échange : pour changer la pièce, annulez l'échange, puis refaites-le.",
  role: "Modifier une commande revient à qui la confirme.",
  ajustement: "La remise et la livraison offerte sont réservées à la direction.",
  session: "Votre session a expiré : reconnectez-vous, puis recommencez.",
};

export function ModifierCommande({ slug, numero, lignes, ajustements = null, code = null, factureIci = null, peutAnnulerFacture = false }: {
  slug: string; numero: string; lignes: LigneModifiable[]; ajustements?: AjustementsLus | null; code?: CodeLu | null;
  /** La facture faite ici, en cours : elle s'annule par un avoir avant de corriger ; et qui lit peut-il le faire ? */
  factureIci?: string | null; peutAnnulerFacture?: boolean;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [choix, setChoix] = useState<Choix[]>(() => lignes.map((l) => ({ variante_id: l.variante_id, quantite: l.quantite, retiree: false, prix: "convenu" })));
  const [chiffrage, setChiffrage] = useState<Chiffrage | null>(null);
  const remiseLue = ajustements?.remise_millimes ? formateMontant(ajustements.remise_millimes) : "";
  const [remise, setRemise] = useState(remiseLue);
  const [offerte, setOfferte] = useState(ajustements?.livraison_offerte === true);
  const remiseMillimes = millimes(remise) ?? 0;
  const remiseIllisible = Number.isNaN(remiseMillimes);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Un article en plus : le catalogue de la saisie, chargé au premier « Ajouter un article ».
  const [ajouts, setAjouts] = useState<Ajout[]>([]);
  const [catalogue, setCatalogue] = useState<ProduitSaisie[] | null>(null);
  const [cherche, setCherche] = useState<string | null>(null);
  // Les codes-barres de la boutique : lus par la caméra (« Scanner ») ou tapés par une douchette dans la recherche.
  const references = useMemo(
    () => new Map((catalogue ?? []).flatMap((p) => p.variantes.map((v) => [v.sku.toUpperCase(), v.id] as const))),
    [catalogue],
  );
  const articleDuCode = useArticleDuCode(`/gestion/${slug}/produits/code`, references);
  const trouves = useMemo(() => {
    const q = (cherche ?? "").trim();
    if (!catalogue || q.length < 2) return [];
    // (un code-barres en entier : son article, en tête)
    return chercheVersions(catalogue, q, { duCode: articleDuCode(q), max: 6 }).map(({ produit: p, declinaison: v }) => ({ p, v }));
  }, [catalogue, cherche, articleDuCode]);
  // Scanner l'article à ajouter : son code-barres, sinon sa référence.
  const ajoutsLus = useRef<Ajout[]>(ajouts);
  useEffect(() => { ajoutsLus.current = ajouts; }, [ajouts]);
  const scanne = (code: string): Lecture => {
    if (!catalogue) return { ok: false, texte: "Le catalogue se charge : scannez de nouveau dans un instant." };
    const vid = articleDuCode(code);
    const p = vid ? catalogue.find((x) => x.variantes.some((v) => v.id === vid)) : undefined;
    const v = p?.variantes.find((x) => x.id === vid);
    if (!p || !v) return { ok: false, texte: `« ${code} » : aucun article ne porte ce code.` };
    const nomLu = `${p.nom}${v.libelle ? ` · ${v.libelle}` : ""}`;
    // Déjà dans la commande : sa quantité se change sur sa ligne, pas par un ajout en double.
    if (lignes.some((l) => l.choix.some((c) => c.variante_id === v.id))) return { ok: false, texte: `${nomLu} est déjà dans la commande : changez sa quantité sur sa ligne.` };
    const deja = ajoutsLus.current.find((x) => x.variante_id === v.id);
    const n = deja ? deja.quantite + 1 : Math.max(1, v.quantite_min);
    if (v.stock <= 0 || n > v.stock) return { ok: false, texte: v.stock <= 0 ? `${nomLu} : épuisé, pas ajouté.` : `${nomLu} : ${v.stock} en stock seulement.` };
    const suivants = deja
      ? ajoutsLus.current.map((x) => (x === deja ? { ...x, quantite: n } : x))
      : [...ajoutsLus.current, { variante_id: v.id, quantite: n, nom: p.nom, libelle: v.libelle, stock: v.stock, prix_millimes: v.prix_millimes }];
    ajoutsLus.current = suivants;
    setAjouts(suivants);
    setChiffrage(null);
    return { ok: true, texte: `${nomLu} : ${n} ajouté${n > 1 ? "s" : ""}` };
  };
  async function ouvrirRecherche() {
    setCherche("");
    if (catalogue) return;
    const r = await fetch(`/gestion/${slug}/commandes/nouvelle/catalogue`, { cache: "no-store" })
      .then((x) => x.json() as Promise<{ produits: ProduitSaisie[] }>).catch(() => ({ produits: [] }));
    setCatalogue(r.produits);
  }
  function ajoute(p: ProduitSaisie, v: ProduitSaisie["variantes"][number]) {
    setAjouts((a) => a.some((x) => x.variante_id === v.id)
      ? a.map((x) => (x.variante_id === v.id ? { ...x, quantite: x.quantite + 1 } : x))
      : [...a, { variante_id: v.id, quantite: Math.max(1, v.quantite_min), nom: p.nom, libelle: v.libelle, stock: v.stock, prix_millimes: v.prix_millimes }]);
    setCherche(null);
    setChiffrage(null);
    setMessage(null);
  }

  const change = (i: number, c: Partial<Choix>) => {
    // Le prix du jour coché ne tient que s'il se propose encore (une pièce de plus, puis de moins).
    setChoix((x) => x.map((v, j) => {
      if (j !== i) return v;
      const suivant = { ...v, ...c };
      return prixDeLaLigne(lignes[i], suivant).offre ? suivant : { ...suivant, prix: "convenu" };
    }));
    setChiffrage(null);
    setMessage(null);
  };
  const memePrix = !ajustements || (remiseMillimes === (ajustements.remise_millimes ?? 0) && offerte === (ajustements.livraison_offerte === true));
  const inchange = memePrix && ajouts.length === 0 && choix.every((c, i) => !c.retiree && c.prix === "convenu" && c.variante_id === lignes[i].variante_id && c.quantite === lignes[i].quantite);
  // Les lignes envoyées : celles gardées, chacune avec la sienne d'avant (elle en garde le prix), puis les ajouts.
  const envoyees: { ligne_id?: string; variante_id: string; quantite: number; prix?: PrixDemande }[] = [
    ...choix.flatMap((c, i) => (c.retiree ? [] : [{ ligne_id: lignes[i].ligne_id, variante_id: c.variante_id, quantite: c.quantite, prix: c.prix }])),
    ...ajouts.map((a) => ({ variante_id: a.variante_id, quantite: a.quantite })),
  ];

  async function envoyer(simuler: boolean) {
    setEnvoi(true);
    setMessage(null);
    const r = await fetch(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}/modifier`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ lignes: envoyees, simuler, total: chiffrage?.total_millimes ?? null,
        ...(ajustements ? { ajustements: { ...(ajustements.remise_millimes === null ? {} : { remise_millimes: String(remiseMillimes) }), ...(ajustements.livraison_offerte === null ? {} : { livraison_offerte: offerte }) } } : {}) }),
    }).then((x) => x.json() as Promise<Chiffrage>).catch(() => ({ ok: false, raison: "erreur" }) as Chiffrage);
    setEnvoi(false);
    if (!r.ok) {
      setChiffrage(null);
      setMessage(REFUS[r.raison ?? ""] ?? "La modification n'a pas abouti. Réessayez dans un instant.");
      return;
    }
    if (!simuler && r.enregistree) {
      // La fiche se relit au complet (lignes, total, journal), avec le « c'est fait » des autres gestes.
      setOuvert(false);
      setChiffrage(null);
      router.replace(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}?fait=modifiee`);
      return;
    }
    setChiffrage(r);
    if (!simuler && r.total_change) setMessage("Le total a changé entre-temps (un prix, le stock) : relisez-le, puis enregistrez.");
  }

  // Facturée ici : le chemin, à la place du bouton. (Chez SkanFact, la base refuse et REFUS le dit.)
  if (factureIci) return <p className="aide">{factureDAbord(factureIci, peutAnnulerFacture)}</p>;
  if (!ouvert) {
    return (
      <button type="button" className="btn btn-second btn-petit" onClick={() => setOuvert(true)}>
        <Icone nom="crayon" taille={14} /> {ajustements ? "Modifier les articles ou le prix" : "Modifier les articles"}
      </button>
    );
  }

  return (
    <div className="bo-modif" role="group" aria-labelledby="bo-modif-titre">
      <p id="bo-modif-titre" className="bo-modif-titre"><b>{ajustements ? "Modifier les articles ou le prix" : "Modifier les articles"}</b>, avant le départ du colis.</p>
      <ul className="bo-modif-lignes" role="list">
        {lignes.map((l, i) => {
          const c = choix[i];
          const v = l.choix.find((x) => x.variante_id === c.variante_id);
          const prix = prixDeLaLigne(l, c);
          return (
            <li key={`${l.variante_id}-${i}`} className="bo-modif-ligne" data-retiree={c.retiree ? "" : undefined}>
              <span className="bo-modif-nom">{l.produit}</span>
              {l.choix.length > 1 ? (
                <label className="bo-modif-champ">
                  <span className="sr-only">Version de {l.produit}</span>
                  <select className="entree" value={c.variante_id} disabled={c.retiree} onChange={(e) => change(i, { variante_id: e.target.value })}>
                    {l.choix.map((x) => (
                      <option key={x.variante_id} value={x.variante_id} disabled={x.disponible <= 0}>
                        {x.libelle} — {x.disponible > 0 ? `${x.disponible} en stock` : "épuisé"}
                      </option>
                    ))}
                  </select>
                </label>
              ) : <span className="text-petit discret">{v?.libelle ?? ""}</span>}
              <label className="bo-modif-champ bo-modif-qte">
                <span className="sr-only">Quantité de {l.produit}</span>
                <input className="entree" type="number" inputMode="numeric" min={1} max={Math.max(1, v?.disponible ?? 1)} value={c.quantite} disabled={c.retiree}
                  onChange={(e) => change(i, { quantite: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
              </label>
              <button type="button" className="btn-lien text-petit" onClick={() => change(i, { retiree: !c.retiree })}>
                {c.retiree ? "Garder" : "Retirer"}
              </button>
              {c.retiree ? null : (
                <div className="bo-modif-prix">
                  <span>{typographie(prix.dit)}</span>
                  {prix.offre ? (
                    <label className="opt">
                      <input type="checkbox" checked={c.prix === "jour"} onChange={(e) => change(i, { prix: e.target.checked ? "jour" : "convenu" })} />
                      {typographie(prix.offre)}
                    </label>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
        {ajouts.map((a, i) => (
          <li key={a.variante_id} className="bo-modif-ligne bo-modif-ajout">
            <span className="bo-modif-nom">{a.nom} <span className="ui-etat ui-etat-vert">ajouté</span></span>
            <span className="text-petit discret">{[a.libelle, `${formatePrix(a.prix_millimes)}, prix du jour`].filter(Boolean).join(" · ")}</span>
            <label className="bo-modif-champ bo-modif-qte">
              <span className="sr-only">Quantité de {a.nom}</span>
              <input className="entree" type="number" inputMode="numeric" min={1} max={Math.max(1, a.stock)} value={a.quantite}
                onChange={(e) => { const q = Math.max(1, Math.floor(Number(e.target.value) || 1)); setAjouts((x) => x.map((y, j) => (j === i ? { ...y, quantite: q } : y))); setChiffrage(null); }} />
            </label>
            <button type="button" className="btn-lien text-petit" onClick={() => { setAjouts((x) => x.filter((_, j) => j !== i)); setChiffrage(null); }}>Retirer</button>
          </li>
        ))}
      </ul>

      {cherche === null ? (
        <button type="button" className="btn btn-second btn-petit bo-modif-ajouter" onClick={() => void ouvrirRecherche()}>
          <Icone nom="plus" taille={14} /> Ajouter un article
        </button>
      ) : (
        <div className="bo-modif-recherche">
          <label htmlFor={`ajout-${numero}`} className="sr-only">Chercher l&apos;article à ajouter</label>
          <span className="bo-modif-recherche-ligne">
          <input id={`ajout-${numero}`} className="entree" type="search" autoFocus value={cherche} onChange={(e) => setCherche(e.target.value)}
                 onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (trouves[0]) ajoute(trouves[0].p, trouves[0].v); } if (e.key === "Escape") setCherche(null); }}
                 placeholder={catalogue ? "Nom, marque, référence ou code-barres" : "Chargement du catalogue…"} autoComplete="off" />
          <ScanCode onCode={scanne} continu libelle="Scanner" />
          </span>
          {trouves.length ? (
            <ul className="bo-modif-trouves" role="list">
              {trouves.map(({ p, v }) => (
                <li key={v.id}>
                  <button type="button" onClick={() => ajoute(p, v)} disabled={v.stock <= 0}>
                    <span>{p.nom}{v.libelle ? ` · ${v.libelle}` : ""}<span className="discret"> · {v.sku}{p.en_vitrine === false ? " · pas en vitrine" : ""}</span></span>
                    <span className="tabular-nums">{v.stock > 0 ? formatePrix(v.prix_millimes) : "épuisé"}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (cherche ?? "").trim().length >= 2 && catalogue ? <p className="discret text-petit">Aucun article ne correspond.</p> : null}
          <button type="button" className="btn-lien text-petit" onClick={() => setCherche(null)}>Fermer la recherche</button>
        </div>
      )}

      {ajustements ? (
        <div className="sc-grille sc-ajustements">
          {ajustements.remise_millimes === null ? null : <div className="champ">
            <label htmlFor={`remise-${numero}`}>Remise accordée <span className="facultatif">(TND)</span></label>
            <input id={`remise-${numero}`} inputMode="decimal" autoComplete="off" placeholder="0,000" value={remise}
                   aria-invalid={remiseIllisible || undefined} aria-describedby={`remise-aide-${numero}`}
                   onChange={(e) => { setRemise(e.target.value); setChiffrage(null); setMessage(null); }} />
            <p id={`remise-aide-${numero}`} className={remiseIllisible ? "sc-erreur-champ" : "aide"}>
              {remiseIllisible ? "Un montant en dinars, par exemple 10 ou 9,500." : "Retirée du prix des articles."}
            </p>
          </div>}
          {ajustements.livraison_offerte === null ? null : (
            <label className="opt sc-offerte">
              <input type="checkbox" checked={offerte} onChange={(e) => { setOfferte(e.target.checked); setChiffrage(null); setMessage(null); }} />
              Livraison offerte
            </label>
          )}
        </div>
      ) : null}

      {code ? <p className="aide">{typographie(code.avoir ? `Réglée en partie avec l'avoir ${code.code} : ce qu'il couvre suit le nouveau total.` : code.livraison ? `Le code ${code.code} offre la livraison : elle le reste.` : `La remise du code ${code.code} se recompte sur les nouveaux articles.`)}</p> : null}

      {message ? <p className="bo-modif-refus" role="alert">{message}</p> : null}
      {chiffrage?.ok && chiffrage.lignes?.length ? (
        <ul className="bo-modif-chiffrees" role="list" aria-label="Le prix de chaque article">
          {chiffrage.lignes.map((l, i) => (
            <li key={i}>
              <span>{enNombre(l.quantite)} × {l.produit}{l.libelle ? ` (${l.libelle})` : ""}<span className="text-petit discret">{typographie(origineDuPrix(l))}</span></span>
              <span className="tabular-nums">{formatePrix(l.total_ligne_millimes)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {chiffrage?.ok && chiffrage.code_perdu ? <p className="bo-modif-refus" role="status">{typographie(codePerdu(chiffrage.code_perdu))}</p> : null}
      {chiffrage?.ok ? (
        <dl className="bo-modif-total liste-def" aria-live="polite">
          <div><dt>Sous-total</dt><dd>{formatePrix(chiffrage.sous_total_millimes ?? 0)}</dd></div>
          <div><dt>Livraison</dt><dd>{chiffrage.frais_livraison_millimes ? formatePrix(chiffrage.frais_livraison_millimes) : "Offerte"}</dd></div>
          {chiffrage.remise_millimes ? <div><dt>{chiffrage.code ? `${code?.avoir ? "Avoir" : "Code"} ${chiffrage.code}` : "Remise"}</dt><dd>−{formatePrix(chiffrage.remise_millimes)}</dd></div> : null}
          <div className="bo-total">
            <dt>Nouveau total</dt>
            <dd>
              {chiffrage.total_avant_millimes === chiffrage.total_millimes
                ? <><b>{formatePrix(chiffrage.total_millimes ?? 0)}</b> <span className="discret">· inchangé</span></>
                : <><s className="discret">{formatePrix(chiffrage.total_avant_millimes ?? 0)}</s> → <b>{formatePrix(chiffrage.total_millimes ?? 0)}</b></>}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="bo-modif-actions">
        {chiffrage?.ok ? (
          <button type="button" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined} onClick={() => void envoyer(false)}>
            <Icone nom="coche" taille={16} /> Enregistrer la modification
          </button>
        ) : (
          <button type="button" className="btn btn-primaire" disabled={envoi || inchange || remiseIllisible || envoyees.length === 0} aria-busy={envoi || undefined} onClick={() => void envoyer(true)}>
            Voir le nouveau total
          </button>
        )}
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setChiffrage(null); setMessage(null);
          setChoix(lignes.map((l) => ({ variante_id: l.variante_id, quantite: l.quantite, retiree: false, prix: "convenu" }))); setAjouts([]); setCherche(null);
          setRemise(remiseLue); setOfferte(ajustements?.livraison_offerte === true); }}>Annuler</button>
      </div>
      {envoyees.length === 0 ? <p className="aide">Il faut garder au moins un article : pour tout retirer, annulez la commande.</p> : null}
    </div>
  );
}
