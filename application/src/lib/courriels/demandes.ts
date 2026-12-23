import { t } from "@/lib/i18n";
import { numeroLisible } from "@/lib/legal";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   L'E-MAIL D'UNE DEMANDE DE CONTACT (réglage vitrine.formulaire_contact) —
   au propriétaire et aux administrateurs de la boutique, aux couleurs de la
   boutique : qui écrit, comment lui répondre, ce qu'il dit, d'où ; le bouton
   ouvre les demandes au backoffice. La demande, elle, est déjà en base :
   un e-mail manqué ne perd rien.
   ========================================================================== */

export type Demande = {
  numero: string;
  nom: string;
  telephone: string | null;
  email: string | null;
  sujet: string | null;
  message: string;
  produit: string | null;
};

/** La réponse de la boutique à qui a écrit : ses mots, puis le message d'origine. */
export function courrielReponse(m: Marque, r: { numero: string; nom: string; message: string; reponse: string }, o: { repondre: boolean; contact: string | null }): Courriel {
  const tr = t.courrielReponse;
  const lignes = (x: string) => x.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return rendre(m, {
    sujet: tr.sujet(m.nom, r.numero),
    apercu: lignes(r.reponse)[0] ?? "",
    titre: tr.titre(r.nom.split(" ")[0]),
    paragraphes: [...lignes(r.reponse), tr.signature(m.nom)],
    encarts: [{ titre: tr.encartMessage, lignes: lignes(r.message) }],
    bouton: !o.repondre && o.contact ? { libelle: tr.bouton, url: o.contact } : undefined,
    notes: o.repondre ? [tr.suite] : [],
    raison: tr.raison(m.nom),
    propulse: t.courriels.propulse,
  });
}

export function courrielDemande(m: Marque, d: Demande, lienDemandes: string | null): Courriel {
  const tc = t.courrielDemande;
  return rendre(m, {
    sujet: tc.sujet(d.numero, d.nom),
    apercu: tc.apercu(d.sujet),
    titre: tc.titre,
    paragraphes: [tc.texte(d.nom)],
    encarts: [
      { titre: tc.encartContact, lignes: [d.nom, d.telephone ? numeroLisible(d.telephone) : null, d.email].filter((x): x is string => Boolean(x)) },
      {
        titre: tc.encartMessage,
        lignes: [d.sujet, d.produit ? tc.aPropos(d.produit) : null, ...d.message.split(/\n+/)].filter((x): x is string => Boolean(x && x.trim())),
      },
    ],
    bouton: lienDemandes ? { libelle: tc.bouton, url: lienDemandes } : undefined,
    notes: [],
    raison: tc.raison,
  });
}
