import { adresseGestion } from "@/lib/console/portes";
import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { dateFr } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { numeroLisible } from "@/lib/legal";
import { formatePrix } from "@/lib/prix";
import { adresseHote } from "./commandes";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   LES E-MAILS D'UNE DEMANDE, À L'ÉQUIPE (migration …_equipe_prevenue) — un
   client demande un compte pro ou un devis, refuse un devis, signale un
   problème (…_sav_et_ouverture_annonces) : le propriétaire et les
   administrateurs l'apprennent par e-mail, si la boutique l'a réglé
   (commande.courriel_equipe, « Aussi par e-mail »), comme pour une
   commande. La base met l'e-mail dans une file ; on la vide ici : après la
   demande, à l'ouverture du backoffice, aux tâches de fond.

   La même file porte le rappel des commandes qui attendent un appel
   (…_rappel_au_commercant, réglage commande.rappel_equipe_jours) : personne
   n'a rien demandé ce matin, c'est l'heure qui le met.
   ========================================================================== */

/** Ce que la file rend pour un e-mail (courriels_equipe_file). */
export type DemandeAEcrire = { id: number; a: string[]; boutique: { id: string; slug: string; nom: string } } & ({ genre: "attente"; demande: RappelCommandes } | {
  genre: "compte_pro" | "devis" | "devis_reponse" | "sav";
  demande: {
    client_id: string; nom: string; telephone: string | null; message: string | null;
    /** Un compte pro. */
    contact?: string | null; metier?: string | null; matricule?: string | null;
    /** Relancé, ou complété : depuis quand il attend. */
    attend_depuis?: string;
    /** Un devis. */
    numero?: string; lignes?: { nom: string; detail: string | null; quantite: number }[];
    /** Une demande de SAV : la commande, et les photos jointes. */
    commande?: string; photos?: number; souhait?: string | null;
  };
});

/** Les commandes à confirmer que personne n'a touchées depuis `jours` jours ouvrés (private.rappel_commandes). */
export type RappelCommandes = {
  nombre: number; montant_millimes: number;
  /** La plus ancienne. */
  depuis: string;
  /** À confirmer aussi, mais plus récentes. */
  autres: number;
  jours: number;
};

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** Au-delà, l'e-mail dit combien il en reste : la liste entière est dans le backoffice. */
const LIGNES_MAX = 20;

/** Le jour d'une commande, tel qu'on le dit : « samedi 27 février ». */
const JOUR_DIT = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** « 11 commandes attendent votre appel » : combien, pour combien, depuis quand, et la liste à ouvrir. */
function courrielRappel(m: Marque, slug: string, d: RappelCommandes, console: string | null): Courriel {
  const x = t.courrielEquipe.attente;
  const depuis = JOUR_DIT.format(new Date(d.depuis)).replace(/ 1 /, " 1er ");
  return rendre(m, {
    sujet: x.sujet(d.nombre),
    apercu: x.apercu(formatePrix(d.montant_millimes), depuis),
    titre: x.titre(d.nombre),
    paragraphes: [x.texte(d.nombre, d.jours)],
    encarts: [{ titre: x.encart, lignes: [x.somme(formatePrix(d.montant_millimes)), x.depuis(d.nombre, depuis), ...(d.autres ? [x.autres(d.autres)] : [])] }],
    bouton: console ? { libelle: x.bouton(d.nombre), url: `${console}/gestion/${slug}?etape=a_confirmer` } : undefined,
    notes: [x.arret],
    raison: x.raison,
  });
}

export function courrielPourEquipe(m: Marque, e: DemandeAEcrire, console: string | null): Courriel {
  if (e.genre === "attente") return courrielRappel(m, e.boutique.slug, e.demande, console);
  const d = e.demande;
  const tc = t.courrielEquipe;
  const garde = (l: (string | null | undefined)[]) => l.filter((x): x is string => Boolean(x && x.trim()));
  const pourRepondre = garde([d.contact === d.nom ? null : d.contact, d.telephone ? numeroLisible(d.telephone) : null]);
  const message = garde((d.message ?? "").split(/\n+/));
  const base = console ? `${console}/gestion/${e.boutique.slug}` : null;
  const encarts = [
    { titre: tc.pourRepondre, lignes: pourRepondre },
    ...(message.length ? [{ titre: tc.message, lignes: message }] : []),
  ].filter((x) => x.lignes.length);

  if (e.genre === "devis_reponse") {
    const x = tc.reponse;
    return rendre(m, {
      sujet: x.sujet(d.numero ?? "", d.nom),
      apercu: x.apercu,
      titre: x.titre,
      paragraphes: [x.texte(d.nom)],
      encarts,
      bouton: base ? { libelle: x.bouton, url: `${base}/devis/${encodeURIComponent(d.numero ?? "")}` } : undefined,
      notes: [],
      raison: tc.raison,
    });
  }
  if (e.genre === "sav") {
    const x = tc.sav;
    const article = (d.lignes ?? []).map((l) => tc.devis.ligne(l.quantite, [l.nom, l.detail].filter(Boolean).join(" · ")));
    return rendre(m, {
      sujet: x.sujet(d.numero ?? "", d.nom),
      apercu: x.apercu(d.lignes?.[0]?.nom ?? ""),
      titre: x.titre,
      paragraphes: [x.texte(d.nom, d.commande ?? "")],
      encarts: [
        ...encarts.filter((y) => y.titre === tc.message),
        ...(d.souhait && t.sav.souhaits[d.souhait] ? [{ titre: x.souhait, lignes: [t.sav.souhaits[d.souhait]] }] : []),
        ...(article.length ? [{ titre: x.article, lignes: article }] : []),
        ...encarts.filter((y) => y.titre !== tc.message),
      ],
      bouton: base ? { libelle: x.bouton, url: `${base}/sav/${encodeURIComponent(d.numero ?? "")}` } : undefined,
      notes: d.photos ? [x.photos(d.photos)] : [],
      raison: tc.raison,
    });
  }
  if (e.genre === "devis") {
    const lignes = d.lignes ?? [];
    const liste = lignes.slice(0, LIGNES_MAX).map((l) => tc.devis.ligne(l.quantite, [l.nom, l.detail].filter(Boolean).join(" · ")));
    if (lignes.length > LIGNES_MAX) liste.push(tc.devis.reste(lignes.length - LIGNES_MAX));
    return rendre(m, {
      sujet: tc.devis.sujet(d.numero ?? "", d.nom),
      apercu: tc.devis.apercu(lignes.length),
      titre: tc.devis.titre,
      paragraphes: [tc.devis.texte(d.nom)],
      encarts: [...(liste.length ? [{ titre: tc.devis.demande, lignes: liste }] : []), ...encarts],
      bouton: base ? { libelle: tc.devis.bouton, url: `${base}/devis/${encodeURIComponent(d.numero ?? "")}` } : undefined,
      notes: [],
      raison: tc.raison,
    });
  }
  const depuis = d.attend_depuis ? JOUR.format(new Date(d.attend_depuis)) : null;
  const dit = depuis
    ? { sujet: tc.pro.relance.sujet(d.nom), apercu: tc.pro.relance.apercu(depuis), titre: tc.pro.relance.titre, paragraphes: [tc.pro.relance.texte(d.nom, depuis)] }
    : { sujet: tc.pro.sujet(d.nom), apercu: tc.pro.apercu, titre: tc.pro.titre, paragraphes: [tc.pro.texte(d.nom)] };
  return rendre(m, {
    ...dit,
    encarts: [{ titre: tc.pro.societe, lignes: garde([d.nom, d.metier, d.matricule ? tc.pro.matricule(d.matricule) : null]) }, ...encarts],
    bouton: base ? { libelle: tc.pro.bouton, url: `${base}/clients/${d.client_id}` } : undefined,
    notes: [],
    raison: tc.raison,
  });
}

/** Un tour de la file (dix e-mails dus au plus). Ne lève jamais : un envoi manqué y reste, retenté plus tard. */
export async function tourCourrielsEquipe(boutiqueId?: string | null): Promise<{ partis: number; essayes: number; raison: string | null; erreur: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("courriels_equipe_file", { p_boutique_id: boutiqueId ?? null, p_limite: 10 });
  if (error || !Array.isArray(data)) return { partis: 0, essayes: 0, raison: null, erreur: error ? `La file ne se lit pas : ${error.message}` : null };
  let raison: string | null = null;
  let partis = 0;
  const marques = new Map<string, Marque>();
  for (const e of data as DemandeAEcrire[]) {
    let echec: string | null = null;
    try {
      let m = marques.get(e.boutique.slug);
      if (!m) {
        const c = await chargeCadre(e.boutique.slug);
        marques.set(e.boutique.slug, (m = marqueDeBoutique(c, adresseHote(c.boutique.hote_principal))));
      }
      const courriel = courrielPourEquipe(m, e, adresseGestion());
      for (const a of e.a) {
        const r = await envoyer({ a, nom: e.boutique.nom, sujet: courriel.sujet, html: courriel.html, texte: courriel.texte, boutique: e.boutique.id, nature: "equipe" });
        if (!r.ok) echec = r.raison;
      }
    } catch (err) {
      echec = String(err).slice(0, 300);
    }
    await service.rpc("courriels_equipe_noter", { p_id: e.id, p_ok: echec === null, p_erreur: echec });
    if (echec === null) partis += 1; else raison = echec;
  }
  return { partis, essayes: data.length, raison, erreur: null };
}
