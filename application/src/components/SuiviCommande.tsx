"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { CorrigerCommande } from "./CorrigerCommande";
import { JoindreBoutique, ResumeCommande, type CommandeMienne, type Joindre } from "./Compte";
import { AnnulerMaCommande, DireALaBoutique, LireSuites } from "./SuitesCommande";
import { t } from "@/lib/i18n";
import { chiffresLatins } from "@/lib/chiffres";

/* ============================================================================
   LE SUIVI SANS COMPTE — deux champs, une réponse : la commande telle que
   « Mes commandes » la montre (sa frise, son contenu, où elle va), ou une
   phrase qui ne dit pas lequel des deux est faux. Après cinq essais manqués
   sur un numéro, la base fait attendre (le message le dit).

   Un numéro et un téléphone, d'autres les connaissent (l'étiquette du colis,
   un proche) : ils suffisent à lire où elle en est, à relancer et à écrire,
   jamais à changer la commande ni à lire ce qui est privé (clients N062).
   Celle d'un compte se corrige connecté ; sans compte, c'est une demande que
   la boutique applique après avoir rappelé.
   ========================================================================== */

type Reponse = { ok: true; commande: CommandeMienne } | { ok: false; raison: string; message?: string };

export function SuiviCommande({ exemple, joindre = null }: {
  exemple: string;
  joindre?: Joindre | null;
}) {
  const [numero, setNumero] = useState("");
  const [telephone, setTelephone] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [commande, setCommande] = useState<CommandeMienne | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const resultat = useRef<HTMLDivElement>(null);
  const champNumero = useRef<HTMLInputElement>(null);
  const retourAuFormulaire = useRef(false);

  // Le focus suit ce qui remplace l'autre : le résultat quand il paraît (un
  // lecteur d'écran le lit), le numéro quand on en cherche une autre. Posé au
  // moment où React attache le bloc, jamais avant : un requestAnimationFrame
  // lancé après la réponse pouvait passer avant le rendu, et le focus se perdait.
  useLayoutEffect(() => {
    if (commande) resultat.current?.focus();
    else if (retourAuFormulaire.current) {
      retourAuFormulaire.current = false;
      champNumero.current?.focus();
    }
  }, [commande]);

  async function chercher(e?: React.FormEvent) {
    e?.preventDefault();
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      const r = await fetch("/suivi/chercher", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ numero, telephone }),
      });
      const d = (await r.json()) as Reponse;
      if (d.ok) {
        setCommande(d.commande);
      } else {
        setCommande(null);
        setErreur(d.raison === "introuvable" ? t.suivi.introuvable : d.raison === "serveur" ? t.suivi.erreur : (d.message ?? t.suivi.erreur));
      }
    } catch {
      setErreur(t.suivi.erreur);
    } finally {
      setEnCours(false);
    }
  }

  if (commande) {
    const attendAnnulation = (commande.demandes ?? []).some((d) => d.genre === "a_annuler" && !d.traitee_le);
    // Retirée : « C'est demandé : la boutique vous appelle » ne reste pas au-dessus de « Cette demande a été retirée ».
    const retirees = (commande.demandes ?? []).filter((d) => d.genre === "a_corriger" && d.issue === "retiree").length;
    return (
      <div className="suivi-resultat" ref={resultat} tabIndex={-1}>
        <div className="compte-carte" data-statut={commande.statut}>
          <ResumeCommande c={commande} fermee={joindre?.fermee} />
          {commande.compte && (commande.corrigeable || commande.annulable) ? (
            <div className="suivi-connexion">
              <p>{t.suivi.connexion(Boolean(commande.corrigeable), Boolean(commande.annulable))}</p>
              <Link className="btn btn-second" href="/compte#commandes">{t.suivi.meConnecter}</Link>
            </div>
          ) : null}
          {commande.corrigeable && !commande.compte ? (
            <CorrigerCommande key={retirees} numero={commande.numero} telephone={telephone} adresse={null} retrait={commande.mode_livraison === "retrait"} livrable={!commande.echange_de} surCorrection={() => void chercher()} />
          ) : null}
          {commande.annulable && !commande.compte && !attendAnnulation ? <AnnulerMaCommande numero={commande.numero} telephone={telephone} surAnnulation={() => void chercher()} /> : null}
          <JoindreBoutique c={commande} joindre={joindre} />
          <LireSuites s={commande} finie={["livree", "refusee", "annulee"].includes(commande.statut)} boutique={joindre?.boutique ?? t.compte.laBoutique} numero={commande.numero} telephone={telephone} surDemande={() => void chercher()} />
          <DireALaBoutique numero={commande.numero} telephone={telephone} lignes={commande.lignes} s={commande} surDemande={() => void chercher()} />
        </div>
        <button type="button" className="btn-lien legende" onClick={() => { retourAuFormulaire.current = true; setCommande(null); setNumero(""); }}>
          {t.suivi.autre}
        </button>
      </div>
    );
  }

  return (
    <form className="suivi-formulaire" onSubmit={chercher} noValidate>
      <div className="champ">
        <label htmlFor="suivi-numero">{t.suivi.numero}</label>
        <input
          ref={champNumero}
          id="suivi-numero"
          name="numero"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={exemple}
          value={numero}
          onChange={(e) => setNumero(chiffresLatins(e.target.value).slice(0, 40))}
          aria-describedby="suivi-numero-aide"
          required
        />
        <p id="suivi-numero-aide" className="legende">{t.suivi.numeroAide(exemple)}</p>
      </div>
      <div className="champ">
        <label htmlFor="suivi-telephone">{t.suivi.telephone}</label>
        <div className="tunnel-tel">
          <span aria-hidden="true">{t.commande.indicatif}</span>
          <input
            id="suivi-telephone"
            name="telephone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="20 123 456"
            value={telephone}
            onChange={(e) => setTelephone(chiffresLatins(e.target.value).slice(0, 20))}
            required
          />
        </div>
      </div>
      {erreur ? <p className="tunnel-alerte" role="alert">{erreur}</p> : null}
      <button type="submit" className="btn btn-primaire btn-bloc" disabled={enCours || !numero.trim() || telephone.replace(/\D/g, "").length < 8} aria-busy={enCours || undefined}>
        {enCours ? t.suivi.recherche : t.suivi.chercher}
      </button>
    </form>
  );
}
