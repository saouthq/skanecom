import { jourTunis } from "@/lib/console/libelles";
import { avecLesNoms } from "@/lib/gestion/noms";
import { messageDejaPaye, messageReglement } from "@/lib/gestion/reglements";
import { lisReglement } from "@/lib/reglement";
import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { messageRefus } from "@/lib/gestion/libelles";
import { messageReprise } from "@/lib/gestion/reprise";
import { refusDuGeste } from "@/lib/gestion/geste-en-route";
import { millimes } from "@/lib/console/import";

/** Une erreur du retour d'un client : la fiche rouvre son formulaire, le message dedans, et y descend. */
const auRetour = (fiche: string, message: string) => vers(`${fiche}?${new URLSearchParams({ geste: "retour", erreur: message, ancre: "retour" })}#retour`);
/** Et une erreur de la reprise par le livreur, le sien. */
const aLaReprise = (fiche: string, message: string) => vers(`${fiche}?${new URLSearchParams({ geste: "reprendre", erreur: message, ancre: "reprendre" })}#reprendre`);
/** La caisse choisie dans une liste : un lieu, « oui » (la seule de la boutique), ou rien (aucune). */
const caisseDe = (choix: string | null) => ({ p_de_la_caisse: choix !== null, p_lieu: choix === "oui" ? null : choix });
/** La somme que l'écran montrait, en millimes ; illisible : null, et la base redemande de relire. */
const sommeVue = (x: string | null) => (x && /^\d{1,12}$/.test(x) ? Number(x) : null);
import { envoyerApres } from "@/lib/gestion/skanfact";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { enFond } from "@/lib/en-fond";
import { envoyerFacture } from "@/lib/courriels/factures";
import { NUMERO_FACTURE } from "@/lib/factures";
import { FACTURER } from "@/lib/gestion/roles";
import { annuleeFaite } from "@/lib/gestion/annuler-partie";
import { versBordereaux } from "@/lib/gestion/cadeau";
import { arriveDepuis, type AvantDePartir } from "@/lib/gestion/avant-de-partir";
import { messageParti, pourquoiPas, reponseFaite, type Arrivee } from "@/lib/gestion/demandes-suivi";

/* ============================================================================
   LES GESTES SUR UNE COMMANDE — formulaires HTML ordinaires (ils marchent
   sans JavaScript), réponse par une redirection 303 vers la fiche.

   · Même origine exigée, comme toute écriture de la console.
   · Le membre est revérifié ici ; la base revérifie son RÔLE et l'étape de
     la commande (supabase/migrations/…_gestion_commandes.sql) : l'appel se
     fait avec SA session, jamais avec la clé de service.
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim() || null;
  let fiche = `/gestion/${slug}/commandes/${encodeURIComponent(numero)}`;
  const base = { p_boutique_id: boutique.boutique_id, p_numero: numero };
  const statut = texte("statut");
  const geste = texte("action");
  const sb = await clientSession();

  let erreur: { hint?: string; message: string } | null = null;
  let fait: string = geste ?? "";
  switch (geste) {
    case "appel": {
      const resultat = texte("resultat");
      const note = texte("note");
      // « À dire au livreur » (bêta, Slim S010) : la note de l'appel rejoint sa consigne, d'abord ; refusée, l'appel n'est pas noté.
      if (f.has("dire_livreur") && note && resultat !== "refus") {
        const avant = texte("consigne_avant");
        const depart = texte("consigne_depart") ?? avant;
        ({ error: erreur } = await sb.rpc("gestion_consigne", { ...base, p_consigne: depart ? `${depart} · ${note}` : note, p_avant: avant ?? "" }));
        if (erreur) break;
      }
      ({ error: erreur } = await sb.rpc("gestion_appel", { ...base, p_canal: texte("canal") ?? "appel", p_resultat: resultat, p_note: texte("note") }));
      fait = `appel-${resultat}`;
      break;
    }
    case "annuler":
      ({ error: erreur } = await sb.rpc("gestion_annuler", { ...base, p_statut_attendu: statut, p_motif: texte("motif") }));
      break;
    case "annuler-partie":
      // En route, et ce n'est pas un refus (…_annuler_apres_le_depart) : pourquoi, et où est le colis.
      ({ error: erreur } = await sb.rpc("gestion_annuler_partie", {
        ...base, p_statut_attendu: statut, p_cause: texte("cause"), p_colis: texte("colis"), p_motif: texte("motif"),
        // Le jour où elle s'est annulée, s'il n'est pas d'aujourd'hui (…_jour_de_l_annulation).
        ...(texte("annulee_le") && texte("annulee_le") !== jourTunis() ? { p_annulee_le: texte("annulee_le") } : {}),
      }));
      fait = annuleeFaite(texte("colis"));
      break;
    case "expedier": {
      // Un message arrivé pendant que l'écran était ouvert : rien ne part sans qu'on l'ait lu (…_avant_de_partir ; clients N072).
      const { data: avant } = await sb.rpc("gestion_avant_de_partir", { p_boutique_id: boutique.boutique_id, p_numeros: [numero] });
      const depuis = arriveDepuis((avant ?? []) as AvantDePartir[], f.getAll("vu").map(String));
      if (depuis) return versAvecErreur(fiche, depuis);
      ({ error: erreur } = await sb.rpc("gestion_expedier", {
        ...base, p_statut_attendu: statut, p_transporteur: texte("transporteur"), p_numero_suivi: texte("suivi"),
        // Des pièces sont encore dans un autre magasin : deux colis, l'équipe l'a choisi (…_envois_entre_magasins).
        p_sans_attendre: texte("sans_attendre") === "1",
      }));
      break;
    }
    case "pieces-arrivees":
      // Les pièces venues d'un autre magasin sont là : la commande peut se préparer.
      ({ error: erreur } = await sb.rpc("gestion_pieces_arrivees", base));
      break;
    case "livrer":
      ({ error: erreur } = await sb.rpc("gestion_livrer", { ...base, p_statut_attendu: statut, p_livree_le: texte("livree_le") }));
      // Retirée et payée par carte, chèque ou virement : dit avant que la facture parte (…_caisse_du_magasin).
      if (!erreur && texte("paye_par") && texte("paye_par") !== "especes") ({ error: erreur } = await sb.rpc("gestion_paye_par", { ...base, p_paye_par: texte("paye_par"), p_reference: texte("paye_reference") }));
      break;
    case "corriger-livraison":
      ({ error: erreur } = await sb.rpc("gestion_corriger_livraison", { ...base, p_livree_le: texte("livree_le") }));
      break;
    case "paye-par":
      ({ error: erreur } = await sb.rpc("gestion_paye_par", { ...base, p_paye_par: texte("paye_par"), p_reference: texte("paye_reference") }));
      break;
    case "sortie-caisse":
      ({ error: erreur } = await sb.rpc("gestion_sortie_caisse", { ...base, ...caisseDe(texte("caisse")), p_le: texte("caisse") ? texte("caisse_le") : null }));
      break;
    case "annuler-retour":
      // Le dernier retour, enregistré par erreur (24 heures, rien d'engagé après) : la base dit pourquoi sinon.
      {
        const { data, error } = await sb.rpc("gestion_annuler_retour", { ...base, p_retour_id: texte("retour_id") });
        erreur = error;
        // L'e-mail de l'argent rendu était déjà parti : l'équipe le sait.
        const r = data as { deja_dit?: boolean; redit?: boolean } | null;
        if (r?.deja_dit) fait = r.redit ? "annuler-retour-redit" : "annuler-retour-dit";
      }
      break;
    case "defaire":
      // Le dernier geste, fait par erreur (24 heures, rien d'engagé après) : la base dit pourquoi sinon.
      ({ error: erreur } = await sb.rpc("gestion_defaire_geste", { ...base, p_statut_attendu: statut }));
      break;
    case "refuser":
      ({ error: erreur } = await sb.rpc("gestion_refuser", {
        ...base, p_statut_attendu: statut, p_origine: texte("origine"), p_commentaire: texte("commentaire"),
        // Le jour du refus, s'il n'est pas d'aujourd'hui (…_jour_du_refus).
        ...(texte("refusee_le") && texte("refusee_le") !== jourTunis() ? { p_refusee_le: texte("refusee_le") } : {}),
      }));
      break;
    case "colis-revenu":
      ({ error: erreur } = await sb.rpc("gestion_colis_revenu", base));
      break;
    case "colis-perdu":
      ({ error: erreur } = await sb.rpc("gestion_colis_perdu", base));
      break;
    case "retour-client": {
      // q_<ligne> : la quantité qui revient ; v_<ligne> coché : remise en vente.
      const lignes = [...f.entries()]
        .filter(([k, v]) => k.startsWith("q_") && Number.parseInt(String(v), 10) > 0)
        .map(([k, v]) => ({ ligne_id: k.slice(2), quantite: Number.parseInt(String(v), 10), remettre: f.get(`v_${k.slice(2)}`) !== null }));
      // Une erreur rouvre le formulaire du retour, le message dedans (« retour » dans l'adresse).
      if (!lignes.length) return auRetour(fiche, "Indiquez au moins une pièce qui revient.");
      if (!texte("raison")) return auRetour(fiche, "Dites pourquoi la pièce revient.");
      // Une somme, et pas de quoi la rendre : la liste était grisée, et le retour s'enregistrait sans rien rendre.
      if (!f.has("mode_remboursement") && texte("montant_rendu")) return auRetour(fiche, "Dites comment vous lui rendez cette somme.");
      // Ce qui est rendu au client : un montant pour les espèces, le virement, l'avoir ; rien pour un échange.
      const mode = texte("mode_remboursement") ?? "aucun";
      const rendu = ["especes", "carte", "virement", "avoir", "deduit"].includes(mode) ? millimes(texte("montant_rendu") ?? "") : 0;
      if (rendu === null) return auRetour(fiche, "Indiquez le montant rendu au client, par exemple 28,500.");
      if (Number.isNaN(rendu)) return auRetour(fiche, "Montant rendu illisible : écrivez par exemple 28,500.");
      const { data: rendus, error } = await sb.rpc("gestion_retour_client", {
        ...base, p_lignes: lignes, p_raison: texte("raison"), p_note: texte("note_retour"), p_rembourse_millimes: rendu, p_mode: mode,
      });
      erreur = error;
      // (il doit encore cette somme : la base l'a toute déduite, aucune espèce ne sort)
      const enFait = (rendus as { mode?: string } | null)?.mode ?? mode;
      if (enFait === "deduit") fait = "retour-deduit";
      else if (!lignes.some((l) => l.remettre)) fait = "retour-garde";
      // D'où sortent les espèces : la caisse dite, ou aucune (le livreur, ailleurs) ; la base en a déjà mis une d'office.
      if (!erreur && enFait === "especes" && rendu > 0 && f.has("caisse")) ({ error: erreur } = await sb.rpc("gestion_sortie_caisse", { ...base, ...caisseDe(texte("caisse")) }));
      break;
    }
    case "reprendre": {
      // Le livreur va reprendre une pièce, sans en porter une autre (…_reprise) : ni stock ni argent avant son retour.
      const lignes = [...f.entries()].filter(([k, v]) => k.startsWith("q_") && Number.parseInt(String(v), 10) > 0)
        .map(([k, v]) => ({ ligne_id: k.slice(2), quantite: Number.parseInt(String(v), 10) }));
      const rendre = texte("montant_rendu") ? millimes(texte("montant_rendu")!) : 0;
      if (rendre === null || Number.isNaN(rendre)) return aLaReprise(fiche, "Montant illisible : écrivez par exemple 95,000.");
      ({ error: erreur } = await sb.rpc("gestion_envoyer_reprendre", { ...base, p_lignes: lignes, p_raison: texte("raison"), p_rendre_millimes: rendre, p_consigne: texte("consigne") }));
      if (erreur) return aLaReprise(fiche, messageReprise(erreur.hint, erreur.message));
      break;
    }
    case "annuler-reprise":
      ({ error: erreur } = await sb.rpc("gestion_annuler_reprise", base));
      break;
    case "annuler-echange": {
      // Un échange (…_echange_contre) : tout remettre comme avant, ou garder la pièce rendue et rendre l'argent.
      const suite = texte("suite") ?? "comme_avant";
      if (suite === "rendre" && !f.has("mode") && texte("montant")) return versAvecErreur(fiche, "Dites comment vous lui rendez cette somme.");
      const mode = texte("mode") ?? "aucun";
      const montant = suite === "rendre" && mode !== "aucun" ? millimes(texte("montant") ?? "") : 0;
      if (montant === null || Number.isNaN(montant)) return versAvecErreur(fiche, "Montant rendu illisible : écrivez par exemple 189,000.");
      ({ error: erreur } = await sb.rpc("gestion_annuler_echange", { ...base, p_suite: suite, p_montant: montant, p_mode: suite === "rendre" ? mode : null }));
      fait = suite === "rendre" ? "echange-rendu" : "echange-annule";
      // Demandé depuis la commande d'origine : on y revient.
      const retourA = texte("vers");
      if (retourA && /^[A-Za-z0-9-]{3,40}$/.test(retourA)) fiche = `/gestion/${slug}/commandes/${retourA}`;
      break;
    }
    case "piece-echange":
      ({ error: erreur } = await sb.rpc("gestion_piece_echange", { p_boutique_id: boutique.boutique_id, p_retour_id: texte("retour_id"), p_geste: texte("sort") }));
      fait = texte("sort") === "remettre" ? "piece-remise" : "piece-notee";
      break;
    case "note":
      ({ error: erreur } = await sb.rpc("gestion_note", { ...base, p_note: String(f.get("note") ?? ""),
        // La note lue à l'ouverture de la page : si un collègue l'a changée depuis, la base refuse plutôt que l'écraser.
        p_note_avant: f.has("note_avant") ? String(f.get("note_avant") ?? "") : null }));
      break;
    case "consigne":
      // Ce que la boutique dit au livreur de cette commande : sur le bordereau et dans la tournée.
      ({ error: erreur } = await sb.rpc("gestion_consigne", { ...base, p_consigne: String(f.get("consigne") ?? ""), p_avant: f.has("consigne_avant") ? String(f.get("consigne_avant") ?? "") : null }));
      if (!erreur) fait = !texte("consigne") ? "consigne-retiree" : f.has("parti") ? "consigne-parti" : "consigne";
      break;
    case "note-livreur": {
      // La note du client, sur l'étiquette et la tournée ou pour la boutique seule (alpha, Nadia N106).
      const oui = texte("au_livreur") === "oui";
      ({ error: erreur } = await sb.rpc("gestion_note_livreur", { ...base, p_au_livreur: oui }));
      fait = oui ? "note-livreur" : "note-gardee";
      // Fait depuis les bordereaux, juste avant d'imprimer : on y reste.
      const dela = versBordereaux(slug, f.has("bordereaux") ? String(f.get("bordereaux") ?? "") : null);
      if (dela && !erreur) return vers(dela);
      break;
    }
    case "cadeau": {
      const oui = texte("cadeau") !== "non";
      ({ error: erreur } = await sb.rpc("gestion_cadeau", { ...base, p_cadeau: oui, p_mot: oui ? texte("mot") : null }));
      fait = !oui ? "cadeau-retire" : f.has("parti") ? "cadeau-parti" : "cadeau";
      break;
    }
    case "lieu": {
      // D'où part la commande (…_lieu_des_commandes) : les pièces réservées suivent, autant que ce lieu en a.
      const lieu = texte("lieu");
      const { data: r, error } = await sb.rpc("gestion_changer_lieu_commande", { ...base, p_lieu_id: lieu && /^[0-9a-f-]{36}$/.test(lieu) ? lieu : null, p_statut_attendu: statut });
      erreur = error;
      const change = r as { ailleurs: number; retrait?: boolean; inchange?: boolean; pris_ici?: boolean } | null;
      if (change?.inchange) return vers(fiche);
      fait = change?.pris_ici ? "lieu-ici" : change?.retrait ? "lieu-retrait" : change?.ailleurs ? "lieu-partiel" : "lieu";
      break;
    }
    case "a-la-livraison":
      ({ error: erreur } = await sb.rpc("gestion_payer_a_la_livraison", base));
      break;
    case "reglement": {
      // Chèque, virement, échéance : ce qui est convenu avec un client professionnel (…_paiement_a_echeance).
      ({ error: erreur } = await sb.rpc("gestion_regler_commande", { ...base, p_reglement: lisReglement(f) ?? { moyen: "especes", delai: 0 } }));
      if (erreur) return versAvecErreur(`${fiche}#t-reglement`, messageReglement(erreur.hint, erreur.message));
      break;
    }
    case "deja-paye": {
      // Elle se payait à la remise, et il a déjà payé (…_il_a_deja_paye) : toute la somme, celle que l'écran montrait.
      const { data, error } = await sb.rpc("gestion_deja_paye", {
        ...base, p_moyen: texte("paye_par"), p_montant_attendu: sommeVue(texte("montant")), p_recu_le: texte("recu_le"),
        p_reference: texte("paye_par") === "especes" ? null : texte("paye_reference"), p_lieu: texte("caisse"), p_cle: texte("cle"),
      });
      if (error) return versAvecErreur(`${fiche}#deja-paye`, messageDejaPaye(error.hint, error.message));
      fait = (data as { partie: boolean }).partie ? "deja-paye-parti" : "deja-paye";
      break;
    }
    case "deja-paye-defaire": {
      // Noté par erreur, ou rendu : tant que rien n'est livré, elle se paie de nouveau à la remise.
      const rendu = texte("motif") === "rendu";
      const { data, error } = await sb.rpc("gestion_annuler_reglement", {
        p_boutique_id: boutique.boutique_id, p_reglement_id: texte("reglement"), p_motif: texte("motif"), ...(rendu ? { p_par: texte("par"), p_lieu: texte("caisse") } : {}),
      });
      // Défait à l'instant (un double clic, un collègue) : c'est fait, une fois.
      if (error?.hint === "reglement") { fait = "deja-defait"; break; }
      if (error) return versAvecErreur(`${fiche}#deja-paye`, messageDejaPaye(error.hint, error.message));
      const r = data as { a_payer?: boolean; partie?: boolean; skanfact?: boolean };
      return vers(`${fiche}?fait=${r.partie ? "deja-paye-defait-parti" : r.a_payer ? "deja-paye-a-la-remise" : "deja-paye-defait"}${r.skanfact ? "&skanfact=1" : ""}`);
    }
    case "rendre-avance": {
      // Annulée, refusée, ou devenue moins chère : ce qu'il avait payé d'avance, rendu.
      const { data, error } = await sb.rpc("gestion_rendre_avance", { ...base, p_montant_attendu: sommeVue(texte("montant")), p_par: texte("par"), p_lieu: texte("caisse") });
      // Rendu à l'instant (un double clic, un collègue) : c'est fait, une fois.
      if (error?.hint === "deja") fait = "deja-rendu";
      else if (error) return versAvecErreur(`${fiche}#deja-paye`, messageDejaPaye(error.hint, error.message));
      else if ((data as { reste_millimes?: number }).reste_millimes) fait = "rendre-avance-reste";
      break;
    }
    case "geste-en-route": {
      // Une remise, la livraison offerte, colis déjà parti (…_un_geste_en_route) : au total que l'écran montrait.
      const auPrix = (raison: string | null | undefined) => vers(`${fiche}?${new URLSearchParams({ geste: "prix", erreur: refusDuGeste(raison), ancre: "geste" })}#geste`);
      const remise = f.has("remise") ? millimes(texte("remise") ?? "") ?? 0 : null;
      if (Number.isNaN(remise)) return auPrix("illisible");
      const { data, error } = await sb.rpc("gestion_changer_prix_en_route", {
        ...base, p_remise_millimes: remise, p_livraison_offerte: f.has("livraison") ? texte("offerte") === "oui" : null, p_total_vu: sommeVue(texte("total")),
      });
      if (error) return auPrix(error.hint);
      const r = data as { ok: boolean; raison?: string; inchange?: boolean; livreur?: boolean; a_rendre_millimes?: number };
      if (!r.ok) return auPrix(r.raison);
      fait = r.inchange ? "geste-rien" : r.livreur ? "geste-livreur" : r.a_rendre_millimes ? "geste-rendre" : "geste-fait";
      break;
    }
    case "paiement-rembourse":
      // Payée en ligne, puis annulée ou refusée : le remboursement fait chez Konnect, noté ici.
      ({ error: erreur } = await sb.rpc("gestion_paiement_rembourse", base));
      break;
    case "facturation": {
      const adresse = { ligne1: texte("ligne1") ?? "", ville: texte("ville") ?? "", code_postal: texte("code_postal") };
      ({ error: erreur } = await sb.rpc("gestion_regler_facturation", {
        ...base,
        p_facturation: { raison_sociale: texte("raison_sociale") ?? "", matricule_fiscal: texte("matricule_fiscal") ?? "", adresse },
      }));
      break;
    }
    case "facturation-retirer":
      ({ error: erreur } = await sb.rpc("gestion_regler_facturation", { ...base, p_facturation: null }));
      break;
    case "facture": {
      // La facture simple (…_facture_simple) : faite, elle s'ouvre, prête à imprimer ou à envoyer.
      // Un champ laissé tel que l'écran le montrait : la base prend la commande comme elle est maintenant (corrigée
      // entre-temps par un collègue, l'écran resté ouvert figeait l'ancien nom). Une adresse vidée reste vide.
      const ecrit = (cle: string) => (f.has(cle) && String(f.get(cle)).trim() !== String(f.get(`${cle}_vue`) ?? "").trim() ? String(f.get(cle)).trim() : null);
      const { data: r, error } = await sb.rpc("gestion_faire_facture", {
        ...base, p_nom: ecrit("nom") || null, p_adresse: ecrit("adresse"), p_verifiee: texte("verifiee") === "1", p_societe: texte("pour") === "societe",
      });
      if (error) return versAvecErreur(`${fiche}#facture`, messageRefus(error.hint, error.message));
      const x = r as { numero: string; deja: boolean };
      return vers(`${fiche}/facture/${x.numero}${x.deja ? "" : "?ok=faite"}`);
    }
    case "avoir": {
      // Un remboursement à porter sur la facture, ou toute la facture à annuler (avec son motif).
      const remboursement = texte("remboursement");
      const { data: r, error } = await sb.rpc("gestion_faire_avoir", {
        ...base, p_remboursement_id: remboursement && /^[0-9a-f-]{36}$/.test(remboursement) ? remboursement : null, p_motif: texte("motif"),
        // La facture que l'écran montrait : refaite entre-temps, la bonne ne s'annule pas à sa place.
        p_facture: texte("facture"),
      });
      if (error) return versAvecErreur(`${fiche}#facture`, error.hint === "change" ? error.message : messageRefus(error.hint, error.message));
      const x = r as { numero: string; entiere: boolean };
      // Annulée pour une erreur (un motif, sans argent rendu), elle se refait ; toute rendue ou la commande annulée, non.
      return vers(`${fiche}/facture/${x.numero}?ok=${!x.entiere ? "avoir" : texte("motif") && !remboursement ? "annulee" : "soldee"}`);
    }
    case "facture-envoyer": {
      // L'e-mail part d'abord ; « envoyée » ne s'écrit que s'il est parti.
      const facture = texte("facture") ?? "";
      const email = texte("email") ?? "";
      if (!NUMERO_FACTURE.test(facture)) return versAvecErreur(fiche, "Facture introuvable.");
      const document = `${fiche}/facture/${facture}`;
      if (!FACTURER.includes(boutique.role)) return versAvecErreur(document, messageRefus("role", ""));
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return versAvecErreur(`${document}#envoi`, "Cette adresse e-mail n'est pas complète : par exemple nom@exemple.tn.");
      // Dans sa boutique, et à sa portée : la base le dit avec SA session, avant que rien ne parte.
      const { data: d } = await sb.rpc("gestion_facture", { p_boutique_id: boutique.boutique_id, p_facture: facture });
      if (!d) return versAvecErreur(fiche, "Facture introuvable.");
      const envoi = await envoyerFacture(boutique.boutique_id, facture, email);
      if (envoi === "fermee") return versAvecErreur(`${document}#envoi`, "Votre boutique en ligne n'est pas ouverte : le lien ne s'ouvrirait pas. Imprimez la facture, ou enregistrez-la en PDF.");
      if (envoi !== "parti") return versAvecErreur(`${document}#envoi`, "L'e-mail n'est pas parti. Vérifiez l'adresse, puis réessayez.");
      const { error } = await sb.rpc("gestion_facture_envoyee", { p_boutique_id: boutique.boutique_id, p_facture: facture, p_email: email });
      if (error) return versAvecErreur(document, messageRefus(error.hint, error.message));
      return vers(`${document}?ok=envoyee`);
    }
    case "prendre": {
      // « moi » : je m'en occupe ; vide : personne ; un identifiant : je la confie (propriétaire, administrateur).
      const qui = texte("qui");
      const { data: u } = await sb.auth.getUser();
      const cible = qui === "moi" ? u.user?.id ?? null : qui && /^[0-9a-f-]{36}$/.test(qui) ? qui : null;
      // Qui l'avait à l'écran ('' : personne) : la base refuse le geste si un collègue l'a prise ou
      // libérée entre-temps (…_prise_commande), au lieu d'écraser son choix sans le dire.
      const vu = f.get("vu");
      ({ error: erreur } = await sb.rpc("gestion_prendre_commande", {
        ...base, p_user: cible, ...(typeof vu === "string" && /^([0-9a-f-]{36})?$/.test(vu) ? { p_vu: vu } : {}),
      }));
      fait = cible === null ? "liberee" : cible === u.user?.id ? "prise" : "confiee";
      break;
    }
    case "retractation": {
      // Lui répondre sans clore : l'article n'est pas encore revenu.
      if (texte("traitee") === "repondre") {
        ({ error: erreur } = await sb.rpc("gestion_repondre_retractation", { ...base, p_reponse: texte("reponse") }));
        fait = "retractation-dite";
        break;
      }
      // La rétractation demandée par le client : traitée (ou rouverte).
      const traitee = texte("traitee") !== "0";
      const reponse = traitee ? texte("reponse") : null;
      ({ error: erreur } = await sb.rpc("gestion_retractation_traitee", { ...base, p_traitee: traitee, p_reponse: reponse }));
      fait = traitee ? (reponse ? "retractation-repondue" : "retractation-traitee") : "retractation-rouverte";
      break;
    }
    case "repondre": {
      // Ce que le client a dit de sa commande (…_demandes_client) : la réponse, qu'il lit sur sa commande et reçoit s'il a une adresse.
      const demande = texte("demande");
      const id = demande && /^[0-9a-f-]{36}$/.test(demande) ? demande : null;
      const auLivreur = texte("au_livreur") === "1";
      // Un message lu, une correction vue : sans réponse écrite (…_ecrire_a_la_boutique).
      if (texte("vu") === "1") {
        ({ error: erreur } = await sb.rpc("gestion_demande_vue", { p_boutique_id: boutique.boutique_id, p_demande_id: id, p_au_livreur: auLivreur }));
        fait = !auLivreur ? "vue" : f.has("parti") ? "consigne-parti" : "vue-livreur";
        break;
      }
      const { data: r, error } = await sb.rpc("gestion_repondre_demande", {
        p_boutique_id: boutique.boutique_id, p_demande_id: id, p_reponse: texte("reponse"), p_issue: texte("issue"),
      });
      erreur = error;
      fait = reponseFaite((r ?? {}) as Arrivee);
      // La réponse est partie ; la consigne suit, et dit sa raison si elle ne passe pas.
      if (!erreur && auLivreur) {
        const { error: refus } = await sb.rpc("gestion_demande_vue", { p_boutique_id: boutique.boutique_id, p_demande_id: id, p_au_livreur: true });
        // La réponse, elle, est faite : son e-mail part quand même, et l'écran le dit (sinon on répond deux fois).
        if (refus) {
          enFond(envoyerCourrielsCommandes(boutique.boutique_id));
          enFond(envoyerMessagesCommandes(boutique.boutique_id));
          return versAvecErreur(fiche, `Votre réponse au client est enregistrée, mais rien n'est noté pour le livreur. ${messageRefus(refus.hint, refus.message)}`);
        }
      }
      break;
    }
    case "ecrire": {
      // La boutique écrit la première (…_ecrire_la_premiere) : lu sur la commande, et par e-mail s'il a une adresse.
      const { data, error } = await sb.rpc("gestion_ecrire_au_client", { p_boutique_id: boutique.boutique_id, p_numero: numero, p_message: texte("reponse") });
      erreur = error;
      fait = messageParti((data ?? {}) as Arrivee);
      break;
    }
    case "appliquer-demande": {
      // Corriger ou annuler, demandé au suivi sans compte : appliqué une fois le client rappelé, à ce qu'on lui a lu.
      const demande = texte("demande");
      const total = Number(texte("total") ?? NaN);
      const { data, error } = await sb.rpc("gestion_appliquer_demande", {
        p_boutique_id: boutique.boutique_id, p_demande_id: demande && /^[0-9a-f-]{36}$/.test(demande) ? demande : null,
        p_vue_le: texte("vue_le"), p_total_attendu: Number.isSafeInteger(total) ? total : null,
      });
      const r = data as { ok: boolean; raison?: string; genre?: string } | null;
      erreur = error ?? (r?.ok ? null : { hint: "suivi", message: pourquoiPas(r?.raison) });
      fait = r?.genre === "a_annuler" ? "demande-annulee" : "demande-corrigee";
      break;
    }
    case "prevenu":
      // Le client prévenu par l'équipe (WhatsApp, un appel) : retenu, pour ne pas le déranger deux fois.
      ({ error: erreur } = await sb.rpc("gestion_noter_prevenu", { ...base, p_sujet: texte("sujet"), p_canal: texte("canal") }));
      break;
    case "facture-remise": {
      const remise = texte("remise") !== "0";
      ({ error: erreur } = await sb.rpc("gestion_facture_remise", { ...base, p_remise: remise }));
      fait = remise ? "facture-remise" : "facture-a-remettre";
      break;
    }
    default:
      return versAvecErreur(fiche, "Geste inconnu.");
  }

  if (erreur) {
    const message = await avecLesNoms(boutique.boutique_id, messageRefus(erreur.hint, erreur.message));
    return geste === "retour-client" ? auRetour(fiche, message) : versAvecErreur(fiche, message);
  }
  // Une réponse, un magasin changé : l'e-mail (et le SMS) que la base a mis en file part, sans rien demander à SkanFact.
  if (["lieu", "retractation", "repondre", "ecrire", "appliquer-demande", "colis-perdu", "annuler-retour", "geste-en-route"].includes(geste)) {
    enFond(envoyerCourrielsCommandes(boutique.boutique_id));
    enFond(envoyerMessagesCommandes(boutique.boutique_id));
  }
  // Confirmée, livrée, refusée, annulée : ce que la base a mis dans la file du SkanFact
  // du commerçant (module skanfact) part tout de suite — une facture, un paiement, un
  // retour. Ce qui l'empêche reste dans la file ; le geste, lui, est fait.
  if (!["note", "consigne", "note-livreur", "cadeau", "lieu", "pieces-arrivees", "colis-revenu", "colis-perdu", "a-la-livraison", "facturation", "facturation-retirer", "prendre", "retractation", "defaire", "annuler-retour", "paiement-rembourse", "reglement", "deja-paye-defaire", "rendre-avance", "geste-en-route", "piece-echange", "paye-par", "corriger-livraison", "sortie-caisse", "reprendre", "annuler-reprise", "repondre", "ecrire", "prevenu", "facture-remise"].includes(geste)) await envoyerApres(boutique.boutique_id, numero);
  return vers(`${fiche}?fait=${encodeURIComponent(fait)}`);
}
