"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Bouclier, Coeur, Coche, Fleche, Grille, Lot, Maison, Personne } from "./Icones";
import { ResumeCommande, type CommandeMienne } from "./Compte";
import type { Profil } from "./EspaceClient";
import type { EtatFermee } from "@/lib/boutique-fermee";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { telephoneLisible } from "@/lib/commande";
import { t } from "@/lib/i18n";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   MON COMPTE EN TABLEAU DE BORD — le menu des rubriques à gauche (au
   téléphone, en tête, en une rangée qui défile), la rubrique à droite.
   Les rubriques se gardent dans l'adresse (/compte#adresses) : le retour
   du navigateur ramène à la précédente.

   · Tableau de bord : le bonjour, trois chiffres (en cours, commandes,
     adresses), la dernière commande, l'adresse par défaut, les coordonnées.
   · Connexion et sécurité : comment on se connecte (un code ; avec le
     réglage compte.mot_de_passe, un mot de passe en plus), et « me
     déconnecter de tous les appareils ».
   · Mes données : les télécharger (JSON), les corriger, supprimer le compte.
   ========================================================================== */

export type Rubrique = "tableau" | "commandes" | "informations" | "adresses" | "securite" | "donnees";
export const RUBRIQUES: Rubrique[] = ["tableau", "commandes", "informations", "adresses", "securite", "donnees"];
const EN_COURS = new Set(["a_arbitrer", "recue", "confirmee", "expediee"]);
const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });
const jour = (iso: string | null | undefined) => (iso ? JOUR.format(new Date(iso)) : null);

/** Le nom à afficher, et ses initiales pour la pastille. */
export function initiales(nom: string | null | undefined, identifiant: string | null | undefined): string {
  const mots = (nom ?? "").trim().split(/\s+/).filter(Boolean);
  if (mots.length) return (mots[0][0] + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase();
  return (identifiant ?? "?").replace(/^\+216/, "").trim()[0]?.toUpperCase() ?? "?";
}

/* --- Le menu --------------------------------------------------------------- */

export function MenuCompte({ rubrique, aller, nom, identifiant, compteCommandes, compteAdresses, favoris, deconnecter, charge = true }: {
  /** Le profil est lu : sans lui, le nom et les initiales attendent (rien de faux ne s'affiche). */
  charge?: boolean;
  rubrique: Rubrique;
  aller: (r: Rubrique) => void;
  nom: string | null;
  identifiant: string;
  compteCommandes: number | null;
  compteAdresses: number | null;
  favoris: boolean;
  deconnecter: () => void;
}) {
  const e = t.compte.espace;
  const entrees: [Rubrique, string, ReactNode, number | null][] = [
    ["tableau", e.tableau, <Grille key="g" taille={19} />, null],
    ["commandes", e.commandes, <Lot key="l" taille={19} />, compteCommandes],
    ["informations", e.informations, <Personne key="p" taille={19} />, null],
    ["adresses", e.adresses, <Maison key="m" taille={19} />, compteAdresses],
    ["securite", e.securite, <Bouclier key="b" taille={19} />, null],
    ["donnees", e.donnees, <Fichier key="f" />, null],
  ];
  return (
    <aside className="compte-menu">
      <div className="compte-moi">
        {charge ? <span className="compte-avatar" aria-hidden="true">{initiales(nom, identifiant)}</span> : <span className="compte-avatar sq" aria-hidden="true" />}
        <span className="compte-moi-texte">
          {charge ? <b>{nom || t.compte.titre}</b> : <Sq l="7rem" h=".875rem" />}
          <span className="legende">{identifiant}</span>
        </span>
      </div>
      <nav aria-label={e.menu} className="compte-nav">
        <ul role="list">
          {entrees.map(([cle, libelle, icone, compte]) => (
            <li key={cle}>
              <a href={cle === "tableau" ? "#" : `#${cle}`} aria-current={rubrique === cle ? "page" : undefined}
                onClick={(ev) => { ev.preventDefault(); aller(cle); }}>
                {icone}
                <span>{libelle}</span>
                {compte ? <span className="compte-nav-compte">{compte}</span> : null}
              </a>
            </li>
          ))}
          {favoris ? (
            <li className="compte-nav-externe">
              <a href="/favoris"><Coeur taille={19} /><span>{e.favorisLien}</span></a>
            </li>
          ) : null}
        </ul>
      </nav>
      <button type="button" className="compte-sortie" onClick={deconnecter}>
        <Sortie /> <span>{t.compte.deconnexion}</span>
      </button>
    </aside>
  );
}

function Fichier() {
  return (
    <svg width={19} height={19} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

function Sortie() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />
    </svg>
  );
}

/* --- Le tableau de bord ------------------------------------------------------ */

export function Accueil({ profil, commandes, erreur, reessayer, aller, motDePasse, attendu, fermee = null }: {
  profil: Profil | null;
  commandes: CommandeMienne[] | null;
  erreur: boolean;
  reessayer: () => void;
  aller: (r: Rubrique) => void;
  motDePasse: boolean;
  /** Ce qui attend sa réponse, sous le bonjour (AttenduAuCompte). */
  attendu?: ReactNode;
  /** La vitrine est fermée (lib/boutique-fermee.ts) : rien ne mène au catalogue. */
  fermee?: EtatFermee | null;
}) {
  const e = t.compte.espace;
  const client = profil?.client ?? null;
  // Pas encore de fiche dans cette boutique : au moins ce avec quoi il vient d'entrer (N019 : « Téléphone : Non renseigné »).
  const telephone = client?.telephone || (profil?.connexion === "sms" ? profil.identifiant : null);
  const email = client?.email || (profil?.connexion === "email" ? profil.identifiant : null);
  const prenom = client?.nom?.trim().split(/\s+/)[0] ?? null;
  const enCours = commandes?.filter((c) => EN_COURS.has(c.statut)).length ?? null;
  const derniere = commandes?.[0] ?? null;
  const defaut = profil?.adresses.find((a) => a.par_defaut) ?? profil?.adresses[0] ?? null;
  const lien = (r: Rubrique, texte: string) => (
    <a className="compte-bloc-lien" href={`#${r}`} onClick={(ev) => { ev.preventDefault(); aller(r); }}>
      {texte} <Fleche taille={15} />
    </a>
  );
  return (
    <div className="compte-accueil">
      <header className="compte-rubrique-tete">
        <h2 id="rubrique-titre">{profil ? e.bonjour(prenom) : <><span className="sr-only">{e.tableau}</span><Sq l="10rem" h="1.75rem" /></>}</h2>
        {!profil ? <Sq l="16rem" h=".875rem" /> : client ? <p className="legende">{e.depuis(jour(client.depuis) ?? "")}</p> : null}
      </header>
      {attendu}

      <ul className="compte-chiffres" role="list">
        {([
          ["commandes", enCours, e.enCours, enCours === 0 ? e.enCoursAucune : null],
          ["commandes", commandes?.length ?? null, e.toutesCommandes, null],
          ["adresses", profil?.adresses.length ?? null, e.adressesCourt, null],
        ] as [Rubrique, number | null, string, string | null][]).map(([r, n, libelle, note], i) => (
          <li key={i}>
            <a href={`#${r}`} onClick={(ev) => { ev.preventDefault(); aller(r); }} data-vif={i === 0 && n ? "" : undefined}>
              <span className="compte-chiffre">{n ?? <Sq l="2rem" h="1.75rem" />}</span>
              <span className="compte-chiffre-nom">{libelle}{note ? <span className="legende"> · {note}</span> : null}</span>
            </a>
          </li>
        ))}
      </ul>

      <section className="compte-bloc" aria-labelledby="bloc-derniere">
        <div className="compte-bloc-tete">
          <h3 id="bloc-derniere">{e.derniere}</h3>
          {commandes && commandes.length > 1 ? lien("commandes", e.voirToutes) : null}
        </div>
        {erreur ? (
          <ErreurChargement titre={t.compte.erreur} reessayer={reessayer} />
        ) : commandes === null ? (
          <SqueletteCarte />
        ) : derniere ? (
          <a className="compte-carte compte-carte-lien" href="#commandes" data-statut={derniere.statut}
            onClick={(ev) => { ev.preventDefault(); aller("commandes"); }}>
            <ResumeCommande c={derniere} fermee={fermee} />
          </a>
        ) : (
          <div className="compte-bloc-vide">
            <p>{t.compte.aucune}</p>
            {fermee ? null : <a className="btn btn-primaire" href="/catalogue">{e.voirCatalogue}</a>}
          </div>
        )}
      </section>

      <div className="compte-accueil-grille">
        <section className="compte-bloc" aria-labelledby="bloc-adresse">
          <div className="compte-bloc-tete">
            <h3 id="bloc-adresse">{e.adresseLivraison}</h3>
            {profil ? lien("adresses", defaut ? e.gerer : e.ajouter) : null}
          </div>
          {!profil ? <SqLignes /> : defaut ? (
            <address className="compte-bloc-adresse">
              <b>{defaut.nom_destinataire}</b>
              <span>{defaut.ligne1}{defaut.ligne2 ? `, ${defaut.ligne2}` : ""}</span>
              <span>{[defaut.code_postal, defaut.ville].filter(Boolean).join(" ")}{defaut.gouvernorat && defaut.gouvernorat !== defaut.ville ? `, ${defaut.gouvernorat}` : ""}</span>
              <span className="legende">{telephoneLisible(defaut.telephone)}</span>
            </address>
          ) : (
            <p className="legende">{e.aucuneAdresseCourt}</p>
          )}
        </section>

        <section className="compte-bloc" aria-labelledby="bloc-coordonnees">
          <div className="compte-bloc-tete">
            <h3 id="bloc-coordonnees">{e.coordonnees}</h3>
            {profil ? lien("informations", client?.nom ? e.modifierInfos : e.completer) : null}
          </div>
          {!profil ? <SqLignes /> : <dl className="compte-bloc-infos">
            <div><dt>{e.nom}</dt><dd>{client?.nom || <span className="legende">{e.nonRenseigne}</span>}</dd></div>
            <div><dt>{e.telephone}</dt><dd>{telephone ? telephoneLisible(telephone) : <span className="legende">{e.nonRenseigne}</span>}</dd></div>
            <div><dt>{e.emailContact}</dt><dd>{email || <span className="legende">{e.nonRenseigne}</span>}</dd></div>
          </dl>}
        </section>

        <section className="compte-bloc" aria-labelledby="bloc-securite">
          <div className="compte-bloc-tete">
            <h3 id="bloc-securite">{e.securite}</h3>
            {lien("securite", e.gerer)}
          </div>
          <p className="compte-bloc-etat"><Bouclier taille={18} /> <span>{motDePasse ? e.resumeMdp : e.resumeCode}</span></p>
        </section>
      </div>
    </div>
  );
}

/* --- Connexion et sécurité ---------------------------------------------------- */

export function Securite({ profil, motDePasse, deconnecter }: { profil: Profil | null; motDePasse: boolean; deconnecter: (partout: boolean) => void }) {
  const e = t.compte.espace;
  // La date du mot de passe (métadonnée du compte) : undefined tant qu'elle n'est pas lue.
  const [depuis, setDepuis] = useState<string | null | undefined>(motDePasse ? undefined : null);
  useEffect(() => {
    if (!motDePasse) return;
    supabaseNavigateur().auth.getUser().then(({ data }) => {
      const le = data.user?.user_metadata?.mot_de_passe_le;
      setDepuis(typeof le === "string" ? le : null);
    });
  }, [motDePasse]);
  const sms = profil?.connexion === "sms";
  const identifiant = profil?.identifiant ? (sms ? telephoneLisible(profil.identifiant) : profil.identifiant) : "";
  return (
    <div className="compte-rubrique">
      <header className="compte-rubrique-tete">
        <h2 id="rubrique-titre">{e.securite}</h2>
        <p className="legende">{e.securiteTexte}</p>
      </header>
      <section className="espace-panneau" aria-labelledby="secu-connexion">
        <h3 id="secu-connexion">{e.connexionTitre}</h3>
        <p className="compte-bloc-etat"><Coche taille={18} /> <span>{e.parCode(sms, identifiant)}</span></p>
        {depuis ? <p className="compte-bloc-etat"><Coche taille={18} /> <span>{e.parMdp}</span></p> : null}
        {motDePasse ? null : <p className="legende">{e.codeSeul}</p>}
      </section>
      {motDePasse ? <MotDePasse depuis={depuis} surDepuis={setDepuis} /> : null}
      <section className="espace-panneau" aria-labelledby="secu-appareils">
        <h3 id="secu-appareils">{e.appareilsTitre}</h3>
        <p className="legende">{e.appareilsTexte}</p>
        <div className="espace-actions">
          <button type="button" className="btn btn-second" onClick={() => deconnecter(true)}>{e.deconnecterPartout}</button>
          <button type="button" className="btn-lien" onClick={() => deconnecter(false)}>{t.compte.deconnexion}</button>
        </div>
      </section>
    </div>
  );
}

function MotDePasse({ depuis, surDepuis: setDepuis }: { depuis: string | null | undefined; surDepuis: (le: string) => void }) {
  const e = t.compte.espace;
  const id = useId();
  const [un, setUn] = useState("");
  const [deux, setDeux] = useState("");
  const [voir, setVoir] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState(false);
  const [erreur, setErreur] = useState<{ texte: string; champ: 1 | 2 } | null>(null);
  async function enregistrer(ev: React.FormEvent) {
    ev.preventDefault();
    setFait(false);
    if (un.length < 8) { setErreur({ texte: e.mdpTropCourt, champ: 1 }); document.getElementById(`${id}-1`)?.focus(); return; }
    if (un !== deux) { setErreur({ texte: e.mdpDifferents, champ: 2 }); document.getElementById(`${id}-2`)?.focus(); return; }
    setErreur(null);
    setEnvoi(true);
    const le = new Date().toISOString();
    const { error } = await supabaseNavigateur().auth.updateUser({ password: un, data: { mot_de_passe_le: le } });
    setEnvoi(false);
    if (error) {
      const faible = error.code === "weak_password" || /weak|pwned|leak/i.test(error.message);
      const meme = error.code === "same_password";
      // Une connexion de plus d'un jour : Supabase Auth veut une preuve récente (production.yml).
      const ancienne = error.code === "reauthentication_needed";
      setErreur({ texte: faible ? e.mdpFaible : meme ? e.mdpFait : ancienne ? e.mdpReconnexion : e.mdpErreur, champ: 1 });
      if (meme) { setErreur(null); setFait(true); }
      return;
    }
    setDepuis(le);
    setUn(""); setDeux("");
    setFait(true);
  }
  if (depuis === undefined) return <div className="espace-panneau squelette" aria-busy="true"><span className="sr-only" role="status">{t.commun.chargement}</span><Sq l="8rem" h="1.125rem" /><Sq l="min(30rem, 90%)" h=".875rem" /><Sq l="min(36rem, 100%)" h="2.75rem" /></div>;
  return (
    <section className="espace-panneau" aria-labelledby={`${id}-titre`}>
      <h3 id={`${id}-titre`}>{e.mdpTitre}</h3>
      <p className="legende">{depuis ? e.mdpActif(jour(depuis)) : e.mdpAucun}</p>
      <form className="espace-formulaire" onSubmit={enregistrer} noValidate>
        {/* Le gestionnaire de mots de passe sait pour quel compte il enregistre. */}
        <div className="champ">
          <label htmlFor={`${id}-1`}>{e.mdpNouveau}</label>
          <div className="compte-mdp">
            <input id={`${id}-1`} type={voir ? "text" : "password"} autoComplete="new-password" value={un} minLength={8}
              aria-invalid={erreur?.champ === 1 || undefined} aria-describedby={`${id}-aide ${id}-erreur`}
              onChange={(ev) => { setUn(ev.target.value); setFait(false); }} />
            <button type="button" className="compte-mdp-voir" aria-pressed={voir} onClick={() => setVoir((v) => !v)}>
              {voir ? e.mdpMasquer : e.mdpAfficher}
            </button>
          </div>
          <p id={`${id}-aide`} className="legende">{e.mdpAide}</p>
        </div>
        <div className="champ">
          <label htmlFor={`${id}-2`}>{e.mdpConfirmer}</label>
          <input id={`${id}-2`} type={voir ? "text" : "password"} autoComplete="new-password" value={deux}
            aria-invalid={erreur?.champ === 2 || undefined} aria-describedby={`${id}-erreur`}
            onChange={(ev) => { setDeux(ev.target.value); setFait(false); }} />
        </div>
        <p id={`${id}-erreur`} className="champ-erreur" role={erreur ? "alert" : undefined}>{erreur?.texte}</p>
        <div className="espace-actions">
          <button type="submit" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined}>
            {envoi ? e.enregistrement : depuis ? e.mdpChanger : e.mdpCreer}
          </button>
          {fait ? <span className="espace-fait" role="status">{e.mdpFait}</span> : null}
        </div>
      </form>
    </section>
  );
}

/* --- Mes données ---------------------------------------------------------------- */

export function MesDonnees({ profil, commandes, boutique, aller, suppression }: {
  profil: Profil | null;
  commandes: CommandeMienne[] | null;
  boutique: string;
  aller: (r: Rubrique) => void;
  suppression: ReactNode;
}) {
  const e = t.compte.espace;
  function telecharger() {
    const donnees = {
      boutique,
      exporte_le: new Date().toISOString(),
      connexion: profil ? { par: profil.connexion, identifiant: profil.identifiant } : null,
      informations: profil?.client ? { nom: profil.client.nom, telephone: profil.client.telephone, email: profil.client.email, client_depuis: profil.client.depuis } : null,
      adresses: (profil?.adresses ?? []).map((a) => ({ ...a, id: undefined })),
      commandes: (commandes ?? []).map((c) => ({
        numero: c.numero, statut: c.statut, passee_le: c.cree_le, livree_le: c.livree_le ?? null,
        mode_livraison: c.mode_livraison, ville: c.ville, gouvernorat: c.gouvernorat,
        total_tnd: c.total_millimes / 1000, transporteur: c.transporteur, numero_suivi: c.numero_suivi,
        articles: c.lignes.map((l) => ({ produit: l.produit_nom, variante: l.variante_libelle, quantite: l.quantite })),
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(donnees, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `mes-donnees-${boutique.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <div className="compte-rubrique">
      <header className="compte-rubrique-tete">
        <h2 id="rubrique-titre">{e.donnees}</h2>
        <p className="legende">{e.donneesTexte(boutique)}</p>
      </header>
      <section className="espace-panneau" aria-labelledby="donnees-telecharger">
        <h3 id="donnees-telecharger">{e.telechargerTitre}</h3>
        <p className="legende">{e.telechargerTexte}</p>
        <div className="espace-actions">
          <button type="button" className="btn btn-second" onClick={telecharger} disabled={!profil || commandes === null}>
            <Telechargement /> {e.telecharger}
          </button>
        </div>
      </section>
      <section className="espace-panneau" aria-labelledby="donnees-corriger">
        <h3 id="donnees-corriger">{e.corrigerTitre}</h3>
        <p className="legende">{e.corrigerTexte}</p>
        <div className="espace-actions">
          <a className="compte-bloc-lien" href="#informations" onClick={(ev) => { ev.preventDefault(); aller("informations"); }}>{e.informations} <Fleche taille={15} /></a>
          <a className="compte-bloc-lien" href="#adresses" onClick={(ev) => { ev.preventDefault(); aller("adresses"); }}>{e.adresses} <Fleche taille={15} /></a>
        </div>
      </section>
      {suppression}
    </div>
  );
}

function Telechargement() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}

/* --- Pendant le chargement, et quand il échoue ----------------------------------- */

/** Un bloc qui miroite, à la forme de ce qui va venir (squelette). */
const Sq = ({ l, h, rond = false }: { l: string; h: string; rond?: boolean }) => (
  <span className="sq" style={{ inlineSize: l, blockSize: h, borderRadius: rond ? 999 : undefined }} />
);

/** Le tableau de bord en attendant la session : le menu, trois chiffres, une carte. Il ne paraît
 *  qu'après un tiers de seconde (CSS) : une session déjà là ne fait rien clignoter. */
export function SqueletteCompte() {
  return (
    <div className="compte compte-tableau squelette" aria-busy="true">
      <span className="sr-only" role="status">{t.commun.chargement}</span>
      <div className="compte-menu sq-menu" aria-hidden="true">
        <div className="compte-moi"><Sq l="2.75rem" h="2.75rem" rond /><span className="compte-moi-texte"><Sq l="8rem" h=".875rem" /><Sq l="6rem" h=".75rem" /></span></div>
        <div className="sq-nav">{[9, 7, 8, 7, 10, 6].map((l, i) => <Sq key={i} l={`${l}rem`} h="1rem" />)}</div>
      </div>
      <div className="compte-principal" aria-hidden="true">
        <Sq l="12rem" h="1.75rem" />
        <div className="compte-chiffres">{[0, 1, 2].map((i) => <div key={i} className="compte-bloc sq-chiffre"><Sq l="2.5rem" h="2rem" /><Sq l="5rem" h=".75rem" /></div>)}</div>
        <SqueletteCarte />
      </div>
    </div>
  );
}

const SqLignes = () => <span className="sq-pile" aria-hidden="true"><Sq l="70%" h=".875rem" /><Sq l="85%" h=".875rem" /><Sq l="50%" h=".875rem" /></span>;

export function SqueletteCarte() {
  return (
    <div className="sq-carte" aria-hidden="true">
      <div className="sq-ligne"><span className="sq-pile"><Sq l="9rem" h="1rem" /><Sq l="7rem" h=".75rem" /></span><Sq l="7.5rem" h="1.5rem" rond /></div>
      <Sq l="100%" h=".5rem" />
      <div className="sq-ligne sq-gauche"><Sq l="3rem" h="3rem" /><span className="sq-pile"><Sq l="14rem" h=".875rem" /><Sq l="8rem" h=".75rem" /></span></div>
    </div>
  );
}

/** Des commandes en attendant la liste. */
export function SqueletteCommandes() {
  return (
    <div className="squelette" aria-busy="true">
      <span className="sr-only" role="status">{t.compte.chargement}</span>
      {[0, 1, 2].map((i) => <SqueletteCarte key={i} />)}
    </div>
  );
}

/** Un formulaire en attendant le profil. */
export function SqueletteFormulaire() {
  return (
    <div className="compte-rubrique squelette" aria-busy="true">
      <span className="sr-only" role="status">{t.commun.chargement}</span>
      <div className="compte-rubrique-tete" aria-hidden="true"><Sq l="11rem" h="1.75rem" /><Sq l="min(26rem, 90%)" h=".875rem" /></div>
      <div className="espace-panneau" aria-hidden="true">
        {[0, 1, 2].map((i) => <div key={i} className="sq-pile"><Sq l="7rem" h=".75rem" /><Sq l="min(36rem, 100%)" h="2.75rem" /></div>)}
        <Sq l="9rem" h="2.75rem" />
      </div>
    </div>
  );
}

/** Le chargement a échoué : ce qui manque, que rien n'est perdu, et « Réessayer » (le bouton tourne pendant l'essai). */
export function ErreurChargement({ titre, reessayer }: { titre: string; reessayer: () => void }) {
  const [essai, setEssai] = useState(false);
  useEffect(() => {
    if (!essai) return;
    const fin = window.setTimeout(() => setEssai(false), 4000);
    return () => window.clearTimeout(fin);
  }, [essai]);
  return (
    <div className="compte-erreur" role="alert">
      <span className="compte-erreur-icone" aria-hidden="true">
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 10.5 5.1M5 12.5a10 10 0 0 1 3.2-1.9M19 12.5a10 10 0 0 0-2.4-1.6M8.5 16.1a5 5 0 0 1 5-1M12 20h.01M3 3l18 18" />
        </svg>
      </span>
      <div className="compte-erreur-texte">
        <p><b>{titre}</b></p>
        <p className="legende">{t.compte.espace.erreurTexte}</p>
      </div>
      <button type="button" className="btn btn-second" disabled={essai} aria-busy={essai || undefined}
        onClick={() => { setEssai(true); reessayer(); }}>
        {essai ? t.compte.espace.reessai : t.panne.reessayer}
      </button>
    </div>
  );
}
