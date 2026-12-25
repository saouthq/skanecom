"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { unzip } from "fflate";
import { Icone } from "@/components/console/Icone";
import { typographie } from "@/lib/typographie";
import { nomPour, reduireEnDeux } from "@/lib/reduire-photo";
import { aIgnorer, ecartesDits, rapprocher, resteAEnvoyer, type ProduitReference } from "@/lib/console/photos-import";

/* ============================================================================
   LES PHOTOS EN LOT (C5) — déposer des photos, un dossier ou un .zip ; le
   navigateur rapproche chaque fichier d'un article (lib/console/
   photos-import.ts), montre le rapport, puis réduit et envoie les photos
   une à une, dans un même lot. Rien ne part avant « Envoyer ».

   Le même écran à la console et au backoffice (constat N104). Les photos
   d'un téléphone n'ont pas de nom : on dit pour quel article, sous chacune.
   Un envoi coupé (réseau, session) se reprend avec ce qui reste, sans rien
   choisir une seconde fois ; et une photo arrivée dont la réponse s'est
   perdue ne se range pas deux fois (son `jeton`, le même à chaque essai).
   ========================================================================== */

type Lu = { chemin: string; blob: Blob; url: string; jeton: string };

/** Ce qui n'est pas parti, avec l'article de chacune. */
type Suite = { fichiers: Lu[]; choix: Record<number, string>; places: Record<number, string> };

type Etat =
  | { phase: "choix" }
  | { phase: "lecture" }
  | { phase: "rapport" }
  | { phase: "envoi"; fait: number; total: number }
  | { phase: "fini"; ajoutees: number; produits: number; erreurs: string[]; suite: Suite };

/** Les photos à ranger à la main, montrées par quarante (chacune porte la liste des articles). */
const PAS = 40;
const ZIP_MAX = 400 * 1024 * 1024;
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

const nomSimple = (chemin: string) => chemin.split("/").pop() ?? chemin;
const pluriel = (n: number, un: string, plusieurs: string) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;

function dezipper(octets: Uint8Array, ecartes: string[]): Promise<Record<string, Uint8Array>> {
  const filter = (e: { name: string }) => !aIgnorer(e.name) || (ecartes.push(e.name), false);
  return new Promise((ok, ko) => unzip(octets, { filter }, (erreur, contenu) => (erreur ? ko(erreur) : ok(contenu))));
}

/** `base` : la page (`${base}/envoyer` reçoit les photos). */
export function ImportPhotos({ base, produits }: { base: string; produits: ProduitReference[] }) {
  const router = useRouter();
  const [fichiers, setFichiers] = useState<Lu[]>([]);
  const [completer, setCompleter] = useState(false);
  // L'article dit à la main, photo par photo (son rang parmi les fichiers → l'article).
  const [choix, setChoix] = useState<Record<number, string>>({});
  // Celui que leur nom avait donné aux photos d'un envoi interrompu : l'article servi à moitié reçoit la suite.
  const [places, setPlaces] = useState<Record<number, string>>({});
  const [montrees, setMontrees] = useState(PAS);
  const [etat, setEtat] = useState<Etat>({ phase: "choix" });
  const [note, setNote] = useState<string | null>(null);
  const [ecartes, setEcartes] = useState<string[]>([]);
  const [survol, setSurvol] = useState(false);
  const entree = useRef<HTMLInputElement>(null);
  const entreeDossier = useRef<HTMLInputElement>(null);
  // Le même envoi, tant qu'on le reprend : « Retirer ces photos » les retire toutes, celles d'avant la coupure aussi.
  const envoi = useRef<string | null>(null);
  // Les aperçus (adresses locales des fichiers), libérés à la remise à zéro
  // et quand on quitte la page.
  const apercus = useRef<string[]>([]);
  useEffect(() => {
    const liste = apercus.current;
    return () => liste.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  const apercu = (blob: Blob) => {
    const u = URL.createObjectURL(blob);
    apercus.current.push(u);
    return u;
  };

  const rapport = useMemo(
    () => rapprocher(fichiers.map((f) => ({ chemin: f.chemin, taille: f.blob.size })), produits, completer, { ...places, ...choix }),
    [fichiers, produits, completer, choix, places],
  );
  const aEnvoyer = rapport.groupes.reduce((n, g) => n + g.envoyer.length, 0);
  const produitsServis = rapport.groupes.filter((g) => g.envoyer.length > 0).length;
  const gardes = rapport.groupes.filter((g) => g.gardees.length > 0);
  const enTrop = rapport.groupes.reduce((n, g) => n + g.enTrop.length, 0);
  // Celles qu'aucun nom ne place, dites ou non : elles restent là, pour changer d'avis.
  const aRanger = [...new Set([...rapport.sansProduit, ...Object.keys(choix).map(Number)])].sort((a, b) => a - b);
  const laisses = ecartesDits(ecartes);
  const [sansPhoto, avecPhotos] = [produits.filter((p) => p.photos === 0), produits.filter((p) => p.photos > 0)];
  const dire = (i: number, id: string) => setChoix((avant) => Object.fromEntries(Object.entries({ ...avant, [i]: id }).filter(([, x]) => x)));
  const restentSansPhoto = produits.filter((p) => p.photos === 0 && !rapport.groupes.some((g) => g.produit.id === p.id && g.envoyer.length > 0));

  async function lire(liste: File[]) {
    if (liste.length === 0) return;
    setEtat({ phase: "lecture" });
    setNote(null);
    const lus: Lu[] = [];
    const notes: string[] = [];
    const autres: string[] = [];
    for (const f of liste) {
      if (/\.zip$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed") {
        if (f.size > ZIP_MAX) {
          notes.push(`« ${f.name} » dépasse 400 Mo : envoyez-le en plusieurs .zip.`);
          continue;
        }
        try {
          const contenu = await dezipper(new Uint8Array(await f.arrayBuffer()), autres);
          for (const [chemin, octets] of Object.entries(contenu)) {
            const type = TYPES[chemin.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
            const blob = new Blob([octets as BlobPart], { type });
            lus.push({ chemin, blob, url: apercu(blob), jeton: crypto.randomUUID() });
          }
        } catch {
          notes.push(`« ${f.name} » n'est pas un .zip lisible.`);
        }
      } else {
        const chemin = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        if (aIgnorer(chemin)) autres.push(chemin);
        else lus.push({ chemin, blob: f, url: apercu(f), jeton: crypto.randomUUID() });
      }
    }
    setFichiers((avant) => [...avant, ...lus]);
    setEcartes(autres);
    setNote(notes.length ? notes.join(" ") : null);
    setEtat({ phase: "rapport" });
    if (entree.current) entree.current.value = "";
    if (entreeDossier.current) entreeDossier.current.value = "";
  }

  function recommencer() {
    apercus.current.splice(0).forEach((u) => URL.revokeObjectURL(u));
    envoi.current = null;
    setFichiers([]);
    setChoix({});
    setPlaces({});
    setMontrees(PAS);
    setNote(null);
    setEcartes([]);
    setEtat({ phase: "choix" });
  }

  function reprendre(suite: Suite) {
    setFichiers(suite.fichiers);
    setChoix(suite.choix);
    setPlaces(suite.places);
    setMontrees(PAS);
    setNote(null);
    setEcartes([]);
    setEtat({ phase: "rapport" });
  }

  async function envoyer() {
    const liste = rapport.groupes.flatMap((g) => g.envoyer.map((e) => ({ g, e })));
    if (liste.length === 0) return;
    const lot = (envoi.current ??= crypto.randomUUID());
    const parties = new Set<number>();
    const servis = new Set<string>();
    const erreurs: string[] = [];
    for (let i = 0; i < liste.length; i += 1) {
      setEtat({ phase: "envoi", fait: i, total: liste.length });
      const { g, e } = liste[i];
      const lu = fichiers[e.index];
      const fichier = lu.blob instanceof File ? lu.blob : new File([lu.blob], nomSimple(lu.chemin), { type: lu.blob.type });
      const { photo: reduit, demi } = await reduireEnDeux(fichier);
      const donnees = new FormData();
      donnees.set("lot", lot);
      donnees.set("jeton", lu.jeton);
      donnees.set("produit_id", g.produit.id);
      if (e.varianteId) donnees.set("variante_id", e.varianteId);
      donnees.set("alt", e.libelle ? `${g.produit.nom}, ${e.libelle}` : g.produit.nom);
      donnees.set("photo", reduit, nomPour(fichier, reduit));
      if (demi) donnees.set("demi", demi, `demi-${nomPour(fichier, reduit)}`);
      try {
        const r = await fetch(`${base}/envoyer`, { method: "POST", body: donnees, headers: { accept: "application/json" } });
        const reponse = r.redirected ? null : ((await r.json().catch(() => null)) as { ok: boolean; message?: string } | null);
        if (!reponse) {
          erreurs.push("Votre session a pris fin. Reconnectez-vous dans un autre onglet, puis touchez « Reprendre » ici.");
          break;
        }
        if (!reponse.ok) {
          erreurs.push(`${nomSimple(lu.chemin)} : ${reponse.message ?? "refusée"}`);
          continue;
        }
        parties.add(e.index);
        servis.add(g.produit.id);
      } catch {
        erreurs.push(`L'envoi s'est arrêté à ${nomSimple(lu.chemin)} : le réseau a coupé. Quand il revient, touchez « Reprendre ».`);
        break;
      }
    }
    setEtat({ phase: "fini", ajoutees: parties.size, produits: servis.size, erreurs, suite: resteAEnvoyer(fichiers, rapport, choix, parties) });
    router.refresh();
  }

  if (etat.phase === "fini") {
    const reste = etat.suite.fichiers.length;
    return (
      <section className="carte pi-fin" aria-labelledby="t-pi-fin" aria-live="polite">
        <div className="carte-tete">
          <div>
            <h2 id="t-pi-fin" className="carte-titre-icone">
              <Icone nom={etat.ajoutees ? "succes" : "alerte"} /> {etat.ajoutees ? `${pluriel(etat.ajoutees, "photo ajoutée", "photos ajoutées")} à ${pluriel(etat.produits, "article", "articles")}` : "Aucune photo ajoutée"}
            </h2>
            {etat.ajoutees ? <p>La vitrine {etat.ajoutees > 1 ? "les" : "la"} montre dans les cinq minutes. Une erreur ? « Retirer ces photos », ci-dessous, annule l&apos;envoi entier.</p> : null}
          </div>
        </div>
        {etat.erreurs.length ? (
          <ul className="pi-erreurs" role="list">
            {etat.erreurs.map((e) => <li key={e}>{typographie(e)}</li>)}
          </ul>
        ) : null}
        <div className="carte-pied">
          {reste ? (
            <button type="button" className="btn btn-primaire" onClick={() => reprendre(etat.suite)}>
              {reste > 1 ? `Reprendre avec les ${reste.toLocaleString("fr-FR")} photos qui restent` : "Reprendre avec la photo qui reste"}
            </button>
          ) : null}
          <button type="button" className="btn btn-second" onClick={recommencer}>Déposer d&apos;autres photos</button>
        </div>
      </section>
    );
  }

  const occupe = etat.phase === "lecture" || etat.phase === "envoi";

  return (
    <section className="carte pi-import" aria-labelledby="t-pi-import">
      <div className="carte-tete">
        <div>
          <h2 id="t-pi-import" className="carte-titre-icone"><Icone nom="photo" /> Déposer les photos</h2>
          <p>
            Choisissez-les toutes. Celles qui portent une référence (<code>PP18-KIT.jpg</code>, <code>PP18-KIT-2.jpg</code>) ou le nom d&apos;un article,
            ou rangées dans un dossier à ce nom, se placent seules. Les autres, vous dites pour quel article. Photos JPEG, PNG ou WebP, ou un .zip.
          </p>
        </div>
      </div>

      <label className="pi-zone" data-survol={survol ? "" : undefined} data-occupe={occupe ? "" : undefined}
        onDragEnter={() => setSurvol(true)} onDragLeave={() => setSurvol(false)} onDrop={() => setSurvol(false)}>
        <input ref={entree} type="file" multiple accept="image/jpeg,image/png,image/webp,.zip,application/zip" className="pi-entree"
          disabled={occupe} aria-describedby="pi-aide" onChange={(e) => void lire(Array.from(e.currentTarget.files ?? []))} />
        <span className="pi-zone-icone" aria-hidden="true"><Icone nom={occupe ? "horloge" : "importer"} taille={20} /></span>
        <strong className="pi-zone-libelle" aria-live="polite">
          {etat.phase === "lecture" ? "Lecture des fichiers…"
            : etat.phase === "envoi" ? `Envoi ${etat.fait + 1} sur ${etat.total}…`
            : fichiers.length ? "Ajouter d'autres photos" : "Glissez les photos ou le .zip ici"}
        </strong>
        <span id="pi-aide" className="pi-zone-aide">ou touchez pour les choisir. Rien ne part avant « Envoyer ».</span>
        {etat.phase === "envoi" ? (
          <span className="pi-barre" aria-hidden="true"><span style={{ inlineSize: `${Math.max(3, (etat.fait / etat.total) * 100)}%` }} /></span>
        ) : null}
      </label>
      <div className="pi-choix-dossier">
        <input ref={entreeDossier} id="pi-dossier" type="file" multiple className="sr-only" disabled={occupe}
          {...{ webkitdirectory: "" }} onChange={(e) => void lire(Array.from(e.currentTarget.files ?? []))} />
        <label htmlFor="pi-dossier" className="btn-lien">Choisir un dossier entier</label>
      </div>
      {note ? <p className="message message-erreur mt-3" role="alert">{note}</p> : null}
      {laisses ? <p className="message message-attention mt-3" role="status">{typographie(laisses)}</p> : null}

      {fichiers.length > 0 && etat.phase !== "lecture" ? (
        <div className="pi-rapport">
          <div className="pi-bilan">
            <p className="pi-bilan-texte">
              <b>{pluriel(aEnvoyer, "photo", "photos")}</b> pour <b>{pluriel(produitsServis, "article", "articles")}</b>
              {rapport.sansProduit.length ? <> · <span className="pi-alerte">{pluriel(rapport.sansProduit.length, "photo", "photos")} sans article</span></> : null}
              {gardes.length ? <> · {pluriel(gardes.length, "article a", "articles ont")} déjà des photos</> : null}
              {enTrop ? <> · {pluriel(enTrop, "photo", "photos")} au-delà de douze</> : null}
              {rapport.ignores.length ? <> · {pluriel(rapport.ignores.length, "photo", "photos")} en double, laissée{rapport.ignores.length > 1 ? "s" : ""} de côté</> : null}
            </p>
            <div className="pi-bilan-gestes">
              <button type="button" className="btn btn-second" onClick={recommencer} disabled={occupe}>Tout retirer</button>
              <button type="button" className="btn btn-primaire" onClick={() => void envoyer()} disabled={occupe || aEnvoyer === 0}>
                {aEnvoyer ? `Envoyer ${pluriel(aEnvoyer, "photo", "photos")}` : "Rien à envoyer"}
              </button>
            </div>
          </div>
          <label className="opt pi-completer">
            <input type="checkbox" checked={completer} onChange={(e) => setCompleter(e.currentTarget.checked)} disabled={occupe} />
            <span>
              Compléter aussi les articles qui ont déjà des photos.
              <span className="aide"> Sinon, seuls les articles sans photo en reçoivent : renvoyer le même dossier ne double rien.</span>
            </span>
          </label>

          {aRanger.length ? (
            <section className="pi-ranger" aria-labelledby="t-pi-ranger">
              <h3 id="t-pi-ranger">Pour quel article ?</h3>
              <p className="aide">Le nom de ces photos ne dit rien. Choisissez l&apos;article sous chacune ; plusieurs photos peuvent aller au même.</p>
              <ul className="pi-a-ranger" role="list">
                {aRanger.slice(0, montrees).map((i) => (
                  <li key={i} data-range={choix[i] ? "" : undefined}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (adresse blob:), pas une image du site */}
                    <img src={fichiers[i].url} alt="" />
                    <span className="pi-fichier" title={fichiers[i].chemin}>{nomSimple(fichiers[i].chemin)}</span>
                    <select className="entree" value={choix[i] ?? ""} disabled={occupe} aria-label={`L'article de la photo ${nomSimple(fichiers[i].chemin)}`}
                      onChange={(e) => dire(i, e.currentTarget.value)}>
                      <option value="">Choisir l&apos;article</option>
                      {sansPhoto.length ? <optgroup label="Sans photo">{sansPhoto.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</optgroup> : null}
                      {avecPhotos.length ? <optgroup label="Ont déjà des photos">{avecPhotos.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</optgroup> : null}
                    </select>
                  </li>
                ))}
              </ul>
              {aRanger.length > montrees ? <button type="button" className="btn btn-second btn-petit" onClick={() => setMontrees((x) => x + PAS)}>Voir les suivantes ({(aRanger.length - montrees).toLocaleString("fr-FR")})</button> : null}
            </section>
          ) : null}

          <ul className="pi-groupes" role="list">
            {rapport.groupes.map((g) => {
              const indices = g.envoyer.length ? g.envoyer.map((e) => e.index) : g.gardees;
              const libelles = [...new Set(g.envoyer.map((e) => e.libelle).filter(Boolean))];
              return (
                <li key={g.produit.id} className="pi-groupe" data-garde={g.envoyer.length ? undefined : ""}>
                  <span className="pi-vignettes" aria-hidden="true">
                    {indices.slice(0, 4).map((i) => (
                      // eslint-disable-next-line @next/next/no-img-element -- aperçu local (adresse blob:), pas une image du site
                      <img key={i} src={fichiers[i].url} alt="" />
                    ))}
                  </span>
                  <span className="pi-groupe-texte">
                    <span className="pi-groupe-nom">{g.produit.nom}</span>
                    <span className="pi-groupe-detail">
                      {g.envoyer.length
                        ? `${pluriel(g.envoyer.length, "photo", "photos")}${g.produit.photos ? ` après ses ${g.produit.photos}` : ""}${libelles.length ? ` · ${libelles.join(", ")}` : ""}`
                        : `déjà ${pluriel(g.produit.photos, "photo", "photos")} : laissé tel quel`}
                      {g.enTrop.length ? ` · ${g.enTrop.length} au-delà de douze, laissée(s) de côté` : ""}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>

          {rapport.sansProduit.length ? (
            <p className="message message-attention" role="status">{rapport.sansProduit.length > 1 ? `${rapport.sansProduit.length.toLocaleString("fr-FR")} photos attendent leur article : elles ne partiront pas.` : "Une photo attend son article : elle ne partira pas."}</p>
          ) : null}
          {restentSansPhoto.length ? (
            <details className="pi-details">
              <summary>{pluriel(restentSansPhoto.length, "article restera", "articles resteront")} sans photo</summary>
              <ul role="list">{restentSansPhoto.slice(0, 50).map((p) => <li key={p.id}>{p.nom} <span className="discret">· {p.variantes.map((v) => v.sku).join(", ")}</span></li>)}</ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
