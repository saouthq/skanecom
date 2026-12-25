"use client";

import { useEffect, useId, useRef, useState } from "react";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { telephoneLisible } from "@/lib/commande";
import { GOUVERNORATS_SECOURS, gouvernoratsOuSecours } from "@/lib/gouvernorats";
import { adresseDe, memeAdresse, type AdresseCommande } from "@/lib/correction";
import { PropositionCorrection } from "./CorrigerCommande";
import { t } from "@/lib/i18n";
import VilleAilleurs, { useVilleAilleurs } from "@/components/VilleAilleurs";

/* ============================================================================
   L'ESPACE CLIENT — « Mes informations » et « Mes adresses », sous les
   onglets de Mon compte (Compte.tsx). Tout passe par les gestes de la base
   (migration …_espace_client) : mon_profil, modifier_mon_profil,
   enregistrer_mon_adresse, supprimer_mon_adresse — bornés à la personne
   connectée, vérifiés côté base (numéro tunisien, gouvernorat, une seule
   adresse par défaut, dix au plus).
   ========================================================================== */

export type AdresseMienne = {
  id: string;
  nom_destinataire: string;
  telephone: string;
  ligne1: string;
  ligne2: string | null;
  ville: string;
  gouvernorat_code: string;
  gouvernorat: string | null;
  code_postal: string | null;
  par_defaut: boolean;
};

export type Profil = {
  connexion: "sms" | "email";
  identifiant: string | null;
  client: { nom: string | null; telephone: string; email: string | null; nb_commandes: number; depuis: string } | null;
  adresses: AdresseMienne[];
  /** Carnet vide : l'adresse de la dernière commande livrée à domicile, à garder d'un geste. */
  derniere_adresse?: Omit<AdresseMienne, "id" | "par_defaut"> | null;
};

/** Une commande pas encore confirmée, et ce qu'elle porte : ce qu'on change ici ne la change pas tout seul. */
export type CommandeCorrigeable = { numero: string; retrait: boolean; adresse: AdresseCommande };
type AvecCommandes = { enAttente?: CommandeCorrigeable[]; surCorrection?: () => void };

type Erreur = { message: string; champ: string | null };
const erreurDe = (e: { message?: string; hint?: string } | null): Erreur =>
  ({ message: e?.message && !/^(JWT|fetch)/i.test(e.message) ? e.message : t.compte.espace.erreur, champ: e?.hint ?? null });

/** Le profil de la personne connectée, relu sur demande. */
export function useProfil(boutiqueId: string, actif: boolean) {
  const [profil, setProfil] = useState<Profil | null>(null);
  const [erreur, setErreur] = useState(false);
  const [relire, setRelire] = useState(0);
  useEffect(() => {
    if (!actif) return;
    let vivant = true;
    supabaseNavigateur().rpc("mon_profil", { p_boutique_id: boutiqueId }).then(({ data, error }) => {
      if (!vivant) return;
      if (error || !data) setErreur(true);
      else { setErreur(false); setProfil(data as Profil); }
    });
    return () => { vivant = false; };
  }, [boutiqueId, actif, relire]);
  return { profil, setProfil, erreur, relire: () => { setErreur(false); setRelire((n) => n + 1); } };
}

/* --- Mes informations ------------------------------------------------------ */

export function MesInformations({ boutiqueId, profil, surProfil, enAttente = [], surCorrection = () => {} }: { boutiqueId: string; profil: Profil; surProfil: (p: Profil) => void } & AvecCommandes) {
  const e = t.compte.espace;
  const id = useId();
  const [nom, setNom] = useState(profil.client?.nom ?? "");
  const [email, setEmail] = useState(profil.client?.email ?? (profil.connexion === "email" ? profil.identifiant ?? "" : ""));
  const [telephone, setTelephone] = useState(profil.client?.telephone ? telephoneLisible(profil.client.telephone) : "");
  const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState(false);
  const [erreur, setErreur] = useState<Erreur | null>(null);
  // Le nom corrigé ici : une commande en attente garde l'ancien (N007), on propose de l'y mettre.
  const [aCorriger, setACorriger] = useState<{ numero: string; nom: string }[]>([]);

  async function enregistrer(ev: React.FormEvent) {
    ev.preventDefault();
    setEnvoi(true); setFait(false); setErreur(null); setACorriger([]);
    const { data, error } = await supabaseNavigateur().rpc("modifier_mon_profil", {
      p_boutique_id: boutiqueId, p_nom: nom, p_email: email || null,
      p_telephone: profil.connexion === "sms" ? null : telephone || null,
    });
    setEnvoi(false);
    if (error) { setErreur(erreurDe(error)); return; }
    const suivant = data as Profil;
    const neuf = suivant.client?.nom ?? "";
    if (neuf && neuf !== profil.client?.nom) setACorriger(enAttente.filter((c) => c.adresse.nom !== neuf).map((c) => ({ numero: c.numero, nom: neuf })));
    surProfil(suivant);
    setFait(true);
  }

  return (
    <div className="compte-rubrique">
    <header className="compte-rubrique-tete">
      <h2 id="rubrique-titre">{e.infosTitre}</h2>
      <p className="legende">{e.infosTexte}</p>
    </header>
    <section className="espace-panneau" aria-labelledby="rubrique-titre">
      <form className="espace-formulaire" onSubmit={enregistrer} noValidate>
        <div className="champ">
          <label htmlFor={`${id}-identifiant`}>{profil.connexion === "sms" ? e.identifiantSms : e.identifiantEmail}</label>
          <input id={`${id}-identifiant`} readOnly aria-describedby={`${id}-identifiant-aide`}
            value={profil.connexion === "sms" && profil.identifiant ? telephoneLisible(profil.identifiant) : profil.identifiant ?? ""} />
          <p id={`${id}-identifiant-aide`} className="legende">{e.identifiantAide}</p>
        </div>
        <div className="champ">
          <label htmlFor={`${id}-nom`}>{e.nom}</label>
          <input id={`${id}-nom`} autoComplete="name" value={nom} onChange={(x) => setNom(x.target.value)}
            aria-invalid={erreur?.champ === "nom" || undefined} />
        </div>
        {profil.connexion === "email" ? (
          <div className="champ">
            <label htmlFor={`${id}-tel`}>{e.telephone}</label>
            <input id={`${id}-tel`} type="tel" inputMode="tel" autoComplete="tel-national" value={telephone}
              onChange={(x) => setTelephone(x.target.value)} aria-invalid={erreur?.champ === "telephone" || undefined} aria-describedby={`${id}-tel-aide`} />
            <p id={`${id}-tel-aide`} className="legende">{e.telephoneAide}</p>
          </div>
        ) : null}
        <div className="champ">
          <label htmlFor={`${id}-email`}>{e.emailContact} <span className="legende">{e.facultatif}</span></label>
          <input id={`${id}-email`} type="email" inputMode="email" autoComplete="email" value={email}
            onChange={(x) => setEmail(x.target.value)} aria-invalid={erreur?.champ === "email" || undefined} aria-describedby={`${id}-email-aide`} />
          <p id={`${id}-email-aide`} className="legende">{e.emailAide}</p>
        </div>
        {erreur ? <p className="tunnel-alerte" role="alert">{erreur.message}</p> : null}
        <div className="espace-actions">
          <button type="submit" className="btn btn-primaire" disabled={envoi}>{envoi ? e.enregistrement : e.enregistrer}</button>
          {fait ? <span className="espace-fait" role="status">{e.enregistre}</span> : null}
        </div>
      </form>
      {aCorriger.map((c) => <PropositionCorrection key={`${c.numero}:${c.nom}`} numero={c.numero} champs={{ nom: c.nom }} surCorrection={surCorrection} />)}
    </section>
    </div>
  );
}

/* --- Mes adresses ------------------------------------------------------------ */

type Gouvernorat = { code: string; nom_fr: string };
const VIDE = { nom_destinataire: "", telephone: "", ligne1: "", ligne2: "", ville: "", gouvernorat_code: "", code_postal: "" };

export function MesAdresses({ boutiqueId, profil, surProfil, enAttente = [], surCorrection = () => {} }: { boutiqueId: string; profil: Profil; surProfil: (p: Profil) => void } & AvecCommandes) {
  const e = t.compte.espace;
  const id = useId();
  const [gouvernorats, setGouvernorats] = useState<Gouvernorat[]>([]);
  // null : aucune fiche ouverte ; "nouvelle" ; ou l'identifiant de l'adresse corrigée.
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [champs, setChamps] = useState(VIDE);
  const [defaut, setDefaut] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<Erreur | null>(null);
  const [aRetirer, setARetirer] = useState<string | null>(null);
  // L'adresse qu'on vient d'écrire : une commande en attente garde l'ancienne (N007), on propose de l'y mettre.
  const [aCorriger, setACorriger] = useState<{ numero: string; adresse: AdresseCommande }[]>([]);

  useEffect(() => {
    supabaseNavigateur().from("gouvernorats").select("code, nom_fr").order("position")
      .then(({ data }) => setGouvernorats(gouvernoratsOuSecours(data).map((g) => ({ code: g.code, nom_fr: g.nom }))),
        () => setGouvernorats(GOUVERNORATS_SECOURS.map((g) => ({ code: g.code, nom_fr: g.nom }))));
  }, []);

  function ouvrir(a: AdresseMienne | null) {
    setErreur(null);
    setOuverte(a ? a.id : "nouvelle");
    setDefaut(a ? a.par_defaut : profil.adresses.length === 0);
    setChamps(a ? {
      nom_destinataire: a.nom_destinataire, telephone: telephoneLisible(a.telephone), ligne1: a.ligne1, ligne2: a.ligne2 ?? "",
      ville: a.ville, gouvernorat_code: a.gouvernorat_code, code_postal: a.code_postal ?? "",
    } : { ...VIDE, nom_destinataire: profil.client?.nom ?? "", telephone: profil.client?.telephone ? telephoneLisible(profil.client.telephone) : "" });
  }

  // L'adresse de la dernière commande : la fiche s'ouvre déjà remplie, on relit et on enregistre.
  function reprendre(d: NonNullable<Profil["derniere_adresse"]>) {
    setErreur(null);
    setOuverte("nouvelle");
    setDefaut(true);
    setChamps({
      nom_destinataire: d.nom_destinataire ?? "", telephone: d.telephone ? telephoneLisible(d.telephone) : "", ligne1: d.ligne1 ?? "",
      ligne2: d.ligne2 ?? "", ville: d.ville ?? "", gouvernorat_code: d.gouvernorat_code ?? "", code_postal: d.code_postal ?? "",
    });
  }

  const villeDemandee = useVilleAilleurs(champs.ville, champs.gouvernorat_code, gouvernorats.map((g) => ({ code: g.code, nom: g.nom_fr })));
  const formulaire = useRef<HTMLFormElement>(null);

  async function enregistrer(ev: React.FormEvent) {
    ev.preventDefault();
    if (villeDemandee.arrete()) return;
    setEnvoi(true); setErreur(null);
    const { data, error } = await supabaseNavigateur().rpc("enregistrer_mon_adresse", {
      p_boutique_id: boutiqueId, p_id: ouverte === "nouvelle" ? null : ouverte, p_adresse: { ...champs, par_defaut: defaut },
    });
    setEnvoi(false);
    if (error) { setErreur(erreurDe(error)); return; }
    surProfil(data as Profil);
    setOuverte(null);
    const ecrite = adresseDe({ nom: champs.nom_destinataire.trim(), ligne1: champs.ligne1.trim(), ligne2: champs.ligne2.trim(), ville: champs.ville.trim(),
      gouvernorat: champs.gouvernorat_code, code_postal: champs.code_postal.trim() });
    setACorriger(enAttente.filter((c) => !c.retrait && !memeAdresse(c.adresse, ecrite)).map((c) => ({ numero: c.numero, adresse: ecrite })));
  }

  async function geste(rpc: "supprimer_mon_adresse" | "enregistrer_mon_adresse", a: AdresseMienne) {
    setErreur(null);
    const { data, error } = rpc === "supprimer_mon_adresse"
      ? await supabaseNavigateur().rpc(rpc, { p_boutique_id: boutiqueId, p_id: a.id })
      : await supabaseNavigateur().rpc(rpc, { p_boutique_id: boutiqueId, p_id: a.id, p_adresse: { ...a, par_defaut: true } });
    setARetirer(null);
    if (error) { setErreur(erreurDe(error)); return; }
    surProfil(data as Profil);
  }

  const champ = (cle: keyof typeof VIDE, libelle: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, aide?: string) => (
    <div className="champ">
      <label htmlFor={`${id}-${cle}`}>{libelle}{props.required ? null : <> <span className="legende">{e.facultatif}</span></>}</label>
      <input id={`${id}-${cle}`} value={champs[cle]} onChange={(x) => setChamps((c) => ({ ...c, [cle]: x.target.value }))}
        aria-invalid={erreur?.champ === cle || undefined} aria-describedby={aide ? `${id}-${cle}-aide` : undefined} {...props} />
      {aide ? <p id={`${id}-${cle}-aide`} className="legende">{aide}</p> : null}
    </div>
  );

  const fiche = (
    <form ref={formulaire} className="espace-formulaire espace-adresse-fiche" onSubmit={enregistrer} noValidate aria-labelledby={`${id}-fiche`}>
      <h3 id={`${id}-fiche`}>{ouverte === "nouvelle" ? e.nouvelleTitre : e.modifierTitre}</h3>
      {champ("nom_destinataire", e.destinataire, { required: true, autoComplete: "name" })}
      {champ("telephone", e.telephoneLivreur, { required: true, type: "tel", inputMode: "tel", autoComplete: "tel-national" })}
      {champ("ligne1", e.ligne1, { required: true, autoComplete: "address-line1" }, e.ligne1Aide)}
      {champ("ligne2", e.ligne2, { autoComplete: "address-line2" })}
      <div className="espace-rang">
        {champ("ville", e.ville, { required: true, autoComplete: "address-level2" })}
        <div className="champ">
          <label htmlFor={`${id}-gouv`}>{e.gouvernorat}</label>
          <select id={`${id}-gouv`} required value={champs.gouvernorat_code}
            onChange={(x) => setChamps((c) => ({ ...c, gouvernorat_code: x.target.value }))} aria-invalid={erreur?.champ === "gouvernorat_code" || undefined}>
            <option value="">{e.choisir}</option>
            {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom_fr}</option>)}
          </select>
          <VilleAilleurs ville={champs.ville} gouvernorat={champs.gouvernorat_code} gouvernorats={gouvernorats.map((g) => ({ code: g.code, nom: g.nom_fr }))}
            onChoisir={(code) => setChamps((c) => ({ ...c, gouvernorat_code: code }))} question={villeDemandee} onGarder={() => formulaire.current?.querySelector<HTMLButtonElement>("button[type=submit]")?.focus()} />
        </div>
      </div>
      {champ("code_postal", e.codePostal, { inputMode: "numeric", autoComplete: "postal-code", maxLength: 4 })}
      <label className="espace-case">
        <input type="checkbox" checked={defaut} onChange={(x) => setDefaut(x.target.checked)} /> {e.choisirDefaut}
      </label>
      {erreur ? <p className="tunnel-alerte" role="alert">{erreur.message}</p> : null}
      <div className="espace-actions">
        <button type="submit" className="btn btn-primaire" disabled={envoi}>{envoi ? e.enregistrement : e.enregistrer}</button>
        <button type="button" className="btn btn-second" onClick={() => setOuverte(null)}>{e.annuler}</button>
      </div>
    </form>
  );

  return (
    <div className="compte-rubrique">
      <header className="compte-rubrique-tete espace-tete">
        <div>
          <h2 id="rubrique-titre">{e.adressesTitre}</h2>
          <p className="legende">{e.adressesTexte}</p>
        </div>
        {ouverte === null && profil.adresses.length < 10 ? (
          <button type="button" className="btn btn-second" onClick={() => ouvrir(null)}>+ {e.ajouter}</button>
        ) : null}
      </header>
      {ouverte === "nouvelle" ? <div className="espace-panneau">{fiche}</div> : null}
      {ouverte === null ? aCorriger.map((c) => (
        <PropositionCorrection key={`${c.numero}:${JSON.stringify(c.adresse)}`} numero={c.numero} champs={c.adresse} surCorrection={surCorrection} />
      )) : null}
      {profil.adresses.length === 0 && ouverte === null && profil.derniere_adresse ? (
        <div className="espace-adresse espace-reprise">
          <div className="espace-adresse-texte">
            <p className="legende">{e.derniereAdresse}</p>
            <p>
              <b>{profil.derniere_adresse.nom_destinataire}</b><br />
              {[profil.derniere_adresse.ligne1, profil.derniere_adresse.ligne2].filter(Boolean).join(", ")}<br />
              {[profil.derniere_adresse.code_postal, profil.derniere_adresse.ville,
                // « Monastir, Monastir » : la ville qui porte le nom de son gouvernorat ne le répète pas.
                profil.derniere_adresse.gouvernorat && profil.derniere_adresse.gouvernorat.toLowerCase() !== (profil.derniere_adresse.ville ?? "").toLowerCase()
                  ? `(${profil.derniere_adresse.gouvernorat})` : null].filter(Boolean).join(" ")}
            </p>
          </div>
          <button type="button" className="btn btn-primaire" onClick={() => reprendre(profil.derniere_adresse!)}>{e.garderAdresse}</button>
        </div>
      ) : profil.adresses.length === 0 && ouverte === null ? <p className="espace-vide">{e.aucuneAdresse}</p> : null}
      {erreur && ouverte === null ? <p className="tunnel-alerte" role="alert">{erreur.message}</p> : null}
      <ul className="espace-adresses" role="list">
        {profil.adresses.map((a) => (
          <li key={a.id} className="espace-adresse" data-defaut={a.par_defaut || undefined}>
            {ouverte === a.id ? fiche : (
              <>
                <div className="espace-adresse-texte">
                  <p><b>{a.nom_destinataire}</b>{a.par_defaut ? <span className="espace-badge">{e.parDefaut}</span> : null}</p>
                  <p>{a.ligne1}{a.ligne2 ? `, ${a.ligne2}` : ""}</p>
                  <p>{[a.code_postal, a.ville].filter(Boolean).join(" ")}{a.gouvernorat && a.gouvernorat.toLowerCase() !== a.ville.toLowerCase() ? ` · ${a.gouvernorat}` : ""}</p>
                  <p className="legende">{telephoneLisible(a.telephone)}</p>
                </div>
                {aRetirer === a.id ? (
                  <div className="espace-adresse-actions" role="group" aria-label={e.supprimerConfirmer}>
                    <span>{e.supprimerConfirmer}</span>
                    <button type="button" className="btn-lien" onClick={() => void geste("supprimer_mon_adresse", a)}>{e.supprimer}</button>
                    <button type="button" className="btn-lien" onClick={() => setARetirer(null)}>{e.annuler}</button>
                  </div>
                ) : (
                  <div className="espace-adresse-actions">
                    <button type="button" className="btn-lien" onClick={() => ouvrir(a)}>{e.modifier}</button>
                    {!a.par_defaut ? <button type="button" className="btn-lien" onClick={() => void geste("enregistrer_mon_adresse", a)}>{e.choisirDefaut}</button> : null}
                    <button type="button" className="btn-lien" onClick={() => setARetirer(a.id)}>{e.supprimer}</button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
