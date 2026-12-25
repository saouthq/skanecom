import { clientService } from "./service";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { tourCourriels } from "@/lib/courriels/commandes";
import { tourCourrielsEquipe } from "@/lib/courriels/equipe";
import { tourNotifications } from "@/lib/notifications";
import { fermerCellesDuJour, tourRappelsDepart } from "./depart-serveur";
import { tourConditions } from "./conditions-serveur";
import { tourFactures } from "./payer-serveur";
import { envoyerFile } from "@/lib/gestion/skanfact";
import { tourLettres } from "@/lib/courriels/lettre";
import { tourIndexNow, type TourIndexNow } from "@/lib/indexnow";
import { tourSearchConsole, type TourSearchConsole } from "@/lib/search-console";
import { rafraichirVitrine } from "./vitrine-cache";

/* ============================================================================
   LES TÂCHES DE FOND — vider les files d'envoi de toutes les boutiques.

   Chaque heure (le passage de la surveillance, avant de vérifier), ou à la
   demande (État technique → Tâches de fond) : d'abord les prix barrés dont
   le dernier jour est passé (à minuit pile, c'est ce passage qui rend les
   prix, et la vitrine se renouvelle aussitôt) ; les commandes jamais
   confirmées dont le délai de leur boutique est passé, annulées d'office
   (réglage commande.expiration_heures, éteint par défaut) — leurs e-mails
   partent ainsi dans le même passage ; puis les e-mails de commande dus,
   les envois à SkanFact dus, boutique par boutique, puis les lettres que
   les boutiques envoient à leurs inscrits, dans un temps
   borné — ce qui n'a pas eu le temps part au tour suivant ; enfin le
   référencement (IndexNow, Search Console). Chaque tour est
   noté (public.taches_noter) : quand, ce qui est parti, ce qui reste.
   Ne lève jamais : une file qui casse n'empêche pas l'autre, ni le passage.
   ========================================================================== */

export type Declencheur = "heure" | "console";
export type BilanTaches = {
  courriels: { faits: number; echecs: number; raison: string | null };
  skanfact: { faits: number; echecs: number; plus_tard: number; boutiques: number; raison: string | null };
  lettres: { faits: number; echecs: number; raison: string | null };
  expirations: { faits: number; raison: string | null };
  prix_barres: { faits: number; echecs: number; raison: string | null };
  indexnow: TourIndexNow;
  search_console: TourSearchConsole;
};

const enClair = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Les prix barrés dont le dernier jour est passé : leurs prix d'avant reviennent (public.soldes_terminer_dues), et la
 *  vitrine de chaque boutique concernée se renouvelle tout de suite, sans attendre les cinq minutes de son cache.
 *  Noté seulement s'il y a eu à faire. Rejoué à la 17e minute (crochets/surveillance), au cas où l'heure aurait cassé. */
export async function rendrePrixEchus(declencheur: Declencheur): Promise<BilanTaches["prix_barres"]> {
  const service = clientService();
  const debut = new Date().toISOString();
  const bilan: BilanTaches["prix_barres"] = { faits: 0, echecs: 0, raison: null };
  let ok = true;
  try {
    const { data, error } = await service.rpc("soldes_terminer_dues", { p_limite: 500 });
    if (error) throw new Error(error.message);
    const r = (data ?? {}) as { faits?: number; echecs?: number; raison?: string | null; boutiques?: string[] };
    Object.assign(bilan, { faits: r.faits ?? 0, echecs: r.echecs ?? 0, raison: r.raison ?? null });
    for (const slug of r.boutiques ?? []) rafraichirVitrine(slug);
  } catch (e) {
    ok = false;
    bilan.raison = enClair(e);
  }
  if (bilan.faits > 0 || bilan.echecs > 0 || !ok) {
    await service.rpc("taches_noter", {
      p_tache: "prix_barres", p_declencheur: declencheur, p_debut: debut, p_ok: ok, p_faits: bilan.faits, p_echecs: bilan.echecs, p_detail: bilan.raison,
    });
  }
  return bilan;
}

export async function viderFiles(declencheur: Declencheur, budgetMs = 25_000): Promise<BilanTaches> {
  const service = clientService();
  const fin = Date.now() + budgetMs;
  const bilan: BilanTaches = {
    courriels: { faits: 0, echecs: 0, raison: null },
    skanfact: { faits: 0, echecs: 0, plus_tard: 0, boutiques: 0, raison: null },
    lettres: { faits: 0, echecs: 0, raison: null },
    expirations: { faits: 0, raison: null },
    prix_barres: { faits: 0, echecs: 0, raison: null },
    indexnow: { faits: 0, echecs: 0, raison: null },
    search_console: { faits: 0, echecs: 0, raison: null },
  };

  // Les prix barrés échus d'abord : à minuit, chaque seconde compte.
  bilan.prix_barres = await rendrePrixEchus(declencheur);

  // 0. Les commandes reçues et jamais confirmées dans le délai de leur boutique : annulées d'office,
  //    leurs pièces rendues au stock (public.commandes_expirer). Noté seulement s'il y a eu à faire.
  const debutX = new Date().toISOString();
  let okX = true;
  try {
    const { data, error } = await service.rpc("commandes_expirer", { p_limite: 500 });
    if (error) throw new Error(error.message);
    bilan.expirations.faits = Number(data ?? 0);
  } catch (e) {
    okX = false;
    bilan.expirations.raison = enClair(e);
  }
  if (bilan.expirations.faits > 0 || !okX) {
    await service.rpc("taches_noter", {
      p_tache: "expirations", p_declencheur: declencheur, p_debut: debutX, p_ok: okX,
      p_faits: bilan.expirations.faits, p_echecs: 0, p_detail: bilan.expirations.raison,
    });
  }

  // Les droits prêtés à une boutique, passé leur dernier jour (public.droits_prets_finir) : la base les refuse
  // déjà, on coupe leurs modules et la vitrine se renouvelle. Un raté se reprend à l'heure d'après.
  try {
    const { data, error } = await service.rpc("droits_prets_finir", { p_limite: 200 });
    if (error) throw new Error(error.message);
    for (const slug of (data as { boutiques?: string[] } | null)?.boutiques ?? []) rafraichirVitrine(slug);
  } catch (e) {
    console.error("fin des droits prêtés :", enClair(e));
  }

  // Minuit passé : un bloc daté, une annonce, des horaires de fête s'en vont ou arrivent (public.vitrines_du_jour). La
  // page gardée dirait encore la promotion d'hier au premier visiteur du matin (alpha, Nadia N104).
  try {
    const { data, error } = await service.rpc("vitrines_du_jour");
    if (error) throw new Error(error.message);
    for (const slug of (data as string[] | null) ?? []) rafraichirVitrine(slug);
  } catch (e) {
    console.error("vitrines du jour :", enClair(e));
  }

  // Les boutiques dont le dernier jour est passé ferment (public.fermetures_du_jour) : « le 28 février au soir »,
  // c'est le premier passage du 1er mars, à minuit, heure de Tunis (alpha, console N116).
  try {
    await fermerCellesDuJour();
  } catch (e) {
    console.error("fermetures notées :", enClair(e));
  }

  // Les boutiques de démonstration gardent une histoire récente (public.demonstrations_rafraichir) : leurs dates
  // avancent, trois boutiques par passage (alpha, console N085). Jamais une vraie boutique, et rien ne part.
  try {
    const { data, error } = await service.rpc("demonstrations_rafraichir", { p_limite: 3 });
    if (error) throw new Error(error.message);
    const r = data as { boutiques?: string[]; raison?: string | null } | null;
    if (r?.raison) console.error("démonstrations rafraîchies :", r.raison);
    for (const slug of r?.boutiques ?? []) rafraichirVitrine(slug);
  } catch (e) {
    console.error("démonstrations rafraîchies :", enClair(e));
  }

  // Les colis que leur date a dépassés hier, dans les boutiques qui l'ont réglé (public.commandes_retards_prevenir ;
  // alpha, clients N071) : l'e-mail part au tour qui suit, le SMS ici, personne n'ayant ouvert le backoffice.
  try {
    const { data, error } = await service.rpc("commandes_retards_prevenir", { p_limite: 500 });
    if (error) throw new Error(error.message);
    // Un numéro refusé n'arrête pas la file : on s'arrête quand plus rien ne part.
    for (let i = 0; Number(data ?? 0) > 0 && i < 20 && Date.now() < fin && (await envoyerMessagesCommandes(null)) > 0; i++);
  } catch (e) {
    console.error("colis en retard :", enClair(e));
  }

  // Les échéances des clients professionnels qui approchent, ou passées d'hier, dans les boutiques qui l'ont réglé
  // (public.commandes_echeances_rappeler ; alpha, clients N080) : écrites ici, elles partent avec les e-mails qui suivent.
  try {
    const { error } = await service.rpc("commandes_echeances_rappeler", { p_limite: 500 });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("échéances rappelées :", enClair(e));
  }

  // Des commandes que personne n'a appelées depuis un, deux ou trois jours ouvrés : la boutique se le rappelle
  // (public.commandes_attente_rappeler ; alpha, console N121). La base met en file, le tour qui suit envoie.
  try {
    const { error } = await service.rpc("commandes_attente_rappeler");
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("commandes qui attendent :", enClair(e));
  }

  // 1. Les e-mails de commande, ceux des demandes (compte pro, devis) à l'équipe, puis les notifications,
  //    et le rappel aux commerçants partis (leurs données bientôt effacées : la tâche écrit, elle n'efface rien),
  //    les factures SkanEcom que l'avis de SkanFact n'a pas pu écrire, et une nouvelle version des conditions :
  //    dix par tour de file, tant qu'il en reste de dus.
  const debutC = new Date().toISOString();
  let okC = true;
  try {
    for (const tour of [tourCourriels, tourCourrielsEquipe, tourNotifications, tourRappelsDepart, tourFactures, tourConditions]) {
      for (let i = 0; i < 10 && Date.now() < fin; i++) {
        const r = await tour(null);
        bilan.courriels.faits += r.partis;
        bilan.courriels.echecs += r.essayes - r.partis;
        if (r.raison) bilan.courriels.raison = r.raison;
        if (r.erreur) { okC = false; bilan.courriels.raison = r.erreur; break; }
        if (r.essayes < 10) break;
      }
    }
  } catch (e) {
    okC = false;
    bilan.courriels.raison = enClair(e);
  }
  await service.rpc("taches_noter", {
    p_tache: "courriels", p_declencheur: declencheur, p_debut: debutC, p_ok: okC,
    p_faits: bilan.courriels.faits, p_echecs: bilan.courriels.echecs, p_detail: bilan.courriels.raison,
  });

  // 2. Les envois à SkanFact (et les clés à couper), boutique par boutique.
  const debutS = new Date().toISOString();
  let okS = true;
  try {
    const { data, error } = await service.rpc("taches_skanfact_dues", { p_limite: 30 });
    if (error) throw new Error(error.message);
    for (const id of (data ?? []) as string[]) {
      const reste = fin - Date.now();
      if (reste < 1500) { bilan.skanfact.raison = "Le temps du tour est écoulé : le reste part au tour suivant."; break; }
      const b = await envoyerFile(id, { max: 20, budgetMs: Math.min(6000, reste - 500) });
      bilan.skanfact.boutiques += 1;
      bilan.skanfact.faits += b.faits;
      bilan.skanfact.echecs += b.refuses;
      bilan.skanfact.plus_tard += b.plus_tard;
    }
    if (!bilan.skanfact.raison && bilan.skanfact.plus_tard) bilan.skanfact.raison = `${bilan.skanfact.plus_tard} pour plus tard : SkanFact n'a pas pris l'envoi cette fois.`;
  } catch (e) {
    okS = false;
    bilan.skanfact.raison = enClair(e);
  }
  await service.rpc("taches_noter", {
    p_tache: "skanfact", p_declencheur: declencheur, p_debut: debutS, p_ok: okS,
    p_faits: bilan.skanfact.faits, p_echecs: bilan.skanfact.echecs, p_detail: bilan.skanfact.raison,
  });

  // 3. Les lettres que les boutiques écrivent à leurs inscrits : des lots de cent, tant qu'il en reste
  //    de dus et que le temps du tour le permet. Rien de dû : aucun tour n'est noté.
  const debutL = new Date().toISOString();
  let okL = true;
  let essayesL = 0;
  try {
    for (let i = 0; i < 6 && fin - Date.now() > 3000; i++) {
      const r = await tourLettres(null);
      essayesL += r.essayes;
      bilan.lettres.faits += r.partis;
      bilan.lettres.echecs += r.essayes - r.partis;
      if (r.raison) bilan.lettres.raison = r.raison;
      if (r.erreur) { okL = false; bilan.lettres.raison = r.erreur; break; }
      if (r.essayes === 0 || r.partis === 0) break;
    }
  } catch (e) {
    okL = false;
    bilan.lettres.raison = enClair(e);
  }
  if (essayesL > 0 || !okL) {
    await service.rpc("taches_noter", {
      p_tache: "lettres", p_declencheur: declencheur, p_debut: debutL, p_ok: okL,
      p_faits: bilan.lettres.faits, p_echecs: bilan.lettres.echecs, p_detail: bilan.lettres.raison,
    });
  }

  // 4. et 5. Le référencement : Bing prévenu des pages changées (IndexNow), puis le relevé de ce que
  //    Google voit de chaque boutique (Search Console). Noté seulement s'il y a eu à faire.
  for (const [tache, tour] of [["indexnow", tourIndexNow], ["search_console", tourSearchConsole]] as const) {
    const debut = new Date().toISOString();
    let ok = true;
    try {
      bilan[tache] = await tour(fin);
    } catch (e) {
      ok = false;
      bilan[tache] = { faits: 0, echecs: 0, raison: enClair(e) };
    }
    if (bilan[tache].faits > 0 || bilan[tache].echecs > 0 || !ok) {
      await service.rpc("taches_noter", {
        p_tache: tache, p_declencheur: declencheur, p_debut: debut, p_ok: ok,
        p_faits: bilan[tache].faits, p_echecs: bilan[tache].echecs, p_detail: bilan[tache].raison,
      });
    }
  }
  return bilan;
}
