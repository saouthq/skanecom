"use client";

import { useState } from "react";
import { Icone } from "./Icone";

/* « Proposer avec l'IA » (module redaction, lib/gestion/redaction.ts) : sur la
   fiche d'un produit, pour le titre et la description « pour Google » (genre
   google) ou pour la description de la fiche (genre fiche). La proposition
   s'affiche à côté de ce qui est écrit aujourd'hui ; RIEN n'est enregistré
   sans un geste du commerçant :
   · « Accepter et enregistrer » met la proposition dans les champs et envoie
     le formulaire de la fiche, celui de son bouton « Enregistrer » (mêmes
     droits, même enregistrement) ;
   · « Reprendre pour retoucher » la met dans les champs, sans rien envoyer ;
     « Revenir à mon texte » remet ce qu'il y avait ;
   · « Écarter » la ferme : rien n'a changé. */

type Genre = "google" | "fiche";
type Proposition = { titre?: string; description: string; conseil: string };
type Textes = { titre: string; description: string };

const CIBLES = { titre: 60, description: 155 } as const;

export function PropositionIA({ action, genre, champs, restantes: restantesDuJour, adresse }: {
  action: string;
  genre: Genre;
  /** Les identifiants des champs du formulaire : le titre (Google seulement) et la description. */
  champs: { titre?: string; description: string };
  /** Les propositions qu'il reste à la boutique aujourd'hui. */
  restantes: number;
  /** « maymar.tn › produit » : l'adresse de l'aperçu du résultat Google. */
  adresse?: string;
}) {
  const [etat, setEtat] = useState<"repos" | "attente" | "propose" | "repris" | "erreur">("repos");
  const [message, setMessage] = useState("");
  const [proposition, setProposition] = useState<Proposition | null>(null);
  const [actuel, setActuel] = useState<Textes>({ titre: "", description: "" });
  const [avant, setAvant] = useState<Textes | null>(null);
  const [restantes, setRestantes] = useState(restantesDuJour);

  const champ = (id?: string) => (id ? (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null) : null);
  const lit = (): Textes => ({ titre: champ(champs.titre)?.value ?? "", description: champ(champs.description)?.value ?? "" });
  const remplit = (t: Textes) => {
    for (const [cle, valeur] of [["titre", t.titre], ["description", t.description]] as const) {
      const z = champ(champs[cle]);
      if (!z) continue;
      z.value = valeur;
      z.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  const restantesDites = (n: number) => (n > 1 ? `Il en reste ${n} aujourd'hui.` : n === 1 ? "Il en reste une aujourd'hui." : "C'était la dernière d'aujourd'hui.");

  async function propose() {
    if (etat === "attente") return;
    const maintenant = lit();
    setEtat("attente");
    setMessage("L'IA lit la fiche et rédige…");
    try {
      const r = await fetch(action, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ genre, ...(genre === "fiche" ? { texte: maintenant.description } : {}) }),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; proposition?: Proposition; erreur?: string; restantes?: number | null };
      if (typeof d.restantes === "number") setRestantes(d.restantes);
      if (!r.ok || !d.ok || !d.proposition) throw new Error(d.erreur ?? "La proposition n'a pas abouti. Votre fiche n'a pas changé.");
      setActuel(maintenant);
      setProposition(d.proposition);
      setEtat("propose");
      setMessage(`Proposition prête : comparez-la à ce qui est écrit, puis acceptez-la, retouchez-la ou écartez-la. Rien n'est enregistré sans vous.${typeof d.restantes === "number" ? ` ${restantesDites(d.restantes)}` : ""}`);
    } catch (e) {
      setEtat("erreur");
      setMessage(e instanceof Error ? e.message : "La proposition n'a pas abouti.");
    }
  }

  const proposes = (): Textes => ({ titre: proposition?.titre ?? actuel.titre, description: proposition?.description ?? actuel.description });

  function accepte() {
    if (!proposition) return;
    setAvant(actuel);
    remplit(proposes());
    const formulaire = champ(champs.description)?.form;
    setMessage("Enregistrement…");
    // L'enregistrement de la fiche, tel que son bouton l'envoie.
    formulaire?.requestSubmit();
  }

  function reprend() {
    if (!proposition) return;
    setAvant(actuel);
    remplit(proposes());
    setProposition(null);
    setEtat("repris");
    setMessage("La proposition est dans les champs : retouchez-la, puis enregistrez. Rien n'est enregistré tant que vous ne l'avez pas fait.");
    champ(champs.titre ?? champs.description)?.focus();
  }

  function ecarte() {
    setProposition(null);
    setEtat("repos");
    setMessage("Proposition écartée : rien n'a changé.");
  }

  function revient() {
    if (!avant) return;
    remplit(avant);
    setAvant(null);
    setEtat("repos");
    setMessage("Votre texte est revenu.");
    champ(champs.titre ?? champs.description)?.focus();
  }

  const aide = genre === "google"
    ? "Un titre et une description pour Google, écrits à partir de la seule fiche (nom, marque, rayon, caractéristiques, déclinaisons) : rien d'inventé, et rien n'est enregistré sans vous."
    : "Une description écrite à partir de la fiche et de ce que vous avez mis dans le champ : rien d'inventé, et rien n'est enregistré sans vous.";
  const p = proposes();
  const compte = (texte: string, cible: number) => (
    <span className="ia-compte" data-long={texte.length > cible ? "" : undefined}>{texte.length} / {cible} caractères</span>
  );

  return (
    <div className="ia" data-etat={etat}>
      <div className="ia-barre">
        <button type="button" className="btn btn-second btn-petit" onClick={propose} disabled={etat === "attente" || restantes <= 0}
                aria-describedby={`ia-aide-${genre}`}>
          <Icone nom="magie" taille={14} /> {etat === "attente" ? "Rédaction…" : proposition || avant ? "Une autre proposition" : "Proposer avec l'IA"}
        </button>
        {avant && !proposition ? (
          <button type="button" className="btn btn-fantome btn-petit" onClick={revient}>
            <Icone nom="defaire" taille={14} /> Revenir à mon texte
          </button>
        ) : null}
      </div>
      <p id={`ia-aide-${genre}`} className={etat === "erreur" ? "aide ia-erreur" : "aide"} role="status" aria-live="polite">
        {message || (restantes > 0 ? aide : "Plus de proposition aujourd'hui pour votre boutique : la limite se renouvelle à minuit.")}
      </p>
      {proposition ? (
        <section className="ia-panneau" aria-label="Proposition de l'IA">
          <div className="ia-colonnes">
            <div className="ia-colonne">
              <p className="ia-etiquette">Aujourd&apos;hui</p>
              {genre === "google" ? (
                <div className="pf-google">
                  {adresse ? <span className="pf-google-adresse">{adresse}</span> : null}
                  <span className="pf-google-titre">{actuel.titre || <span className="discret">Pas de titre écrit : la vitrine compose le sien.</span>}</span>
                  <span className="pf-google-texte">{actuel.description || <span className="discret">Pas de description écrite : la vitrine compose la sienne.</span>}</span>
                </div>
              ) : (
                <p className="ia-texte">{actuel.description || <span className="discret">Pas encore de description.</span>}</p>
              )}
            </div>
            <div className="ia-colonne ia-proposee">
              <p className="ia-etiquette"><Icone nom="magie" taille={13} /> Proposé par l&apos;IA</p>
              {genre === "google" ? (
                <>
                  <div className="pf-google">
                    {adresse ? <span className="pf-google-adresse">{adresse}</span> : null}
                    <span className="pf-google-titre">{p.titre}</span>
                    <span className="pf-google-texte">{p.description}</span>
                  </div>
                  <p className="ia-comptes">{compte(p.titre, CIBLES.titre)}{compte(p.description, CIBLES.description)}</p>
                </>
              ) : (
                <p className="ia-texte">{p.description}</p>
              )}
            </div>
          </div>
          {proposition.conseil ? <p className="ia-conseil"><Icone nom="question" taille={14} /> <span>Pour mieux faire : {proposition.conseil}</span></p> : null}
          <div className="ia-gestes">
            <button type="button" className="btn btn-primaire btn-petit" onClick={accepte}>
              <Icone nom="coche" taille={14} /> Accepter et enregistrer
            </button>
            <button type="button" className="btn btn-second btn-petit" onClick={reprend}>
              <Icone nom="crayon" taille={14} /> Reprendre pour retoucher
            </button>
            <button type="button" className="btn btn-fantome btn-petit" onClick={ecarte}>
              <Icone nom="croix" taille={14} /> Écarter
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
