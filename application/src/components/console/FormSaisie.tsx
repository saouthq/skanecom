"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icone } from "./Icone";
import { DepartLivraison } from "./DepartLivraison";
import { direDepart } from "@/lib/gestion/lieux";
import { ChoixPayePar } from "./ChoixPayePar";
import { ChoixReglement } from "./ChoixReglement";
import { RechercheArticle, Vignette, type StockDit } from "./RechercheArticle";
import type { Lecture } from "./ScanCode";
import { direReglement, type Reglement } from "@/lib/reglement";
import { formatePrix } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { chiffresLatins } from "@/lib/chiffres";
import { CaseQuantite } from "./CaseQuantite";
import { gouvernoratDeVille, telephoneLisible } from "@/lib/commande";
import VilleAilleurs from "@/components/VilleAilleurs";
import { pretDans } from "@/lib/magasins";
import { jourArrivageCourt } from "@/lib/gestion/arrivages";
import { quand } from "@/lib/gestion/libelles";
import { enNombre } from "@/lib/gestion/mots";
import {
  CANAUX,
  effetDuCode,
  jourAn,
  messageSaisie,
  ouAilleurs,
  refusDuCode,
  vueDuMagasin,
  type Chiffrage,
  type ClientSaisi,
  type DeclinaisonSaisie,
  type ProduitSaisie,
  type Saisie,
} from "@/lib/gestion/saisie";

/* ============================================================================
   LA SAISIE D'UNE COMMANDE — l'écran se remplit dans l'ordre d'un appel :
   d'où vient la commande, le numéro du client (le client connu se retrouve :
   son nom, son historique, son compte pro, l'adresse de sa dernière
   livraison), les articles cherchés au clavier dans le catalogue (↓ ↑,
   Entrée ajoute, la recherche se vide pour l'article suivant), la livraison
   ou le retrait, son avoir ou un code promo, la remise et la livraison
   offerte (la direction), et s'il a confirmé. À chaque changement, la base rechiffre (…/chiffrer) : le
   récapitulatif dit ce que le client paiera, et ce qui manque encore.

   Un formulaire HTML : il part par l'envoi en place du backoffice
   (Retours.tsx) ; refusé, tout reste à l'écran, le message en tête.
   Seul le bouton l'envoie : Entrée dans un champ ne fait rien partir.
   ========================================================================== */

type Ligne = { variante_id: string; quantite: number };
type Trouvee = { produit: ProduitSaisie; declinaison: DeclinaisonSaisie };

const chiffres = (t: string) => t.replace(/\D/g, "");
/** 8 chiffres, ou 216 suivi de 8 : un numéro tunisien qu'on peut chercher. */
const numeroComplet = (t: string) => {
  const c = chiffres(t);
  return c.length === 8 || (c.length === 11 && c.startsWith("216"));
};

export function FormSaisie({
  base,
  saisie,
  gouvernorats,
  telephoneInitial,
  cle: cleInitiale,
  auMagasin = false,
  transfert = null,
}: {
  base: string;
  saisie: Saisie;
  gouvernorats: { code: string; nom: string }[];
  telephoneInitial: string;
  cle: string;
  /** Le rôle Magasin : il vend au comptoir, l'écran s'ouvre là. */
  auMagasin?: boolean;
  /** Où l'on transfère des pièces d'un magasin à l'autre ; null si la personne ne le fait pas. */
  transfert?: string | null;
}) {
  const id = useId();
  // La clé de la première page : un rendu après un refus n'en change pas.
  const [cle] = useState(cleInitiale);
  const [canal, setCanal] = useState(auMagasin ? "magasin" : "");
  const [telephone, setTelephone] = useState(telephoneInitial);
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  // La dernière réponse de la base, pour quel numéro ; pour quelle saisie.
  const [trouve, setTrouve] = useState<{ tel: string; client: ClientSaisi | null } | null>(null);
  // Ce que l'écran a rempli lui-même : un autre numéro le remplace, sans toucher à ce qu'on a tapé.
  const rempli = useRef({ nom: "", email: "" });
  // « C'est lui » : le compte reconnu à l'instant, et l'erreur s'il y en a une.
  const [reconnu, setReconnu] = useState<{ tel: string; id: string } | null>(null);
  const [erreurReconnu, setErreurReconnu] = useState("");
  const [relecture, setRelecture] = useState(0);
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [mode, setMode] = useState<"domicile" | "retrait" | "comptoir">(auMagasin ? "comptoir" : "domicile");
  // Le magasin de retrait, parmi ceux de la boutique (…_magasins_retrait) : un seul, rien à choisir.
  const magasins = saisie.magasins ?? [];
  const [magasin, setMagasin] = useState(magasins.length === 1 ? (magasins[0].id ?? "") : "");
  // Vendre au comptoir : dans lequel de ses lieux (…_lieu_des_commandes) ; les pièces sortent de là.
  // Quelqu'un qui ne travaille qu'à un lieu n'a que le sien : rien à choisir.
  const [lieu, setLieu] = useState(saisie.lieux?.length === 1 ? saisie.lieux[0].id : "");
  // Une livraison, à plusieurs lieux : d'où elle part, quand l'équipe l'a choisi ; sinon, celui qui a tout.
  const [depart, setDepart] = useState("");
  const [adresse, setAdresse] = useState({ ligne1: "", ligne2: "", ville: "", gouvernorat: "", code_postal: "" });
  // Un cadeau, un colis pour sa mère : le livreur l'appelle, elle (…_a_qui_on_livre).
  const [autre, setAutre] = useState(false);
  const [recoit, setRecoit] = useState({ nom: "", telephone: "" });
  // Le gouvernorat présélectionné d'après la ville (« Djerba » → Médenine), jamais par-dessus un choix.
  const gouvDevine = useRef<string | null>(null);
  const [remise, setRemise] = useState("");
  const [offerte, setOfferte] = useState(false);
  // L'avoir ou le code promo : ce qu'on tape, puis ce qu'on applique (Entrée, « Appliquer », ou en quittant le champ).
  const [codeTape, setCodeTape] = useState("");
  const [code, setCode] = useState("");
  const [confirmee, setConfirmee] = useState(true);
  const [note, setNote] = useState("");
  // Un client professionnel, et la boutique fait des échéances (réglage paiement.echeance) : ses conditions, ou d'autres (la direction).
  const [regle, setRegle] = useState<{ moyen: string; delai: string } | null>(null);
  const [reponse, setReponse] = useState<{ requete: string; chiffrage: Chiffrage | null; erreur: { texte: string; indice?: string } | null } | null>(null);

  // Toutes les déclinaisons, par identifiant.
  const index = useMemo(() => {
    const m = new Map<string, Trouvee>();
    for (const p of saisie.produits) for (const d of p.variantes) m.set(d.id, { produit: p, declinaison: d });
    return m;
  }, [saisie.produits]);

  // Le client d'un numéro complet : son nom, son e-mail s'ils ne sont pas tapés.
  const tel = chiffres(telephone);
  const complet = numeroComplet(telephone);
  useEffect(() => {
    if (!complet) return;
    const arret = new AbortController();
    fetch(`${base}/client?tel=${encodeURIComponent(tel)}`, { signal: arret.signal, cache: "no-store" })
      .then((r) => r.json() as Promise<{ client: ClientSaisi | null }>)
      .then(({ client: c }) => {
        setTrouve({ tel, client: c });
        // (une raison sociale peut dépasser les 80 signes d'un nom : la commande la refuserait)
        const avant = rempli.current;
        const lu = { nom: (c?.nom ?? "").slice(0, 80).trim(), email: c?.email ?? "" };
        setNom((n) => (!n || n === avant.nom ? lu.nom : n));
        setEmail((e) => (!e || e === avant.email ? lu.email : e));
        rempli.current = lu;
      })
      .catch(() => {});
    return () => arret.abort();
  }, [tel, complet, base, relecture]);
  const reconnait = (compte: string, oui: boolean) => {
    setErreurReconnu("");
    fetch(`${base}/client`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: compte, telephone: tel, reconnu: oui }) })
      .then((r) => r.json() as Promise<{ ok?: boolean; erreur?: string }>)
      .then((r) => {
        if (!r.ok) { setErreurReconnu(r.erreur ?? "Ce compte n'a pas pu être retrouvé : réessayez."); return; }
        setReconnu(oui ? { tel, id: compte } : null);
        setRelecture((n) => n + 1);
      })
      .catch(() => setErreurReconnu("Pas de réponse : vérifiez la connexion, puis réessayez."));
  };
  const client = complet && trouve?.tel === tel ? trouve.client : null;

  // Le chiffrage par la base, un quart de seconde après le dernier changement.
  // La requête est sa propre clé : une réponse ne vaut que pour la saisie qui l'a demandée.
  // Un avoir ou un code tient lieu de remise : la remise tapée attend, sans compter, qu'on le retire.
  const remiseMillimes = code ? null : millimes(remise);
  const remiseIllisible = Number.isNaN(remiseMillimes);
  const requete = lignes.length === 0 || remiseIllisible ? null : JSON.stringify({
    // (« C'est lui » change ses prix : on rechiffre)
    relecture: relecture || undefined,
    telephone: complet ? tel : "",
    lignes,
    livraison: { mode, gouvernorat: mode === "domicile" ? adresse.gouvernorat || null : null },
    ajustements: { code: code || null, remise_millimes: remiseMillimes === null ? null : String(remiseMillimes), livraison_offerte: offerte && mode === "domicile" },
  });
  useEffect(() => {
    if (requete === null) return;
    const arret = new AbortController();
    const minuterie = window.setTimeout(() => {
      fetch(`${base}/chiffrer`, { method: "POST", signal: arret.signal, headers: { "content-type": "application/json" }, body: requete })
        .then((r) => r.json() as Promise<{ chiffrage: Chiffrage | null; erreur?: string; indice?: string }>)
        .then((r) => setReponse({ requete, chiffrage: r.chiffrage, erreur: r.erreur ? { texte: r.erreur, indice: r.indice } : null }))
        .catch((e: unknown) => {
          if ((e as { name?: string })?.name === "AbortError") return;
          setReponse({ requete, chiffrage: null, erreur: { texte: "Le total n'a pas pu être calculé : vérifiez la connexion." } });
        });
    }, 250);
    return () => {
      arret.abort();
      window.clearTimeout(minuterie);
    };
  }, [requete, base]);
  const aJour = requete !== null && reponse?.requete === requete;
  const calcul = requete !== null && !aJour;
  // Pendant un nouveau calcul, le dernier chiffrage reste affiché (le bouton attend).
  const chiffrage = requete === null ? null : (reponse?.chiffrage ?? null);
  const erreurChiffrage = aJour ? reponse.erreur : null;

  // Au comptoir, on vend ce que CE magasin a (…_comptoir_du_magasin) : une pièce rangée ailleurs ne part pas avec
  // le client. À la livraison et au retrait, elle peut venir d'un autre lieu : le stock de la boutique suffit.
  const tousLesLieux = useMemo(() => saisie.tous_les_lieux ?? [], [saisie.tous_les_lieux]);
  const surPlace = mode === "comptoir" && lieu !== "" && tousLesLieux.length > 0;
  const nomLieu = tousLesLieux.find((l) => l.id === lieu)?.nom ?? "";
  const vue = (d: DeclinaisonSaisie) => vueDuMagasin(tousLesLieux, chiffrage?.par_lieu?.[d.id] ?? d.par_lieu, lieu);
  // La recherche dit, au comptoir, ce que ce magasin a, puis où sont les autres ; sinon le total, et où il se trouve.
  const stockDit = (d: DeclinaisonSaisie): StockDit => {
    const v = vue(d);
    return surPlace
      ? { nombre: v.ici, texte: v.ici > 0 ? `${enNombre(v.ici)} ici` : `Pas à ${nomLieu}`, ou: ouAilleurs(v.ailleurs) }
      : { nombre: d.stock, texte: `${enNombre(d.stock)} en stock`, ou: ouAilleurs([...(v.ici ? [{ nom: nomLieu, n: v.ici }] : []), ...v.ailleurs]) };
  };
  const manquentIci = !surPlace ? [] : lignes.filter((l) => { const t = index.get(l.variante_id); return t !== undefined && vue(t.declinaison).ici < l.quantite; });

  const ajoute = (t: Trouvee) => {
    setLignes((avant) => {
      const deja = avant.find((l) => l.variante_id === t.declinaison.id);
      if (deja) return avant.map((l) => (l === deja ? { ...l, quantite: Math.min(999, l.quantite + 1) } : l));
      return [...avant, { variante_id: t.declinaison.id, quantite: Math.max(1, t.declinaison.quantite_min) }];
    });
  };
  // Scanner les articles : chaque lecture ajoute une pièce à la commande (le code-barres, sinon la référence).
  const dernieres = useRef<Ligne[]>(lignes);
  useEffect(() => { dernieres.current = lignes; }, [lignes]);
  const scanne = ({ produit, declinaison }: Trouvee): Lecture => {
    const nomLu = `${produit.nom}${declinaison.libelle ? ` · ${declinaison.libelle}` : ""}`;
    if (declinaison.stock <= 0) return { ok: false, texte: `${nomLu} : épuisé, pas ajouté.` };
    const ici = surPlace ? vue(declinaison) : null;
    if (ici && ici.ici <= 0) return { ok: false, texte: `${nomLu} : pas à ${nomLieu} (${ouAilleurs(ici.ailleurs)}), pas ajouté.` };
    const deja = dernieres.current.find((l) => l.variante_id === declinaison.id);
    const n = deja ? deja.quantite + 1 : Math.max(1, declinaison.quantite_min);
    if (ici && n > ici.ici) return { ok: false, texte: `${nomLu} : ${nomLieu} n'en a que ${ici.ici}${ici.ailleurs.length ? ` (${ouAilleurs(ici.ailleurs)})` : ""}, pas une de plus.` };
    if (n > declinaison.stock) return { ok: false, texte: `${nomLu} : ${declinaison.stock} en stock seulement, pas une de plus.` };
    const suivantes = deja
      ? dernieres.current.map((l) => (l === deja ? { ...l, quantite: n } : l))
      : [...dernieres.current, { variante_id: declinaison.id, quantite: n }];
    dernieres.current = suivantes;
    setLignes(suivantes);
    return { ok: true, texte: `${nomLu} : ${n} dans la commande` };
  };
  const quantite = (varianteId: string, q: number) =>
    setLignes((avant) => avant.map((l) => (l.variante_id === varianteId ? { ...l, quantite: Math.min(999, Math.max(1, q)) } : l)));
  const retire = (varianteId: string) => {
    setLignes((avant) => avant.filter((l) => l.variante_id !== varianteId));
    document.getElementById(`${id}-recherche`)?.focus();
  };

  // « Au magasin » : le client est là, la vente se fait d'ordinaire sur place
  // (sauf si une adresse est déjà tapée) ; hors du magasin, pas de comptoir.
  const choisitCanal = (cle: string) => {
    setCanal(cle);
    if (cle === "magasin" && mode === "domicile" && !adresse.ligne1.trim()) setMode("comptoir");
    if (cle !== "magasin" && mode === "comptoir") setMode("domicile");
  };

  const reprendAdresse = () => {
    const a = client?.adresse;
    if (!a) return;
    setMode("domicile");
    setAdresse({ ligne1: a.ligne1 ?? "", ligne2: a.ligne2 ?? "", ville: a.ville ?? "", gouvernorat: a.gouvernorat ?? "", code_postal: a.code_postal ?? "" });
  };

  // Ce qui manque avant d'enregistrer, dans l'ordre de l'écran.
  const lignesChiffrees = new Map((chiffrage?.lignes ?? []).map((l) => [l.variante_id, l]));
  const manque: string[] = [];
  if (!canal) manque.push("d'où vient la commande");
  // (le lieu proposé suit les articles et le gouvernorat ; celui qu'on a choisi reste)
  const partDe = mode === "domicile" && chiffrage?.depart && chiffrage.complet && chiffrage.lieux && chiffrage.lieux.length > 1 ? direDepart(chiffrage.depart, chiffrage.lieux, depart) : null;
  // Au comptoir, un client de passage ne laisse ni numéro ni nom ; un numéro commencé se finit, et veut un nom.
  const dePassage = mode === "comptoir" && !telephone.trim();
  if (!dePassage && !numeroComplet(telephone)) manque.push("le numéro du client");
  if (dePassage ? nom.trim().length === 1 : nom.trim().length < 2) manque.push("son nom");
  if (lignes.length === 0) manque.push("un article au moins");
  if (mode === "domicile") {
    if (adresse.ligne1.trim().length < 3) manque.push("l'adresse");
    if (adresse.ville.trim().length < 2) manque.push("la ville");
    if (!adresse.gouvernorat) manque.push("le gouvernorat");
    if (partDe?.demande) manque.push("d'où part la commande");
    if (autre && recoit.nom.trim().length < 2) manque.push("qui reçoit le colis");
    if (autre && recoit.telephone.trim() && !numeroComplet(recoit.telephone)) manque.push("le numéro de qui reçoit");
  }
  if (mode === "retrait" && magasins.length > 1 && !magasin) manque.push("le magasin de retrait");
  if (mode === "comptoir" && saisie.lieux?.length && !lieu) manque.push("le magasin où vous vendez");
  const enStock = chiffrage ? chiffrage.complet : true;
  // Le client croit sa remise acquise : un code refusé se corrige ou se retire avant d'enregistrer.
  const codeVu = code && aJour ? (chiffrage?.code ?? null) : null;
  const codeRefuse = codeVu !== null && !codeVu.applique;
  const pret = manque.length === 0 && !codeRefuse && !calcul && !erreurChiffrage && !remiseIllisible && chiffrage !== null
    && chiffrage.total_millimes !== null && enStock && manquentIci.length === 0;
  const pieces = lignes.reduce((s, l) => s + l.quantite, 0);
  const total = chiffrage?.total_millimes ?? null;
  const aEcheance = Boolean(client?.connu && client.pro && client.echeance);
  const conditions = client?.reglement ?? null;
  const choisi = aEcheance ? (regle ?? (conditions ? { moyen: conditions.moyen, delai: String(conditions.delai ?? 0) } : null)) : null;
  const plusTard = Boolean(choisi && !(choisi.moyen === "especes" && choisi.delai === "0"));
  const risque = client?.connu ? client.niveau_risque : undefined;
  const comptoir = mode === "comptoir";
  const avoirs = (client?.connu && client.codes) || [];
  const avecCode = Boolean(code || saisie.codes?.promo || saisie.codes?.avoir || avoirs.length);
  const applique = (c: string) => {
    const propre = c.replace(/\s+/g, "").toUpperCase().slice(0, 40);
    setCodeTape(propre);
    setCode(propre);
  };
  const nomGouvernorat = gouvernorats.find((g) => g.code === adresse.gouvernorat)?.nom;

  // Dans la barre du téléphone, le total est déjà à côté : le bouton dit seulement le geste.
  const bouton = (classe: string, avecTotal: boolean) => (
    <button type="submit" className={`btn btn-primaire btn-grand ${classe}`} disabled={!pret}>
      <Icone nom="coche" taille={16} />
      {!avecTotal ? "Enregistrer" : pret && total ? `${comptoir && !plusTard ? "Encaisser" : "Enregistrer"} · ${formatePrix(total)}` : comptoir ? "Enregistrer la vente" : "Enregistrer la commande"}
    </button>
  );

  return (
    <form
      method="post"
      action={`${base}/action`}
      className="sc-form grille-2"
      // Entrée dans un champ n'envoie jamais la commande, en plein appel : seul le bouton l'enregistre.
      onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}
    >
      <input type="hidden" name="cle" value={cle} />
      <input type="hidden" name="total" value={total ?? ""} />
      <input type="hidden" name="mode" value={mode} />

      <div className="pile sc-etapes">
        {/* 1 · D'où vient la commande */}
        <fieldset className="carte sc-carte">
          <legend className="sc-titre"><span className="sc-num" aria-hidden="true">1</span> D&apos;où vient la commande</legend>
          <div className="sc-canaux" role="radiogroup" aria-label="Canal de la commande">
            {CANAUX.map((c) => (
              <label key={c.cle} className="sc-canal">
                <input type="radio" name="canal" value={c.cle} checked={canal === c.cle} onChange={() => choisitCanal(c.cle)} required />
                <Icone nom={c.icone} taille={15} /> {c.libelle}
              </label>
            ))}
          </div>
          {/* Dans quel magasin on vend : dit d'abord, il fait ce qu'on peut vendre. */}
          {comptoir && saisie.lieux?.length ? (
            <div className="champ sc-lieu">
              <label htmlFor={`${id}-lieu`}>Vendue à</label>
              <select id={`${id}-lieu`} name="lieu" value={lieu} onChange={(e) => setLieu(e.target.value)}>
                {saisie.lieux.length > 1 ? <option value="">Choisir le magasin…</option> : null}
                {saisie.lieux.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
              </select>
            </div>
          ) : null}
        </fieldset>

        {/* 2 · Le client */}
        <fieldset className="carte sc-carte">
          <legend className="sc-titre"><span className="sc-num" aria-hidden="true">2</span> Le client</legend>
          <div className="sc-grille">
            <div className="champ">
              <label htmlFor={`${id}-tel`}>Numéro du client{comptoir ? <> <span className="facultatif">(facultatif)</span></> : null}</label>
              <input id={`${id}-tel`} name="telephone" type="tel" inputMode="tel" autoComplete="off" required={!comptoir}
                     placeholder="20 123 456" value={telephone} onChange={(e) => setTelephone(chiffresLatins(e.target.value))} />
            </div>
            <div className="champ">
              <label htmlFor={`${id}-nom`}>Nom{dePassage ? <> <span className="facultatif">(facultatif)</span></> : null}</label>
              <input id={`${id}-nom`} name="nom" autoComplete="off" required={!dePassage} maxLength={80}
                     placeholder={dePassage ? "Client comptoir" : "Prénom et nom"} value={nom} onChange={(e) => setNom(e.target.value)} />
            </div>
            <div className="champ sc-large">
              <label htmlFor={`${id}-email`}>E-mail <span className="facultatif">(facultatif)</span></label>
              <input id={`${id}-email`} name="email" type="email" autoComplete="off" maxLength={254}
                     value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          {dePassage ? <p className="aide sc-passage">Il ne laisse pas son numéro ? Continuez : la vente est au nom de « {nom.trim() || "Client comptoir"} », sans fiche client.</p> : null}
          {client ? (
            <div className={`sc-client${risque === "bloque" || risque === "surveille" ? ` sc-client-${risque}` : ""}`} role="status">
              {client.connu ? (
                <>
                  <p className="sc-client-tete">
                    <Icone nom="personne" taille={15} />
                    <b>{client.nom ?? telephoneLisible(client.telephone)}</b>
                    {(client.nb_refus ?? 0) > 0 ? <span className="ui-etat ui-etat-rouge">{client.nb_refus} refus</span> : null}
                    {client.pro ? <span className="ui-etat ui-etat-bleu">Pro · {client.pro}</span> : null}
                  </p>
                  {/* Sur sa propre ligne : au téléphone, le nom et ces chiffres ne tiennent pas côte à côte. */}
                  <p className="sc-client-meta">
                    Client {client.compte ? "avec un compte" : "connu"} · {client.nb_commandes ?? 0} commande{(client.nb_commandes ?? 0) > 1 ? "s" : ""}
                  </p>
                  {risque === "bloque" || risque === "surveille" ? (
                    <p className="sc-client-ligne sc-client-alerte">
                      <Icone nom="alerte" taille={16} />
                      <span>
                        <strong>{risque === "bloque" ? "Bloqué pour la vitrine" : "Surveillé"}</strong>
                        {client.vigilance?.motif ? <> : {client.vigilance.motif}</> : null}
                        {client.vigilance ? (
                          <span className="discret">{client.vigilance.auteur ? `${client.vigilance.auteur} · ` : ""}{quand(client.vigilance.le)}</span>
                        ) : null}
                        <span className="discret">
                          {risque === "bloque"
                            ? "La boutique en ligne refuse ses commandes ; vous pouvez saisir celle-ci si vous lui faites confiance."
                            : "Confirmez bien la commande avant de l'enregistrer."}
                        </span>
                      </span>
                    </p>
                  ) : null}
                  {client.telephone_appel && client.telephone_appel !== client.telephone ? (
                    <p className="sc-client-ligne">
                      <Icone nom="telephone" taille={16} />
                      <span><strong>Il répond au {telephoneLisible(client.telephone_appel)}</strong>, le dernier numéro qu&apos;il a donné. Gardez {telephoneLisible(client.telephone)} ici pour retrouver sa fiche, puis corrigez le numéro sur la commande.</span>
                    </p>
                  ) : null}
                  {client.note ? (
                    <p className="sc-client-ligne">
                      <Icone nom="note" taille={16} />
                      <span><strong>Note de l&apos;équipe</strong> : {client.note}</span>
                    </p>
                  ) : null}
                  {client.pro ? <p className="sc-client-texte">Ses prix pro s&apos;appliquent.</p> : null}
                  {client.du ? (
                    <p className={`sc-client-ligne${client.du.retard_millimes ? " sc-client-du" : ""}`}>
                      <Icone nom="billet" taille={16} />
                      <span><strong>Il doit déjà {formatePrix(client.du.du_millimes)}</strong>{client.du.retard_millimes ? <>, dont {formatePrix(client.du.retard_millimes)} en retard</> : null}</span>
                    </p>
                  ) : null}
                  {avoirs.map((a) => (
                    <div key={a.code} className="sc-client-ligne sc-client-avoir">
                      <Icone nom="etiquette" taille={16} />
                      <span>
                        <strong>{a.genre === "avoir" ? `Il a un avoir de ${formatePrix(a.solde_millimes)}` : `Il a un bon de fidélité : ${a.pourcentage} %`}</strong>
                        <span className="discret">{a.code}{a.genre === "avoir" ? `, rendu sur ${a.commande}` : ""}{a.fin ? `, valable jusqu'au ${jourAn(a.fin)}` : ""}</span>
                      </span>
                      {code === a.code ? <span className="sc-avoir-pris"><Icone nom="coche" taille={14} /> Sur cette commande</span> : (
                        <button type="button" className="btn btn-second btn-petit" onClick={() => applique(a.code)}>L&apos;utiliser</button>
                      )}
                    </div>
                  ))}
                  {client.en_attente?.length ? (
                    <div className="sc-client-ligne sc-client-attente" role="note">
                      <Icone nom="commandes" taille={16} />
                      <span>
                        <strong>{client.en_attente.length > 1 ? "Des commandes pas encore parties" : "Une commande pas encore partie"}</strong>
                        <span>Ajoutez plutôt l&apos;article à {client.en_attente.length > 1 ? "l'une d'elles" : "celle-ci"} (« Modifier les articles ») : un seul colis, un seul passage du livreur.</span>
                        {client.en_attente.map((o) => (
                          <a key={o.numero} className="sc-attente-lien" href={`${base.replace(/\/[^/]+$/, "")}/${encodeURIComponent(o.numero)}`}>
                            {o.numero} · {o.statut === "confirmee" ? "confirmée" : "à confirmer"} · {formatePrix(o.total_millimes)}
                          </a>
                        ))}
                      </span>
                    </div>
                  ) : null}
                  {client.adresse ? (
                    <button type="button" className="btn btn-second btn-petit sc-reprendre" onClick={reprendAdresse}>
                      <Icone nom="lieu" taille={14} /> Livrer à sa dernière adresse : {client.adresse.ligne1}, {client.adresse.ville}
                    </button>
                  ) : null}
                </>
              ) : (
                <p className="sc-client-nouveau"><Icone nom="plus" taille={15} /> <span>Nouveau client : sa fiche sera créée avec la commande.</span></p>
              )}
              {client.peut_etre?.map((c) => (
                <div key={c.id} className="sc-client-ligne sc-client-peutetre">
                  <Icone nom="personne" taille={16} />
                  <span>
                    <strong>C&apos;est peut-être {c.nom ?? c.email ?? "un compte de la boutique"}{c.raison_sociale && c.raison_sociale !== c.nom ? `, ${c.raison_sociale}` : ""} ?</strong>
                    <span className="discret">Son compte{c.pro ? " professionnel" : ""}{c.email ? ` (${c.email})` : ""} porte ce numéro, sans l&apos;avoir confirmé par SMS. Si c&apos;est lui, {c.pro ? "ses prix pro s'appliquent et " : ""}cette commande va dans son compte.</span>
                  </span>
                  <button type="button" className="btn btn-second btn-petit" onClick={() => reconnait(c.id, true)}>C&apos;est lui</button>
                </div>
              ))}
              {reconnu && reconnu.tel === tel && client.id === reconnu.id ? (
                <p className="sc-client-texte">Numéro reconnu : la boutique le retrouvera. <button type="button" className="btn-lien" onClick={() => reconnait(reconnu.id, false)}>Ce n&apos;est pas lui</button></p>
              ) : null}
              {erreurReconnu ? <p className="message message-erreur" role="alert">{erreurReconnu}</p> : null}
            </div>
          ) : null}
        </fieldset>

        {/* 3 · Les articles */}
        <fieldset className="carte sc-carte">
          <legend className="sc-titre"><span className="sc-num" aria-hidden="true">3</span> Les articles</legend>
          <RechercheArticle id={`${id}-recherche`} base={base} produits={saisie.produits} ajoute={ajoute} scanne={scanne} stockDit={tousLesLieux.length ? stockDit : undefined} />

          {lignes.length === 0 ? (
            <p className="sc-vide discret">Cherchez un article : ↓ ↑ pour choisir, Entrée pour l&apos;ajouter.</p>
          ) : (
            <ul className="sc-lignes" aria-label="Articles de la commande">
              {lignes.map((l) => {
                const t = index.get(l.variante_id);
                if (!t) return null;
                const c = lignesChiffrees.get(l.variante_id);
                const manquant = c ? !c.disponible || c.quantite_disponible < l.quantite : l.quantite > t.declinaison.stock;
                const ici = surPlace ? vue(t.declinaison) : null;
                const pasIci = ici !== null && !manquant && ici.ici < l.quantite;
                const minimum = t.declinaison.quantite_min > 1 && l.quantite < t.declinaison.quantite_min;
                const libelle = `${t.produit.nom}${t.declinaison.libelle ? `, ${t.declinaison.libelle}` : ""}`;
                return (
                  <li key={l.variante_id} className="sc-ligne" data-manque={manquant || minimum || pasIci ? "" : undefined}>
                    <Vignette image={t.declinaison.image ?? t.produit.image} />
                    <span className="sc-quoi">
                      <b>{t.produit.nom}</b>
                      <span className="discret">{t.declinaison.libelle ? `${t.declinaison.libelle} · ` : ""}<span className="sc-sku">{t.declinaison.sku}</span></span>
                      {c?.precommande && !manquant ? (
                        <span className="sc-pre"><Icone nom="calendrier" taille={12} /> Précommande · arrivée vers le {jourArrivageCourt(c.precommande.date_prevue)}</span>
                      ) : null}
                      {manquant ? <span className="sc-alerte">{c?.precommande ? `Il en arrive ${c.quantite_disponible} au plus` : `Plus que ${t.declinaison.stock} en stock`}</span> : null}
                      {pasIci ? <span className="sc-alerte">{ici.ici ? `${nomLieu} n'en a que ${ici.ici}` : `Pas à ${nomLieu}`}{ici.ailleurs.length ? ` · ${ouAilleurs(ici.ailleurs)}` : ""}</span> : null}
                      {minimum ? <span className="sc-alerte">Vendu par {t.declinaison.quantite_min} au moins</span> : null}
                      {c?.palier ? <span className="sc-palier">Prix par {c.palier} appliqué</span> : null}
                      {c?.lot ? <span className="sc-palier">Pack « {c.lot} » : −{formatePrix(c.remise_lot_millimes ?? 0)}</span> : null}
                      {c?.prix_public_millimes ? <span className="sc-palier">Prix pro (public : {formatePrix(c.prix_public_millimes)})</span> : null}
                    </span>
                    <span className="sc-quantite">
                      <button type="button" className="btn-icone" onClick={() => quantite(l.variante_id, l.quantite - 1)}
                              disabled={l.quantite <= 1} aria-label={`Une de moins : ${libelle}`}>
                        <Icone nom="moins" taille={14} />
                      </button>
                      <CaseQuantite name={`l:${l.variante_id}`} className="entree tabular-nums" valeur={l.quantite} max={999}
                                    aria-label={`Quantité : ${libelle}`} onQuantite={(q) => quantite(l.variante_id, q)} />
                      <button type="button" className="btn-icone" onClick={() => quantite(l.variante_id, l.quantite + 1)}
                              aria-label={`Une de plus : ${libelle}`}>
                        <Icone nom="plus" taille={14} />
                      </button>
                    </span>
                    <span className="sc-total-ligne tabular-nums">
                      {c?.total_ligne_millimes != null ? formatePrix(c.total_ligne_millimes) : formatePrix(t.declinaison.prix_millimes * l.quantite)}
                    </span>
                    <button type="button" className="btn-icone sc-retirer" onClick={() => retire(l.variante_id)} aria-label={`Retirer ${libelle}`}>
                      <Icone nom="corbeille" taille={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {/* Ce qui n'est pas ici ne part pas avec le client : ce qu'on peut faire, tout de suite. */}
          {manquentIci.length ? (
            <div className="sc-pas-ici" role="status">
              <p><b>{manquentIci.length > 1 ? `${manquentIci.length} articles ne sont pas à ${nomLieu}` : `Un article n'est pas à ${nomLieu}`} en quantité suffisante.</b> Au comptoir, on ne vend que ce qui est sur place. {manquentIci.length > 1 ? "Retirez-les" : "Retirez-le"} de la vente, ou :</p>
              <div className="bo-boutons">
                {saisie.retrait && (magasins.length === 0 || magasins.some((m) => m.id === lieu)) ? (
                  <button type="button" className="btn btn-second btn-petit" onClick={() => { setMode("retrait"); setMagasin(lieu); }}>
                    <Icone nom="boutique" taille={14} /> Le client revient la chercher ici
                  </button>
                ) : null}
                <button type="button" className="btn btn-second btn-petit" onClick={() => setMode("domicile")}><Icone nom="camion" taille={14} /> La lui livrer</button>
                {transfert ? <a className="btn btn-fantome btn-petit" href={`${transfert}?vers=${lieu}`} target="_blank" rel="noopener"><Icone nom="echange" taille={14} /> Elle est déjà ici : la transférer</a> : null}
              </div>
            </div>
          ) : null}
        </fieldset>

        {/* 4 · La livraison */}
        <fieldset className="carte sc-carte">
          <legend className="sc-titre"><span className="sc-num" aria-hidden="true">4</span> La livraison</legend>
          {saisie.retrait || canal === "magasin" ? (
            <fieldset className="segments sc-modes">
              <legend>Mode de livraison</legend>
              {canal === "magasin" ? (
                <label><input type="radio" name="mode-choix" checked={comptoir} onChange={() => setMode("comptoir")} /> <Icone nom="coche" taille={14} /> Remis sur place</label>
              ) : null}
              <label><input type="radio" name="mode-choix" checked={mode === "domicile"} onChange={() => setMode("domicile")} /> <Icone nom="camion" taille={14} /> À domicile</label>
              {saisie.retrait ? (
                <label><input type="radio" name="mode-choix" checked={mode === "retrait"} onChange={() => setMode("retrait")} /> <Icone nom="boutique" taille={14} /> Retrait plus tard</label>
              ) : null}
            </fieldset>
          ) : null}
          {comptoir ? (
            <>
            <p className="sc-magasin">
              <Icone nom="boutique" taille={15} /> <span>{plusTard
                ? "Le client repart avec ses articles : la vente est enregistrée remise, le stock sorti, et son règlement se suit dans Encaissements."
                : total === 0 ? "Le client repart avec ses articles, sans rien payer : la vente est enregistrée remise et réglée, le stock sorti."
                : "Le client repart avec ses articles et paie au comptoir : la vente est enregistrée remise et payée, le stock sorti."}</span>
            </p>
            </>
          ) : mode === "retrait" && magasins.length ? (
            <div className="sc-magasins" role="radiogroup" aria-label="Où le client vient la retirer">
              {magasins.map((m) => {
                const ici = chiffrage?.magasins?.find((x) => x.id === m.id);
                return (
                  <label key={m.id} className="choix-carte">
                    <input type="radio" name="magasin" value={m.id} checked={magasin === m.id} onChange={() => setMagasin(m.id ?? "")} />
                    <span>
                      <b>{m.nom}</b>
                      <span className="aide">{m.adresse}, {m.ville}{m.horaires ? ` · ${m.horaires}` : ""}</span>
                      {ici ? <span className={ici.a_faire_venir ? "sc-dispo sc-dispo-venir" : "sc-dispo"}>{pretDans(ici.a_faire_venir, ici.pret_heures)}</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : mode === "retrait" && saisie.retrait ? (
            <p className="sc-magasin">
              <Icone nom="boutique" taille={15} /> <span>Le client vient au magasin : {saisie.retrait.adresse}{saisie.retrait.ville ? `, ${saisie.retrait.ville}` : ""}
              {saisie.retrait.horaires ? <span className="discret"> · {saisie.retrait.horaires}</span> : null}. Sans frais de livraison.</span>
            </p>
          ) : (
            <div className="sc-grille">
              <div className="champ sc-large">
                <label htmlFor={`${id}-l1`}>Adresse</label>
                <input id={`${id}-l1`} name="ligne1" autoComplete="off" maxLength={200} placeholder="Rue, numéro, immeuble"
                       value={adresse.ligne1} onChange={(e) => setAdresse((a) => ({ ...a, ligne1: e.target.value }))} />
              </div>
              <div className="champ sc-large">
                <label htmlFor={`${id}-l2`}>Complément <span className="facultatif">(facultatif)</span></label>
                <input id={`${id}-l2`} name="ligne2" autoComplete="off" maxLength={200} placeholder="Étage, repère pour le livreur"
                       value={adresse.ligne2} onChange={(e) => setAdresse((a) => ({ ...a, ligne2: e.target.value }))} />
              </div>
              <div className="champ">
                <label htmlFor={`${id}-ville`}>Ville ou délégation</label>
                <input id={`${id}-ville`} name="ville" autoComplete="off" maxLength={80}
                       value={adresse.ville} onChange={(e) => {
                         const v = e.target.value;
                         setAdresse((a) => {
                           const g = !a.gouvernorat || a.gouvernorat === gouvDevine.current ? gouvernoratDeVille(v, gouvernorats) : null;
                           if (g) gouvDevine.current = g;
                           return { ...a, ville: v, ...(g ? { gouvernorat: g } : {}) };
                         });
                       }} />
              </div>
              <div className="champ">
                <label htmlFor={`${id}-gouv`}>Gouvernorat</label>
                <select id={`${id}-gouv`} name="gouvernorat" value={adresse.gouvernorat}
                        onChange={(e) => { gouvDevine.current = null; setAdresse((a) => ({ ...a, gouvernorat: e.target.value })); }}>
                  <option value="">Choisir…</option>
                  {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom}</option>)}
                </select>
                <VilleAilleurs ville={adresse.ville} gouvernorat={adresse.gouvernorat} gouvernorats={gouvernorats}
                               onChoisir={(code) => { gouvDevine.current = null; setAdresse((a) => ({ ...a, gouvernorat: code })); }} />
              </div>
              <div className="champ">
                <label htmlFor={`${id}-cp`}>Code postal <span className="facultatif">(facultatif)</span></label>
                <input id={`${id}-cp`} name="code_postal" inputMode="numeric" autoComplete="off" maxLength={4}
                       value={adresse.code_postal} onChange={(e) => setAdresse((a) => ({ ...a, code_postal: chiffres(e.target.value).slice(0, 4) }))} />
              </div>
              {partDe ? <DepartLivraison id={`${id}-depart`} nom="depart" depart={chiffrage!.depart!} lieux={chiffrage!.lieux!} choisi={depart} onChoix={setDepart} /> : null}
              <label className="opt sc-large">
                <input type="checkbox" name="autre_recoit" value="1" checked={autre} onChange={(e) => setAutre(e.target.checked)} />
                <span>Quelqu&apos;un d&apos;autre reçoit le colis</span>
              </label>
              {autre ? (
                <>
                  <div className="champ">
                    <label htmlFor={`${id}-rn`}>Qui reçoit</label>
                    <input id={`${id}-rn`} name="recoit_nom" autoComplete="off" maxLength={80} value={recoit.nom} onChange={(e) => setRecoit((r) => ({ ...r, nom: e.target.value }))} />
                  </div>
                  <div className="champ">
                    <label htmlFor={`${id}-rt`}>Son téléphone <span className="facultatif">(facultatif)</span></label>
                    <input id={`${id}-rt`} name="recoit_telephone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} placeholder="Celui que le livreur appelle"
                           value={recoit.telephone} onChange={(e) => setRecoit((r) => ({ ...r, telephone: e.target.value }))} />
                  </div>
                </>
              ) : null}
            </div>
          )}
        </fieldset>

        {/* 5 · Le prix (la direction) et la confirmation */}
        <fieldset className="carte sc-carte">
          <legend className="sc-titre"><span className="sc-num" aria-hidden="true">5</span> Pour finir</legend>
          {avecCode ? (
            <div className="champ sc-code">
              <label htmlFor={`${id}-code`}>{saisie.codes?.promo ? "Avoir ou code promo" : "Avoir"} <span className="facultatif">(facultatif)</span></label>
              <div className="sc-code-champ">
                <input id={`${id}-code`} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40}
                       placeholder={saisie.codes?.promo ? "Le code que donne le client" : "AVOIR-…"}
                       aria-invalid={codeRefuse || undefined} aria-describedby={`${id}-code-aide`}
                       value={codeTape} onChange={(e) => setCodeTape(e.target.value)}
                       onBlur={() => applique(codeTape)}
                       onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applique(codeTape); } }} />
                {/* La souris ne prend pas le curseur au champ : le quitter applique déjà, et le même clic retirerait. */}
                {code ? (
                  <button key="retirer" type="button" className="btn btn-second" onMouseDown={(e) => e.preventDefault()} onClick={() => { applique(""); document.getElementById(`${id}-code`)?.focus(); }}>Retirer</button>
                ) : (
                  <button key="appliquer" type="button" className="btn btn-second" onMouseDown={(e) => e.preventDefault()} disabled={!codeTape.trim()} onClick={() => applique(codeTape)}>Appliquer</button>
                )}
              </div>
              <input type="hidden" name="code" value={code} />
              <p id={`${id}-code-aide`} role="status" className={codeRefuse ? "sc-erreur-champ" : codeVu ? "sc-code-pris" : "aide"}>
                {codeRefuse ? refusDuCode(codeVu) : codeVu ? effetDuCode(codeVu, chiffrage?.remise_millimes ?? 0)
                  : code && lignes.length === 0 ? "Il s'appliquera dès le premier article."
                  : saisie.codes?.promo ? "L'avoir rendu sur un retour, ou un code de Promotions." : "Le code donné au client quand il a rapporté un article."}
              </p>
            </div>
          ) : null}
          {saisie.direction ? (
            <div className="sc-grille sc-ajustements">
              <div className="champ">
                <label htmlFor={`${id}-remise`}>Remise accordée <span className="facultatif">(TND)</span></label>
                <input id={`${id}-remise`} name="remise" inputMode="decimal" autoComplete="off" placeholder="0,000" disabled={Boolean(code)}
                       aria-invalid={remiseIllisible || erreurChiffrage?.indice === "remise" || undefined}
                       aria-describedby={`${id}-remise-aide`}
                       value={remise} onChange={(e) => setRemise(e.target.value)} />
                <p id={`${id}-remise-aide`} className={remiseIllisible || erreurChiffrage?.indice === "remise" ? "sc-erreur-champ" : "aide"}>
                  {remiseIllisible ? "Un montant en dinars, par exemple 10 ou 9,500." : erreurChiffrage?.indice === "remise" ? erreurChiffrage.texte : code ? "Pas en plus d'un avoir ou d'un code." : "Retirée du prix des articles."}
                </p>
              </div>
              <label className="opt sc-offerte">
                <input type="checkbox" name="offerte" checked={offerte} onChange={(e) => setOfferte(e.target.checked)} disabled={mode !== "domicile"} />
                Livraison offerte
              </label>
            </div>
          ) : null}
          {aEcheance ? (
            <fieldset className="sc-reglement">
              <legend>Son règlement{conditions ? <span className="facultatif"> · d&apos;office {direReglement(conditions as Reglement)}</span> : null}</legend>
              {saisie.direction ? (
                <ChoixReglement key={client?.id} initial={conditions} aujourdhui={saisie.jour} onChange={setRegle} />
              ) : conditions ? (
                <div className="segments">
                  <label><input type="radio" name="reglement_choix" value="client" defaultChecked onChange={() => setRegle(null)} /> {direReglement(conditions as Reglement)}</label>
                  <label><input type="radio" name="reglement_choix" value="livraison" onChange={() => setRegle({ moyen: "especes", delai: "0" })} /> {comptoir ? "Payé maintenant" : "Payé à la livraison"}</label>
                </div>
              ) : <p className="aide">Il paie {comptoir ? "maintenant" : "à la livraison"} : la direction peut lui accorder une échéance.</p>}
            </fieldset>
          ) : null}
          {/* Au comptoir : ce qui entre dans la caisse, et ce qui n'y entre pas (alpha, Mourad N071). */}
          {comptoir && !plusTard && total !== 0 ? <ChoixPayePar /> : null}
          {comptoir ? null : (
            <label className="choix-carte sc-confirmee">
              <input type="checkbox" name="confirmee" checked={confirmee} onChange={(e) => setConfirmee(e.target.checked)} />
              <span>
                <b>Le client a confirmé sa commande</b>
                <span className="aide">
                  {confirmee ? "Elle part directement en préparation." : "Elle attendra sa confirmation, avec les commandes de la vitrine."}
                </span>
              </span>
            </label>
          )}
          <div className="champ">
            <label htmlFor={`${id}-note`}>Note interne <span className="facultatif">(facultatif, l&apos;équipe seule la lit)</span></label>
            <textarea id={`${id}-note`} name="note" maxLength={500} rows={2} placeholder="Prix négocié, heure d'appel, cadeau…"
                      value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </fieldset>
      </div>

      {/* Le récapitulatif : ce que le client paiera, ce qui manque encore. */}
      <aside className="carte sc-recap" aria-label="Récapitulatif">
        <h2 className="sc-recap-titre">Récapitulatif</h2>
        <dl className="sc-montants" aria-busy={calcul}>
          <div><dt>Articles{pieces ? ` (${pieces})` : ""}</dt><dd className="tabular-nums">{chiffrage ? formatePrix(chiffrage.sous_total_millimes) : "—"}</dd></div>
          <div>
            <dt>{comptoir ? "Remis sur place" : mode === "retrait" ? "Retrait au magasin" : `Livraison${chiffrage?.zone?.nom_fr ? ` · ${chiffrage.zone.nom_fr}` : nomGouvernorat ? ` · ${nomGouvernorat}` : ""}`}</dt>
            <dd className="tabular-nums">
              {comptoir ? "Sans livraison" : mode === "retrait" ? "Gratuit" : !chiffrage ? "—" : chiffrage.frais_livraison_millimes === null ? "Le gouvernorat ?" : chiffrage.livraison_offerte ? (
                <><s className="discret">{formatePrix(chiffrage.frais_boutique_millimes ?? 0)}</s> Offerte</>
              ) : chiffrage.frais_livraison_millimes === 0 ? "Gratuite" : formatePrix(chiffrage.frais_livraison_millimes)}
            </dd>
          </div>
          {(chiffrage?.lots ?? []).map((l) => (
            <div key={l.id} className="sc-remise sc-lot"><dt>dont pack « {l.nom} »{l.fois > 1 ? ` × ${l.fois}` : ""}</dt><dd className="tabular-nums">− {formatePrix(l.economie_millimes)}</dd></div>
          ))}
          {chiffrage && chiffrage.remise_millimes > 0 ? (
            <div className="sc-remise"><dt>{chiffrage.code?.applique ? (chiffrage.code.avoir ? "Réglé avec son avoir" : `Code ${chiffrage.code.code}`) : "Remise"}</dt><dd className="tabular-nums">− {formatePrix(chiffrage.remise_millimes)}</dd></div>
          ) : null}
          <div className="sc-total"><dt>{plusTard ? "À régler plus tard" : `À payer ${comptoir ? "au comptoir" : mode === "retrait" ? "au retrait" : "à la livraison"}`}</dt><dd className="tabular-nums" aria-live="polite">{total !== null ? formatePrix(total) : "—"}</dd></div>
        </dl>
        {chiffrage?.tarif === "pro" ? <p className="sc-note-recap"><Icone nom="bouclier" taille={14} /> Prix pro du client</p> : null}
        {erreurChiffrage && erreurChiffrage.indice !== "remise" ? <p className="sc-erreur-champ" role="alert">{erreurChiffrage.texte}</p> : null}
        {!enStock ? <p className="sc-erreur-champ" role="alert">{messageSaisie("stock", "")}</p> : null}
        {codeRefuse ? <p className="sc-erreur-champ">Le code {code} n&apos;est pas pris : corrigez-le ou retirez-le.</p> : null}
        {manque.length ? <p className="sc-manque">Il manque {manque.join(", ")}.</p> : null}
        {bouton("sc-envoyer", true)}
      </aside>

      {/* Au téléphone : le total et l'envoi restent sous le pouce. */}
      <div className="sc-barre">
        <p className="sc-barre-total"><span>Total</span> <b className="tabular-nums">{total !== null ? formatePrix(total) : "—"}</b></p>
        {bouton("sc-envoyer-barre", false)}
      </div>
    </form>
  );
}
