"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Coche } from "./Icones";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { GOUVERNORATS_SECOURS, gouvernoratsOuSecours, type GouvernoratListe } from "@/lib/gouvernorats";
import { autreLieu, champRefuse, CHAMPS_VIDES, memesChamps, phraseNouveauTotal, type AdresseCommande, type ChampsCorrection, type CorrectionEnvoyee, type RaisonCorrection, type ReponseCorrection } from "@/lib/correction";
import { formatePrix } from "@/lib/prix";
import { adresseDouteuse, nomDouteux } from "@/lib/saisie-douteuse";
import { t } from "@/lib/i18n";
import VilleAilleurs, { useVilleAilleurs } from "@/components/VilleAilleurs";

/* ============================================================================
   CORRIGER SA COMMANDE, tant que la boutique ne l'a pas confirmée — le nom,
   le téléphone, l'adresse, et qui reçoit le colis si c'est un cadeau.
   Quatre endroits, un seul geste (useCorrection) :
   · sous la commande, dans « Mes commandes » : les champs déjà remplis ;
   · sur la page qui suit la commande : remplis aussi, sans rien retaper
     (bêta, Hajer H006) — le navigateur qui l'a passée fait foi ;
   · sur le suivi sans compte : les champs vides — on ne montre pas une
     adresse à qui n'a donné qu'un numéro et un téléphone — et pas le
     téléphone : c'est avec lui qu'on y entre. Rien ne change encore : c'est
     une demande, que la boutique applique après avoir rappelé (N062) ;
   · après une adresse ou un nom corrigé dans le compte : « L'utiliser aussi
     pour la commande MAY-… ? » (PropositionCorrection).
   Un autre gouvernorat change la livraison : le nouveau total se lit et
   s'accepte avant que rien ne soit écrit.
   À retirer au magasin, choisi par erreur : « La faire livrer plutôt », une
   adresse et les frais, au même endroit (bêta, Hajer H036, Slim S033).
   ========================================================================== */

type Etat =
  | { nom: "repos" | "envoi" | "faite" }
  | { nom: "refus"; raison: RaisonCorrection }
  | { nom: "accord"; champs: CorrectionEnvoyee; frais: number; fraisAvant: number; total: number };

/** Ce qui prouve que c'est sa commande : sa session ; le téléphone (suivi) ; le navigateur qui l'a passée. */
type Preuve = { telephone?: string; passee?: boolean };

function useCorrection(numero: string, preuve: Preuve, surCorrection: () => void) {
  const [etat, setEtat] = useState<Etat>({ nom: "repos" });
  const demande = async (champs: CorrectionEnvoyee, simuler: boolean, total?: number): Promise<ReponseCorrection> => {
    try {
      const r = await fetch("/commande/corriger", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ numero, ...preuve, champs, simuler, total }),
      });
      return (await r.json()) as ReponseCorrection;
    } catch {
      return { ok: false, raison: "erreur" };
    }
  };
  const finit = (r: ReponseCorrection, champs: CorrectionEnvoyee) => {
    if (!r.ok) return setEtat({ nom: "refus", raison: r.raison });
    if (r.enregistree) {
      setEtat({ nom: "faite" });
      return surCorrection();
    }
    setEtat({ nom: "accord", champs, frais: r.frais_livraison_millimes, fraisAvant: r.frais_avant_millimes, total: r.total_millimes });
  };
  return {
    etat,
    reprendre: () => setEtat({ nom: "repos" }),
    /** Le même total : enregistrée tout de suite ; un autre : à accepter d'abord. */
    corriger: async (champs: CorrectionEnvoyee) => {
      setEtat({ nom: "envoi" });
      const vue = await demande(champs, true);
      if (vue.ok && !vue.enregistree && vue.total_millimes === vue.total_avant_millimes) finit(await demande(champs, false, vue.total_millimes), champs);
      else finit(vue, champs);
    },
    accepter: async () => {
      if (etat.nom !== "accord") return;
      const { champs, total } = etat;
      setEtat({ nom: "envoi" });
      finit(await demande(champs, false, total), champs);
    },
  };
}

type Correction = ReturnType<typeof useCorrection>;

/** Le nouveau total, à accepter ; ou un refus qui ne vient pas d'un champ. `livrer` : d'un retrait à une livraison.
 *  `total` : le nouveau total, et qui le règle. */
function Suite({ c, onRevenir, livrer = false, demande = false, total }: { c: Correction; onRevenir: () => void; livrer?: boolean; demande?: boolean; total: (millimes: number) => string }) {
  const accord = useRef<HTMLParagraphElement>(null);
  const { etat } = c;
  useEffect(() => {
    if (etat.nom === "accord") accord.current?.focus();
  }, [etat.nom]);
  if (etat.nom === "accord") {
    return (
      <div className="corriger-accord">
        <p ref={accord} tabIndex={-1} role="status">
          {livrer ? (etat.frais ? t.corriger.fraisLivrer(formatePrix(etat.frais)) : t.corriger.fraisLivrerOfferts) : t.corriger.nouveauxFrais(etat.frais ? formatePrix(etat.frais) : t.commande.livraisonOfferte.toLowerCase(), etat.fraisAvant ? formatePrix(etat.fraisAvant) : t.commande.livraisonOfferte.toLowerCase())}{" "}
          <b>{total(etat.total)}</b>
        </p>
        <div className="compte-supprimer-actions">
          <button type="button" className="btn btn-primaire" onClick={() => void c.accepter()}>{demande ? t.corriger.accepterDemande : livrer ? t.corriger.accepterLivrer : t.corriger.accepter}</button>
          <button type="button" className="btn btn-second" onClick={onRevenir}>{livrer ? t.corriger.revenirRetrait : t.corriger.revenir}</button>
        </div>
      </div>
    );
  }
  if (etat.nom === "refus") return <p className="tunnel-alerte" role="alert">{t.corriger.refus[etat.raison] ?? t.corriger.refus.erreur}</p>;
  return null;
}

export function CorrigerCommande({ numero, telephone, passee, adresse, retrait: auMagasin, livrable = false, convenu = false, luiPaie = false, chezLui, carnet = false, surCorrection }: {
  numero: string;
  /** Le suivi sans compte : le téléphone qui a retrouvé la commande. */
  telephone?: string;
  /** La page qui suit la commande : le navigateur qui l'a passée. */
  passee?: boolean;
  /** Ce qu'elle porte ; null : on ne le montre pas (le suivi sans compte). */
  adresse: ChampsCorrection | null;
  /** À retirer au magasin : le nom et le téléphone seuls. */
  retrait: boolean;
  /** … et elle peut finalement être livrée (pas un échange, dont les comptes sont faits). */
  livrable?: boolean;
  /** Un virement, une échéance : personne ne paie au livreur. */
  convenu?: boolean;
  /** Un cadeau qu'il a dit payer lui-même, avant l'envoi. */
  luiPaie?: boolean;
  /** Son adresse habituelle, déjà écrite quand il la fait livrer. */
  chezLui?: AdresseCommande | null;
  /** Il a un compte : une adresse corrigée peut l'être aussi dans son carnet, s'il le demande (H033). */
  carnet?: boolean;
  surCorrection: () => void;
}) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const [livrer, setLivrer] = useState(false);
  const [livree, setLivree] = useState(false);
  const retrait = auMagasin && !livrer;
  const avant = adresse ?? CHAMPS_VIDES;
  const [champs, setChamps] = useState<ChampsCorrection>(avant);
  const [autre, setAutre] = useState(false);
  const [auCarnet, setAuCarnet] = useState(false);
  const [gouvernorats, setGouvernorats] = useState<GouvernoratListe[]>(GOUVERNORATS_SECOURS);
  const c = useCorrection(numero, telephone ? { telephone } : passee ? { passee } : {}, () => { setOuvert(false); setLivree(livrer); surCorrection(); });
  const { etat } = c;
  const premier = useRef<HTMLInputElement>(null);
  const refQuestion = useRef<HTMLButtonElement>(null);
  /** « C'est bien votre nom ? » : demandé une fois, comme à la commande ; gardé, on n'y revient pas (alpha, clients N006). */
  const [doute, setDoute] = useState<"nom" | "ligne1" | null>(null);
  const gardes = useRef<{ nom?: string; ligne1?: string }>({});
  const message = useRef<HTMLParagraphElement>(null);
  const villeDemandee = useVilleAilleurs(champs.ville, champs.gouvernorat, gouvernorats);

  useEffect(() => {
    if (!ouvert) return;
    premier.current?.focus();
    supabaseNavigateur().from("gouvernorats").select("code, nom_fr").eq("actif", true).order("position")
      .then(({ data }) => setGouvernorats(gouvernoratsOuSecours(data)), () => {});
  }, [ouvert]);
  useEffect(() => { if (doute) refQuestion.current?.focus(); }, [doute]);
  useEffect(() => {
    if (etat.nom === "faite") message.current?.focus({ preventScroll: true });
  }, [etat.nom]);

  const titre = !adresse ? (retrait ? t.corriger.ouvrirNomSuivi : t.corriger.ouvrirSuivi) : retrait ? t.corriger.ouvrirNom : t.corriger.ouvrir;
  const ouvre = (pourLivrer: boolean) => {
    c.reprendre();
    setLivrer(pourLivrer);
    setChamps(pourLivrer && chezLui ? { ...avant, ...chezLui, nom: avant.nom } : avant);
    setAutre(Boolean(avant.recoit_nom || avant.recoit_telephone));
    setAuCarnet(false);
    setDoute(null);
    setOuvert(true);
  };
  if (!ouvert) {
    return (
      <div className="corriger">
        {etat.nom === "faite" ? <p className="corriger-faite" role="status" tabIndex={-1} ref={message}><Coche taille={16} /> {telephone ? t.corriger.demandee : livree ? t.corriger.livree : t.corriger.faite}</p> : null}
        {auMagasin && livrable ? <button type="button" className="btn-lien" onClick={() => ouvre(true)}>{t.corriger.livrer}</button> : null}
        <button type="button" className="btn-lien" onClick={() => ouvre(false)}>{titre}</button>
      </div>
    );
  }

  const refuse = etat.nom === "refus" ? champRefuse(etat.raison) : null;
  // Décoché : c'est de nouveau la personne qui commande qui reçoit.
  const voulu: ChampsCorrection = autre ? champs : { ...champs, recoit_nom: "", recoit_telephone: "" };
  const inchange = livrer ? !champs.ligne1.trim() || !champs.ville.trim() || !champs.gouvernorat : memesChamps(voulu, avant);
  const envoi = etat.nom === "envoi";
  const champ = (cle: keyof ChampsCorrection, libelle: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, facultatif = false) => (
    <div className="champ">
      <label htmlFor={`${id}-${cle}`}>{libelle} {facultatif ? <span className="facultatif">({t.commande.facultatif})</span> : null}</label>
      <input id={`${id}-${cle}`} ref={cle === (livrer ? "ligne1" : "nom") ? premier : undefined} value={champs[cle]} aria-invalid={refuse === cle || undefined}
        onChange={(e) => { setChamps((x) => ({ ...x, [cle]: e.target.value })); if (doute === cle) setDoute(null); }} {...props} />
      {doute === cle ? (
        <div className="tunnel-doute" data-large="" role="group" aria-label={doute === "nom" ? t.commande.nomDoute : t.commande.adresseDoute}>
          <p>{doute === "nom" ? t.commande.nomDoute : t.commande.adresseDoute} <span className="legende">{doute === "nom" ? t.commande.nomDouteAide : t.commande.adresseDouteAide}</span></p>
          <button type="button" className="btn btn-second" ref={refQuestion} onClick={() => { const quoi = doute; setDoute(null); document.getElementById(`${id}-${quoi}`)?.focus(); }}>{t.commande.douteCorriger}</button>
          <button type="button" className="btn-lien" onClick={() => { gardes.current[doute] = champs[doute]; setDoute(null); envoyer(); }}>{t.commande.douteGarder}</button>
        </div>
      ) : null}
    </div>
  );
  /** Ce qui étonne se demande d'abord : un numéro à la place du nom, la ville pour toute adresse. */
  function envoyer() {
    if (champs.nom !== avant.nom && gardes.current.nom !== champs.nom && nomDouteux(champs.nom)) return setDoute("nom");
    if (!retrait && champs.ligne1 !== avant.ligne1 && gardes.current.ligne1 !== champs.ligne1
        && adresseDouteuse({ ligne1: champs.ligne1, ligne2: champs.ligne2, ville: champs.ville, gouvernorat: gouvernorats.find((g) => g.code === champs.gouvernorat)?.nom }, gouvernorats.map((g) => g.nom))) return setDoute("ligne1");
    // « Monastir, Tunis » : comme à la commande, on demande avant de compter d'autres frais (clients N082).
    if (!retrait && (champs.ville !== avant.ville || champs.gouvernorat !== avant.gouvernorat) && villeDemandee.arrete()) return;
    const { telephone: tel, recoit_nom, recoit_telephone, ...lieu } = voulu;
    // Au suivi, ni le téléphone ni celui qui reçoit ne s'écrivent : absents, ils ne changent pas.
    void c.corriger(!adresse ? { ...lieu, ...(livrer ? { mode: "domicile" as const } : {}) } : livrer ? { ...lieu, telephone: tel, recoit_nom, recoit_telephone, mode: "domicile" } : { ...lieu, telephone: tel, ...(retrait ? {} : { recoit_nom, recoit_telephone }), ...(carnet && auCarnet && !livrer && autreLieu(champs, avant) ? { carnet: "oui" as const } : {}) });
  }
  return (
    <form className="corriger corriger-ouvert espace-formulaire" noValidate aria-label={livrer ? t.corriger.livrer : titre}
      onSubmit={(e) => { e.preventDefault(); if (!envoi && !inchange) envoyer(); }}>
      <p className="legende">{livrer ? (telephone ? t.corriger.texteLivrerSuivi : t.corriger.texteLivrer) : adresse ? t.corriger.texte : t.corriger.texteSuivi}</p>
      {etat.nom === "accord" ? null : (
        <>
          {/* La faire livrer : l'adresse seule, le nom et le téléphone y sont déjà. */}
          {livrer ? null : champ("nom", t.commande.nom, { autoComplete: "name", maxLength: 80 })}
          {adresse && !livrer ? champ("telephone", t.commande.telephone, { type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 20 }) : null}
          {retrait ? null : (
            <>
              {champ("ligne1", t.commande.adresse, { autoComplete: "address-line1", maxLength: 200 })}
              {champ("ligne2", t.commande.complement, { autoComplete: "address-line2", maxLength: 200 }, true)}
              <div className="espace-rang">
                {champ("ville", t.commande.ville, { autoComplete: "address-level2", maxLength: 80 })}
                <div className="champ">
                  <label htmlFor={`${id}-gouvernorat`}>{t.commande.gouvernorat}</label>
                  <select id={`${id}-gouvernorat`} value={champs.gouvernorat} aria-invalid={refuse === "gouvernorat" || undefined}
                    onChange={(e) => setChamps((x) => ({ ...x, gouvernorat: e.target.value }))}>
                    <option value="">{t.commande.choisirGouvernorat}</option>
                    {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom}</option>)}
                  </select>
                  <VilleAilleurs ville={champs.ville} gouvernorat={champs.gouvernorat} gouvernorats={gouvernorats}
                    onChoisir={(code) => setChamps((x) => ({ ...x, gouvernorat: code }))} question={villeDemandee} onGarder={envoyer} />
                </div>
              </div>
              {champ("code_postal", t.commande.codePostal, { inputMode: "numeric", autoComplete: "postal-code", maxLength: 4 }, true)}
              {adresse ? (
                <label className="espace-case">
                  <input type="checkbox" checked={autre} onChange={(e) => setAutre(e.target.checked)} />
                  <span>{t.recoit.autre}</span>
                </label>
              ) : null}
              {adresse && autre ? (
                <>
                  {champ("recoit_nom", t.recoit.nom, { autoComplete: "off", maxLength: 80 })}
                  {champ("recoit_telephone", t.recoit.telephone, { type: "tel", inputMode: "tel", autoComplete: "off", maxLength: 20 })}
                </>
              ) : null}
              {carnet && !livrer && autreLieu(champs, avant) ? (
                <label className="espace-case">
                  <input type="checkbox" checked={auCarnet} onChange={(e) => setAuCarnet(e.target.checked)} />
                  <span>{t.corriger.carnet}</span>
                </label>
              ) : null}
            </>
          )}
        </>
      )}
      <Suite c={c} livrer={livrer} demande={Boolean(telephone)} total={(n) => phraseNouveauTotal(n, { connu: Boolean(adresse), autre, convenu, luiPaie })} onRevenir={livrer ? () => { c.reprendre(); setOuvert(false); } : c.reprendre} />
      {etat.nom === "accord" ? null : (
        <div className="compte-supprimer-actions">
          <button type="submit" className="btn btn-primaire" disabled={envoi || inchange} aria-busy={envoi || undefined}>{livrer ? t.corriger.voirFrais : envoi ? t.corriger.envoi : telephone ? t.corriger.demander : t.corriger.enregistrer}</button>
          <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { c.reprendre(); setOuvert(false); }}>{t.corriger.fermer}</button>
        </div>
      )}
    </form>
  );
}

/** Une commande attend encore : l'adresse (ou le nom) qu'on vient de corriger dans son compte ne la change pas
 *  toute seule. On le dit, et un geste l'y applique. */
export function PropositionCorrection({ numero, champs, surCorrection }: { numero: string; champs: Partial<AdresseCommande>; surCorrection: () => void }) {
  const [ecartee, setEcartee] = useState(false);
  // Le formulaire refermé, la page s'est raccourcie sous le doigt : la question vient sous les yeux.
  const bloc = useRef<HTMLElement>(null);
  useEffect(() => {
    bloc.current?.scrollIntoView({ block: "center" });
    bloc.current?.focus({ preventScroll: true });
  }, []);
  const c = useCorrection(numero, {}, surCorrection);
  const { etat } = c;
  if (ecartee) return null;
  if (etat.nom === "faite") return <p className="corriger-faite" role="status"><Coche taille={16} /> {t.corriger.appliquee(numero)}</p>;
  const nomSeul = Object.keys(champs).length === 1;
  return (
    <section ref={bloc} tabIndex={-1} className="corriger corriger-proposition" aria-label={t.corriger.proposition(numero)}>
      <p role="status">{(nomSeul ? t.corriger.propositionNom : t.corriger.proposition)(numero)}</p>
      <Suite c={c} onRevenir={() => setEcartee(true)} total={(n) => phraseNouveauTotal(n, { connu: false, autre: false, convenu: false })} />
      {etat.nom === "accord" ? null : (
        <div className="compte-supprimer-actions">
          <button type="button" className="btn btn-primaire" disabled={etat.nom === "envoi"} aria-busy={etat.nom === "envoi" || undefined} onClick={() => void c.corriger(champs)}>
            {etat.nom === "envoi" ? t.corriger.envoi : t.corriger.appliquer}
          </button>
          <button type="button" className="btn btn-second" onClick={() => setEcartee(true)}>{t.corriger.laisser}</button>
        </div>
      )}
    </section>
  );
}
