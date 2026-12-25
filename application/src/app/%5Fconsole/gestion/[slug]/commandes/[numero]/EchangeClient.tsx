"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { ChoixPayePar } from "@/components/console/ChoixPayePar";
import { useArticleDuCode } from "@/components/console/CodesBarres";
import { DepartLivraison } from "@/components/console/DepartLivraison";
import { direDepart } from "@/lib/gestion/lieux";
import { ScanCode, type Lecture } from "@/components/console/ScanCode";
import type { ChiffreEchange, EtatEchange } from "@/lib/gestion/echange";
import { compteDuRendu, libelleRendre, modesDeRendre } from "@/lib/gestion/rendre";
import { ouAilleurs, vueDuMagasin, type ProduitSaisie } from "@/lib/gestion/saisie";
import { chercheVersions } from "@/lib/gestion/recherche-articles";
import { enTete } from "@/lib/gestion/libelles";
import { chiffresLatins } from "@/lib/chiffres";
import { formatePrix } from "@/lib/prix";
import { RAISONS_RETOUR } from "@/lib/gestion/retours";
import { PhraseDuCompte } from "@/components/console/CompteRendu";
import { direReglement } from "@/lib/reglement";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   ÉCHANGER UNE PIÈCE — sur une commande livrée : ce que le client rend, et
   CONTRE QUOI (alpha, nadia N066 : la pièce donnée restait en stock, rien
   n'était à préparer, l'écart de prix ne se comptait pas). Les autres
   versions du même article d'abord ; sinon, tout le catalogue.
   L'écart se chiffre à chaque choix (route …/echange, sans rien écrire) ;
   « Enregistrer » écrit à l'écart vu, puis ouvre la commande d'échange : la
   nouvelle pièce y est réservée, à préparer ou déjà remise.
   ========================================================================== */

export type LigneEchangeable = { ligne_id: string; nom: string; libelle: string | null; reste: number; en_catalogue: boolean };
type Rendue = { quantite: number; remettre: boolean };
type Contre = { variante_id: string; quantite: number; nom: string; libelle: string | null; stock: number };
type Mode = "place" | "envoi" | "retrait";
/** Ce que le client a demandé depuis son compte : la pièce, et la version voulue. `defaut` : venu d'une demande de SAV, la même pièce, neuve. */
export type SouhaitEchange = { ligne_id: string; variante_id: string | null; quantite: number; defaut?: boolean } | null;

const uneCle = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-echange`);

export function EchangeClient({ slug, numero, lignes, etat, prenom, sansNumero = false, souhait = null, ouvertDOffice = false }: {
  slug: string; numero: string; lignes: LigneEchangeable[]; etat: EtatEchange; prenom: string; souhait?: SouhaitEchange; ouvertDOffice?: boolean;
  /** Vendue au comptoir sans numéro : à retirer, la pièce attendrait un client que personne ne peut prévenir (alpha, Mourad N104). */
  sansNumero?: boolean;
}) {
  // Il règle plus tard : l'écart se déduit de ce qu'il doit, on ne rend que le reste, et de l'argent reçu.
  const doit = etat.rendre ?? null;
  const du = doit?.du_millimes ?? 0;
  const router = useRouter();
  const [ouvert, setOuvert] = useState(ouvertDOffice);
  const [rendues, setRendues] = useState<Record<string, Rendue>>(() => Object.fromEntries(lignes.map((l) => [l.ligne_id, {
    quantite: souhait ? (souhait.ligne_id === l.ligne_id ? Math.min(l.reste, souhait.quantite) : 0) : lignes.length === 1 ? 1 : 0, remettre: l.en_catalogue,
  }])));
  const [contre, setContre] = useState<Contre[]>([]);
  const [raison, setRaison] = useState(souhait ? (souhait.defaut ? "defaut" : "taille") : "");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<Mode>(etat.envoi ? "envoi" : "place");
  const [piece, setPiece] = useState<"la" | "livreur" | "garde">("livreur");
  const [frais, setFrais] = useState(false);
  const [cadeau, setCadeau] = useState(false);
  const [rendreMode, setRendreMode] = useState("");
  const [lieu, setLieu] = useState(etat.lieu ?? "");
  // Envoyée au client, elle part du lieu qui l'a, pas de celui d'où était partie la première (alpha, Mourad N094).
  const [depart, setDepart] = useState("");
  const [qui, setQui] = useState({ nom: "", telephone: "", refuse: false });
  const [chiffre, setChiffre] = useState<ChiffreEchange | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [catalogue, setCatalogue] = useState<ProduitSaisie[] | null>(null);
  const [cherche, setCherche] = useState<string | null>(null);
  const boite = useRef<HTMLDivElement>(null);
  // « Enregistrez l'échange », « Échangez-la », un lien du SAV : le formulaire s'ouvre, sans un second geste (bêta, Slim S024).
  useEffect(() => {
    const ouvre = () => { setOuvert(true); window.requestAnimationFrame(() => boite.current?.scrollIntoView({ block: "start" })); };
    if (window.location.hash === "#echange") ouvre();
    const clic = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('a[href$="#echange"]')) ouvre(); };
    document.addEventListener("click", clic);
    return () => document.removeEventListener("click", clic);
  }, []);
  // Une clé par échange voulu : renvoyé tel quel (double clic, réseau coupé), il ne s'enregistre qu'une fois.
  const cle = useRef<string | null>(null);

  // Le catalogue de la saisie, à l'ouverture ; le souhait du client y est déjà choisi.
  useEffect(() => {
    if (!ouvert || catalogue) return;
    let vivant = true;
    void fetch(`/gestion/${slug}/commandes/nouvelle/catalogue`, { cache: "no-store" })
      .then((x) => x.json() as Promise<{ produits: ProduitSaisie[] }>).catch(() => ({ produits: [] as ProduitSaisie[] }))
      .then((r) => {
        if (!vivant) return;
        setCatalogue(r.produits);
        const p = souhait?.variante_id ? r.produits.find((x) => x.variantes.some((v) => v.id === souhait.variante_id)) : undefined;
        const v = p?.variantes.find((x) => x.id === souhait?.variante_id);
        if (p && v && v.stock > 0) setContre((c) => (c.length ? c : [{ variante_id: v.id, quantite: souhait?.quantite ?? 1, nom: p.nom, libelle: v.libelle, stock: v.stock }]));
      });
    return () => { vivant = false; };
  }, [ouvert, catalogue, slug, souhait]);

  const change = () => { cle.current = null; setMessage(null); };
  // Sur place, on ne donne que ce que CE magasin a (alpha, Mourad N079) : « 3 ici », ou « pas ici : 40 à Magasin Sfax ».
  const tousLesLieux = etat.tous_les_lieux ?? [];
  const enStock = (v: ProduitSaisie["variantes"][number]): string => {
    if (mode !== "place" || tousLesLieux.length < 2) return `${v.stock} en stock`;
    const m = vueDuMagasin(tousLesLieux, v.par_lieu, lieu || (etat.ici ?? ""));
    return m.ici > 0 ? `${m.ici} ici` : `pas ici : ${ouAilleurs(m.ailleurs)}`;
  };
  const choisies = lignes.filter((l) => (rendues[l.ligne_id]?.quantite ?? 0) > 0);
  // Les autres versions des articles rendus : ce qu'on donne neuf fois sur dix.
  const memes = useMemo(() => {
    const produits = new Set(etat.pieces.filter((p) => (rendues[p.ligne_id]?.quantite ?? 0) > 0).map((p) => p.produit_id));
    return (catalogue ?? []).filter((p) => produits.has(p.id));
  }, [catalogue, etat.pieces, rendues]);
  // La même pièce, neuve : ce qu'on envoie quand la première est arrivée cassée (bêta, Slim S012).
  const neuves = useMemo(() => {
    const rendus = new Set(etat.pieces.filter((p) => (rendues[p.ligne_id]?.quantite ?? 0) > 0).map((p) => p.variante_id));
    return memes.flatMap((p) => p.variantes.filter((v) => rendus.has(v.id)).map((v) => ({ p, v })));
  }, [memes, etat.pieces, rendues]);
  const references = useMemo(() => new Map((catalogue ?? []).flatMap((p) => p.variantes.map((v) => [v.sku.toUpperCase(), v.id] as const))), [catalogue]);
  const articleDuCode = useArticleDuCode(`/gestion/${slug}/produits/code`, references);
  const trouves = useMemo(() => {
    const q = (cherche ?? "").trim();
    if (!catalogue || q.length < 2) return [];
    return chercheVersions(catalogue, q, { duCode: articleDuCode(q), max: 6 }).map(({ produit: p, declinaison: v }) => ({ p, v }));
  }, [catalogue, cherche, articleDuCode]);

  function donne(p: ProduitSaisie, v: ProduitSaisie["variantes"][number], quantite = 1) {
    change();
    setContre((c) => (c.some((x) => x.variante_id === v.id) ? c : [...c, { variante_id: v.id, quantite, nom: p.nom, libelle: v.libelle, stock: v.stock }]));
    setCherche(null);
  }
  const scanne = (code: string): Lecture => {
    const id = articleDuCode(code);
    const p = catalogue?.find((x) => x.variantes.some((v) => v.id === id));
    const v = p?.variantes.find((x) => x.id === id);
    if (!p || !v) return { ok: false, texte: `« ${code} » : aucun article ne porte ce code.` };
    const nom = `${p.nom}${v.libelle ? ` · ${v.libelle}` : ""}`;
    if (v.stock <= 0) return { ok: false, texte: `${nom} : épuisé.` };
    donne(p, v);
    return { ok: true, texte: `${nom} : choisi` };
  };

  const corps = useMemo(() => ({
    rendues: Object.entries(rendues).filter(([, r]) => r.quantite > 0).map(([ligne_id, r]) => ({ ligne_id, ...r })),
    contre: contre.map(({ variante_id, quantite }) => ({ variante_id, quantite })),
    remise: { mode, piece: mode === "place" ? "la" : piece, frais: mode === "envoi" && frais, ...((mode === "envoi" ? depart : lieu) ? { lieu: mode === "envoi" ? depart : lieu } : {}) },
    ecart: { cadeau, mode: rendreMode },
  }), [rendues, contre, mode, piece, frais, lieu, depart, cadeau, rendreMode]);
  /** Cassée, il ne la rend pas : on remplace, sans rien reprendre. */
  const gardee = mode !== "place" && piece === "garde";
  const complet = corps.rendues.length > 0 && corps.contre.length > 0;
  const enPartie = JSON.stringify([corps.rendues, corps.contre, corps.remise, cadeau]);

  // L'écart suit chaque choix, sans bouton « calculer ».
  useEffect(() => {
    if (!ouvert || !complet) return;
    const arret = new AbortController();
    const t = window.setTimeout(() => {
      void fetch(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}/echange`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: arret.signal, body: JSON.stringify({ ...corps, simuler: true }),
      }).then((x) => x.json() as Promise<ChiffreEchange & { message?: string }>).then((r) => {
        setChiffre(r.ok ? r : null);
        if (!r.ok) setMessage(r.message ?? null);
      }).catch(() => { /* remplacé par un choix plus récent, ou réseau coupé : l'enregistrement redira l'écart */ });
    }, 200);
    return () => { window.clearTimeout(t); arret.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le contenu (enPartie), pas l'identité de `corps`
  }, [ouvert, complet, enPartie, slug, numero]);
  const vu = complet ? chiffre : null;
  const partDe = mode === "envoi" && vu?.complet && vu.depart && (vu.lieux?.length ?? 0) > 1 ? direDepart(vu.depart, vu.lieux!, depart) : null;
  const aRendre = vu?.a_rendre_millimes ?? 0;
  // Remis sur place, l'écart se paie maintenant : par quel moyen se demande, comme en vendant au comptoir (alpha, Mourad N086).
  const paieIci = mode === "place" && !etat.reglement && (vu?.a_encaisser_millimes ?? 0) > 0;
  const rendreChoix = modesDeRendre(doit, aRendre);
  // Un seul choix possible (déduit) : il est fait.
  const rendu = rendreMode === "aucun" || rendreChoix.some((m) => m === rendreMode) ? rendreMode : rendreChoix.length === 1 ? rendreChoix[0] : "";
  const compte = rendu === "aucun" ? null : compteDuRendu(doit, aRendre, numero);
  const aDeduire = rendu === "aucun" ? 0 : Math.min(aRendre, du);

  /** Le moyen choisi, et sa référence : lus dans le formulaire, comme à la vente. */
  const payeIci = () => {
    if (!paieIci) return {};
    const lu = (sel: string) => boite.current?.querySelector<HTMLInputElement>(sel)?.value ?? null;
    return { paye_par: lu("input[name=paye_par]:checked"), paye_reference: lu("input[name=paye_reference]") };
  };

  const aPrevenir = sansNumero && mode === "retrait";

  async function enregistrer() {
    if (envoi) return;
    if (!corps.rendues.length) { setMessage("Indiquez au moins une pièce qui revient."); return; }
    if (!corps.contre.length) { setMessage("Choisissez la pièce donnée à la place."); return; }
    if (!raison) { setMessage("Dites pourquoi la pièce revient."); return; }
    if (partDe?.demande) { setMessage("Aucun lieu n'a tout : dites d'où part la nouvelle pièce."); return; }
    if (vu && vu.a_rendre_millimes > 0 && !rendu) { setMessage(compte?.refuse ? compte.texte : "Dites comment vous rendez l'écart au client."); return; }
    if (aPrevenir && !qui.refuse && !qui.nom.trim()) { setMessage("Dites à quel nom garder la pièce."); return; }
    if (aPrevenir && !qui.refuse && !qui.telephone.trim()) { setMessage("Demandez-lui un numéro, pour le prévenir quand elle est prête."); return; }
    setEnvoi(true);
    setMessage(null);
    cle.current ??= uneCle();
    const r = await fetch(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}/echange`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...corps, ...(aPrevenir ? { remise: { ...corps.remise, nom: qui.nom, telephone: qui.telephone, sans_numero: qui.refuse } } : {}), ecart: { cadeau, mode: rendu, ...payeIci() }, cle: cle.current, raison, note, simuler: false, a_encaisser: vu?.a_encaisser_millimes ?? null, a_rendre: vu?.a_rendre_millimes ?? null }),
    }).then((x) => x.json() as Promise<ChiffreEchange & { message?: string }>)
      .catch(() => ({ ok: false, message: "La connexion a coupé. Réessayez : un échange déjà enregistré ne le sera pas deux fois." }) as ChiffreEchange & { message?: string });
    if (r.ok && r.enregistre && r.numero) {
      router.push(`/gestion/${slug}/commandes/${encodeURIComponent(r.numero)}?fait=${mode === "place" ? "echange-remis" : "echange"}`);
      return;
    }
    setEnvoi(false);
    if (r.ok && r.change) {
      setChiffre(r);
      setMessage("L'écart de prix a changé entre-temps : relisez-le, puis enregistrez.");
    } else setMessage(r.message ?? "L'échange n'a pas pu être enregistré. Réessayez dans un instant.");
  }

  if (!ouvert) {
    return (
      <button type="button" className="btn btn-second bo-echange-ouvrir" id="echange" onClick={() => setOuvert(true)}>
        <Icone nom="echange" taille={15} /> Échanger une pièce
      </button>
    );
  }

  const ecart = vu ? vu.sous_total_millimes - vu.credit_millimes : 0;
  return (
    <div className="bo-echange" id="echange" ref={boite} role="group" aria-labelledby="bo-echange-titre">
      <p id="bo-echange-titre" className="bo-echange-titre"><b>Échanger une pièce</b></p>

      <fieldset className="bo-echange-bloc">
        <legend>{gardee ? "À remplacer" : `${enTete(prenom)} rend`}</legend>
        <ul className="bo-retour-lignes" role="list">
          {lignes.map((l) => {
            const r = rendues[l.ligne_id];
            return (
              <li key={l.ligne_id}>
                <span className="bo-retour-nom"><b>{l.nom}{l.libelle ? ` · ${l.libelle}` : ""}</b><span className="discret">{l.reste} chez le client</span></span>
                <label className="bo-retour-qte">
                  <span>{gardee ? "Remplacée" : "Revient"}</span>
                  <input type="number" inputMode="numeric" min={0} max={l.reste} value={r.quantite} aria-label={`Pièces rendues : ${l.nom}`}
                    onChange={(e) => { change(); const q = Math.min(l.reste, Math.max(0, Math.floor(Number(e.target.value) || 0))); setRendues((x) => ({ ...x, [l.ligne_id]: { ...x[l.ligne_id], quantite: q } })); }} />
                </label>
                {mode === "place" || piece === "la" ? (
                  <label className="bo-retour-vente" title={l.en_catalogue ? undefined : "Sa fiche a été supprimée : la pièce ne peut plus être remise en vente"}>
                    <input type="checkbox" checked={r.remettre} disabled={!l.en_catalogue} onChange={(e) => { change(); const v = e.target.checked; setRendues((x) => ({ ...x, [l.ligne_id]: { ...x[l.ligne_id], remettre: v } })); }} /> remettre en vente
                  </label>
                ) : null}
              </li>
            );
          })}
        </ul>
        <label className="champ">
          <span>Pourquoi</span>
          <select className="entree" value={raison} onChange={(e) => { change(); setRaison(e.target.value); }}>
            <option value="" disabled>Choisir un motif…</option>
            {RAISONS_RETOUR.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset className="bo-echange-bloc">
        <legend>Contre</legend>
        {contre.length ? (
          <ul className="bo-echange-contre" role="list">
            {contre.map((c) => {
              const l = vu?.nouvelles.find((x) => x.variante_id === c.variante_id);
              return (
                <li key={c.variante_id}>
                  <span className="bo-retour-nom">
                    <b>{c.nom}{c.libelle ? ` · ${c.libelle}` : ""}</b>
                    <span className="discret">{l && !l.disponible ? <span className="bo-echange-manque">{l.ou ? `pas ici (${l.ou})` : `il n'en reste que ${l.stock}`}</span> : l ? formatePrix(l.total_ligne_millimes) : `${c.stock} en stock`}</span>
                  </span>
                  <label className="bo-retour-qte">
                    <span>Donnée{c.quantite > 1 ? "s" : ""}</span>
                    <input type="number" inputMode="numeric" min={1} max={999} value={c.quantite} aria-label={`Pièces données : ${c.nom}`}
                      onChange={(e) => { change(); const q = Math.min(999, Math.max(1, Math.floor(Number(e.target.value) || 1))); setContre((x) => x.map((y) => (y.variante_id === c.variante_id ? { ...y, quantite: q } : y))); }} />
                  </label>
                  <button type="button" className="btn-lien text-petit" aria-label={`Retirer ${c.nom}`} onClick={() => { change(); setContre((x) => x.filter((y) => y.variante_id !== c.variante_id)); }}>Retirer</button>
                </li>
              );
            })}
          </ul>
        ) : null}
        {!catalogue ? <p className="discret text-petit" role="status">Chargement des articles…</p> : choisies.length === 0 ? <p className="discret text-petit">Dites d&apos;abord ce qui revient.</p> : null}
        {neuves.filter(({ v }) => !contre.some((c) => c.variante_id === v.id)).map(({ p, v }) => (
          <button key={v.id} type="button" className="btn btn-second btn-petit bo-modif-ajouter" disabled={v.stock <= 0}
            onClick={() => donne(p, v, choisies.filter((l) => etat.pieces.some((x) => x.ligne_id === l.ligne_id && x.variante_id === v.id)).reduce((s, l) => s + rendues[l.ligne_id].quantite, 0) || 1)}>
            <Icone nom="colis" taille={14} /> La même, neuve{neuves.length > 1 ? ` : ${p.nom}${v.libelle ? ` · ${v.libelle}` : ""}` : ""} <span className="discret">({v.stock > 0 ? enStock(v) : "épuisée"})</span>
          </button>
        ))}
        {memes.map((p) => (p.variantes.length > 1 ? (
          <label key={p.id} className="champ">
            <span>{p.nom} : une autre version</span>
            <select className="entree" value="" onChange={(e) => { const v = p.variantes.find((x) => x.id === e.target.value); if (v) donne(p, v); }}>
              <option value="">Choisir…</option>
              {p.variantes.filter((v) => !neuves.some((n) => n.v.id === v.id)).map((v) => (
                <option key={v.id} value={v.id} disabled={v.stock <= 0}>{v.libelle ?? v.sku} : {v.stock > 0 ? enStock(v) : "épuisé"}</option>
              ))}
            </select>
          </label>
        ) : null))}
        {catalogue ? (cherche === null ? (
          <button type="button" className="btn btn-second btn-petit bo-modif-ajouter" onClick={() => setCherche("")}><Icone nom="recherche" taille={14} /> Un autre article</button>
        ) : (
          <div className="bo-modif-recherche">
            <label htmlFor={`echange-${numero}`} className="sr-only">Chercher l&apos;article donné à la place</label>
            <span className="bo-modif-recherche-ligne">
              <input id={`echange-${numero}`} className="entree" type="search" autoFocus value={cherche} autoComplete="off" placeholder="Nom, marque, référence ou code-barres"
                onChange={(e) => setCherche(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = trouves.find(({ v }) => v.stock > 0); if (t) donne(t.p, t.v); } if (e.key === "Escape") setCherche(null); }} />
              <ScanCode onCode={scanne} libelle="Scanner" />
            </span>
            {trouves.length ? (
              <ul className="bo-modif-trouves" role="list">
                {trouves.map(({ p, v }) => (
                  <li key={v.id}>
                    <button type="button" onClick={() => donne(p, v)} disabled={v.stock <= 0}>
                      <span>{p.nom}{v.libelle ? ` · ${v.libelle}` : ""}<span className="discret"> · {v.sku}{p.en_vitrine === false ? " · pas en vitrine" : ""}{v.stock > 0 && mode === "place" && tousLesLieux.length > 1 ? ` · ${enStock(v)}` : ""}</span></span>
                      <span className="tabular-nums">{v.stock > 0 ? formatePrix(v.prix_millimes) : "épuisé"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : cherche.trim().length >= 2 ? <p className="discret text-petit">Aucun article ne correspond.</p> : null}
            <button type="button" className="btn-lien text-petit" onClick={() => setCherche(null)}>Fermer la recherche</button>
          </div>
        )) : null}
      </fieldset>

      <fieldset className="bo-echange-bloc">
        <legend>La nouvelle pièce</legend>
        <div className="bo-echange-choix">
          {etat.envoi ? <label><input type="radio" name="echange-mode" checked={mode === "envoi"} onChange={() => { change(); setMode("envoi"); }} /> <span><b>Part chez le client</b> : un colis à préparer, avec son bordereau</span></label> : null}
          <label><input type="radio" name="echange-mode" checked={mode === "place"} onChange={() => { change(); setMode("place"); }} /> <span><b>Remise sur place</b> : le client est là, il repart avec</span></label>
          {etat.retrait ? <label><input type="radio" name="echange-mode" checked={mode === "retrait"} onChange={() => { change(); setMode("retrait"); }} /> <span><b>À retirer au magasin</b> : le client viendra la chercher</span></label> : null}
        </div>
        {mode === "envoi" ? <label className="bo-echange-case"><input type="checkbox" checked={frais} onChange={(e) => { change(); setFrais(e.target.checked); }} /> Le client paie cette livraison{vu && vu.livraison_millimes > 0 ? ` (${formatePrix(vu.livraison_millimes)})` : ""}</label> : null}
        {mode === "envoi" ? (partDe ? <DepartLivraison id={`depart-${numero}`} depart={vu!.depart!} lieux={vu!.lieux!} choisi={depart} onChoix={(l) => { change(); setDepart(l); }} /> : null)
          : (mode === "retrait" ? etat.magasins : etat.lieux)?.length ? (
          <label className="champ">
            <span>{mode === "retrait" ? "Magasin" : "Vous êtes à"}</span>
            <select className="entree" value={lieu} onChange={(e) => { change(); setLieu(e.target.value); }}>
              <option value="">Choisir…</option>
              {(mode === "retrait" ? etat.magasins! : etat.lieux!).map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
            </select>
          </label>
        ) : null}
        {aPrevenir ? (
          <div className="bo-echange-qui" role="group" aria-label="Qui prévenir">
            <p className="aide">Il n&apos;a laissé aucun numéro : demandez-le-lui, pour le prévenir quand elle est prête.</p>
            {qui.refuse ? null : (
              <div className="bo-adresse-champs">
                <div className="champ">
                  <label htmlFor="echange-nom">Son nom</label>
                  <input id="echange-nom" className="entree" value={qui.nom} maxLength={80} autoComplete="off" onChange={(e) => { change(); setQui({ ...qui, nom: e.target.value }); }} />
                </div>
                <div className="champ">
                  <label htmlFor="echange-telephone">Son numéro</label>
                  <input id="echange-telephone" className="entree" type="tel" inputMode="tel" value={qui.telephone} maxLength={20} autoComplete="off" placeholder="20 123 456" onChange={(e) => { change(); setQui({ ...qui, telephone: chiffresLatins(e.target.value) }); }} />
                </div>
              </div>
            )}
            <label className="bo-echange-case"><input type="checkbox" checked={qui.refuse} onChange={(e) => { change(); setQui({ ...qui, refuse: e.target.checked }); }} /> Il n&apos;en donne pas : il repassera de lui-même</label>
          </div>
        ) : null}
      </fieldset>

      {mode !== "place" ? (
        <fieldset className="bo-echange-bloc">
          <legend>L&apos;ancienne pièce</legend>
          <div className="bo-echange-choix">
            <label><input type="radio" name="echange-piece" checked={piece === "livreur"} onChange={() => { change(); setPiece("livreur"); }} /> <span><b>{mode === "envoi" ? "Le livreur la reprend en livrant" : "Le client la rapporte en venant"}</b> : elle entrera en stock à son retour</span></label>
            <label><input type="radio" name="echange-piece" checked={piece === "la"} onChange={() => { change(); setPiece("la"); }} /> <span><b>Elle est déjà chez vous</b></span></label>
            <label><input type="radio" name="echange-piece" checked={piece === "garde"} onChange={() => { change(); setPiece("garde"); }} /> <span><b>{enTete(prenom)} la garde, ou la jette</b> : rien à reprendre, rien ne revient en stock</span></label>
          </div>
        </fieldset>
      ) : null}

      {vu ? (
        <div className="bo-echange-ecart" aria-live="polite">
          <dl className="liste-def">
            <div><dt>Pièce{vu.nouvelles.length > 1 ? "s" : ""} donnée{vu.nouvelles.length > 1 ? "s" : ""}</dt><dd>{formatePrix(vu.sous_total_millimes)}</dd></div>
            <div><dt>{du > 0 ? "Prix de l'ancienne" : "Déjà payé pour l'ancienne"}</dt><dd>−{formatePrix(vu.credit_millimes)}</dd></div>
            {vu.offert_millimes > 0 ? <div><dt>Écart offert</dt><dd>−{formatePrix(vu.offert_millimes)}</dd></div> : null}
            {vu.livraison_millimes > 0 ? <div><dt>Livraison</dt><dd>{formatePrix(vu.livraison_millimes)}</dd></div> : null}
            {aDeduire > 0 && aRendre > aDeduire ? <div><dt>À déduire de ce qu&apos;il doit</dt><dd>{formatePrix(aDeduire)}</dd></div> : null}
            <div className="bo-total">
              <dt>{aRendre > aDeduire ? "À rendre au client" : aRendre > 0 ? "À déduire de ce qu'il doit" : etat.reglement ? "À régler plus tard" : "À encaisser"}</dt>
              <dd><b>{aRendre > 0 ? formatePrix(aRendre > aDeduire ? aRendre - aDeduire : aDeduire) : vu.a_encaisser_millimes > 0 ? formatePrix(vu.a_encaisser_millimes) : "Rien"}</b></dd>
            </div>
          </dl>
          {vu.nouvelles.some((n) => n.meme_article) ? <p className="aide">Le même article : seule la différence entre les deux versions compte, pas une promotion passée.</p> : null}
          {vu.a_encaisser_millimes > 0 && etat.reglement ? <p className="aide">{typographie(`Comme ses commandes : ${direReglement(etat.reglement)}. Ne lui demandez rien en la remettant.`)}</p> : null}
          {ecart > 0 && etat.direction ? <label className="bo-echange-case"><input type="checkbox" checked={cadeau} onChange={(e) => { change(); setCadeau(e.target.checked); }} /> Faire cadeau de l&apos;écart ({formatePrix(ecart)})</label> : null}
          {paieIci ? <ChoixPayePar legende="Il paie l'écart" /> : null}
          {vu.a_rendre_millimes > 0 ? (
            <div className="champ">
              <label htmlFor="echange-rendu">Rendu comment</label>
              <select id="echange-rendu" className="entree" value={rendu} onChange={(e) => { change(); setRendreMode(e.target.value); }}>
                <option value="" disabled>Choisir…</option>
                {rendreChoix.map((m) => (
                  <option key={m} value={m}>{libelleRendre(doit, m, { especes: "En espèces", carte: "Sur sa carte", virement: "Par virement", avoir: "En avoir : un code à donner au client" })}{m === "especes" && mode === "envoi" ? ", par le livreur" : ""}</option>
                ))}
                <option value="aucun">Le client laisse la différence</option>
              </select>
              <PhraseDuCompte c={compte} />
              {mode === "envoi" && rendu === "especes" ? <p className="aide">Le bordereau et la tournée le lui disent ; ces {formatePrix(aRendre - aDeduire)} se déduisent de ce qu&apos;il vous doit.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <label className="champ">
        <span>Note <span className="facultatif">(facultatif)</span></span>
        <input className="entree" value={note} maxLength={300} placeholder="Trop petit, elle préfère le 38" onChange={(e) => { change(); setNote(e.target.value); }} />
      </label>
      {vu?.nouvelles.some((n) => n.ou) ? <p className="aide">Le client repart avec la pièce : il faut qu&apos;elle soit ici. {etat.retrait ? "Choisissez « À retirer au magasin », ou transférez-la d'abord." : "Transférez-la d'abord, depuis Stock."}</p> : null}
      {message ? <p className="bo-modif-refus" role="alert">{message}</p> : null}
      <div className="bo-modif-actions">
        <button type="button" className="btn btn-primaire" disabled={envoi || !complet || (vu !== null && !vu.complet)} aria-busy={envoi || undefined} onClick={() => void enregistrer()}>
          <Icone nom="coche" taille={16} /> Enregistrer l&apos;échange
        </button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setMessage(null); }}>Fermer</button>
      </div>
    </div>
  );
}
