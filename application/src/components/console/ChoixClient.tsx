"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icone } from "./Icone";
import { chiffresLatins } from "@/lib/chiffres";
import { formatePrix } from "@/lib/prix";
import { telephoneLisible } from "@/lib/commande";
import { direReglement, type Reglement } from "@/lib/reglement";
import { societeACote } from "@/lib/gestion/clients";
import type { ClientTrouve } from "@/lib/gestion/devis";
import type { Verification } from "@/lib/connexion";

/* ============================================================================
   POUR QUI ? — un client du fichier, cherché par son nom, sa société, son
   numéro ou son e-mail ; ou une nouvelle fiche, créée avec ce qu'on fait pour
   lui : une société n'a pas forcément de prénom, sa raison sociale suffit.

   Un artisan que la boutique connaît peut recevoir son compte professionnel
   du même geste : ses prix valent dès ce devis, et dès qu'il se connecte.
   Un numéro déjà au fichier : la fiche existante est proposée, et la base la
   reprend de toute façon (deux fiches pour un numéro n'existent pas).

   Les champs : client_id, ou client_raison, client_matricule, client_nom,
   client_tel, client_email ; client_pro (lib/gestion/clients.ts, lisClient).
   ========================================================================== */

export type ClientDuDevis = { pret: boolean; pro: boolean; reglement: Reglement | null; choisi: ClientTrouve | null };

export function ChoixClient({ url, initial = null, ouvrePro, tousPro = false, verification, onChange }: {
  /** Où chercher : …?q= rend des ClientTrouve. */
  url: string;
  initial?: ClientTrouve | null;
  /** La direction, et le module des comptes professionnels : la case « lui ouvrir un compte ». */
  ouvrePro: boolean;
  /** L'écran « Ouvrir un compte professionnel » : c'est l'objet même du geste, pas une case. */
  tousPro?: boolean;
  verification: string | null;
  onChange?: (c: ClientDuDevis) => void;
}) {
  const id = useId();
  const [choisi, setChoisi] = useState<ClientTrouve | null>(initial);
  const [nouveau, setNouveau] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [trouves, setTrouves] = useState<ClientTrouve[] | null>(null);
  const [panne, setPanne] = useState(false);
  const [actif, setActif] = useState(0);
  const [champs, setChamps] = useState({ raison: "", matricule: "", nom: "", tel: "", email: "" });
  const [pro, setPro] = useState(false);
  const [deja, setDeja] = useState<ClientTrouve | null>(null);
  const saisie = useRef<HTMLInputElement>(null);

  const chiffres = champs.tel.replace(/\D/g, "").replace(/^(00)?216(?=\d{8}$)/, "");
  const ouvre = tousPro || (ouvrePro && pro);
  const identite = Boolean(champs.raison.trim() || champs.nom.trim());
  const pret = choisi ? !ouvre || Boolean(choisi.pro || choisi.raison_sociale || champs.raison.trim()) : nouveau && chiffres.length === 8 && identite && (!ouvre || Boolean(champs.raison.trim()));
  const prixPro = Boolean(choisi?.pro) || ouvre;
  const dit = useRef(onChange);
  useEffect(() => { dit.current = onChange; });
  useEffect(() => { dit.current?.({ pret, pro: prixPro, reglement: choisi?.reglement ?? null, choisi }); }, [pret, prixPro, choisi]);

  // On cherche dès deux caractères, un instant après la dernière frappe.
  const q = recherche.trim();
  useEffect(() => {
    if (choisi || nouveau || q.length < 2) return;
    const arret = new AbortController();
    const attente = setTimeout(() => {
      fetch(`${url}?q=${encodeURIComponent(chiffresLatins(q))}`, { signal: arret.signal, cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<ClientTrouve[]>) : Promise.reject(new Error(String(r.status)))))
        .then((d) => { setTrouves(d); setPanne(false); setActif(0); })
        .catch(() => { if (!arret.signal.aborted) { setTrouves([]); setPanne(true); } });
    }, 180);
    return () => { clearTimeout(attente); arret.abort(); };
  }, [q, choisi, nouveau, url]);

  // Le numéro qu'on tape est-il déjà celui d'un client ?
  useEffect(() => {
    if (!nouveau || chiffres.length !== 8) return;
    const arret = new AbortController();
    fetch(`${url}?q=${chiffres}`, { signal: arret.signal, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<ClientTrouve[]>) : []))
      .then((d) => setDeja(d.find((c) => c.telephone.endsWith(chiffres)) ?? null))
      .catch(() => {});
    return () => arret.abort();
  }, [nouveau, chiffres, url]);

  const choisit = (c: ClientTrouve) => { setChoisi(c); setNouveau(false); setDeja(null); setPro(false); setChamps({ raison: "", matricule: "", nom: "", tel: "", email: "" }); };
  const autre = () => { setChoisi(null); setNouveau(false); setRecherche(""); setTrouves(null); setTimeout(() => saisie.current?.focus(), 0); };
  const cree = () => {
    // Ce qu'on vient de chercher : un numéro, une adresse, ou un nom de société.
    const n = chiffresLatins(q);
    const estNumero = n.replace(/\D/g, "").length >= 6 && !/[a-z@]/i.test(n);
    setChamps({ raison: !estNumero && !n.includes("@") ? n : "", matricule: "", nom: "", tel: estNumero ? n : "", email: n.includes("@") ? n : "" });
    setNouveau(true);
  };
  const champ = (cle: keyof typeof champs) => ({ value: champs[cle], onChange: (e: { target: { value: string } }) => setChamps({ ...champs, [cle]: cle === "tel" ? chiffresLatins(e.target.value) : e.target.value }) });
  const v = verification as Verification | null;
  const acces = v === "sms" ? "avec ce numéro" : v === "email" ? "avec cette adresse e-mail : donnez-la pour que son compte s'y rattache" : "avec ce numéro ou cette adresse e-mail";
  const connexion = v === "email" ? "pour qu'il se connecte" : v === "sms" ? "facultatif" : "facultatif, il pourra se connecter avec";
  const liste = q.length >= 2 ? trouves : null;

  const casePro = ouvrePro && !tousPro && !choisi?.pro ? (
    <label className="opt cc-pro">
      <input type="checkbox" name="client_pro" checked={pro} onChange={(e) => setPro(e.target.checked)} />
      <span>Lui ouvrir un compte professionnel <span className="discret">Ses prix pro valent dès ce devis, et dans la boutique en ligne dès qu&apos;il se connecte {choisi ? "" : acces}.</span></span>
    </label>
  ) : null;

  if (choisi) {
    const societe = societeACote(choisi);
    return (
      <div className="cc">
        <input type="hidden" name="client_id" value={choisi.id} />
        <div className={`sc-client${choisi.niveau_risque !== "normal" ? ` sc-client-${choisi.niveau_risque}` : ""}`} role="status">
          <p className="sc-client-tete">
            <Icone nom="personne" taille={15} />
            <b>{choisi.nom ?? telephoneLisible(choisi.telephone)}</b>
            {choisi.pro ? <span className="ui-etat ui-etat-violet">Pro</span> : null}
            {choisi.nb_refus > 0 ? <span className="ui-etat ui-etat-rouge">{choisi.nb_refus} refus</span> : null}
            <button type="button" className="btn-lien cc-autre" onClick={autre}>Changer de client</button>
          </p>
          <p className="sc-client-meta">
            {[societe, telephoneLisible(choisi.telephone), choisi.email, `${choisi.nb_commandes} commande${choisi.nb_commandes > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}
          </p>
          {choisi.niveau_risque !== "normal" ? (
            <p className="sc-client-ligne sc-client-alerte"><Icone nom="alerte" taille={16} /><strong>{choisi.niveau_risque === "bloque" ? "Bloqué pour la vitrine" : "Surveillé"}</strong></p>
          ) : null}
          {choisi.reglement ? <p className="sc-client-texte">Ses conditions : {direReglement(choisi.reglement)}.</p> : null}
          {choisi.du ? (
            <p className={`sc-client-ligne${choisi.du.retard_millimes ? " sc-client-du" : ""}`}>
              <Icone nom="billet" taille={16} />
              <span><strong>Il doit déjà {formatePrix(choisi.du.du_millimes)}</strong>{choisi.du.retard_millimes ? <>, dont {formatePrix(choisi.du.retard_millimes)} en retard</> : null}</span>
            </p>
          ) : null}
        </div>
        {casePro}
        {ouvre || !choisi.email ? (
          <div className="sc-grille cc-reste">
            {ouvre && !choisi.raison_sociale ? (
              <div className="champ">
                <label htmlFor={`${id}-raison`}>Raison sociale</label>
                <input id={`${id}-raison`} name="client_raison" maxLength={120} required placeholder="Ex. Menuiserie du Lac" {...champ("raison")} />
              </div>
            ) : null}
            <div className="champ">
              <label htmlFor={`${id}-email`}>Son e-mail <span className="facultatif">{ouvre ? connexion : "facultatif, le devis y partira"}</span></label>
              <input id={`${id}-email`} name="client_email" type="email" autoComplete="off" maxLength={254} {...champ("email")} />
              {/* L'adresse du fichier peut venir d'une commande passée sans compte : elle n'ouvre rien sans un geste. */}
              {choisi.email && !champs.email ? <button type="button" className="btn-lien cc-reprendre" onClick={() => setChamps({ ...champs, email: choisi.email! })}>Prendre {choisi.email}, du fichier</button> : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (nouveau) {
    return (
      <div className="cc">
        <div className="cc-tete">
          <b>Nouveau client</b>
          <button type="button" className="btn-lien" onClick={autre}>Chercher dans le fichier</button>
        </div>
        <div className="sc-grille">
          <div className="champ">
            <label htmlFor={`${id}-raison`}>Raison sociale {ouvre ? null : <span className="facultatif">ou le nom de la personne</span>}</label>
            <input id={`${id}-raison`} name="client_raison" autoComplete="off" maxLength={120} required={ouvre} autoFocus={!champs.raison} placeholder="Ex. Menuiserie du Lac" {...champ("raison")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-tel`}>Numéro</label>
            <input id={`${id}-tel`} name="client_tel" type="tel" inputMode="tel" autoComplete="off" required placeholder="20 123 456" {...champ("tel")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-nom`}>Qui l&apos;on appelle <span className="facultatif">facultatif</span></label>
            <input id={`${id}-nom`} name="client_nom" autoComplete="off" maxLength={80} placeholder="Prénom et nom" {...champ("nom")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-email`}>E-mail <span className="facultatif">{ouvre ? connexion : "facultatif"}</span></label>
            <input id={`${id}-email`} name="client_email" type="email" autoComplete="off" maxLength={254} {...champ("email")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-matricule`}>Matricule fiscal <span className="facultatif">facultatif</span></label>
            <input id={`${id}-matricule`} name="client_matricule" autoComplete="off" maxLength={40} placeholder="1234567/A/M/000" {...champ("matricule")} />
          </div>
        </div>
        {deja && chiffres.length === 8 ? (
          <div className="sc-client" role="status">
            <p className="sc-client-nouveau">
              <Icone nom="personne" taille={15} />
              <span>Ce numéro est déjà au fichier : <b>{deja.nom ?? telephoneLisible(deja.telephone)}</b>. <button type="button" className="btn-lien" onClick={() => choisit(deja)}>Prendre sa fiche</button></span>
            </p>
          </div>
        ) : null}
        {casePro}
      </div>
    );
  }

  return (
    <div className="cc">
      <div className="sc-recherche">
        <span className="bo-recherche-champ">
          <Icone nom="recherche" />
          <input id={`${id}-q`} ref={saisie} className="entree" type="search" autoComplete="off" role="combobox" aria-label="Chercher un client" aria-autocomplete="list" aria-expanded={Boolean(liste)} aria-controls={`${id}-liste`}
                 aria-activedescendant={liste?.length ? `${id}-c${actif}` : undefined}
                 placeholder="Nom, société, numéro ou e-mail" value={recherche}
                 onChange={(e) => { setRecherche(e.target.value); if (e.target.value.trim().length < 2) setTrouves(null); }}
                 onKeyDown={(e) => {
                   if (!liste?.length) return;
                   if (e.key === "ArrowDown") { e.preventDefault(); setActif((a) => (a + 1) % liste.length); }
                   else if (e.key === "ArrowUp") { e.preventDefault(); setActif((a) => (a - 1 + liste.length) % liste.length); }
                   else if (e.key === "Enter") { e.preventDefault(); choisit(liste[actif]); }
                 }} />
        </span>
        <button type="button" className="btn btn-second" onClick={cree}><Icone nom="plus" taille={15} /> Nouveau client</button>
        {liste ? (
          <ul id={`${id}-liste`} role="listbox" className="sc-resultats cc-resultats" aria-label="Clients trouvés">
            {liste.length === 0 ? (
              <li className="sc-rien" role="presentation">{panne ? "La recherche n'a pas répondu : réessayez dans un instant." : <>Aucun client ne correspond à « {q} ». <button type="button" className="btn-lien" onClick={cree}>Créer sa fiche</button></>}</li>
            ) : liste.map((c, i) => (
              <li key={c.id} id={`${id}-c${i}`} role="option" aria-selected={i === actif} data-active={i === actif ? "" : undefined} className="sc-resultat cc-resultat"
                  onMouseEnter={() => setActif(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choisit(c)}>
                <span className="sc-quoi">
                  <b>{c.nom ?? telephoneLisible(c.telephone)}</b>
                  <span className="discret">{[societeACote(c), telephoneLisible(c.telephone), c.autre_telephone ? `${telephoneLisible(c.autre_telephone)} sur une commande` : null, c.email].filter(Boolean).join(" · ")}</span>
                </span>
                {c.pro ? <span className="ui-etat ui-etat-violet">Pro</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
