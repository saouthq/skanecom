"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Icone } from "@/components/console/Icone";
import { ZoneTexte } from "@/components/console/ZoneTexte";
import { ChampsGoogle } from "@/components/console/ChampsGoogle";
import { preparerPhoto } from "@/lib/console/photo-navigateur";
import { REGLES } from "@/lib/console/images-marque";
import { urlFichier } from "@/lib/photos";
import { slugDe } from "@/lib/pages-forme";
import { caracteres } from "@/lib/caracteres";
import {
  LIMITES_CONSEIL, conseilNeuf, memesConseils, problemesConseil, resumeGoogle,
  type ChampConseil, type ChoixProduit, type ChoixRayon, type ConseilEditeur, type ContenuConseil,
} from "@/lib/gestion/conseils";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LES CONSEILS, DANS L'ÉDITEUR DE LA VITRINE (migration …_conseils) — la
   liste (en ligne ou non, changés ou non), l'écriture d'un conseil, le
   conseil lui-même à côté dans l'aperçu, et le réglage qui les met au menu.

   Comme une page : chaque frappe s'inscrit, une seconde plus tard, dans le
   brouillon du conseil (`ecrire`, côté éditeur) ; l'aperçu le rend de
   nouveau ; « Publier » le met en ligne avec le reste. Son adresse se
   choisit à sa création. La couverture se dépose aussitôt (la route des
   photos de l'accueil, emplacement « conseil ») et s'inscrit au brouillon.
   ========================================================================== */

/** Le résultat d'une écriture : rien (réussie), ou ce qui l'a empêchée. */
export type RefusConseil = { champ: ChampConseil | null; texte: string } | null;

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });
const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function PanneauConseils({
  conseils, produits, rayons, ecrit, affichee, gabaritTitre, photoAction, courante, ouvrir, ecrire, creer, retirer, videurRef, generation, menu, reglerMenu,
}: {
  conseils: ConseilEditeur[];
  /** Ce qu'on peut lier : les produits (en vitrine d'abord), les rayons. */
  produits: ChoixProduit[];
  rayons: ChoixRayon[];
  ecrit: boolean;
  /** Le domaine montré devant l'adresse d'un conseil (« escale-bagages.tn »). */
  affichee: string | null;
  /** Le titre dans Google sans titre écrit pour lui (« %s | Escale Bagages »). */
  gabaritTitre: string;
  /** Où téléverser l'image de couverture. */
  photoAction: string;
  /** Le conseil ouvert (son id), « nouveau », ou la liste. */
  courante: string | null;
  ouvrir: (id: string | null) => void;
  ecrire: (conseil: ConseilEditeur, contenu: ContenuConseil | null) => Promise<RefusConseil>;
  creer: (slug: string, contenu: ContenuConseil) => Promise<{ id: string } | RefusConseil>;
  retirer: (conseil: ConseilEditeur) => Promise<string | null>;
  /** Où le conseil ouvert confie de quoi envoyer tout de suite ce qui attend (« Publier » l'appelle d'abord). */
  videurRef: RefObject<(() => Promise<void>) | null>;
  /** Change quand le brouillon de la vitrine est abandonné : l'écriture repart du conseil en ligne. */
  generation: number;
  /** Réglage vitrine.conseils_menu, tel que le brouillon le montre. */
  menu: boolean;
  reglerMenu: (oui: boolean) => void;
}) {
  const [annonce, setAnnonce] = useState("");
  // Le bouton pressé disparaît avec la vue : le focus suit le geste (comme les pages).
  const rendre = useRef<string | null>(null);
  const prend = (cle: string) => (el: HTMLElement | null) => {
    if (el && rendre.current === cle) { rendre.current = null; el.focus(); }
  };
  const aller = (id: string | null, cle: string) => { rendre.current = cle; ouvrir(id); };
  const conseil = conseils.find((x) => x.id === courante) ?? null;

  if (courante === "nouveau") {
    return <NouveauConseil affichee={affichee} ecrit={ecrit} retour={() => aller(null, "nouveau")} creer={creer} ouvrir={(id) => aller(id, "ecriture")} />;
  }
  if (conseil) {
    return (
      <EcritureConseil key={`${conseil.id}-${generation}`} conseil={conseil} produits={produits} rayons={rayons} affichee={affichee} gabaritTitre={gabaritTitre}
        photoAction={photoAction} ecrit={ecrit} retour={() => aller(null, `conseil:${conseil.slug}`)} ecrire={ecrire} videurRef={videurRef} titreRef={prend("ecriture")}
        retirer={async () => {
          const r = await retirer(conseil);
          if (!r) { aller(null, "liste"); setAnnonce(`« ${(conseil.brouillon ?? conseil.en_ligne).titre_fr} » retiré de la boutique.`); }
          return r;
        }} />
    );
  }

  return (
    <div className="pp-pages pk-conseils">
      <p className="sr-only" aria-live="polite">{annonce}</p>
      <section className="carte ap-groupe" aria-labelledby="pk-t-liste">
        <h2 id="pk-t-liste" tabIndex={-1} ref={prend("liste")}>Les conseils de la boutique</h2>
        {conseils.length ? (
          <ul className="pp-liste" role="list">
            {conseils.map((x) => {
              const vue = x.brouillon ?? x.en_ligne;
              const changee = x.brouillon !== null && !memesConseils(x.brouillon, x.en_ligne);
              return (
                <li key={x.id} className="pp-item" data-conseil={x.slug}>
                  <button type="button" className="pp-ligne" ref={prend(`conseil:${x.slug}`)} onClick={() => aller(x.id, "ecriture")}>
                    <span className="pp-ligne-texte">
                      <b>{vue.titre_fr}</b>
                      <span className="aide">/conseils/{x.slug}{x.publie_le ? ` · publié le ${JOUR.format(new Date(x.publie_le))}` : ""}</span>
                    </span>
                    <span className="pp-etats">
                      <span className="pp-etat" data-etat={vue.publie ? "en-ligne" : "hors-ligne"}>
                        {vue.publie ? (x.en_ligne.publie ? "En ligne" : "En ligne à la publication") : x.en_ligne.publie ? "Retiré à la publication" : "Hors ligne"}
                      </span>
                      {changee ? <span className="pp-etat" data-etat="change">Changé</span> : null}
                    </span>
                    <Icone nom="droite" taille={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="aide">
            Aucun conseil encore. Un conseil répond à une question que vos clients posent à Google — « Comment choisir sa valise cabine »,
            « Entretenir une perceuse sans fil » — avec vos produits et vos rayons : ils le montrent en retour, et Google le lit comme une page à part.
          </p>
        )}
        {ecrit ? (
          <button type="button" className="ac-modele" ref={prend("nouveau")} onClick={() => aller("nouveau", "nouveau")}>
            <span className="ac-modele-texte"><b>Écrire un conseil</b><span className="aide">Un titre pour commencer : le texte, la couverture et les produits ensuite.</span></span>
            <span className="ac-modele-plus" aria-hidden="true"><Icone nom="plus" taille={14} /></span>
          </button>
        ) : null}
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-vitrine">
        <h2 id="pk-t-vitrine">Sur la vitrine</h2>
        <p className="aide">Dès qu&apos;un conseil est en ligne, la vitrine les liste à /conseils, son pied de page y mène, et les fiches et les rayons qu&apos;il cite le montrent. Google les trouve au plan du site.</p>
        <label className="pc-bascule">
          <input type="checkbox" checked={menu} disabled={!ecrit} onChange={(e) => reglerMenu(e.currentTarget.checked)} />
          <span><b>« Conseils » au menu</b><span className="aide">Dans l&apos;en-tête et le menu du téléphone, après les rayons — quand un conseil au moins est en ligne.</span></span>
        </label>
      </section>
    </div>
  );
}

/** Écrire un conseil : chaque frappe part dans son brouillon, une seconde plus tard. */
function EcritureConseil({ conseil, produits, rayons, affichee, gabaritTitre, photoAction, ecrit, retour, ecrire, retirer, videurRef, titreRef }: {
  conseil: ConseilEditeur;
  produits: ChoixProduit[];
  rayons: ChoixRayon[];
  affichee: string | null;
  gabaritTitre: string;
  photoAction: string;
  ecrit: boolean;
  retour: () => void;
  ecrire: (conseil: ConseilEditeur, contenu: ContenuConseil | null) => Promise<RefusConseil>;
  retirer: () => Promise<string | null>;
  videurRef: RefObject<(() => Promise<void>) | null>;
  titreRef: (el: HTMLElement | null) => void;
}) {
  const [c, setC] = useState<ContenuConseil>(() => conseil.brouillon ?? conseil.en_ligne);
  const [envoye, setEnvoye] = useState<ContenuConseil>(() => conseil.brouillon ?? conseil.en_ligne);
  const [refus, setRefus] = useState<RefusConseil>(null);
  const [envoi, setEnvoi] = useState(false);
  const [aRetirer, setARetirer] = useState(false);
  const [retrait, setRetrait] = useState<{ envoi: boolean; souci: string | null }>({ envoi: false, souci: null });
  const [photo, setPhoto] = useState<{ texte: string; erreur?: boolean; enCours?: boolean } | null>(null);
  const [cherche, setCherche] = useState("");
  const problemes = useMemo(() => problemesConseil(c), [c]);
  const aRevoir = Object.keys(problemes).length > 0;
  const poser = (x: Partial<ContenuConseil>) => { setC((v) => ({ ...v, ...x })); setRefus(null); };

  const envoyer = useEffectEvent(async () => {
    if (!ecrit || envoi || aRevoir || memesConseils(c, envoye)) return;
    const part = c;
    setEnvoi(true);
    // Revenu à ce qui est en ligne : le brouillon du conseil n'a plus lieu d'être.
    const r = await ecrire(conseil, memesConseils(part, conseil.en_ligne) ? null : part);
    setEnvoi(false);
    if (r) setRefus(r);
    else setEnvoye(part);
  });
  useEffect(() => {
    if (memesConseils(c, envoye) || envoi) return;
    const minuterie = window.setTimeout(() => { void envoyer(); }, 900);
    return () => window.clearTimeout(minuterie);
  }, [c, envoye, envoi]);

  // « Publier » d'abord envoie ce qui attend encore : sinon le conseil partirait sans la dernière frappe.
  const dernier = useRef({ c, envoye, aRevoir });
  useEffect(() => { dernier.current = { c, envoye, aRevoir }; });
  useEffect(() => {
    videurRef.current = async () => {
      const { c: part, envoye: deja, aRevoir: refuse } = dernier.current;
      if (!ecrit || refuse || memesConseils(part, deja)) return;
      const r = await ecrire(conseil, memesConseils(part, conseil.en_ligne) ? null : part);
      if (r) setRefus(r);
      else setEnvoye(part);
    };
    return () => { videurRef.current = null; };
  }, [videurRef, ecrire, conseil, ecrit]);

  const erreur = (champ: ChampConseil) => (refus?.champ === champ ? refus.texte : problemes[champ]);
  const etat = envoi ? "Enregistrement…" : refus && !refus.champ ? refus.texte : memesConseils(c, envoye)
    ? (conseil.brouillon || !memesConseils(c, conseil.en_ligne) ? "Dans le brouillon : « Publier » le met en ligne." : "C'est le conseil en ligne.")
    : aRevoir ? "Un champ est à revoir (dit dessous) : il n'est pas encore enregistré." : "Modifications…";

  // La couverture : préparée dans le navigateur, déposée aussitôt, inscrite au brouillon.
  async function choisirCouverture(fichier: File | undefined) {
    if (!fichier) return;
    setPhoto({ texte: "Préparation de l'image…", enCours: true });
    const p = await preparerPhoto(fichier, "conseil");
    if ("erreur" in p) { setPhoto({ texte: p.erreur, erreur: true }); return; }
    setPhoto({ texte: "Envoi de l'image…", enCours: true });
    try {
      const d = new FormData();
      d.set("emplacement", "conseil");
      d.set("fichier", p.blob, p.nom);
      const r = await fetch(photoAction, { method: "POST", body: d, headers: { accept: "application/json" }, credentials: "same-origin" });
      const rep = (await r.json().catch(() => null)) as { ok: true; chemin: string } | { ok: false; message: string } | null;
      if (!rep) throw new Error("réponse illisible");
      if (!rep.ok) { setPhoto({ texte: rep.message, erreur: true }); return; }
      // Une autre image est un autre sujet : sa description ne la suit pas.
      poser({ couverture: rep.chemin, couverture_alt_fr: "" });
      setPhoto({ texte: "Image posée dans le brouillon : « Publier » la met en ligne." });
    } catch {
      setPhoto({ texte: "L'envoi n'a pas abouti (réseau coupé ?) : réessayez.", erreur: true });
    }
  }

  // Les produits liés, dans l'ordre ; ceux qu'on peut ajouter, filtrés par la recherche.
  const parId = useMemo(() => new Map(produits.map((x) => [x.id, x])), [produits]);
  const lies = c.produits.map((id) => parId.get(id) ?? { id, slug: "", nom: "Produit retiré du catalogue", image: null, publie: false });
  const q = sansAccents(cherche.trim());
  const proposes = produits.filter((x) => x.publie && !c.produits.includes(x.id) && (!q || sansAccents(`${x.nom} ${x.slug}`).includes(q))).slice(0, 6);
  const pleins = c.produits.length >= LIMITES_CONSEIL.produits;
  const deplacer = (i: number, sens: -1 | 1) => {
    const liste = [...c.produits];
    const j = i + sens;
    if (j < 0 || j >= liste.length) return;
    [liste[i], liste[j]] = [liste[j], liste[i]];
    poser({ produits: liste });
  };
  const nomRayon = (r: ChoixRayon) => (r.parent ? `${r.parent} › ${r.nom}` : r.nom);
  const chapo = caracteres(c.chapo_fr.trim());

  return (
    <div className="pp-ecriture pk-ecriture">
      <button type="button" className="btn btn-fantome btn-petit pp-retour" onClick={retour}><Icone nom="gauche" /> Tous les conseils</button>
      <section className="carte ap-groupe" aria-labelledby="pk-t-conseil">
        <h2 id="pk-t-conseil" tabIndex={-1} ref={titreRef}>{c.titre_fr.trim() || "Le conseil"}</h2>
        <p className="aide pp-adresse">{affichee ?? ""}/conseils/{conseil.slug}</p>
        <fieldset className="ac-champs" disabled={!ecrit}>
          <legend className="sr-only">Le conseil « {c.titre_fr} »</legend>
          <div className="champ">
            <label htmlFor="pk-titre">Titre</label>
            <input id="pk-titre" type="text" value={c.titre_fr} maxLength={LIMITES_CONSEIL.titre.max + 20} aria-invalid={erreur("titre") ? true : undefined}
              aria-describedby={erreur("titre") ? "pk-titre-erreur" : "pk-titre-aide"} onChange={(e) => poser({ titre_fr: e.currentTarget.value })} />
            {erreur("titre") ? <p id="pk-titre-erreur" className="pg-erreur">{erreur("titre")}</p>
              : <p id="pk-titre-aide" className="aide">La question telle que vos clients la tapent : « Comment choisir sa valise cabine ».</p>}
          </div>
          <div className="champ">
            <label htmlFor="pk-chapo">Phrase d&apos;introduction</label>
            <textarea id="pk-chapo" rows={3} value={c.chapo_fr} aria-invalid={erreur("chapo") ? true : undefined} aria-describedby="pk-chapo-aide"
              placeholder="Ce que le lecteur saura en deux phrases : c'est aussi ce que Google montre sous le titre."
              onChange={(e) => poser({ chapo_fr: e.currentTarget.value })} />
            <p id="pk-chapo-aide" className={erreur("chapo") ? "pg-erreur" : "aide"}>{erreur("chapo") ?? `${chapo} / ${LIMITES_CONSEIL.chapo} caractères : l'entrée en matière, en tête du conseil et sur sa carte.`}</p>
          </div>
          <ZoneTexte id="pk-corps" valeur={c.corps_fr} genre="texte" erreur={erreur("corps")} limite={LIMITES_CONSEIL.corps} desactive={!ecrit}
            exemple={"## Ce qui compte d'abord\nLe chiffre à lire sur la fiche, et pourquoi.\n\n## Comment comparer\n- un premier point\n- un second point\n\nUn doute ? Écrivez-nous."}
            changer={(corps) => poser({ corps_fr: corps })} />
          <label className="pc-bascule">
            <input type="checkbox" checked={c.publie} onChange={(e) => poser({ publie: e.currentTarget.checked })} />
            <span><b>En ligne</b><span className="aide">{c.publie ? `À la publication, la boutique le montre à /conseils/${conseil.slug}, daté du jour de sa première mise en ligne.` : "Hors ligne : la boutique ne le montre à personne."}</span></span>
          </label>
        </fieldset>
        <p className="aide pp-etat-envoi" aria-live="polite" data-erreur={refus && !refus.champ ? "" : undefined}>{etat}</p>
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-couverture">
        <h2 id="pk-t-couverture">Image de couverture</h2>
        <div className="ac-photo" data-vide={c.couverture ? undefined : ""}>
          {c.couverture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={urlFichier(c.couverture)} alt="" loading="lazy" />
          ) : (
            <span className="ac-photo-vide" aria-hidden="true"><Icone nom="photo" taille={22} /></span>
          )}
          <div className="ac-photo-corps">
            <b>{REGLES.conseil.titre}</b>
            <p className="aide">{REGLES.conseil.conseil} Sans elle, la carte du conseil montre son initiale.</p>
            <span className="ac-photo-gestes">
              <label className="btn btn-second btn-petit ac-fichier" data-occupe={photo?.enCours ? "" : undefined}>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!ecrit || photo?.enCours}
                  aria-describedby={photo ? "pk-photo-etat" : undefined}
                  onChange={(ev) => { const f = ev.currentTarget.files?.[0]; ev.currentTarget.value = ""; void choisirCouverture(f); }} />
                <Icone nom="photo" /> {c.couverture ? "Changer l'image" : "Choisir une image"}
              </label>
              {c.couverture && ecrit ? (
                <button type="button" className="btn btn-fantome btn-petit" onClick={() => { poser({ couverture: null, couverture_alt_fr: "" }); setPhoto(null); }}>
                  <Icone nom="croix" /> Retirer l&apos;image
                </button>
              ) : null}
            </span>
            {photo ? (
              <p id="pk-photo-etat" className={photo.erreur ? "ac-photo-etat ac-photo-erreur" : "ac-photo-etat"} role={photo.erreur ? "alert" : "status"}>
                {photo.enCours ? <span className="ac-roue" aria-hidden="true" /> : null}{photo.texte}
              </p>
            ) : null}
            {c.couverture ? (
              <div className="champ ac-photo-alt">
                <label htmlFor="pk-alt">Description de l&apos;image</label>
                <input id="pk-alt" type="text" value={c.couverture_alt_fr} maxLength={LIMITES_CONSEIL.alt} disabled={!ecrit}
                  aria-invalid={erreur("couverture") ? true : undefined} placeholder="Trois valises cabine côte à côte" aria-describedby="pk-alt-aide"
                  onChange={(ev) => poser({ couverture_alt_fr: ev.currentTarget.value })} />
                <p id="pk-alt-aide" className={erreur("couverture") ? "pg-erreur" : "aide"}>{erreur("couverture") ?? "Ce qu'elle montre, pour qui ne la voit pas (lecteurs d'écran, moteurs de recherche)."}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-auteur">
        <h2 id="pk-t-auteur">Signé</h2>
        <div className="champ">
          <label htmlFor="pk-auteur">Auteur <span className="facultatif">(facultatif)</span></label>
          <input id="pk-auteur" type="text" value={c.auteur} maxLength={LIMITES_CONSEIL.auteur.max + 10} disabled={!ecrit} placeholder="Vide : la boutique signe"
            aria-invalid={erreur("auteur") ? true : undefined} aria-describedby="pk-auteur-aide" onChange={(e) => poser({ auteur: e.currentTarget.value })} />
          <p id="pk-auteur-aide" className={erreur("auteur") ? "pg-erreur" : "aide"}>{erreur("auteur") ?? "Un prénom et ce qu'il fait (« Sami, au comptoir depuis 2012 ») donnent confiance ; Google le lit comme l'auteur."}</p>
        </div>
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-produits">
        <h2 id="pk-t-produits">Les produits dont il parle</h2>
        <p className="aide">Sous le conseil, avec leur prix et leur disponibilité à jour ; leur fiche montre le conseil en retour. {LIMITES_CONSEIL.produits} au plus.</p>
        {lies.length ? (
          <ul className="pk-lies" role="list">
            {lies.map((x, i) => (
              <li key={x.id} className="pk-lie" data-hors-vitrine={x.publie ? undefined : ""}>
                {x.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urlFichier(x.image)} alt="" loading="lazy" />
                ) : <span className="pk-lie-vide" aria-hidden="true"><Icone nom="photo" taille={14} /></span>}
                <span className="pk-lie-nom">{x.nom}{x.publie ? null : <span className="aide"> · hors vitrine : il n&apos;est pas montré</span>}</span>
                {ecrit ? (
                  <span className="pk-lie-gestes">
                    <button type="button" className="btn-icone" aria-label={`Monter « ${x.nom} »`} title="Monter" disabled={i === 0} onClick={() => deplacer(i, -1)}><Icone nom="haut" /></button>
                    <button type="button" className="btn-icone" aria-label={`Descendre « ${x.nom} »`} title="Descendre" disabled={i === lies.length - 1} onClick={() => deplacer(i, 1)}><Icone nom="bas" /></button>
                    <button type="button" className="btn-icone" aria-label={`Retirer « ${x.nom} » du conseil`} title="Retirer"
                      onClick={() => poser({ produits: c.produits.filter((y) => y !== x.id) })}><Icone nom="croix" /></button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {erreur("produits") ? <p className="pg-erreur" role="alert">{erreur("produits")}</p> : null}
        {ecrit ? (
          <div className="champ pk-chercher">
            <label htmlFor="pk-chercher">Ajouter un produit</label>
            <input id="pk-chercher" type="search" value={cherche} disabled={pleins} placeholder={pleins ? `${LIMITES_CONSEIL.produits} produits : c'est le plus` : "Son nom, sa référence…"}
              onChange={(e) => setCherche(e.currentTarget.value)} aria-describedby="pk-proposes" />
            <ul id="pk-proposes" className="pk-proposes" role="list" aria-label="Produits à ajouter">
              {pleins ? null : proposes.map((x) => (
                <li key={x.id}>
                  <button type="button" className="pk-propose" onClick={() => { poser({ produits: [...c.produits, x.id] }); setCherche(""); }}>
                    {x.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={urlFichier(x.image)} alt="" loading="lazy" />
                    ) : <span className="pk-lie-vide" aria-hidden="true"><Icone nom="photo" taille={14} /></span>}
                    <span>{x.nom}</span>
                    <Icone nom="plus" taille={14} />
                  </button>
                </li>
              ))}
              {!pleins && q && proposes.length === 0 ? <li className="aide">Aucun produit en vitrine ne s&apos;appelle ainsi.</li> : null}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-rayons">
        <h2 id="pk-t-rayons">Les rayons dont il parle</h2>
        <p className="aide">Leur page montre le conseil, sous la liste des produits ; le conseil mène à eux. {LIMITES_CONSEIL.rayons} au plus.</p>
        {rayons.length ? (
          <fieldset className="pk-rayons" disabled={!ecrit}>
            <legend className="sr-only">Les rayons liés</legend>
            {rayons.map((r) => {
              const coche = c.rayons.includes(r.id);
              return (
                <label key={r.id} className="pk-rayon" data-masque={r.actif ? undefined : ""}>
                  <input type="checkbox" checked={coche} disabled={!coche && c.rayons.length >= LIMITES_CONSEIL.rayons}
                    onChange={(e) => poser({ rayons: e.currentTarget.checked ? [...c.rayons, r.id] : c.rayons.filter((y) => y !== r.id) })} />
                  <span>{nomRayon(r)}{r.actif ? null : <span className="aide"> · masqué</span>}</span>
                </label>
              );
            })}
          </fieldset>
        ) : <p className="aide">La boutique n&apos;a pas encore de rayon.</p>}
        {erreur("rayons") ? <p className="pg-erreur" role="alert">{erreur("rayons")}</p> : null}
      </section>

      <section className="carte ap-groupe" aria-labelledby="pk-t-google">
        <h2 id="pk-t-google"><Icone nom="recherche" taille={16} /> Dans Google</h2>
        <ChampsGoogle id="pk-google" adresse={`${affichee ?? "votre-boutique.tn"} › conseils › ${conseil.slug}`}
          titreCompose={gabaritTitre.replace("%s", c.titre_fr.trim() || conseil.slug)} descriptionComposee={resumeGoogle(c.chapo_fr)}
          valeurs={{ titre: c.meta_titre_fr, description: c.meta_description_fr }} desactive={!ecrit}
          erreurs={{ titre: erreur("seo_titre"), description: erreur("seo_description") }}
          changer={(x) => poser({ ...(x.titre !== undefined ? { meta_titre_fr: x.titre } : {}), ...(x.description !== undefined ? { meta_description_fr: x.description } : {}) })} />
      </section>

      {ecrit ? (
        <section className="carte ap-groupe pp-retrait" aria-labelledby="pk-t-retrait">
          <h2 id="pk-t-retrait">Retirer le conseil</h2>
          {!aRetirer ? (
            <>
              <p className="aide">Pour le cacher un temps, décochez plutôt « En ligne ». Retiré, il quitte la boutique tout de suite, son texte avec.</p>
              <button type="button" className="btn btn-second btn-petit pp-retirer" onClick={() => setARetirer(true)}>
                <Icone nom="corbeille" /> Retirer « {c.titre_fr.trim() || conseil.slug} »…
              </button>
            </>
          ) : (
            <div className="pp-confirmer" role="group" aria-labelledby="pk-t-retrait">
              <p><b>Retirer « {c.titre_fr.trim() || conseil.slug} » de la boutique ?</b> Son adresse /conseils/{conseil.slug} ne répondra plus. Cela ne se défait pas.</p>
              <div className="pp-confirmer-gestes">
                <button type="button" className="btn btn-danger btn-petit" disabled={retrait.envoi} aria-busy={retrait.envoi || undefined}
                  onClick={async () => {
                    setRetrait({ envoi: true, souci: null });
                    const r = await retirer();
                    setRetrait({ envoi: false, souci: r });
                  }}>
                  Retirer le conseil
                </button>
                <button type="button" className="btn btn-fantome btn-petit" disabled={retrait.envoi} onClick={() => { setARetirer(false); setRetrait({ envoi: false, souci: null }); }}>
                  Garder le conseil
                </button>
              </div>
              {retrait.souci ? <p className="pg-erreur" role="alert">{retrait.souci}</p> : null}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

/** Un conseil neuf : son titre, et son adresse (qui suit le titre tant qu'on n'y touche pas). */
function NouveauConseil({ affichee, ecrit, retour, creer, ouvrir }: {
  affichee: string | null;
  ecrit: boolean;
  retour: () => void;
  creer: (slug: string, contenu: ContenuConseil) => Promise<{ id: string } | RefusConseil>;
  ouvrir: (id: string | null) => void;
}) {
  const [titre, setTitre] = useState("");
  const [slug, setSlug] = useState("");
  const [libre, setLibre] = useState(true);
  const [tente, setTente] = useState(false);
  const [refus, setRefus] = useState<RefusConseil>(null);
  const [envoi, setEnvoi] = useState(false);
  const champTitre = useRef<HTMLInputElement>(null);
  const problemes = problemesConseil(conseilNeuf(titre), slug);
  const erreur = (champ: "titre" | "slug") => (refus?.champ === champ ? refus.texte : tente ? problemes[champ] : undefined);
  useEffect(() => { champTitre.current?.focus(); }, []);

  async function valider() {
    setTente(true);
    if (problemes.titre || problemes.slug) return;
    setEnvoi(true);
    const r = await creer(slug, conseilNeuf(titre));
    setEnvoi(false);
    if (r && "id" in r) ouvrir(r.id);
    else setRefus(r);
  }
  // Pas de <form> ici : l'éditeur entier en est un (« Publier »). Entrée crée le conseil.
  const entree = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); void valider(); }
  };

  return (
    <div className="pp-ecriture pk-ecriture">
      <button type="button" className="btn btn-fantome btn-petit pp-retour" onClick={retour}><Icone nom="gauche" /> Tous les conseils</button>
      <section className="carte ap-groupe" aria-labelledby="pk-t-nouveau">
        <h2 id="pk-t-nouveau">Un conseil neuf</h2>
        <fieldset className="ac-champs" disabled={!ecrit || envoi}>
          <legend className="sr-only">Le conseil neuf</legend>
          <div className="champ">
            <label htmlFor="pk-nouveau-titre">Titre</label>
            <input ref={champTitre} id="pk-nouveau-titre" type="text" value={titre} maxLength={LIMITES_CONSEIL.titre.max + 20}
              placeholder="Comment choisir sa valise cabine" aria-invalid={erreur("titre") ? true : undefined} onKeyDown={entree}
              onChange={(e) => { const v = e.currentTarget.value; setTitre(v); if (libre) setSlug(slugDe(v).slice(0, LIMITES_CONSEIL.slug.max).replace(/-+$/, "")); setRefus(null); }} />
            {erreur("titre") ? <p className="pg-erreur">{erreur("titre")}</p> : null}
          </div>
          <div className="champ">
            <label htmlFor="pk-nouveau-slug">Adresse du conseil</label>
            <div className="pg-adresse-champ">
              <span className="pg-adresse-prefixe" aria-hidden="true"><span className="pp-domaine"><bdi dir="ltr">{affichee ? `${affichee}/conseils/` : "/conseils/"}</bdi></span></span>
              <input id="pk-nouveau-slug" type="text" value={slug} maxLength={LIMITES_CONSEIL.slug.max} spellCheck={false} autoCapitalize="none" autoCorrect="off"
                aria-invalid={erreur("slug") ? true : undefined} onKeyDown={entree}
                onChange={(e) => { setLibre(false); setSlug(e.currentTarget.value.toLowerCase().replace(/\s+/g, "-")); setRefus(null); }} />
            </div>
            {erreur("slug") ? <p className="pg-erreur">{erreur("slug")}</p> : <p className="aide">Elle suit le titre tant que vous ne la changez pas ; elle ne change plus une fois le conseil créé.</p>}
          </div>
        </fieldset>
        {refus && !refus.champ ? <p className="pg-erreur" role="alert">{refus.texte}</p> : null}
        <button type="button" className="btn btn-primaire" disabled={!ecrit || envoi} aria-busy={envoi || undefined} onClick={() => void valider()}><Icone nom="plus" /> Créer le conseil</button>
        <p className="aide">Il s&apos;ouvre aussitôt dans l&apos;aperçu ; il reste hors ligne jusqu&apos;à « Publier ».</p>
      </section>
    </div>
  );
}
