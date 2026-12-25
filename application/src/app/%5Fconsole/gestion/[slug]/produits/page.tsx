import type { Metadata } from "next";
import Image from "@/components/ImageFichier";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment } from "react";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Pagination } from "@/components/console/Pagination";
import { Icone, type NomIcone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { urlFichier } from "@/lib/photos";
import { ecranFerme } from "@/lib/gestion/roles";
import { enNombre } from "@/lib/gestion/mots";
import { FILTRES_CATALOGUE, PEUT_MODIFIER, PEUT_STOCKER, TRIS_CATALOGUE, type ListeProduits } from "@/lib/gestion/catalogue";
import { EnvoiAuChangement } from "@/components/console/EnvoiAuChangement";
import { RayonVisible } from "@/components/console/RayonVisible";
import { ScanVersFiche } from "@/components/console/ScanVersFiche";
import { RaccourciRecherche } from "@/components/console/Raccourcis";
import { BarreCatalogue } from "@/components/console/BarreCatalogue";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Catalogue" };

const PAR_PAGE = 60;
const FORMULAIRE_LOT = "lot-catalogue";

/* ============================================================================
   LE CATALOGUE — tous les produits de la boutique, en vitrine ou en
   brouillon ; les filtres « stock bas » et « rupture » disent quoi
   recommander. Recherche par nom, marque ou référence. Un gros catalogue se
   parcourt par rayon (une rangée de rayons, la liste regroupée sous leur
   nom) et par marque, et se trie.
   ========================================================================== */
export default async function Catalogue({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ filtre?: string; q?: string; page?: string; ok?: string; erreur?: string; info?: string; lot?: string; rayon?: string; marque?: string; tri?: string; code?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const filtre = FILTRES_CATALOGUE.find((f) => f.cle === recherche.filtre) ?? FILTRES_CATALOGUE[0];
  const q = (recherche.q ?? "").trim().slice(0, 60);
  const page = Math.max(1, Number.parseInt(recherche.page ?? "1", 10) || 1);
  const rayon = /^[a-z0-9-]{1,80}$/.test(recherche.rayon ?? "") ? recherche.rayon! : null;
  const marque = (recherche.marque ?? "").trim().slice(0, 80) || null;
  const tri = TRIS_CATALOGUE.find((t) => t.cle === recherche.tri)?.cle ?? "rayon";

  const sb = await clientSession();
  // Un code-barres scanné (?code=) ou tapé (que des chiffres, 8 à 14) : droit à la fiche de l'article.
  const code = (recherche.code ?? (/^\d{8,14}$/.test(q) ? q : "")).trim().slice(0, 40);
  if (code) {
    const { data: trouve } = await sb.rpc("gestion_trouver_code", { p_boutique_id: boutique.boutique_id, p_code: code });
    const t = trouve as { produit_id: string; variante_id: string } | null;
    if (t) redirect(`/gestion/${slug}/produits/${t.produit_id}#var-${t.variante_id}`);
  }
  // Un code-barres qu'aucune fiche ne porte : on le dit, et on propose de le rattacher.
  const codeInconnu = /^\d{8,14}$/.test(code) ? code : "";
  const [{ data: dem }, { data, error }, { data: fav }] = await Promise.all([
    // Un site vitrine ne vend pas : son catalogue ne parle ni de stock ni d'arrivages.
    sb.rpc("gestion_demandes_etat", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_liste_produits", {
      p_boutique_id: boutique.boutique_id,
      p_filtre: filtre.cle,
      p_recherche: q || null,
      p_limite: PAR_PAGE,
      p_decalage: (page - 1) * PAR_PAGE,
      p_rayon: rayon,
      p_marque: marque,
      p_tri: tri,
    }),
    // Les favoris (réglage catalogue.favoris) : combien de clients aiment chaque pièce.
    sb.rpc("gestion_favoris", { p_boutique_id: boutique.boutique_id }),
  ]);
  const favoris = (fav as { actif: boolean; produits: Record<string, number> } | null)?.produits ?? {};
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  const liste = data as ListeProduits;
  const pages = Math.max(1, Math.ceil(liste.total / PAR_PAGE));
  const base = `/gestion/${slug}/produits`;
  // Un lien garde tout ce qui est choisi (état, recherche, rayon, marque, tri), sauf ce qu'il change.
  const lien = (f: string, p = 1, change: { rayon?: string | null; marque?: string | null; q?: string | null } = {}) => {
    const u = new URLSearchParams({ filtre: f });
    const vq = "q" in change ? change.q : q;
    const vr = "rayon" in change ? change.rayon : rayon;
    const vm = "marque" in change ? change.marque : marque;
    if (vq) u.set("q", vq);
    if (vr) u.set("rayon", vr);
    if (vm) u.set("marque", vm);
    if (tri !== "rayon") u.set("tri", tri);
    if (p > 1) u.set("page", String(p));
    return `${base}?${u}`;
  };
  const rayons = liste.rayons ?? [];
  const racines = rayons.filter((r) => !r.parent && r.compte > 0);
  const choisi = rayons.find((r) => r.slug === rayon) ?? null;
  const racineChoisie = choisi ? (choisi.parent ? rayons.find((r) => r.slug === choisi.parent) ?? null : choisi) : null;
  const sousRayons = racineChoisie ? rayons.filter((r) => r.parent === racineChoisie.slug && r.compte > 0) : [];
  const marques = liste.marques ?? [];
  const regrouper = tri === "rayon" && rayons.length > 1;
  const totalEtat = liste.compteurs[filtre.cle];
  const peutCreer = PEUT_MODIFIER.includes(boutique.role);
  const siteVitrine = Boolean((dem as { site_vitrine?: boolean } | null)?.site_vitrine);
  // Les rayons et les caractéristiques : à qui range le catalogue (pas au rôle Magasin).
  const range = ecranFerme(boutique, `${base}/rayons`) === null;
  const peutRecevoir = PEUT_STOCKER.includes(boutique.role) && !siteVitrine;

  // Les prix et la saisie en série reprennent la liste qu'on regarde : son rayon, sa marque, sa recherche.
  const vers = (ecran: string, plus: Record<string, string> = {}) => {
    const ici = new URLSearchParams(Object.entries({ marque: marque ?? "", rayon: rayon ?? "", q, ...plus }).filter(([, x]) => x));
    return `${base}/${ecran}${ici.size ? `?${ici}` : ""}`;
  };
  const outils: { href: string; icone: NomIcone; titre: string; aide: string }[] = [
    ...(peutCreer
      ? [
          { href: `${base}/importer`, icone: "importer" as const, titre: "Importer un fichier", aide: "Celui de votre caisse, ou d'un tableur" },
          { href: `${base}/importer/photos`, icone: "photo" as const, titre: "Photos en lot", aide: "Toutes d'un coup, au lieu d'une fiche après l'autre" },
          { href: vers("saisie", { manque: filtre.cle === "sans_poids" ? "poids" : "" }), icone: "liste" as const, titre: "Saisie en série", aide: "Prix d'achat, poids, TVA : une ligne par article" },
          { href: vers("prix"), icone: "etiquette" as const, titre: "Prix en série", aide: "Un pourcentage et un arrondi, sur toute une liste" },
        ]
      : []),
    ...(range
      ? [
          { href: `${base}/rayons`, icone: "boutique" as const, titre: "Rayons", aide: "Les noms, l'ordre et les sous-rayons" },
          { href: `${base}/caracteristiques`, icone: "modules" as const, titre: "Caractéristiques", aide: "Taille, couleur, puissance : ce que la fiche précise" },
        ]
      : []),
  ];

  const maintenant = new Date();
  // Les gestes groupés (…_catalogue_lot) : les rayons et marques à proposer, le dernier geste encore annulable.
  const [{ data: cats }, { data: mq }, { data: lots }] = peutCreer
    ? await Promise.all([
        sb.from("categories").select("id, nom_fr, parent_id").eq("boutique_id", boutique.boutique_id).order("position"),
        sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(3000),
        sb.from("catalogue_lots").select("id, libelle, created_at").eq("boutique_id", boutique.boutique_id).is("annule_le", null)
          .gt("created_at", new Date(maintenant.getTime() - 24 * 3600 * 1000).toISOString()).order("created_at", { ascending: false }).limit(1),
      ])
    : [{ data: null }, { data: null }, { data: null }];
  const categories = (cats ?? []) as { id: string; nom_fr: string | null; parent_id: string | null }[];
  const rayonsChoix = categories.map((c) => {
    const parent = c.parent_id ? categories.find((x) => x.id === c.parent_id) : null;
    return { id: c.id, nom: parent ? `${parent.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? "") };
  });
  const marquesChoix = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))]
    .sort((x, y) => x.localeCompare(y, "fr"));
  const dernierLot = ((lots ?? []) as { id: string; libelle: string; created_at: string }[])[0] ?? null;
  // Un geste d'annulation garde la liste telle qu'elle est.
  const vue = { filtre: filtre.cle, q, rayon: rayon ?? "", marque: marque ?? "", tri: tri === "rayon" ? "" : tri, page: page > 1 ? String(page) : "" };
  const annulerLot = (id: string, texte: string) => (
    <form method="post" action={`${base}/lot`} className="cl-annuler">
      {Object.entries(vue).filter(([, x]) => x).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}
      <input type="hidden" name="geste" value="annuler" />
      <input type="hidden" name="lot" value={id} />
      <button type="submit" className="btn-lien"><Icone nom="defaire" taille={14} /> {texte}</button>
    </form>
  );

  return (
    <>
      <EnTetePage
        titre="Catalogue"
        description={`${enNombre(liste.compteurs.tous)} produit${liste.compteurs.tous > 1 ? "s" : ""}, dont ${enNombre(liste.compteurs.publies)} en vitrine.`}
        actions={
          <>
            <form role="search" method="get" action={base} className="bo-recherche">
              <input type="hidden" name="filtre" value={filtre.cle} />
              {rayon ? <input type="hidden" name="rayon" value={rayon} /> : null}
              {marque ? <input type="hidden" name="marque" value={marque} /> : null}
              {tri !== "rayon" ? <input type="hidden" name="tri" value={tri} /> : null}
              <label htmlFor="q" className="sr-only">Chercher un produit</label>
              <span className="bo-recherche-champ">
                <Icone nom="recherche" />
                <input id="q" name="q" type="search" className="entree" defaultValue={q} placeholder="Nom, marque ou référence" autoComplete="off" />
                <kbd className="bo-recherche-touche" aria-hidden="true">/</kbd>
              </span>
              <RaccourciRecherche cible="q" />
              <button type="submit" className="btn btn-second">Chercher</button>
            </form>
            {siteVitrine ? null : <ScanVersFiche base={base} />}
            {/* Au téléphone, les gestes secondaires tiennent sur une ligne qui défile : la liste commence plus haut. */}
            <div className="cat-actions-sec">
              {peutRecevoir ? <Link href={`${base}/reception`} className="btn btn-second"><Icone nom="colis" /> Réception</Link> : null}
              {peutRecevoir ? <Link href={`${base}/arrivages`} className="btn btn-second"><Icone nom="calendrier" /> Arrivages</Link> : null}
              {/* Ranger, importer, saisir en série : on y va de temps en temps ; huit boutons noyaient « Nouveau produit » (vu à 1366 × 768). */}
              {range || peutCreer ? (
                <details className="bt-confirmer cat-outils">
                  <summary className="btn btn-second"><Icone nom="outil" /> Outils <Icone nom="bas" taille={14} /></summary>
                  <div className="bt-confirmer-panneau cat-outils-menu">
                    {outils.map((o) => (
                      <Link key={o.href} href={o.href}>
                        <Icone nom={o.icone} />
                        <span><b>{o.titre}</b><small>{o.aide}</small></span>
                      </Link>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
            {peutCreer ? (
              <Link href={`${base}/nouveau`} className="btn btn-primaire"><Icone nom="plus" /> Nouveau produit</Link>
            ) : null}
          </>
        }
      />

      {recherche.ok ? (
        <div className="message message-succes mb-4 cl-message" role="status">
          <span>{recherche.ok}</span>
          {recherche.lot && dernierLot?.id === recherche.lot ? annulerLot(recherche.lot, "Annuler") : null}
        </div>
      ) : null}
      {recherche.erreur ? <p className="message message-erreur mb-4" role="alert">{recherche.erreur}</p> : null}
      {recherche.info ? <p className="message mb-4" role="status">{recherche.info}</p> : null}
      {codeInconnu ? (
        <p className="message mb-4" role="status">
          <b>Le code-barres « {codeInconnu} » n&apos;est encore sur aucune fiche.</b>{" "}
          <Link href={`/gestion/${slug}/produits/reception?code=${encodeURIComponent(codeInconnu)}`}>Le rattacher à un article</Link>
          {" "}(ou ouvrez la fiche de l&apos;article, onglet « Prix et stock » : chaque version a son champ « Code-barres »).
        </p>
      ) : null}

      <nav className="onglets" aria-label="Filtres du catalogue">
        {FILTRES_CATALOGUE.filter((f) => (!siteVitrine || (f.cle !== "stock_bas" && f.cle !== "rupture")) && (f.cle !== "sans_poids" || filtre.cle === "sans_poids")).map((f) => (
          <Link key={f.cle} href={lien(f.cle)} aria-current={f.cle === filtre.cle ? "page" : undefined}>
            {f.libelle}
            <span className={`compte-onglet${(f.cle === "stock_bas" || f.cle === "rupture") && liste.compteurs[f.cle] > 0 ? " compte-alerte" : ""}`}>
              {enNombre(liste.compteurs[f.cle])}
            </span>
          </Link>
        ))}
      </nav>

      {racines.length > 1 || marques.length > 1 ? (
        <div className="cat-parcours">
          {racines.length > 1 ? (
            <nav className="cat-rayons" aria-label="Rayons">
              <Link href={lien(filtre.cle, 1, { rayon: null })} aria-current={!rayon ? "true" : undefined}>
                Tous les rayons <span>{enNombre(totalEtat)}</span>
              </Link>
              {racines.map((r) => (
                <Link key={r.slug} href={lien(filtre.cle, 1, { rayon: r.slug })} aria-current={racineChoisie?.slug === r.slug ? "true" : undefined}>
                  {r.nom} <span>{enNombre(r.compte)}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          {sousRayons.length > 1 ? (
            <nav className="cat-rayons cat-sous-rayons" aria-label={`Sous-rayons de ${racineChoisie?.nom}`}>
              <Link href={lien(filtre.cle, 1, { rayon: racineChoisie!.slug })} aria-current={choisi?.slug === racineChoisie?.slug ? "true" : undefined}>
                Tout le rayon <span>{enNombre(racineChoisie!.compte)}</span>
              </Link>
              {sousRayons.map((r) => (
                <Link key={r.slug} href={lien(filtre.cle, 1, { rayon: r.slug })} aria-current={choisi?.slug === r.slug ? "true" : undefined}>
                  {r.nom} <span>{enNombre(r.compte)}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          <form method="get" action={base} className="cat-choix">
            <input type="hidden" name="filtre" value={filtre.cle} />
            {q ? <input type="hidden" name="q" value={q} /> : null}
            {rayon ? <input type="hidden" name="rayon" value={rayon} /> : null}
            {marques.length > 1 ? (
              <label>
                <span>Marque</span>
                <Liste name="marque" className="entree" defaultValue={marque ?? ""} data-envoi-auto>
                  <option value="">Toutes ({enNombre(totalEtat)})</option>
                  {marques.map((m) => <option key={m.nom} value={m.nom}>{m.nom} ({enNombre(m.compte)})</option>)}
                </Liste>
              </label>
            ) : null}
            <label>
              <span>Trier</span>
              <Liste name="tri" className="entree" defaultValue={tri} data-envoi-auto>
                {TRIS_CATALOGUE.map((t) => <option key={t.cle} value={t.cle}>{t.libelle}</option>)}
              </Liste>
            </label>
            <noscript><button type="submit" className="btn btn-second">Voir</button></noscript>
          </form>
          <EnvoiAuChangement />
          <RayonVisible />
        </div>
      ) : null}

      {(rayon || marque) && !q ? (
        <p className="bo-resultat" role="status">
          {enNombre(liste.total)} produit{liste.total > 1 ? "s" : ""}
          {choisi ? <> dans « {choisi.nom} »</> : null}
          {marque ? <> de la marque {marque}</> : null}
          <Link href={lien(filtre.cle, 1, { rayon: null, marque: null })} className="btn btn-fantome btn-petit"><Icone nom="croix" taille={14} /> Tout voir</Link>
        </p>
      ) : null}

      {q ? (
        <p className="bo-resultat" role="status">
          {enNombre(liste.total)} produit{liste.total > 1 ? "s" : ""} pour « {q} »
          <Link href={lien(filtre.cle, 1, { q: null })} className="btn btn-fantome btn-petit"><Icone nom="croix" taille={14} /> Effacer</Link>
        </p>
      ) : null}

      {/* Le dernier geste groupé, annulable 24 heures (sauf s'il vient d'être fait : le message le propose). */}
      {dernierLot && dernierLot.id !== recherche.lot ? (
        <div className="aide cl-dernier">
          <span>Dernier geste groupé : {dernierLot.libelle.charAt(0).toLowerCase() + dernierLot.libelle.slice(1)}.</span>
          {annulerLot(dernierLot.id, "Annuler")}
        </div>
      ) : null}

      {peutCreer && liste.produits.length ? (
        <form id={FORMULAIRE_LOT} method="post" action={`${base}/lot`} hidden>
          {/* Le bouton par défaut du formulaire, désactivé : Entrée dans un champ (la marque…) n'envoie
              jamais le premier geste de la barre (« En vitrine ») à la place de celui qu'on voulait. */}
          <button type="submit" disabled tabIndex={-1} aria-hidden="true" />
          {Object.entries(vue).filter(([, x]) => x).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}
        </form>
      ) : null}

      {liste.produits.length === 0 ? (
        <div className="vide cat-vide">
          <span className="vide-icone"><Icone nom={q ? "recherche" : "colis"} taille={20} /></span>
          <strong>{q ? "Aucun résultat" : "Rien ici"}</strong>
          <p>{q ? `Aucun produit « ${filtre.libelle.toLowerCase()} » ne correspond à « ${q} ».` : filtre.vide}</p>
          {peutCreer && !q && liste.compteurs.tous === 0 ? (
            <div className="cat-vide-gestes">
              <Link href={`${base}/importer`} className="btn btn-primaire"><Icone nom="importer" /> Importer un fichier</Link>
              <Link href={`${base}/nouveau`} className="btn btn-second"><Icone nom="plus" /> Nouveau produit</Link>
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="cat-liste" role="list">
          {liste.produits.map((p, i) => (
            <Fragment key={p.id}>
            {regrouper && (i === 0 || liste.produits[i - 1].rayon_slug !== p.rayon_slug) ? (
              <li className="cat-groupe">
                {p.rayon_slug ? (
                  <Link href={lien(filtre.cle, 1, { rayon: p.rayon_slug })}>
                    {p.rayon_parent ? <span>{p.rayon_parent} ›</span> : null} <strong>{p.categorie}</strong>
                    <span className="cat-groupe-compte">{rayons.find((r) => r.slug === p.rayon_slug)?.compte}</span>
                  </Link>
                ) : <strong>Sans rayon</strong>}
              </li>
            ) : null}
            <li className="cat-ligne">
              {peutCreer ? (
                <label className="cat-coche">
                  <input type="checkbox" form={FORMULAIRE_LOT} name="p" value={p.id} aria-label={`Cocher « ${p.nom} »`} />
                </label>
              ) : null}
              <Link href={`${base}/${p.id}`} className="cat-ligne-lien">
                <span className="cat-vignette">
                  {p.image ? <Image src={urlFichier(p.image)} alt="" fill sizes="48px" /> : <Icone nom="colis" taille={18} />}
                </span>
                <span className="cat-ligne-nom">
                  <strong>{p.nom}</strong>
                  <span>
                    {(regrouper ? [p.marque] : [p.marque, p.categorie]).filter(Boolean).join(" · ") || (regrouper ? "" : "Sans rayon")}
                    {favoris[p.id] ? <span className="cat-favoris"> · {favoris[p.id]} favori{favoris[p.id] > 1 ? "s" : ""}</span> : null}
                  </span>
                </span>
                <span className="cat-ligne-etat">
                  {p.publie
                    ? <span className="ui-etat ui-etat-point ui-etat-vert">En vitrine</span>
                    : <span className="ui-etat ui-etat-point">Brouillon</span>}
                </span>
                <span className="cat-ligne-var">
                  {p.nb_variantes} version{p.nb_variantes > 1 ? "s" : ""}
                </span>
                <span className="cat-ligne-stock">
                  {siteVitrine ? null : p.stock_total === 0 ? (
                    <span className="ui-etat ui-etat-point ui-etat-rouge">Rupture</span>
                  ) : p.variantes_bas > 0 || (p.variantes_epuisees ?? 0) > 0 ? (
                    <span className="cat-stock-bas">
                      <span className="tabular-nums">{p.stock_total} en stock</span>
                      {(p.variantes_epuisees ?? 0) > 0 ? (
                        <span className="ui-etat ui-etat-point ui-etat-rouge" title="Plus rien en stock pour cette version">
                          {p.variantes_epuisees} version{(p.variantes_epuisees ?? 0) > 1 ? "s" : ""} épuisée{(p.variantes_epuisees ?? 0) > 1 ? "s" : ""}
                        </span>
                      ) : null}
                      {p.variantes_bas > 0 ? (
                        <span className="ui-etat ui-etat-point ui-etat-ambre" title="Sous le seuil d'alerte de la version">
                          {p.variantes_bas} version{p.variantes_bas > 1 ? "s" : ""} en stock bas
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="tabular-nums">{p.stock_total} en stock</span>
                  )}
                </span>
                <span className="cat-ligne-prix">
                  {p.prix_min !== null ? (
                    <>
                      {p.prix_max !== null && p.prix_max > p.prix_min ? <span className="discret">dès </span> : null}
                      <Prix millimes={p.prix_min} />
                    </>
                  ) : <span className="discret">—</span>}
                </span>
              </Link>
            </li>
            </Fragment>
          ))}
        </ul>
      )}

      {peutCreer && liste.produits.length ? (
        <BarreCatalogue formulaire={FORMULAIRE_LOT} total={liste.total} rayons={rayonsChoix} marques={marquesChoix} />
      ) : null}

      <Pagination page={page} pages={pages} total={liste.total} parPage={PAR_PAGE} lien={(n) => lien(filtre.cle, n)} unite={["produit", "produits"]} />

      {/* Le fichier du fournisseur : le dire aussi au bout de la liste, où on le cherche (revue de Luna, C9). */}
      {peutCreer && liste.compteurs.tous > 0 ? (
        <p className="aide cat-import">
          <Icone nom="importer" taille={14} />
          <span>Un fichier de votre caisse ou de votre fournisseur ? <Link href={`${base}/importer`}>Importez-le</Link> : nouveaux articles, prix, stock, tout d&apos;un coup.</span>
        </p>
      ) : null}
    </>
  );
}
