"use client";

import { useId, useState } from "react";
import { Icone } from "./Icone";
import { Liste } from "./Liste";
import { gouvernoratDeVille } from "@/lib/commande";
import VilleAilleurs from "@/components/VilleAilleurs";
import { chiffresLatins } from "@/lib/chiffres";
import { canal as canalDe } from "@/lib/gestion/saisie";
import type { FicheDevis, LivraisonDevis } from "@/lib/gestion/devis";

/* ============================================================================
   L'ACCORD D'UN CLIENT, NOTÉ PAR L'ÉQUIPE — « c'est bon, envoie » au téléphone,
   sur WhatsApp ou au magasin : la commande naît aux prix du devis. Où elle va
   (son adresse de la dernière fois, déjà là), ou le retrait, ou emportée tout
   de suite. Des pièces manquent : la commande naît quand même, met de côté ce
   qui est en stock et attend le reste (…_devis_pieces_a_venir) ; au comptoir,
   on ne remet que ce qu'on a.
   ========================================================================== */

type Mode = "domicile" | "retrait" | "comptoir";
const CHEMINS = ["telephone", "whatsapp", "magasin", "autre"];

export function AccordDevis({ action, cle, version, manque, remise, contact, adresse, gouvernorats }: {
  action: string;
  cle: string;
  version: string;
  /** Combien de pièces manquent en stock. */
  manque: number;
  remise: NonNullable<FicheDevis["remise"]>;
  contact: { nom: string | null; telephone: string | null; email: string | null };
  adresse: LivraisonDevis | null;
  gouvernorats: { code: string; nom: string }[];
}) {
  const id = useId();
  const [par, setPar] = useState("telephone");
  const [mode, setMode] = useState<Mode>("domicile");
  const [ici, setIci] = useState({ ligne1: adresse?.ligne1 ?? "", ligne2: adresse?.ligne2 ?? "", ville: adresse?.ville ?? "", gouvernorat: adresse?.gouvernorat ?? "", code_postal: adresse?.code_postal ?? "" });
  const magasins = remise.magasins ?? [];
  const champ = (c: keyof typeof ici) => ({ name: c, value: ici[c], autoComplete: "off", onChange: (e: { target: { value: string } }) => setIci({ ...ici, [c]: e.target.value }) });
  const choisitPar = (c: string) => { setPar(c); if (c !== "magasin" && mode === "comptoir") setMode("domicile"); };

  return (
    <form method="post" action={action} className="dv-accord">
      <input type="hidden" name="action" value="accord" />
      <input type="hidden" name="cle" value={cle} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="mode" value={mode} />
      <div className="sc-canaux" role="radiogroup" aria-label="Comment il l'a dit">
        {CHEMINS.map((c) => {
          const x = canalDe(c)!;
          return <label key={c} className="sc-canal"><input type="radio" name="canal" value={c} checked={par === c} onChange={() => choisitPar(c)} /> <Icone nom={x.icone} taille={15} /> {x.libelle}</label>;
        })}
      </div>
      <div className="sc-grille">
        <div className="champ">
          <label htmlFor={`${id}-nom`}>Au nom de</label>
          <input id={`${id}-nom`} name="nom" required minLength={2} maxLength={80} autoComplete="off" defaultValue={(contact.nom ?? "").slice(0, 80).trim()} />
        </div>
        <div className="champ">
          <label htmlFor={`${id}-tel`}>Numéro à la livraison</label>
          <input id={`${id}-tel`} name="telephone" type="tel" inputMode="tel" required autoComplete="off" defaultValue={contact.telephone ?? ""} onBlur={(e) => { e.target.value = chiffresLatins(e.target.value); }} />
        </div>
      </div>
      <input type="hidden" name="email" value={contact.email ?? ""} />

      {remise.retrait || (par === "magasin" && !manque) ? (
        <fieldset className="segments sc-modes">
          <legend>Mode de livraison</legend>
          {par === "magasin" && !manque ? <label><input type="radio" name="mode-choix" checked={mode === "comptoir"} onChange={() => setMode("comptoir")} /> <Icone nom="coche" taille={14} /> Il emporte tout</label> : null}
          <label><input type="radio" name="mode-choix" checked={mode === "domicile"} onChange={() => setMode("domicile")} /> <Icone nom="camion" taille={14} /> À livrer</label>
          {remise.retrait ? <label><input type="radio" name="mode-choix" checked={mode === "retrait"} onChange={() => setMode("retrait")} /> <Icone nom="boutique" taille={14} /> Retrait plus tard</label> : null}
        </fieldset>
      ) : null}

      {mode === "comptoir" ? (
        remise.lieux?.length ? (
          <div className="champ sc-lieu">
            <label htmlFor={`${id}-lieu`}>Vendue à</label>
            <Liste id={`${id}-lieu`} name="lieu" required defaultValue={remise.lieux.length === 1 ? remise.lieux[0].id : ""}>
              {remise.lieux.length > 1 ? <option value="">Choisir…</option> : null}
              {remise.lieux.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
            </Liste>
          </div>
        ) : <p className="sc-magasin"><Icone nom="boutique" taille={15} /> Le client repart avec ses articles : la vente est enregistrée remise, le stock sorti. Sans transport.</p>
      ) : mode === "retrait" ? (
        magasins.length ? (
          <div className="sc-magasins" role="radiogroup" aria-label="Où le client vient la retirer">
            {magasins.map((m) => (
              <label key={m.id} className="choix-carte">
                <input type="radio" name="magasin" value={m.id} required defaultChecked={magasins.length === 1} />
                <span><b>{m.nom}</b><span className="aide">{m.adresse}, {m.ville}{m.horaires ? ` · ${m.horaires}` : ""}</span></span>
              </label>
            ))}
          </div>
        ) : <p className="sc-magasin"><Icone nom="boutique" taille={15} /> Le client vient au magasin : {remise.retrait?.adresse}{remise.retrait?.ville ? `, ${remise.retrait.ville}` : ""}. Sans transport.</p>
      ) : (
        <div className="sc-grille">
          <div className="champ sc-large">
            <label htmlFor={`${id}-l1`}>Adresse</label>
            <input id={`${id}-l1`} required maxLength={200} placeholder="Rue, numéro, ou le chantier" {...champ("ligne1")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-ville`}>Ville ou délégation</label>
            <input id={`${id}-ville`} required maxLength={80} {...champ("ville")}
                   onChange={(e) => { const g = ici.gouvernorat ? null : gouvernoratDeVille(e.target.value, gouvernorats); setIci({ ...ici, ville: e.target.value, ...(g ? { gouvernorat: g } : {}) }); }} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-gouv`}>Gouvernorat</label>
            <select id={`${id}-gouv`} name="gouvernorat" required value={ici.gouvernorat} onChange={(e) => setIci({ ...ici, gouvernorat: e.target.value })}>
              <option value="">Choisir…</option>
              {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom}</option>)}
            </select>
            <VilleAilleurs ville={ici.ville} gouvernorat={ici.gouvernorat} gouvernorats={gouvernorats}
              onChoisir={(code) => setIci({ ...ici, gouvernorat: code })} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-l2`}>Complément <span className="facultatif">facultatif</span></label>
            <input id={`${id}-l2`} maxLength={200} placeholder="Étage, repère pour le livreur" {...champ("ligne2")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-cp`}>Code postal <span className="facultatif">facultatif</span></label>
            <input id={`${id}-cp`} inputMode="numeric" maxLength={4} {...champ("code_postal")} />
          </div>
        </div>
      )}
      <div className="dv-accord-pied">
        <button className="btn btn-primaire"><Icone nom="coche" taille={16} /> Il accepte : créer la commande</button>
        <p className="aide">Confirmée d&apos;office, aux prix du devis.{manque ? ` Il manque ${manque} pièce${manque > 1 ? "s" : ""} : ce qui est en stock est mis de côté, la commande attend le reste.` : ""}</p>
      </div>
    </form>
  );
}
