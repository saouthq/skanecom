import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { millimes, slug as slugDe } from "@/lib/console/import";
import { combinaisons, grammesDe, messageCatalogue, referenceProposee } from "@/lib/gestion/catalogue";
import { POIDS_MAX, deposerPhoto, retirerPhoto, typeImage } from "@/lib/gestion/fichiers";
import { messageReception } from "@/lib/gestion/reception";
import { valeursSaisies } from "@/lib/gestion/valeurs";
import { compteVersions } from "@/lib/gestion/mots";

/* Créer un produit : les axes saisis deviennent toutes leurs combinaisons,
   chacune avec sa référence proposée ; la base valide et écrit le tout en
   une fois (gestion_creer_produit). */
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  let f: FormData;
  try {
    f = await req.formData();
  } catch {
    return vers(`/gestion/${slug}/produits/nouveau?${new URLSearchParams({ erreur: "Envoi illisible : recommencez." })}`);
  }
  const saisie: Record<string, string> = {};
  // La photo ne revient pas dans l'adresse (le navigateur ne la rend pas) : seulement le texte.
  for (const [cle, valeur] of f.entries()) if (typeof valeur === "string") saisie[cle] = valeur;
  // `champ` : le champ en cause, que l'écran montre (components/console/ChampEnCause.ts).
  const retour = (message: string, champ?: string) =>
    vers(`/gestion/${slug}/produits/nouveau?${new URLSearchParams({ ...saisie, erreur: message, ...(champ ? { champ } : {}) })}`);
  // « Créer et mettre en vitrine » (bêta, Slim S003).
  const enVitrine = saisie.vitrine === "1";
  delete saisie.vitrine;

  const nom = (saisie.nom ?? "").trim();
  if (!nom) return retour("Donnez un nom au produit.", "nom");
  const prix = millimes(saisie.prix ?? "");
  if (prix === 0) return retour("Le prix doit être supérieur à zéro.", "prix");
  if (!prix || Number.isNaN(prix)) return retour("Prix illisible : écrivez-le en chiffres, par exemple 189,000.", "prix");

  const axes: { cle: string; label: string; valeurs: string[] }[] = [];
  for (const i of [0, 1, 2]) {
    const label = (saisie[`axe_nom_${i}`] ?? "").trim();
    const valeurs = valeursSaisies(saisie[`axe_valeurs_${i}`] ?? "");
    if (!label && valeurs.length === 0) continue;
    if (!label) return retour(`Dites ce qui change entre ${valeurs.slice(0, 3).join(", ")} : la taille, la couleur…`, `axe-nom-${i}`);
    if (valeurs.length === 0) return retour(`${label} : ajoutez au moins une valeur, ou retirez cette ligne.`, `axe-val-${i}`);
    const cle = slugDe(label, 40).replace(/-/g, "_");
    if (!cle) return retour(`« ${label} » n'est pas lisible : écrivez-le en lettres.`, `axe-nom-${i}`);
    if (axes.some((x) => x.cle === cle)) return retour(`« ${label} » est là deux fois : retirez-en une.`, `axe-nom-${i}`);
    axes.push({ cle, label, valeurs });
  }
  // Le stock : une case par taille et couleur (`stock:S|Noir`), sinon « le même partout » (`stock`).
  for (const [cle, valeur] of Object.entries(saisie)) {
    if ((cle === "stock" || cle.startsWith("stock:")) && !/^\d{0,5}$/.test(valeur.replace(/\s/g, ""))) {
      return retour("Stock illisible : un nombre de pièces, en chiffres, par exemple 5.", cle);
    }
  }
  const poids = grammesDe(saisie.poids ?? "", saisie.poids_unite ?? "kg");
  if (Number.isNaN(poids)) return retour("Poids illisible : écrivez par exemple 2,5 en kg, ou 800 en g.", "poids");
  const photo = f.get("photo");
  let corpsPhoto: ArrayBuffer | null = null;
  if (photo instanceof File && photo.size > 0) {
    if (photo.size > POIDS_MAX) return retour(`« ${photo.name} » pèse plus de 10 Mo : choisissez-en une autre.`, "photo");
    corpsPhoto = await photo.arrayBuffer();
    if (!typeImage(new Uint8Array(corpsPhoto, 0, Math.min(16, corpsPhoto.byteLength)))) return retour(`« ${photo.name} » n'est pas une photo JPEG, PNG ou WebP.`, "photo");
  }
  const combis = combinaisons(axes);
  if (combis.length > 100) return retour(`${combis.length} versions, c'est trop : 100 au plus. Retirez des valeurs.`, "axe-val-0");
  const stockDe = (options: Record<string, string>) =>
    Number((saisie[`stock:${axes.map((x) => options[x.cle]).join("|")}`] ?? saisie.stock ?? "").replace(/\s/g, "") || 0);

  if (enVitrine && !combis.some((options) => stockDe(options) > 0)) {
    return retour("Dites combien vous en avez : sans stock, vos clients le verraient épuisé. Ou créez-le sans le mettre en vitrine.", "stock");
  }

  const base = (saisie.sku ?? "").trim() || nom;
  const sb = await clientSession();
  // Jamais une référence déjà prise dans la boutique (« Valise rigide ABS 4 roues cabine » et
  // « … moyenne » commencent pareil) : composée par nous, on suffixe -2, -3, comme l'ajout de versions.
  const { data: lues } = await sb.from("variantes").select("sku, produits(nom_fr)").eq("boutique_id", boutique.boutique_id)
    .ilike("sku", `${referenceProposee(base, [])}%`).limit(5000);
  const prises = (lues ?? []) as unknown as { sku: string; produits: { nom_fr: string | null } | null }[];
  // Une référence TAPÉE et déjà prise se dit : un quincaillier retrouvait « ART1077-2 » dans son catalogue sans
  // l'avoir voulu (alpha, 23/12). Composée par nous, elle se décale sans déranger personne.
  if ((saisie.sku ?? "").trim()) {
    const voulues = new Set(combis.map((options) => referenceProposee(base, axes.map((x) => options[x.cle])).toUpperCase()));
    const deja = prises.find((x) => voulues.has(x.sku.toUpperCase()));
    if (deja) return retour(`La référence ${deja.sku} est déjà celle de « ${deja.produits?.nom_fr ?? "un autre article"} ». Mettez-en une autre, ou laissez vide : on la compose pour vous.`, "sku");
  }
  const vues = new Set(prises.map((x) => x.sku.toUpperCase()));
  const variantes = combis.map((options) => {
    let sku = referenceProposee(base, axes.map((x) => options[x.cle]));
    for (let n = 2; vues.has(sku.toUpperCase()); n++) sku = `${referenceProposee(base, axes.map((x) => options[x.cle]))}-${n}`;
    vues.add(sku.toUpperCase());
    return { options, sku };
  });

  const { data, error } = await sb.rpc("gestion_creer_produit", {
    p_boutique_id: boutique.boutique_id,
    p_nom: nom,
    p_slug: slugDe(nom) || "produit",
    p_categorie_id: saisie.categorie_id || null,
    p_prix: prix,
    p_axes: axes.map(({ cle, label }) => ({ cle, label })),
    p_variantes: variantes,
  });
  if (error) return retour(messageCatalogue(error.hint, error.message));
  const cree = data as { id: string; slug: string };
  const fiche = `/gestion/${slug}/produits/${cree.id}`;
  const d = compteVersions(axes.map((x) => x.label), variantes.length);
  // Le produit existe : ce qui suit ne le défait pas. Un pas qui échoue est dit sur la fiche, où il se refait.
  const manque: string[] = [];

  const marque = (saisie.marque ?? "").trim(), description = (saisie.description ?? "").trim();
  const ecritFiche = (publie: boolean) => sb.rpc("gestion_enregistrer_produit", {
    p_boutique_id: boutique.boutique_id, p_produit_id: cree.id, p_version: null,
    p_champs: { nom, description, marque, categorie_id: saisie.categorie_id || null, publie, mis_en_avant: false },
  });
  if (marque || description) {
    const { error: e } = await ecritFiche(false);
    if (e) manque.push(`${[description ? "la description" : "", marque ? "la marque" : ""].filter(Boolean).join(" et ")} (à écrire dans l'onglet Général)`);
  }

  if (corpsPhoto) {
    let chemin: string | null = null;
    try {
      chemin = await deposerPhoto(`${slug}/produits/${cree.id}`, corpsPhoto, null);
    } catch (e) {
      console.error("nouveau produit : dépôt de la photo en échec", e);
    }
    const { error: e } = chemin
      ? await sb.rpc("gestion_ajouter_photo", { p_boutique_id: boutique.boutique_id, p_produit_id: cree.id, p_chemin: chemin, p_alt: null })
      : { error: { message: "dépôt" } };
    if (e) {
      if (chemin) await retirerPhoto(chemin).catch(() => {});
      manque.push("la photo (à ajouter dans l'onglet Photos)");
    }
  }

  // Le poids d'une pièce (le même pour chaque déclinaison) et le taux de TVA.
  if (poids !== null) {
    const { data: ids } = await sb.from("variantes").select("id").eq("boutique_id", boutique.boutique_id).eq("produit_id", cree.id);
    const { error: e } = await sb.rpc("gestion_enregistrer_poids", {
      p_boutique_id: boutique.boutique_id, p_variantes: ((ids ?? []) as { id: string }[]).map((x) => x.id), p_grammes: poids,
    });
    if (e) manque.push(`le poids (${e.hint === "poids" ? e.message : "à écrire sur la fiche, onglet Prix et stock"})`);
  }
  if (saisie.tva) {
    const { error: e } = await sb.rpc("gestion_enregistrer_tva", { p_boutique_id: boutique.boutique_id, p_produit_id: cree.id, p_tva: saisie.tva });
    if (e) manque.push("la TVA (à choisir sur la fiche, onglet Prix et stock)");
  }

  // Le code-barres scanné à la création : celui de la déclinaison, quand il n'y en a qu'une.
  const codeBarres = (saisie.code_barres ?? "").trim().slice(0, 40);
  if (codeBarres) {
    if (variantes.length > 1) manque.push("le code-barres (plusieurs versions : scannez celui de chacune, onglet Prix et stock)");
    else {
      const { data: seule } = await sb.from("variantes").select("id").eq("boutique_id", boutique.boutique_id).eq("produit_id", cree.id).limit(1);
      const vid = ((seule ?? []) as { id: string }[])[0]?.id;
      const { error: e } = vid
        ? await sb.rpc("gestion_enregistrer_code_barres", { p_boutique_id: boutique.boutique_id, p_variante_id: vid, p_code: codeBarres })
        : { error: { message: "version introuvable", hint: null } };
      if (e) manque.push(`le code-barres (${e.hint === "code_double" || e.hint === "code_barres" ? e.message : "à scanner sur la fiche, onglet Prix et stock"})`);
    }
  }

  let recu = 0;
  if (variantes.some((x) => stockDe(x.options) > 0)) {
    const { data: ids } = await sb.from("variantes").select("id, options").eq("boutique_id", boutique.boutique_id).eq("produit_id", cree.id);
    const lignes = ((ids ?? []) as { id: string; options: Record<string, string> }[])
      .map((x) => ({ variante_id: x.id, quantite: stockDe(x.options) })).filter((x) => x.quantite > 0);
    const { error: e } = await sb.rpc("gestion_reception", {
      p_boutique_id: boutique.boutique_id,
      p_lignes: lignes.map((x) => ({ variante_id: x.variante_id, quantite: String(x.quantite) })),
      p_commentaire: "Stock de départ (création du produit)",
    });
    if (e) manque.push(`le stock de départ (${messageReception(e.hint, e.message)})`);
    else recu = lignes.reduce((n, x) => n + x.quantite, 0);
  }

  const quoi = axes.length ? `, avec ${d}` : "";
  // En vitrine tout de suite, si tout ce qu'il a tapé est bien enregistré : sinon il reste en brouillon, à finir.
  let publie = false;
  if (enVitrine && manque.length === 0) {
    const { error: e } = await ecritFiche(true);
    if (e) manque.push("la mise en vitrine (le bouton « Mettre en vitrine », en haut de la fiche)");
    else publie = true;
  }
  const sansRayon = publie && !saisie.categorie_id
    && Boolean((await sb.from("categories").select("id", { count: "exact", head: true }).eq("boutique_id", boutique.boutique_id)).count);
  const ok = publie
    ? `Produit créé et mis en vitrine${quoi}${quoi ? " et" : ", avec"} ${recu} pièce${recu > 1 ? "s" : ""} en stock.${sansRayon ? " Il n'est dans aucun rayon : choisissez-en un, vos clients le trouveront dans le menu." : ""}`
    : recu > 0
    ? `Produit créé en brouillon${quoi}${quoi ? " et" : ", avec"} ${recu} pièce${recu > 1 ? "s" : ""} en stock. Regardez la fiche, puis mettez-le en vitrine.`
    : `Produit créé en brouillon${quoi}. Dites combien vous en avez, puis mettez-le en vitrine.`;
  const p = new URLSearchParams({ ok });
  if (manque.length) p.set("erreur", `Pas enregistré : ${manque.join(", ")}.`);
  // cree=1 : la fiche mène à son stock, à taper en une fois (s'il n'est pas déjà là).
  if (!recu) p.set("cree", "1");
  // Seize articles à la suite : le suivant est à un geste.
  else if (publie) p.set("autre", "1");
  return vers(`${fiche}?${p}`);
}
