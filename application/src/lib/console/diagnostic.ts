import { attendOuverture } from "@/lib/maintenance";
import { formateMontant } from "@/lib/prix";
import { typographie } from "@/lib/typographie";
import { arretDeLEquipe, causesDeLArret, resteAFinir, type Attente } from "./attente";
import { LIBELLES_STATUT } from "./libelles";
import { chuteAnormale, phrasePrixCasses, type ChuteDePrix, type PrixCasses } from "./prix-casses";
import type { Releve } from "./surveillance";

/* ============================================================================
   LE DIAGNOSTIC D'UNE BOUTIQUE (public.console_diagnostic) — chaque point :
   ce qui a été vu, s'il bloque la vente, est à regarder, ou va bien ; et
   s'il cloche, quoi faire, avec le lien du geste dans la console.

   « Bloque » ne se dit que si un client ne peut vraiment pas aller au bout de
   sa commande (alpha, console N054 : « aucune zone de livraison » bloquait une
   boutique au tarif unique, qui vendait). Ce qui gêne l'équipe, ou ce qu'on
   n'a pas pu vérifier, est « à regarder ».
   ========================================================================== */

export type DonneesDiagnostic = {
  boutique: { id: string; slug: string; nom: string; statut: string; demonstration: boolean; suspension_motif: string | null };
  domaine: { hote: string; type: string; statut: string; verifie_le: string | null; erreur: string | null } | null;
  domaines: number;
  maintenance: { depuis: string; message: string | null } | null;
  maintenance_plateforme: boolean;
  conditions: { publiee: number | null; acceptee: number | null };
  erreurs_24h: number;
  derniere_erreur: { message: string; surface: string; le: string } | null;
  pannes: number;
  /** Parmi elles, la vitrine qui ne répond plus : la seule qui empêche d'acheter. */
  pannes_vitrine?: number;
  surveillance: { ok: boolean; detail: string | null; duree_ms: number | null; le: string } | null;
  courriels: { dus: number; retentes: number; refuses_7j: number; sans_adresse_7j: number; derniere_erreur: string | null; destinataires: number;
    domaine_envoi: { domaine: string; statut: string; actif: boolean } | null };
  skanfact: { etat: string | null; dus: number; refuses: number };
  catalogue: { publies: number; en_stock: number; precommande?: number };
  /** Beaucoup de prix tombés d'un coup ; des commandes à un prix corrigé depuis. Absent d'une réponse d'avant. */
  prix?: { chute: ChuteDePrix | null; casses: PrixCasses | null };
  livraison: { zones: number; site_vitrine: boolean; mode?: string; tarif?: number; hors_zone?: number };
  paiement: { module: boolean; actif: boolean; compte: boolean; mode?: string | null; livraison?: boolean };
  commandes: Partial<Attente> & { derniere: string | null; sept_jours: number; ouverte_le?: string | null };
  le: string;
};
export type Constat = {
  cle: string; titre: string; niveau: "ok" | "attention" | "panne" | "neutre";
  vu: string; faire?: string; lien?: { href: string; libelle: string };
};

const fois = (n: number, un: string, plusieurs: string) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;
const jours = (iso: string, maintenant: number) => Math.floor((maintenant - new Date(iso).getTime()) / 86_400_000);
const date = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Tunis" }).format(new Date(iso));

export function constats(d: DonneesDiagnostic, essai: Releve | null, maintenant: number): Constat[] {
  const fiche = `/boutiques/${d.boutique.slug}`;
  const out: Constat[] = [];

  // 1. La vitrine, essayée à l'instant.
  const pourEquipe = d.boutique.statut === "active" && d.maintenance !== null && attendOuverture(d.maintenance.message);
  if (d.boutique.statut === "en_preparation") {
    // Jamais ouverte : son adresse répond « introuvable » aux visiteurs, et c'est voulu.
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "neutre", vu: "Pas encore ouverte : personne ne la voit, c'est normal pendant sa mise en place.",
      ...(d.domaine ? {} : { faire: "Lui donner une adresse (un domaine).", lien: { href: `${fiche}#t-domaines`, libelle: "Domaines" } }) });
  } else if (pourEquipe && !d.maintenance_plateforme) {
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "neutre",
      vu: `Ouverte pour son équipe seulement depuis le ${date(d.maintenance!.depuis)} : ses visiteurs voient « Ouverture prochaine ».`,
      faire: "Le jour venu, « Ouvrir au public », en haut de sa fiche.", lien: { href: fiche, libelle: "Sa fiche" } });
  } else if (d.maintenance || d.maintenance_plateforme) {
    // (voulu, mais personne n'achète pendant ce temps : c'est bien ce qui bloque)
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "panne",
      vu: d.maintenance ? `En maintenance depuis le ${date(d.maintenance.depuis)}${d.maintenance.message ? ` (« ${d.maintenance.message} »)` : ""} : ses clients voient la page d'attente.`
        : "Toute la plateforme est en maintenance : ses clients voient la page d'attente.",
      faire: "La rouvrir dès que l'intervention est finie.", lien: { href: d.maintenance ? `${fiche}#t-depannage` : "/etat#t-depannage", libelle: "Dépannage" } });
  } else if (!d.domaine) {
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "panne", vu: "Aucune adresse : la vitrine n'est servie nulle part.",
      faire: "Lui donner une adresse (un domaine).", lien: { href: `${fiche}#t-domaines`, libelle: "Domaines" } });
  } else if (!essai) {
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "neutre", vu: `${d.domaine.hote} : une adresse locale, que ce poste ne peut pas ouvrir.` });
  } else if (!essai.ok) {
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: "panne", vu: `${d.domaine.hote} : ${essai.detail ?? "ne répond pas"}.`,
      faire: "Regarder ses erreurs de l'application ; le temps de corriger, la mettre en maintenance ; une page qui ne se met pas à jour : vider son cache.",
      lien: { href: `/etat?erreurs=${d.boutique.slug}#t-erreurs`, libelle: "Ses erreurs" } });
  } else {
    out.push({ cle: "vitrine", titre: "Sa vitrine", niveau: essai.lent ? "attention" : "ok",
      vu: `${d.domaine.hote} répond${essai.statut_http ? ` ${essai.statut_http}` : ""} en ${(essai.duree_ms ?? 0).toLocaleString("fr-FR")} ms${essai.lent ? " : lente" : ""}.`,
      ...(essai.lent ? { faire: "Une lenteur passagère se refait au prochain passage ; si elle dure, regarder la base (État technique)." } : {}) });
  }

  // 2. Son adresse et son certificat.
  if (d.domaine && d.domaine.type !== "local") {
    if (d.domaine.statut === "erreur" && essai?.ok) {
      // La vitrine vient de s'ouvrir en https : son certificat est bon, c'est la vérification qui date.
      out.push({ cle: "certificat", titre: "Son certificat", niveau: "attention", vu: `${d.domaine.hote} : en erreur à la dernière vérification, mais la vitrine vient de s'ouvrir.`,
        faire: "Revérifier, pour en avoir le cœur net.", lien: { href: "/etat#t-domaines", libelle: "Vérifier" } });
    } else if (d.domaine.statut === "erreur") {
      out.push({ cle: "certificat", titre: "Son certificat", niveau: "panne", vu: `${d.domaine.hote} : ${d.domaine.erreur ?? "le certificat n'est pas valable"}.`,
        faire: "Vérifier que le domaine pointe vers SkanEcom chez son registraire, puis revérifier.", lien: { href: `${fiche}#t-domaines`, libelle: "Domaines" } });
    } else if (d.domaine.statut === "en_attente") {
      out.push({ cle: "certificat", titre: "Son certificat", niveau: "attention", vu: `${d.domaine.hote} : jamais vérifié.`,
        faire: "Lancer la vérification des certificats.", lien: { href: "/etat#t-domaines", libelle: "Vérifier" } });
    } else {
      out.push({ cle: "certificat", titre: "Son certificat", niveau: "ok", vu: `${d.domaine.hote} : valable${d.domaine.verifie_le ? `, vérifié le ${date(d.domaine.verifie_le)}` : ""}.` });
    }
  }

  // 3. Son statut, ses conditions de service.
  if (d.boutique.statut !== "active") {
    const enPreparation = d.boutique.statut === "en_preparation";
    out.push({ cle: "statut", titre: "Son statut", niveau: enPreparation ? "neutre" : "panne",
      vu: d.boutique.statut === "suspendue" ? "Suspendue : sa vitrine n'est plus servie." : `${LIBELLES_STATUT[d.boutique.statut] ?? d.boutique.statut} : sa vitrine n'est pas servie.`,
      // Une boutique en préparation n'a jamais ouvert : rien à rouvrir, aucun motif à lever.
      faire: enPreparation ? "L'ouvrir depuis l'en-tête de sa fiche, une fois sa mise en place faite." : "La rouvrir depuis l'en-tête de sa fiche, si le motif est levé.",
      lien: { href: fiche, libelle: "Sa fiche" } });
  } else {
    out.push({ cle: "statut", titre: "Son statut", niveau: "ok", vu: d.boutique.demonstration ? "Ouverte (boutique de démonstration)." : pourEquipe ? "Ouverte pour son équipe seulement." : "Ouverte." });
  }
  if (d.conditions.publiee && (d.conditions.acceptee ?? 0) < d.conditions.publiee) {
    out.push({ cle: "conditions", titre: "Ses conditions de service", niveau: "attention",
      vu: d.conditions.acceptee ? `Acceptées en version ${d.conditions.acceptee} ; la version ${d.conditions.publiee} attend.` : `La version ${d.conditions.publiee} n'est pas encore acceptée.`,
      faire: "Son backoffice le demande au propriétaire à chaque ouverture ; le lui rappeler.", lien: { href: "/conditions", libelle: "Conditions" } });
  }

  // 4. Ses erreurs et ses pannes.
  if (d.pannes) {
    // La vitrine en panne au dernier passage, mais qui répond à l'instant, ne bloque plus personne.
    out.push({ cle: "pannes", titre: "Ses pannes", niveau: (d.pannes_vitrine ?? 0) > 0 && !essai?.ok ? "panne" : "attention", vu: `${fois(d.pannes, "panne ouverte", "pannes ouvertes")} par la surveillance.`,
      faire: "Lire l'incident (quoi, depuis quand) dans les alertes de l'État technique.", lien: { href: "/etat#t-alertes", libelle: "Les incidents" } });
  }
  if (d.erreurs_24h) {
    out.push({ cle: "erreurs", titre: "Ses erreurs", niveau: "attention",
      vu: `${fois(d.erreurs_24h, "fois", "fois")} ces 24 heures${d.derniere_erreur ? ` ; la dernière : « ${d.derniere_erreur.message} » (${d.derniere_erreur.surface})` : ""}.`,
      faire: "Ouvrir la pile ; corrigée, la marquer réglée.", lien: { href: `/etat?erreurs=${d.boutique.slug}#t-erreurs`, libelle: "Ses erreurs" } });
  } else {
    out.push({ cle: "erreurs", titre: "Ses erreurs", niveau: "ok", vu: "Aucune erreur ces 24 heures." });
  }

  // 5. Ses e-mails.
  const c = d.courriels;
  if (!c.destinataires) {
    // Les clients commandent quand même : grave, mais ce n'est pas la vente qui bloque.
    out.push({ cle: "equipe", titre: "Son équipe", niveau: "attention", vu: "Aucun propriétaire ni administrateur actif : des clients peuvent commander, et personne ne le verra.",
      faire: "Inviter le propriétaire dans son équipe.", lien: { href: `${fiche}/equipe`, libelle: "Équipe" } });
  }
  // Une cliente ouverte que rien ne prévient : ses commandes attendent qu'elle pense à regarder (alpha, console N071).
  const eq = d.commandes.equipe;
  const suivie = d.boutique.statut === "active" && !d.boutique.demonstration;
  if (suivie && eq && c.destinataires && (!eq.prevenue || !eq.vu_le)) {
    const [premiere, ...suite] = causesDeLArret({ equipe: { ...eq, numero: true } });
    out.push({ cle: "prevenue", titre: "Qui voit ses commandes arriver", niveau: "attention", vu: `${premiere.charAt(0).toUpperCase()}${[premiere, ...suite].join(" ; ").slice(1)}.`,
      faire: eq.prevenue ? "L'appeler, ou lui renvoyer son lien d'invitation." : "Avec lui : Réglages, Commandes, « Prévenir l'équipe : aussi par e-mail » ; et sur son téléphone, dans Mon compte.",
      lien: { href: `${fiche}/equipe`, libelle: "Équipe" } });
  }
  if (c.retentes || c.refuses_7j) {
    out.push({ cle: "courriels", titre: "Ses e-mails de commande", niveau: "attention",
      vu: [c.retentes ? fois(c.retentes, "e-mail retenté", "e-mails retentés") : null, c.refuses_7j ? `${fois(c.refuses_7j, "abandonné", "abandonnés")} sur 7 jours` : null].filter(Boolean).join(", ")
        + (c.derniere_erreur ? ` — « ${c.derniere_erreur} »` : "") + ".",
      faire: "Une fois la cause réglée (fournisseur, adresse), les relancer.", lien: { href: `${fiche}#t-depannage`, libelle: "Relancer" } });
  } else {
    out.push({ cle: "courriels", titre: "La file de ses e-mails", niveau: "ok", vu: c.dus ? `${fois(c.dus, "e-mail", "e-mails")} en route, rien de coincé.` : "Rien de coincé." });
  }
  if (c.domaine_envoi && c.domaine_envoi.statut !== "verifie") {
    out.push({ cle: "domaine_envoi", titre: "Son domaine d'envoi", niveau: "attention", vu: `${c.domaine_envoi.domaine} : pas encore vérifié chez le fournisseur ; ses e-mails partent de l'adresse de SkanEcom.`,
      faire: "Poser les enregistrements DNS, puis revérifier.", lien: { href: `${fiche}/courriels`, libelle: "E-mails" } });
  }

  // 6. SkanFact.
  if (d.skanfact.etat === "connectee" && d.skanfact.refuses) {
    out.push({ cle: "skanfact", titre: "Ses envois à SkanFact", niveau: "attention", vu: `${fois(d.skanfact.refuses, "envoi refusé", "envois refusés")} par SkanFact.`,
      faire: "Le commerçant les corrige dans son backoffice (Facturation SkanFact) ; une fois corrigés, les relancer.", lien: { href: `${fiche}#t-depannage`, libelle: "Relancer" } });
  } else if (d.skanfact.etat === "coupee") {
    out.push({ cle: "skanfact", titre: "Ses envois à SkanFact", niveau: "attention", vu: "SkanFact est coupé : ses factures ne partent plus.", faire: "Le commerçant reconnecte SkanFact depuis son backoffice." });
  }

  // 7. Ce qu'il faut pour vendre : catalogue, livraison, paiement.
  if (!d.catalogue.publies) {
    out.push({ cle: "catalogue", titre: "Son catalogue", niveau: "panne", vu: "Rien de publié : la vitrine est vide.", faire: "Importer le catalogue, ou publier ses produits au backoffice.", lien: { href: `${fiche}/import`, libelle: "Catalogue" } });
  } else if (!d.catalogue.en_stock && !d.livraison.site_vitrine && d.catalogue.precommande) {
    out.push({ cle: "catalogue", titre: "Son catalogue", niveau: "attention",
      vu: `${fois(d.catalogue.publies, "produit publié", "produits publiés")}, aucun en stock ; ${d.catalogue.precommande.toLocaleString("fr-FR")} se ${d.catalogue.precommande > 1 ? "commandent" : "commande"} d'avance (arrivage annoncé).`, faire: "Recevoir l'arrivage au backoffice dès qu'il est là." });
  } else if (!d.catalogue.en_stock && !d.livraison.site_vitrine) {
    out.push({ cle: "catalogue", titre: "Son catalogue", niveau: "panne", vu: `${fois(d.catalogue.publies, "produit publié", "produits publiés")}, aucun en stock : personne ne peut commander.`, faire: "Recevoir un arrivage au backoffice." });
  } else {
    out.push({ cle: "catalogue", titre: "Son catalogue", niveau: "ok", vu: `${fois(d.catalogue.publies, "produit publié", "produits publiés")}, ${d.catalogue.en_stock.toLocaleString("fr-FR")} en stock.` });
  }
  // Des prix qui s'effondrent d'un coup : presque toujours une colonne mal choisie, et des ventes à perte (alpha, console N111).
  const chute = d.prix?.chute;
  if (chuteAnormale(chute)) {
    out.push({ cle: "prix", titre: "Ses prix", niveau: "attention",
      vu: typographie(`${fois(chute.n, "prix tombé", "prix tombés")} de moitié ou plus depuis le ${date(chute.le)}, sur ${chute.total.toLocaleString("fr-FR")}${chute.import ? `, par le fichier « ${chute.import.fichier} »` : ""}${chute.commandes ? ` ; ${fois(chute.commandes, "commande déjà passée", "commandes déjà passées")} à ces prix` : ""}.`),
      faire: chute.import ? "Demander au commerçant si c'est voulu ; sinon, annuler cet import : les prix d'avant reviennent." : "Demander au commerçant si c'est voulu.",
      lien: chute.import ? { href: `${fiche}/import/${chute.import.id}`, libelle: "Cet import" } : { href: `${fiche}#client`, libelle: "Qui appeler" } });
  }
  if (d.prix?.casses) {
    out.push({ cle: "prix_casses", titre: d.prix.casses.manque > 0 || !d.prix.casses.trop ? "Des commandes à un prix cassé" : "Des commandes à un prix trop haut", niveau: "attention", vu: `${phrasePrixCasses(d.prix.casses)}.`,
      faire: "Prévenir le commerçant avant qu'il ne les expédie : sa fiche de commande lui montre le prix payé et le bon.", lien: { href: `${fiche}/import`, libelle: "Ses imports" } });
  }
  if (d.livraison.site_vitrine) {
    out.push({ cle: "livraison", titre: "Sa livraison", niveau: "neutre", vu: "Site vitrine : pas de commande en ligne, donc pas de livraison." });
  } else {
    // Rien ici n'arrête une commande : hors de toute zone, la base compte le tarif unique (frais_livraison_millimes).
    const l = d.livraison;
    const tarif = l.tarif === undefined ? "le tarif unique" : l.tarif === 0 ? "la livraison offerte" : `${formateMontant(l.tarif)} TND`;
    if (l.mode === "fixe") {
      out.push({ cle: "livraison", titre: "Sa livraison", niveau: "ok", vu: l.tarif === 0 ? "Offerte partout." : `Même tarif partout : ${tarif}.` });
    } else if (!l.zones) {
      out.push({ cle: "livraison", titre: "Sa livraison", niveau: "attention", vu: `Réglée par zone, sans aucune zone active : tout le monde paie ${tarif}.`,
        faire: "Si ce n'est pas voulu, ouvrir ses zones dans les réglages de livraison de son backoffice." });
    } else {
      const hors = l.hors_zone ?? 0;
      out.push({ cle: "livraison", titre: "Sa livraison", niveau: "ok",
        vu: `${fois(l.zones, "zone active", "zones actives")}${hors ? ` ; ${fois(hors, "gouvernorat hors zone paie", "gouvernorats hors zone paient")} ${tarif}` : ""}.` });
    }
  }
  if (!d.livraison.site_vitrine) {
    const p = d.paiement;
    const carteOuverte = p.module && p.actif, carte = carteOuverte && p.compte, aLaLivraison = p.livraison !== false;
    if (!aLaLivraison && !carte) {
      out.push({ cle: "paiement", titre: "Son paiement", niveau: "panne", vu: `Paiement à la livraison coupé, et ${carteOuverte ? "Konnect allumé sans compte branché" : "pas de paiement par carte"} : personne ne peut commander.`,
        faire: "Rouvrir le paiement à la livraison dans ses réglages, ou brancher son compte Konnect." });
    } else if (carteOuverte && !p.compte) {
      out.push({ cle: "paiement", titre: "Son paiement en ligne", niveau: "attention", vu: "Konnect est allumé, sans compte branché : la carte n'est pas proposée, tout se paie à la livraison.", faire: "Brancher le compte Konnect du commerçant, ou couper le réglage." });
    } else if (carte && p.mode === "essai") {
      out.push({ cle: "paiement", titre: "Son paiement en ligne", niveau: "attention", vu: "Konnect est en mode essai : un client qui paie par carte ne paie rien.", faire: "Passer son compte Konnect en réel avant de vendre par carte." });
    } else {
      out.push({ cle: "paiement", titre: "Son paiement", niveau: "neutre", vu: carte ? (aLaLivraison ? "À la livraison, et par carte (Konnect)." : "Par carte seulement (Konnect).") : "À la livraison." });
    }
  }

  // 8. Ses commandes : traitées, ou laissées là.
  const arret = d.boutique.demonstration ? null : arretDeLEquipe({ a_confirmer: 0, attente_depuis: null, ...d.commandes }, maintenant);
  const aFinir = d.boutique.statut === "fermee" && !d.boutique.demonstration ? resteAFinir({ a_confirmer: 0, attente_depuis: null, ...d.commandes }) : null;
  if (aFinir) {
    out.push({ cle: "commandes", titre: "Ses commandes", niveau: "attention", vu: `Fermée, avec ${aFinir}.`,
      faire: "Appeler le commerçant : son équipe les finit avant l'effacement de ses données.", lien: { href: `${fiche}#client`, libelle: "Qui appeler" } });
  } else if (arret && d.boutique.statut !== "fermee") {
    out.push({ cle: "commandes", titre: "Ses commandes", niveau: "attention", vu: `Elle ne les traite plus : ${arret}.`,
      faire: eq && !eq.numero ? "Noter son numéro sur sa fiche, puis l'appeler ; au besoin, entrer l'aider par un accès support." : "Appeler le commerçant ; au besoin, entrer l'aider par un accès support.", lien: { href: `${fiche}#client`, libelle: eq && !eq.numero ? "Sa fiche client" : "Qui appeler" } });
  } else if (!d.commandes.derniere) {
    out.push({ cle: "commandes", titre: "Ses commandes", niveau: "neutre", vu: "Aucune commande encore." });
  } else {
    // Suspendue puis rouverte, elle ne pouvait pas vendre entre-temps : deux semaines depuis sa réouverture, pas avant (alpha, console N118).
    const ouverte = d.commandes.ouverte_le;
    const j = jours(ouverte && new Date(ouverte) > new Date(d.commandes.derniere) ? ouverte : d.commandes.derniere, maintenant);
    out.push({ cle: "commandes", titre: "Ses commandes", niveau: j > 14 && !d.boutique.demonstration ? "attention" : "ok",
      vu: `${fois(d.commandes.sept_jours, "commande", "commandes")} ces 7 jours ; la dernière le ${date(d.commandes.derniere)}.`,
      ...(j > 14 && !d.boutique.demonstration ? { faire: "Plus de deux semaines sans commande : appeler le commerçant (ses notes de suivi)." } : {}) });
  }
  // Ce qui bloque d'abord, puis ce qui est à regarder.
  const rang = { panne: 0, attention: 1, neutre: 2, ok: 3 } as const;
  return out.sort((a, b) => rang[a.niveau] - rang[b.niveau]);
}
