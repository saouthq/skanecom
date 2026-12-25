import Link from "next/link";
import { Confirmation } from "@/components/console/Confirmation";
import { Icone } from "@/components/console/Icone";
import { Liste } from "@/components/console/Liste";
import { piecesEnClair } from "@/lib/gestion/echange";
import { lienWhatsApp } from "@/lib/gestion/libelles";
import { messageDeReprise, type Autrui } from "@/lib/gestion/prevenir";
import { modesDeRendre, plafondRendu } from "@/lib/gestion/rendre";
import type { Reprise } from "@/lib/gestion/reprise";
import { RAISONS_RETOUR } from "@/lib/gestion/retours";
import { formateMontant, formatePrix } from "@/lib/prix";
import type { RetoursCommande } from "./RetourClient";

/* ============================================================================
   LE LIVREUR PASSE REPRENDRE — une pièce, sans en porter une autre (…_reprise ;
   bêta, Slim S031 : une fausse commande à 0 dinar, « REPRENDRE le plaid »
   écrit dans l'adresse). Ici, on l'envoie et on le suit ; le retour, à
   l'arrivée de la pièce, bouge le stock et l'argent (RetourClient.tsx).
   ========================================================================== */

/** La reprise à faire : le bordereau, le message au livreur, et la suite. */
export function RepriseEnCours({ r, slug, action, prenom, telephone, boutique, autrui, quand, peutAnnuler }: {
  r: Reprise; slug: string; action: string; prenom: string; telephone: string; boutique: string; /** Un autre a reçu la commande. */ autrui: Autrui; quand: string; peutAnnuler: boolean;
}) {
  const bordereau = `/gestion/${slug}/bordereaux?reprise=${encodeURIComponent(r.numero)}`;
  const pieces = piecesEnClair(r.pieces);
  return (
    <section className="bo-reprise" aria-label="Reprise chez le client" id="reprise">
      <p><Icone nom="camion" taille={16} /> <span><b>Le livreur doit reprendre {pieces}</b> chez {autrui?.recoit ? r.nom : prenom}.{" "}
        {r.a_rendre_millimes ? <>Il lui remet <b>{formatePrix(r.a_rendre_millimes)}</b> en espèces : donnez-les-lui avant qu&apos;il parte.</> : "Il ne remet pas d'argent."}</span></p>
      {r.consigne ? <p className="discret">Pour le livreur : {r.consigne}</p> : null}
      <div className="bo-boutons">
        <Link href={bordereau} className="btn btn-primaire btn-petit"><Icone nom="fichier" taille={14} /> Imprimer le bordereau</Link>
        <Link href={`${bordereau}&vue=tournee`} className="btn btn-second btn-petit"><Icone nom="message" taille={14} /> L&apos;envoyer au livreur</Link>
        <a href={lienWhatsApp(telephone, messageDeReprise({ prenom, boutique, numero: r.numero, pieces, rendreMillimes: r.a_rendre_millimes, autrui }))} target="_blank" rel="noopener noreferrer" className="btn btn-second btn-petit">Prévenir {prenom} sur WhatsApp</a>
        {peutAnnuler ? (
          <Confirmation
            id="annuler-reprise"
            declencheur="Il ne passe plus"
            classeDeclencheur="btn btn-fantome btn-petit"
            titre="Annuler cette reprise ?"
            texte={<>Le livreur ne passe plus reprendre {pieces}. Le client ne le lit plus sur sa commande ; s&apos;il l&apos;attend, prévenez-le.</>}
            action={action}
            champs={{ action: "annuler-reprise" }}
            bouton="Oui, annuler la reprise"
          />
        ) : null}
      </div>
      <p className="aide">Demandée {quand}{r.auteur ? `, ${r.auteur}` : ""}. À l&apos;arrivée de la pièce, <a href="#retour">enregistrez le retour</a> : il est déjà rempli.</p>
    </section>
  );
}

export function EnvoyerReprendre({ action, retours, demandees, prenom, erreur }: {
  action: string; retours: RetoursCommande; prenom: string;
  /** Ce que le client a demandé de rendre en se rétractant. */
  demandees: Record<string, number> | null;
  erreur: string | null;
}) {
  const lignes = retours.lignes.filter((l) => l.quantite > l.retournees);
  if (!retours.possible || !lignes.length) return null;
  const revient = (l: (typeof lignes)[number]) => Math.min(demandees?.[l.ligne_id] ?? (!demandees && lignes.length === 1 ? 1 : 0), l.quantite - l.retournees);
  // Il doit encore, ou n'a rien donné : le livreur ne part pas avec de l'argent, le compte se fait à son retour.
  const peutRemettre = !retours.rendre?.du_millimes && modesDeRendre(retours.rendre).includes("especes");
  const plafond = Math.min(retours.plafond_millimes ?? retours.valeur_millimes - retours.rembourse_millimes, plafondRendu(retours.rendre) ?? Infinity);
  const surMontant = Boolean(peutRemettre && erreur && /montant|rend|réglé/i.test(erreur));
  return (
    <details className="bo-pli bo-retour-pli" id="reprendre" open={erreur ? true : undefined}>
      <summary className="btn btn-second"><Icone nom="camion" taille={15} /> Envoyer le livreur la reprendre</summary>
      <form action={action} method="post" className="bo-retour-form">
        <input type="hidden" name="action" value="reprendre" />
        {erreur && !surMontant ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        <p className="aide">Le livreur passe chez {prenom}, reprend la pièce et n&apos;en apporte pas d&apos;autre. Rien ne change dans le stock ni dans vos chiffres avant son retour.</p>
        {demandees ? <p className="aide"><b>Rempli d&apos;après sa rétractation</b> : corrigez si autre chose revient.</p> : null}
        {peutRemettre ? null : <p className="aide">{retours.rendre?.du_millimes ? `Il vous doit encore ${formatePrix(retours.rendre.du_millimes)} : le livreur ne lui remet pas d'argent, vous faites le compte à son retour.` : "Le livreur ne lui remet pas d'argent : vous voyez à son retour ce qui lui revient."}</p>}
        <ul className="bo-retour-lignes" role="list">
          {lignes.map((l) => {
            const max = l.quantite - l.retournees;
            return (
              <li key={l.ligne_id}>
                <span className="bo-retour-nom">
                  <b>{l.nom}{l.libelle ? ` · ${l.libelle}` : ""}</b>
                  <span className="discret">{l.sku ? `${l.sku} · ` : ""}{max} chez le client, vendue{max > 1 ? "s" : ""} {formatePrix(l.prix_unitaire_millimes)}{max > 1 ? " pièce" : ""}</span>
                </span>
                <label className="bo-retour-qte">
                  <span>À reprendre</span>
                  <input name={`q_${l.ligne_id}`} type="number" inputMode="numeric" min={0} max={max} defaultValue={revient(l)} aria-label={`Pièces à reprendre : ${l.nom}`} />
                </label>
              </li>
            );
          })}
        </ul>
        <div className="bo-retour-bas bo-reprise-bas">
          <label className="champ">
            <span>Pourquoi</span>
            <Liste name="raison" defaultValue={demandees ? "avis" : ""} required title="Dites pourquoi la pièce revient.">
              <option value="" disabled>Choisir un motif…</option>
              {RAISONS_RETOUR.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
            </Liste>
          </label>
          {peutRemettre ? (
            <label className="champ bo-retour-montant">
              <span>Argent à lui remettre <span className="facultatif">(TND)</span></span>
              <input name="montant_rendu" inputMode="decimal" autoComplete="off" maxLength={14} aria-invalid={surMontant ? true : undefined} autoFocus={surMontant ? true : undefined}
                     placeholder={`au plus ${formateMontant(plafond)}`} aria-describedby={surMontant ? "bo-reprise-montant-erreur bo-reprise-montant-aide" : "bo-reprise-montant-aide"} />
              {surMontant ? <span id="bo-reprise-montant-erreur" className="champ-erreur" role="alert">{erreur}</span> : null}
              <span id="bo-reprise-montant-aide" className="aide">Facultatif : vide, vous le remboursez quand la pièce arrive.</span>
            </label>
          ) : null}
          <label className="champ bo-retour-note">
            <span>Pour le livreur <span className="facultatif">(facultatif)</span></span>
            <input name="consigne" maxLength={200} placeholder="Passer après 17 h, sonner chez la voisine…" />
          </label>
          <button type="submit" className="btn btn-primaire">Envoyer le livreur</button>
        </div>
      </form>
    </details>
  );
}
