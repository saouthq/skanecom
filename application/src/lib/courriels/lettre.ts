import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { adresseHote } from "./commandes";
import { envoyerLot, type Envoi } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   LA LETTRE QU'UNE BOUTIQUE ÉCRIT À SES INSCRITS (migration …_lettre_envoi.sql)
   — aux couleurs de la boutique : son sujet, son texte (un paragraphe par
   ligne vide), un bouton vers une page de sa vitrine, et en pied le lien de
   désinscription propre à chaque inscrit. L'envoi passe par une file, par
   lots : ce tour en prend un, l'envoie, note chaque résultat.
   ========================================================================== */

export type Lettre = { sujet: string; texte: string; lien: string | null; lien_libelle: string | null };

/** L'adresse d'une page de la vitrine (« /categorie/soldes ») : jamais un autre site. */
function pageVitrine(site: string | null, chemin: string | null): string | null {
  if (!site || !chemin || !chemin.startsWith("/") || chemin.startsWith("//")) return null;
  return `${site.replace(/\/+$/, "")}${chemin}`;
}

/** Le lien qui désinscrit (et efface l'adresse) : la page « lettre » de la vitrine (?j=<jeton>&a=desinscrire). */
export function lienDesinscription(site: string | null, jeton: string): string | null {
  return site ? `${site.replace(/\/+$/, "")}/lettre?${new URLSearchParams({ j: jeton, a: "desinscrire" })}` : null;
}

export function courrielCampagne(m: Marque, l: Lettre, site: string | null, desinscription: string | null): Courriel {
  const paragraphes = l.texte.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const url = pageVitrine(site, l.lien);
  return rendre(m, {
    sujet: l.sujet,
    apercu: (paragraphes[0] ?? "").replace(/\s+/g, " ").slice(0, 110),
    titre: l.sujet,
    paragraphes,
    bouton: url && l.lien_libelle ? { libelle: l.lien_libelle, url } : undefined,
    notes: [],
    raison: `Vous recevez cet e-mail parce que vous vous êtes inscrit à la lettre de ${m.nom}.`,
    desinscription: desinscription ? { texte: "Ne plus recevoir cette lettre (votre adresse sera effacée)", url: desinscription } : undefined,
  });
}

type Du = {
  boutique: { id: string; slug: string; nom: string };
  campagne: Lettre & { id: string };
  abonne: string; a: string; jeton: string;
};

export type TourLettres = { partis: number; essayes: number; restants: number; raison: string | null; erreur: string | null };

/** Un tour de la file des lettres : un lot (cent e-mails dus au plus, d'une boutique ou de toutes),
 *  envoyé boutique par boutique. Ne lève jamais : ce qui n'est pas parti reste dû (trois essais). */
export async function tourLettres(boutiqueId?: string | null, limite = 100): Promise<TourLettres> {
  const service = clientService();
  const { data, error } = await service.rpc("lettre_file_prendre", { p_limite: limite, p_boutique_id: boutiqueId ?? null });
  if (error || !Array.isArray(data)) return { partis: 0, essayes: 0, restants: 0, raison: null, erreur: error ? `La file des lettres ne se lit pas : ${error.message}` : null };
  const dus = data as Du[];
  if (!dus.length) return { partis: 0, essayes: 0, restants: 0, raison: null, erreur: null };
  const parBoutique = new Map<string, Du[]>();
  for (const d of dus) parBoutique.set(d.boutique.id, [...(parBoutique.get(d.boutique.id) ?? []), d]);

  let partis = 0;
  let restants = 0;
  let derniere: string | null = null;
  for (const [id, lot] of parBoutique) {
    let resultats: { ok: boolean; raison?: string | null }[];
    let lotRefuse = false;
    let expediteur = lot[0].boutique.nom;
    let fournisseur = "aucun";
    try {
      const c = await chargeCadre(lot[0].boutique.slug);
      const site = adresseHote(c.boutique.hote_principal);
      const marque = marqueDeBoutique(c, site);
      const envois: Envoi[] = lot.map((d) => {
        const lien = lienDesinscription(site, d.jeton);
        const courriel = courrielCampagne(marque, d.campagne, site, lien);
        return { a: d.a, nom: d.boutique.nom, sujet: courriel.sujet, html: courriel.html, texte: courriel.texte, boutique: id, nature: "lettre", desinscription: lien };
      });
      const r = await envoyerLot(id, envois);
      resultats = r.resultats.map((x) => (x.ok ? { ok: true } : { ok: false, raison: x.raison }));
      expediteur = r.expediteur;
      fournisseur = r.fournisseur;
      lotRefuse = r.lot;
    } catch (err) {
      const raison = String(err instanceof Error ? err.message : err).slice(0, 300);
      resultats = lot.map(() => ({ ok: false, raison }));
      lotRefuse = true;
    }
    const { data: note } = await service.rpc("lettre_file_noter", {
      p_resultats: lot.map((d, i) => ({ boutique: id, campagne: d.campagne.id, abonne: d.abonne, ok: resultats[i]?.ok ?? false, raison: resultats[i]?.raison ?? null, lot: lotRefuse })),
      p_fournisseur: fournisseur, p_expediteur: expediteur,
    });
    const n = (note ?? null) as { partis: number; refuses: number; restants: number } | null;
    partis += n?.partis ?? 0;
    restants = n?.restants ?? restants;
    derniere = resultats.find((x) => !x.ok)?.raison ?? derniere;
  }
  return { partis, essayes: dus.length, restants, raison: derniere, erreur: null };
}
