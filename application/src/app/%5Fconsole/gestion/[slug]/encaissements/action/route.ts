import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { millimes } from "@/lib/console/import";
import { messageEncaissement } from "@/lib/gestion/encaissements";
import { lieuDemande } from "@/lib/gestion/lieux";
import { messageReglement } from "@/lib/gestion/reglements";
import { envoyerApres } from "@/lib/gestion/skanfact";

/* ============================================================================
   ENREGISTRER OU ANNULER UN VERSEMENT (d'un livreur), UN RÈGLEMENT (d'un client
   professionnel) — formulaires HTML ordinaires, réponse par une redirection 303
   vers la page, ou la fiche de la commande d'où le règlement a été noté. La base revérifie le rôle, chaque
   colis (livré, payé au livreur, de ce transporteur, pas déjà rapproché) et
   calcule l'attendu elle-même (…_encaissements.sql), avec la session du
   membre, jamais avec la clé de service.
   ========================================================================== */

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

  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim() || null;
  const page = `/gestion/${slug}/encaissements`;
  // Vu d'un seul magasin : on y revient.
  const lieu = lieuDemande(new URL(req.url).searchParams.get("lieu") ?? undefined);
  const suite = lieu ? { lieu } : undefined;
  const ici = lieu ? `&lieu=${lieu}` : "";
  const sb = await clientSession();

  if (texte("geste") === "annuler") {
    const { error } = await sb.rpc("gestion_annuler_versement", { p_boutique_id: boutique.boutique_id, p_versement_id: texte("versement") ?? "" });
    if (error) return versAvecErreur(page, messageEncaissement(error.hint, error.message), suite);
    return vers(`${page}?fait=annule${ici}#t-versements`);
  }

  // Un versement incomplet : ce qui arrive après coup, ou ce qu'on n'attend plus (bêta, Slim S025).
  if (texte("geste") === "completer") {
    const montant = millimes(texte("montant") ?? "");
    if (montant === null || Number.isNaN(montant)) return versAvecErreur(page, messageEncaissement("montant", ""), suite);
    const { data, error } = await sb.rpc("gestion_completer_versement", {
      p_boutique_id: boutique.boutique_id, p_versement_id: texte("versement"), p_montant_millimes: montant, p_recu_le: texte("recu_le"),
    });
    if (error) return versAvecErreur(page, messageEncaissement(error.hint, error.message), suite);
    const r = data as { montant_millimes: number; reste_millimes: number };
    return vers(`${page}?fait=complete&montant=${r.montant_millimes}&reste=${r.reste_millimes}${ici}#t-versements`);
  }
  if (texte("geste") === "solder") {
    const { error } = await sb.rpc("gestion_solder_versement", { p_boutique_id: boutique.boutique_id, p_versement_id: texte("versement") });
    if (error) return versAvecErreur(page, messageEncaissement(error.hint, error.message), suite);
    return vers(`${page}?fait=solde${ici}#t-versements`);
  }

  // « Il manque 8,000 » n'était que le retour d'un colis refusé : dit après coup (…_frais_par_colis ; alpha, Mourad N096).
  if (texte("geste") === "ecart-en-frais") {
    const montant = millimes(texte("montant") ?? "");
    if (montant === null || Number.isNaN(montant)) return versAvecErreur(page, messageEncaissement("autres_frais", ""), suite);
    const { data, error } = await sb.rpc("gestion_ecart_en_frais", {
      p_boutique_id: boutique.boutique_id, p_versement_id: texte("versement"), p_montant_millimes: montant, p_raison: texte("raison"),
    });
    if (error) return versAvecErreur(page, messageEncaissement(error.hint, error.message), suite);
    const r = data as { montant_millimes: number; reste_millimes: number };
    return vers(`${page}?fait=en_frais&montant=${r.montant_millimes}&reste=${r.reste_millimes}${ici}#t-versements`);
  }

  // Un chèque ou une traite porté à la banque, ou coché trop vite (…_caisse_du_magasin).
  if (texte("geste") === "porter") {
    const fait = texte("fait") !== "0";
    const { error } = await sb.rpc("gestion_porter_en_banque", { p_boutique_id: boutique.boutique_id, p_reglement_id: texte("reglement"), p_fait: fait });
    if (error) return versAvecErreur(`${page}#t-banque`, messageReglement(error.hint, error.message), suite);
    return vers(`${page}?fait=${fait ? "porte" : "pas_porte"}${ici}#${fait ? "t-banque" : "t-dus"}`);
  }

  if (texte("geste") === "regler" || texte("geste") === "annuler_reglement") {
    // Noté depuis la fiche d'une commande : on y revient.
    const numero = new URL(req.url).searchParams.get("depuis");
    const retour = numero && /^[A-Z0-9-]{3,40}$/i.test(numero) ? `/gestion/${slug}/commandes/${encodeURIComponent(numero)}` : page;
    const ancre = retour === page ? "t-dus" : "t-reglement";
    const refuse = (indice: string | undefined, m: string) => versAvecErreur(`${retour}#${ancre}`, messageReglement(indice, m), retour === page ? suite : undefined);
    if (texte("geste") === "annuler_reglement") {
      const { data, error } = await sb.rpc("gestion_annuler_reglement", { p_boutique_id: boutique.boutique_id, p_reglement_id: texte("reglement"), p_motif: texte("motif") ?? "erreur" });
      // (« reglement » : déjà annulé, d'un double clic ou par un collègue)
      if (error) return refuse(error.hint === "reglement" ? "reglement_annule" : error.hint, error.message);
      const r = data as { montant_millimes: number; skanfact: boolean };
      return vers(`${retour}?fait=regle_annule&montant=${r.montant_millimes}${r.skanfact ? "&skanfact=1" : ""}${retour === page ? ici : ""}#${ancre}`);
    }
    const montant = millimes(texte("montant") ?? "");
    if (montant === null || Number.isNaN(montant)) return refuse("montant", "");
    const numeros = f.getAll("numeros").map(String);
    const { data, error } = await sb.rpc("gestion_noter_reglement", {
      p_boutique_id: boutique.boutique_id, p_numeros: numeros, p_moyen: texte("moyen"), p_montant_millimes: montant, p_recu_le: texte("recu_le"),
      p_reference: texte("reference"), p_note: texte("note"), p_cle: texte("cle"), p_a_encaisser_le: texte("a_encaisser_le"),
    });
    if (error) return refuse(error.hint, error.message);
    const r = data as { nombre: number; montant_millimes: number; reste_millimes: number };
    // Le paiement suit la facture dans SkanFact, comme après un versement.
    await envoyerApres(boutique.boutique_id);
    return vers(`${retour}?fait=regle&n=${r.nombre}&montant=${r.montant_millimes}&reste=${r.reste_millimes}${retour === page ? ici : ""}#${ancre}`);
  }

  const recu = millimes(texte("recu") ?? "");
  if (recu === null || Number.isNaN(recu)) return versAvecErreur(page, messageEncaissement("montant", ""), suite);
  // Ce qu'il garde par colis : vide, on ne le dit pas (l'écart le mêle alors au reste).
  const frais = texte("frais_colis") === null ? null : millimes(texte("frais_colis")!);
  if (frais !== null && Number.isNaN(frais)) return versAvecErreur(page, messageEncaissement("frais", ""), suite);
  // Ce qui n'est pas « par colis » (le retour d'un refus…), avec sa raison.
  const autres = texte("autres_frais") === null ? null : millimes(texte("autres_frais")!);
  if (autres !== null && Number.isNaN(autres)) return versAvecErreur(page, messageEncaissement("autres_frais", ""), suite);
  const { data, error } = await sb.rpc("gestion_enregistrer_versement", {
    p_boutique_id: boutique.boutique_id,
    p_transporteur: texte("transporteur"),
    p_numeros: f.getAll("numeros").map(String),
    p_recu_millimes: recu,
    p_recu_le: texte("recu_le") ?? "",
    p_reference: texte("reference"),
    p_note: texte("note"),
    ...(frais !== null ? { p_frais_colis_millimes: frais } : {}),
    ...(autres ? { p_autres_frais_millimes: autres, p_autres_frais_raison: texte("autres_raison") } : {}),
  });
  if (error) return versAvecErreur(page, messageEncaissement(error.hint, error.message), suite);
  const r = data as { nombre: number; ecart_millimes: number };
  const manque = (frais !== null || autres) && r.ecart_millimes < 0 ? `&manque=${-r.ecart_millimes}` : "";
  return vers(`${page}?fait=verse&n=${r.nombre}&ecart=${r.ecart_millimes}${manque}${ici}#t-versements`);
}
