import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { millimes } from "@/lib/console/import";
import { formateMontant } from "@/lib/prix";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { retirerPhoto } from "@/lib/gestion/fichiers";
import { messageAchats } from "@/lib/gestion/achats";
import { grammesDe, messageCatalogue, referenceProposee, type FicheProduit } from "@/lib/gestion/catalogue";
import { phraseARecompter } from "@/lib/gestion/comptage";
import type { EcranReassort } from "@/lib/gestion/reassort";

/* ============================================================================
   LES GESTES SUR UN PRODUIT — formulaires HTML ordinaires, réponse par une
   redirection 303 vers la fiche (à la hauteur de la déclinaison touchée).
   Même origine exigée ; l'appel se fait avec la session du membre, la base
   revérifie son rôle (…_gestion_catalogue.sql).
   ========================================================================== */

export const dynamic = "force-dynamic";

/** « 189,000 » → 189000 millimes ; `undefined` si illisible, `null` si vide. */
function prix(texte: FormDataEntryValue | null): number | null | undefined {
  const m = millimes(String(texte ?? ""));
  if (m === null) return null;
  return Number.isNaN(m) ? undefined : m;
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, id } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const fiche = `/gestion/${slug}/produits/${id}`;
  // Un geste réussi : la vitrine le montre dès la visite suivante (sans attendre son cache).
  const ici = (ancre?: string) => (m: string, ok = false) => {
    if (ok) rafraichirVitrine(slug);
    return vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}${ancre ? `#${ancre}` : ""}`);
  };
  const b = boutique.boutique_id;
  const sb = await clientSession();

  /** Enregistre une déclinaison (prix, prix barré, alerte, minimum, mise en vente, et — s'ils sont à
   *  l'écran — code-barres, poids, prix d'achat, prix pro). `lit` et `a` lisent ses champs dans le formulaire. */
  const enregistreVariante = async (
    vid: string, lit: (k: string) => FormDataEntryValue | null, a: (k: string) => boolean,
  ): Promise<{ ok: string } | { erreur: string }> => {
    const txt = (k: string) => String(lit(k) ?? "").trim();
    const p = prix(lit("prix"));
    const pb = prix(lit("prix_barre"));
    if (p === 0) return { erreur: "Le prix doit être supérieur à zéro." };
    if (!p) return { erreur: "Prix illisible : écrivez par exemple 189,000." };
    if (pb === undefined) return { erreur: "Prix barré illisible : écrivez par exemple 229,000, ou laissez vide." };
    // Le minimum : absent du formulaire, il reste tel quel en base.
    const minimum = txt("minimum") ? Number.parseInt(txt("minimum"), 10) : null;
    // Le poids d'une pièce, en kg ou en g : lu avant d'enregistrer quoi que ce soit.
    const poids = a("poids") ? grammesDe(txt("poids"), txt("poids_unite")) : null;
    if (Number.isNaN(poids)) return { erreur: "Poids illisible : écrivez par exemple 2,5 en kg, ou 800 en g." };
    if (minimum !== null && !(minimum >= 1 && minimum <= 999)) return { erreur: "Minimum illisible : de 1 (à l'unité) à 999 pièces." };
    const { error } = await sb.rpc("gestion_enregistrer_variante", {
      p_boutique_id: b, p_variante_id: vid, p_prix: p, p_prix_barre: pb, p_seuil: Number.parseInt(txt("seuil"), 10), p_actif: lit("actif") === "1",
      p_quantite_min: minimum,
    });
    if (error) return { erreur: messageCatalogue(error.hint, error.message) };
    // Le code-barres : vide le retire ; déjà pris par une autre déclinaison, la base le dit.
    if (a("code_barres")) {
      const { error: e } = await sb.rpc("gestion_enregistrer_code_barres", { p_boutique_id: b, p_variante_id: vid, p_code: txt("code_barres") || null });
      if (e) return { erreur: e.hint === "code_double" || e.hint === "code_barres" ? `${e.message}.` : messageCatalogue(e.hint, e.message) };
    }
    // Vide : le poids se retire (la pièce compte alors pour 0 dans le colis).
    if (a("poids")) {
      const { error: e } = await sb.rpc("gestion_enregistrer_poids", { p_boutique_id: b, p_variantes: [vid], p_grammes: poids });
      if (e) return { erreur: `${messageCatalogue(e.hint, e.message)}.` };
    }
    // Le prix d'achat (réglage achats.suivi) : seulement si le champ est à l'écran ; vide le retire.
    if (a("prix_achat")) {
      const pa = prix(lit("prix_achat"));
      if (pa === undefined) return { erreur: "Prix d'achat illisible : écrivez par exemple 120,500, ou laissez vide." };
      const { error: e } = await sb.rpc("gestion_enregistrer_cout", { p_boutique_id: b, p_variante_id: vid, p_prix_achat: pa });
      if (e) return { erreur: messageAchats(e.hint, e.message) };
    }
    // Le prix pro (module comptes_pro) : seulement si le champ est à l'écran ; vide le retire.
    let pro: number | null = null;
    if (a("prix_pro")) {
      const pp = prix(lit("prix_pro"));
      if (pp === undefined) return { erreur: "Prix pro illisible : écrivez par exemple 166,000, ou laissez vide. Le reste est enregistré." };
      const { error: e } = await sb.rpc("gestion_enregistrer_prix_pro", { p_boutique_id: b, p_variante_id: vid, p_prix_pro: pp });
      if (e) return { erreur: `${messageCatalogue(e.hint, e.message)}. Le reste est enregistré.` };
      pro = pp;
    }
    return { ok: `Enregistré : ${formateMontant(p)} TND${pro ? `, ${formateMontant(pro)} TND aux pros` : ""}${minimum && minimum > 1 ? `, ${minimum} pièces au moins par commande` : ""}${lit("actif") === "1" ? "" : ", hors vente"}.` };
  };

  switch (texte("action")) {
    case "fiche": {
      const retour = ici("t-fiche");
      const { error } = await sb.rpc("gestion_enregistrer_produit", {
        p_boutique_id: b, p_produit_id: id, p_version: texte("version") || null,
        p_champs: {
          nom: texte("nom"), description: texte("description"), marque: texte("marque"),
          categorie_id: texte("categorie_id") || null, publie: f.get("publie") === "1", mis_en_avant: f.get("mis_en_avant") === "1",
        },
      });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      // « Mettre en vitrine », en tête : rien de ce qui est écrit plus bas n'est parti avec (nadia N077).
      const dit = texte("geste") === "vitrine" ? "" : "Fiche enregistrée. ";
      if (f.get("publie") === "1" && !texte("categorie_id")) {
        // En vitrine, dans aucun rayon : le dire (sauf si la boutique n'a pas de rayon du tout).
        const { count } = await sb.from("categories").select("id", { count: "exact", head: true }).eq("boutique_id", b);
        if (count) return retour(`${dit}Le produit est en vitrine, mais dans aucun rayon : vos clients ne le trouvent que dans « Tout le catalogue » et par la recherche. Choisissez-lui un rayon, dans l'onglet Fiche.`, true);
      }
      return retour(f.get("publie") === "1" ? `${dit}Le produit est en vitrine.` : `${dit}Le produit n'est pas en vitrine.`, true);
    }

    case "tva": {
      // Le taux de TVA de l'article ; vide : celui de la boutique (réglage catalogue.tva_defaut).
      const retour = ici("t-declinaisons");
      const { error } = await sb.rpc("gestion_enregistrer_tva", { p_boutique_id: b, p_produit_id: id, p_tva: texte("tva") });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      return retour(texte("tva") ? `TVA de l'article : ${texte("tva")} %.` : "Cet article n'a plus de taux à lui.", true);
    }

    case "referencement": {
      // Le titre et la description « pour Google » (migration …_referencement) ; vides : la vitrine les compose.
      const retour = ici("t-google");
      const { error } = await sb.rpc("gestion_enregistrer_referencement_produit", {
        p_boutique_id: b, p_produit_id: id, p_titre: texte("meta_titre"), p_description: texte("meta_description"),
      });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      return retour("Enregistré : Google le lira à son prochain passage.", true);
    }

    case "variante": {
      const vid = texte("variante_id");
      const retour = ici(`var-${vid}`);
      const r = await enregistreVariante(vid, (k) => f.get(k), (k) => f.has(k));
      return "erreur" in r ? retour(r.erreur) : retour(r.ok, true);
    }

    case "variantes": {
      // Plusieurs déclinaisons modifiées, un seul « Enregistrer » : les champs de chacune sont préfixés
      // par son identifiant (« <id>.prix »). La première qui refuse arrête la série et dit où.
      const ids = f.getAll("v").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
      if (!ids.length) return ici("t-declinaisons")("Rien à enregistrer.");
      let faites = 0;
      for (const vid of ids) {
        const r = await enregistreVariante(vid, (k) => f.get(`${vid}.${k}`), (k) => f.has(`${vid}.${k}`));
        if ("erreur" in r) {
          return ici(`var-${vid}`)(`${r.erreur}${faites ? ` ${faites} autre${faites > 1 ? "s sont enregistrées" : " est enregistrée"}.` : ""}`);
        }
        faites += 1;
      }
      return ici("t-declinaisons")(`${faites} version${faites > 1 ? "s enregistrées" : " enregistrée"}.`, true);
    }

    case "afficher_prix_barres": {
      // Depuis la fiche : le prix barré saisi, la vitrine le montre (le réglage
      // de toute la boutique, Réglages → Fonctions de la vitrine ; la base
      // revérifie le rôle et le module).
      const retour = ici("t-declinaisons");
      const { error } = await sb.rpc("gestion_enregistrer_reglages", { p_boutique_id: b, p_valeurs: { "catalogue.afficher_prix_barres": true } });
      if (error) return retour(`Les prix barrés restent masqués : ${error.message}`);
      return retour("La vitrine affiche maintenant les prix barrés, sur toutes les fiches qui en ont un.", true);
    }

    case "prix_toutes": {
      // Un prix pour toutes les déclinaisons : le reste de chaque ligne (alerte,
      // mise en vente ; le minimum, passé à null) reste tel qu'il est en base.
      const retour = (m: string, ok = false) => {
        if (ok) rafraichirVitrine(slug);
        return vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m, toutes: "1" })}#${ok ? "t-declinaisons" : "var-toutes"}`);
      };
      const p = prix(f.get("prix"));
      const pb = prix(f.get("prix_barre"));
      if (p === 0) return retour("Le prix doit être supérieur à zéro.");
      if (!p) return retour("Prix illisible : écrivez par exemple 189,000.");
      if (pb === undefined) return retour("Prix barré illisible : écrivez par exemple 229,000, ou laissez vide.");
      // Le même pour toutes : vérifié une fois, avant d'en toucher aucune — le
      // refus ne nomme pas une déclinaison, et rien n'est changé à moitié.
      if (pb !== null && pb <= p) {
        return retour(`Le prix barré (${formateMontant(pb)} TND) doit être supérieur au prix (${formateMontant(p)} TND) : c'est l'ancien prix, celui qu'on barre.`);
      }
      const { data } = await sb.rpc("gestion_produit", { p_boutique_id: b, p_produit_id: id });
      const variantes = (data as FicheProduit | null)?.variantes ?? [];
      if (!variantes.length) return retour("Produit introuvable.");
      let faites = 0;
      for (const v of variantes) {
        const { error } = await sb.rpc("gestion_enregistrer_variante", {
          p_boutique_id: b, p_variante_id: v.id, p_prix: p, p_prix_barre: pb, p_seuil: v.seuil, p_actif: v.actif, p_quantite_min: null,
        });
        if (error) {
          if (faites) rafraichirVitrine(slug);
          return retour(`${v.libelle ?? v.sku} : ${messageCatalogue(error.hint, error.message)}${faites ? ` (${faites} sur ${variantes.length} déjà au nouveau prix)` : ""}.`);
        }
        faites++;
      }
      return retour(`Les ${faites} versions sont à ${formateMontant(p)} TND${pb ? `, barré ${formateMontant(pb)} TND` : ""}.`, true);
    }

    case "compter": {
      // « J'en ai 2 » : les chiffres retapés sur la fiche (components/console/StockFiche.tsx). Chaque case
      // changée passe par l'inventaire, qui fait le mouvement ; une case laissée telle quelle ne dit rien.
      const parLieu = new Map<string, Record<string, string>>();
      const vus = new Map<string, Record<string, number>>();
      for (const [cle, valeur] of f.entries()) {
        const m = /^n\.([0-9a-f-]{36})?\.([0-9a-f-]{36})$/.exec(cle);
        if (!m || typeof valeur !== "string") continue;
        const n = valeur.replace(/\s/g, "");
        if (!/^\d{1,6}$/.test(n)) return vers(`${fiche}?${new URLSearchParams({ erreur: "Un nombre de pièces, en chiffres : 0 s'il n'y en a plus.", champ: cle })}#t-stock`);
        const avant = texte(`avant.${m[1] ?? ""}.${m[2]}`);
        if (n === avant) continue;
        parLieu.set(m[1] ?? "", { ...(parLieu.get(m[1] ?? "") ?? {}), [m[2]]: n });
        // Une vente pendant que la fiche était ouverte ne s'efface pas : cette case est à recompter (alpha, Mourad N081).
        if (/^\d{1,6}$/.test(avant)) vus.set(m[1] ?? "", { ...(vus.get(m[1] ?? "") ?? {}), [m[2]]: Number(avant) });
      }
      const retour = (m: string, ok = false, plus: Record<string, string> = {}) =>
        vers(`${fiche}?${new URLSearchParams({ ...(ok ? { ok: m } : { erreur: m }), ...plus })}#t-stock`);
      if (!parLieu.size) return retour("Rien de changé : ces chiffres étaient déjà les bons.", true);
      let manquent = 0;
      let faits = 0;
      const bouge: string[] = [];
      for (const [lieu, comptes] of parLieu) {
        const { data, error } = lieu
          ? await sb.rpc("gestion_inventaire_lieu", { p_boutique_id: b, p_lieu_id: lieu, p_comptes: comptes, p_note: "Compté sur la fiche", p_vus: vus.get(lieu) ?? null })
          : await sb.rpc("gestion_inventaire", { p_boutique_id: b, p_comptes: comptes, p_note: "Compté sur la fiche", p_vus: vus.get(lieu) ?? null });
        if (error) return retour(messageCatalogue(error.hint, error.message));
        const r = data as { ecarts: number; confirmes: number; manquent?: { manque: number }[]; a_recompter?: string[] };
        manquent += (r.manquent ?? []).reduce((n, x) => n + x.manque, 0);
        faits += r.ecarts + r.confirmes;
        bouge.push(...(r.a_recompter ?? []));
      }
      const aRecompter = phraseARecompter(bouge);
      if (!faits) return retour(aRecompter);
      rafraichirVitrine(slug);
      const { data: apres } = await sb.rpc("gestion_produit", { p_boutique_id: b, p_produit_id: id });
      const total = ((apres as FicheProduit | null)?.variantes ?? []).filter((v) => v.actif).reduce((n, v) => n + v.stock, 0);
      const changees = [...parLieu.values()].flatMap((c) => Object.keys(c));
      // Revenue en stock, la pièce attendue (« Prévenez-moi ») : le message propose de prévenir.
      const { data: ecran } = await sb.rpc("gestion_alertes_retour", { p_boutique_id: b });
      const prevenir = ((ecran as EcranReassort | null)?.pieces ?? []).filter((x) => changees.includes(x.variante_id)).reduce((n, x) => n + x.a_prevenir.length, 0);
      return retour(
        `Stock enregistré : ${total} pièce${total > 1 ? "s" : ""} à vendre.${manquent ? ` Attention, il en manque ${manquent} pour les commandes en cours.` : ""}${aRecompter ? ` ${aRecompter}` : ""}`,
        true, prevenir > 0 ? { prevenir: String(prevenir) } : {});
    }

    case "stock": {
      const vid = texte("variante_id");
      // Une erreur garde le mouvement de stock ouvert (stock=…), pour corriger.
      const retour = (m: string, ok = false) =>
        vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m, stock: vid })}#var-${vid}`);
      const quantite = Number.parseInt(texte("quantite"), 10);
      if (!Number.isFinite(quantite) || quantite < 0) return retour("Quantité illisible.");
      // « Autre… » : le mouvement choisi dans la liste (retour d'un client, perte, défectueux…).
      const mode = texte("mode") === "autre" ? texte("motif") : texte("mode");
      // Plusieurs lieux de stock : le mouvement se fait dans le lieu choisi.
      const lieu = /^[0-9a-f-]{36}$/.test(texte("lieu")) ? texte("lieu") : null;
      const { data, error } = lieu
        ? await sb.rpc("gestion_mouvement_stock_lieu", {
          p_boutique_id: b, p_variante_id: vid, p_lieu_id: lieu, p_mode: mode, p_quantite: quantite, p_commentaire: texte("commentaire") || null,
        })
        : await sb.rpc("gestion_mouvement_stock", {
          p_boutique_id: b, p_variante_id: vid, p_mode: mode, p_quantite: quantite, p_commentaire: texte("commentaire") || null,
        });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      const pieces = `${quantite} pièce${quantite > 1 ? "s" : ""}`;
      const AUTRES: Record<string, string> = {
        retour_client: `Retour d'un client : ${pieces} remise${quantite > 1 ? "s" : ""} en vente`,
        perte: `Perte de ${pieces} enregistrée`,
        defectueux: `${pieces} défectueuse${quantite > 1 ? "s" : ""} mise${quantite > 1 ? "s" : ""} de côté`,
        retour_fournisseur: `Retour au fournisseur de ${pieces} enregistré`,
        interne: `Sortie de ${pieces} (échantillon, usage interne) enregistrée`,
      };
      const libelle = mode === "reception" ? `Réception de ${pieces} enregistrée` : mode === "casse" ? `Casse de ${pieces} enregistrée`
        : mode === "inventaire" ? "Inventaire enregistré" : (AUTRES[mode] ?? "Mouvement enregistré");
      // Revenue en stock, la pièce attendue (« Prévenez-moi ») : la suite est de
      // prévenir ceux qui l'attendaient — le message le propose (?prevenir=n).
      let prevenir = 0;
      if (["reception", "retour_client", "inventaire"].includes(mode) && Number(data) > 0) {
        const { data: ecran } = await sb.rpc("gestion_alertes_retour", { p_boutique_id: b });
        prevenir = (ecran as EcranReassort | null)?.pieces.find((x) => x.variante_id === vid)?.a_prevenir.length ?? 0;
      }
      if (prevenir > 0) {
        return vers(`${fiche}?${new URLSearchParams({ ok: `${libelle} : ${data} en stock.`, prevenir: String(prevenir) })}#var-${vid}`);
      }
      // L'inventaire compte l'étagère : les pièces promises à des commandes pas encore parties n'y sont plus à vendre.
      const promises = mode === "inventaire" ? quantite - Number(data) : 0;
      if (promises > 0) {
        return retour(`${libelle} : ${quantite} sur l'étagère, dont ${promises} promise${promises > 1 ? "s" : ""} à des commandes en cours — ${data} à vendre.`, true);
      }
      return retour(`${libelle} : ${data} en stock.`, true);
    }

    case "transferer": {
      const vid = texte("variante_id");
      const retour = (m: string, ok = false) =>
        vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m, transfert: vid })}#var-${vid}`);
      const quantite = Number.parseInt(texte("quantite"), 10);
      if (!Number.isFinite(quantite) || quantite <= 0) return retour("Quantité illisible.");
      const { data, error } = await sb.rpc("gestion_transferer_stock", {
        p_boutique_id: b, p_variante_id: vid, p_de: texte("de") || null, p_vers: texte("vers") || null, p_quantite: quantite, p_note: texte("commentaire") || null,
      });
      if (error) return retour(["lieu", "stock", "quantite"].includes(error.hint ?? "") ? `${messageCatalogue(undefined, error.message)}.` : messageCatalogue(error.hint, error.message));
      const t = data as { de: string; vers: string; quantite: number; reste: number; la_bas: number };
      return retour(`${t.quantite} pièce${t.quantite > 1 ? "s" : ""} transférée${t.quantite > 1 ? "s" : ""} : il en reste ${t.reste} à « ${t.de} », ${t.la_bas} à « ${t.vers} ».`, true);
    }

    case "ajouter-declinaisons": {
      // Une ou plusieurs déclinaisons, et peut-être un axe de plus (components/console/AjoutDeclinaisons).
      const retour = (m: string) => vers(`${fiche}?${new URLSearchParams({ erreur: m, ajouter: "1" })}#t-ajouter`);
      const p = prix(f.get("prix"));
      if (p === 0) return retour("Le prix doit être supérieur à zéro.");
      if (!p) return retour("Prix illisible : écrivez par exemple 189,000.");
      let lignes: { options: Record<string, string> }[] = [];
      try { lignes = JSON.parse(texte("lignes") || "[]"); } catch { lignes = []; }
      if (!Array.isArray(lignes) || !lignes.length) return retour("Touchez au moins une nouvelle valeur.");
      const { data } = await sb.rpc("gestion_produit", { p_boutique_id: b, p_produit_id: id });
      const produit = data as FicheProduit | null;
      // Les références : à partir de celle qui existe (DT7508-QZ → DT7508-QZ-ROU), sinon de leur début
      // commun, sinon du nom du produit ; jamais une référence déjà prise dans la boutique.
      const skus = (produit?.variantes ?? []).map((v) => v.sku);
      // Le début commun des références existantes, morceau par morceau (VAL-ABS-CAB-NOI, VAL-ABS-MOY-NOI → VAL-ABS).
      const morceaux = skus.map((x) => x.split("-"));
      const communs: string[] = [];
      for (let i = 0; morceaux.length && morceaux.every((m) => m[i] !== undefined && m[i] === morceaux[0][i]); i++) communs.push(morceaux[0][i]);
      const commun = skus.length === 1 ? skus[0] : communs.join("-");
      const base = commun.length >= 3 ? commun : (produit?.nom ?? "REF");
      const ordre = [...(produit?.axes ?? []).map((a) => a.cle), "__nouvel"];
      const tete = referenceProposee(base, []);
      const { data: prises } = await sb.from("variantes").select("sku").eq("boutique_id", b).ilike("sku", `${tete}%`).limit(5000);
      const vues = new Set(((prises ?? []) as { sku: string }[]).map((x) => x.sku.toUpperCase()));
      const avecSku = lignes.map((l) => {
        const vals = ordre.filter((k) => l.options?.[k]).map((k) => String(l.options[k]));
        // Pour une déclinaison unique, la queue ne reprend que ce qui la distingue (la nouvelle valeur).
        let sku = referenceProposee(base, skus.length <= 1 ? vals.slice(-1) : vals);
        for (let n = 2; vues.has(sku.toUpperCase()); n++) sku = `${referenceProposee(base, skus.length <= 1 ? vals.slice(-1) : vals)}-${n}`;
        vues.add(sku.toUpperCase());
        return { options: l.options, sku };
      });
      const { data: n, error } = await sb.rpc("gestion_ajouter_declinaisons", {
        p_boutique_id: b, p_produit_id: id, p_nouvel_axe: texte("nouvel_axe"), p_valeur_actuelle: texte("valeur_actuelle"),
        p_lignes: avecSku, p_prix: p,
      });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      rafraichirVitrine(slug);
      const k = Number(n ?? avecSku.length);
      const ok = k > 1
        ? `${k} versions ajoutées (${avecSku.slice(0, 3).map((x) => x.sku).join(", ")}${k > 3 ? "…" : ""}). Dites combien vous en avez.`
        : `Version ajoutée (${avecSku[0].sku}). Dites combien vous en avez.`;
      return vers(`${fiche}?${new URLSearchParams({ ok })}#t-declinaisons`);
    }

    case "corriger-declinaison": {
      // Ses valeurs et sa référence (une faute dans une taille, une référence fausse).
      const vid = texte("variante_id");
      const options: Record<string, string> = {};
      for (const [cle, valeur] of f.entries()) if (cle.startsWith("axe.")) options[cle.slice(4)] = String(valeur).trim();
      const { error } = await sb.rpc("gestion_corriger_declinaison", { p_boutique_id: b, p_variante_id: vid, p_options: options, p_sku: texte("sku") });
      // Refusé : le formulaire se rouvre sur elle, le message en tête.
      if (error) return vers(`${fiche}?${new URLSearchParams({ erreur: messageCatalogue(error.hint, error.message), corriger: vid })}#var-${vid}`);
      rafraichirVitrine(slug);
      return vers(`${fiche}?${new URLSearchParams({ ok: "Corrigé." })}#var-${vid}`);
    }

    case "renommer-axe": {
      // Le nom d'un axe et de ses valeurs, sur toutes les déclinaisons (« Noir » → « Noir mat » partout).
      const cle = texte("cle");
      const valeurs: Record<string, string> = {};
      for (const [k, v] of f.entries()) if (k.startsWith("val.")) valeurs[k.slice(4)] = String(v).trim();
      const { error } = await sb.rpc("gestion_renommer_axe", { p_boutique_id: b, p_produit_id: id, p_cle: cle, p_label: texte("label"), p_valeurs: valeurs });
      if (error) return versAvecErreur(`${fiche}#t-noms`, messageCatalogue(error.hint, error.message));
      rafraichirVitrine(slug);
      return vers(`${fiche}?${new URLSearchParams({ ok: `« ${texte("label")} » : les noms sont à jour, partout sur le produit.` })}#t-declinaisons`);
    }

    case "deplacer-declinaison": {
      const vid = texte("variante_id");
      const { error } = await sb.rpc("gestion_deplacer_declinaison", { p_boutique_id: b, p_variante_id: vid, p_sens: texte("sens") });
      if (error) return versAvecErreur(`${fiche}#var-${vid}`, messageCatalogue(error.hint, error.message));
      rafraichirVitrine(slug);
      return vers(`${fiche}#var-${vid}`);
    }

    case "technique": {
      const retour = ici("t-technique");
      const valeurs: Record<string, string> = {};
      for (const [cle, valeur] of f.entries()) {
        if (cle.startsWith("car.")) valeurs[cle.slice(4)] = String(valeur).slice(0, 120);
      }
      const { error } = await sb.rpc("gestion_enregistrer_caracteristiques", {
        p_boutique_id: b, p_produit_id: id, p_version: texte("version") || null, p_valeurs: valeurs,
      });
      if (error) return retour(messageCatalogue(error.hint, error.message));
      return retour("Fiche technique enregistrée.", true);
    }

    case "paliers": {
      const retour = ici("paliers");
      const paliers: { quantite: number; prix_millimes: number }[] = [];
      for (const i of [0, 1, 2]) {
        const q = texte(`palier.${i}.quantite`);
        const p = prix(f.get(`palier.${i}.prix`));
        if (!q && p === null) continue;
        if (!/^\d{1,2}$/.test(q) || !p) return retour("Chaque ligne remplie : un nombre de pièces (2 à 50) et un prix total, par exemple 99,000.");
        paliers.push({ quantite: Number(q), prix_millimes: p });
      }
      const { error } = await sb.rpc("gestion_enregistrer_paliers", { p_boutique_id: b, p_produit_id: id, p_paliers: paliers });
      if (error) return retour(error.hint === "role" ? "Seuls le propriétaire et les administrateurs règlent les prix." : error.message);
      return retour(paliers.length ? "Prix par quantité enregistrés : la vitrine et la commande les appliquent." : "Plus de prix par quantité sur ce produit.", true);
    }

    case "dupliquer": {
      // Un produit voisin (« la même en 18 V ») : on part de celui-ci au lieu de tout ressaisir.
      const { data, error } = await sb.rpc("gestion_dupliquer_produit", { p_boutique_id: b, p_produit_id: id });
      if (error) return ici()(messageCatalogue(error.hint, error.message));
      const copie = data as { id: string };
      // « Avec le même stock » : les mêmes nombres, taille par taille, par un mouvement chacun.
      let pieces = 0;
      let sansStock = "";
      if (f.get("avec_stock") === "1") {
        const { data: n, error: e } = await sb.rpc("gestion_copier_stock", { p_boutique_id: b, p_de: id, p_vers: copie.id });
        if (e) sansStock = messageCatalogue(e.hint, e.message);
        pieces = Number(n ?? 0);
      }
      return vers(`/gestion/${slug}/produits/${copie.id}?${new URLSearchParams({
        ok: `Copie créée en brouillon${pieces ? `, avec ${pieces} pièce${pieces > 1 ? "s" : ""} en stock` : ""}. Renommez-la, changez ce qui diffère, ajoutez ses photos${pieces ? "" : " et dites combien vous en avez"}.`,
        ...(sansStock ? { erreur: `Le stock n'est pas repris : ${sansStock}` } : {}),
      })}#t-fiche`);
    }

    case "supprimer-declinaison": {
      // Une déclinaison créée par erreur : elle quitte le produit. Refusée pour la dernière, ou tant
      // qu'une commande ou un devis en cours la porte (la base dit pourquoi).
      const { data, error } = await sb.rpc("gestion_supprimer_declinaison", { p_boutique_id: b, p_variante_id: texte("variante_id") });
      if (error) return ici("t-declinaisons")(error.hint === "retenu" ? `${messageCatalogue(undefined, error.message)}.` : messageCatalogue(error.hint, error.message));
      const fait = data as { libelle: string; stock: number; fichiers: string[] };
      await Promise.all((fait.fichiers ?? []).map((chemin) =>
        retirerPhoto(chemin).catch((e) => console.error("version supprimée : retrait du fichier en échec", chemin, e))));
      return ici("t-declinaisons")(`« ${fait.libelle} » est supprimée${fait.stock > 0 ? ` : ${fait.stock} pièce${fait.stock > 1 ? "s" : ""} en moins au stock` : ""}.`, true);
    }

    case "supprimer": {
      // Le produit quitte le catalogue ; ses commandes passées gardent leurs lignes. Refusé tant qu'il
      // est dans une commande ou un devis en cours, ou dans un lot (la base dit pourquoi).
      const { data, error } = await sb.rpc("gestion_supprimer_produit", { p_boutique_id: b, p_produit_id: id });
      if (error) return ici()(error.hint === "retenu" ? `${messageCatalogue(undefined, error.message)}.` : messageCatalogue(error.hint, error.message));
      const fait = data as { nom: string; fichiers: string[] };
      // Ses photos que plus rien n'emploie quittent le dépôt (un échec ne défait pas la suppression).
      await Promise.all((fait.fichiers ?? []).map((chemin) =>
        retirerPhoto(chemin).catch((e) => console.error("produit supprimé : retrait du fichier en échec", chemin, e))));
      rafraichirVitrine(slug);
      return vers(`/gestion/${slug}/produits?${new URLSearchParams({ ok: `« ${fait.nom} » est supprimé.` })}`);
    }

    default:
      return versAvecErreur(fiche, "Geste inconnu.");
  }
}
