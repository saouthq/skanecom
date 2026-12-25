import Link from "next/link";
import { Prix } from "@/components/Prix";
import { Dits } from "@/components/console/Dits";
import { Confirmation } from "@/components/console/Confirmation";
import { Icone } from "@/components/console/Icone";
import { jourFacture, type FactureLue } from "@/lib/factures";
import { sansTvaDit, type FactureDeCommande } from "@/lib/gestion/factures";
import { jourDit } from "@/lib/suites";
import { quand } from "@/lib/gestion/libelles";
import { deNom } from "@/lib/de-nom";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { formatePrix } from "@/lib/prix";
import { deduitDe, direRendu } from "@/lib/gestion/rendre";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   LA FACTURE D'UNE COMMANDE — dans toutes les formules (migration
   …_facture_simple) : la faire d'un bouton, la rouvrir, l'envoyer, et la
   corriger par un avoir. Avec SkanFact (formule Complète), elle se fait toute
   seule là-bas : ici, il ne reste que le nom à y écrire.
   ========================================================================== */

type Facturation = { raison_sociale: string; matricule_fiscal: string; adresse: { ligne1: string; ville: string; code_postal: string | null } | null };
export type EtatFacturation = {
  facturation: Facturation | null;
  reglage: boolean;
  compte_pro: { raison_sociale: string; matricule_fiscal: string | null } | null;
  facturee: boolean;
};

const MANQUE: Record<string, string> = { "legal.raison_sociale": "votre raison sociale", "legal.adresse": "votre adresse", "legal.matricule_fiscal": "votre matricule fiscal" };
const enListe = (mots: string[]) => (mots.length < 2 ? mots.join("") : `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]}`);

export function CarteFacture({ s, fact, slug, numero, statut, total, action, droits, remise, coupe, maintenant }: {
  s: FactureDeCommande; fact: EtatFacturation | null; slug: string; numero: string; statut: string; total: number; action: string;
  /** Faire et envoyer ; écrire le nom de la société ; annuler ; ouvrir les réglages. */
  droits: { faire: boolean; nommer: boolean; annuler: boolean; regler: boolean };
  remise: string | null; maintenant: Date;
  /** SkanFact est relié, mais coupé (sa clé a expiré) : rien ne se facture tant qu'il n'est pas reconnecté. */
  coupe: boolean;
}) {
  const f = fact?.facturation ?? null;
  const skanfact = s.empechee === "skanfact" || s.empechee === "skanfact_faite" || Boolean(fact?.facturee);
  // Partie vers SkanFact sans réponse, puis débranché : quelqu'un regarde là-bas avant de la refaire.
  const enRoute = s.empechee === "skanfact_en_route";
  const sansObjet = s.empechee === "echange" || s.empechee === "rembourse";
  const close = statut === "annulee" || statut === "refusee";
  const arretee = coupe && s.empechee === "skanfact" && ["confirmee", "expediee", "livree"].includes(statut);
  // Un client connu comme société : à quel nom la faire se demande, la société d'abord.
  const connue = f ? null : s.societe_connue;
  const choix = connue?.matricule_fiscal ? connue : null;
  const page = (n: string) => `/gestion/${slug}/commandes/${numero}/facture/${n}`;
  const enCours = s.documents.find((d) => d.numero === s.en_cours) ?? null;
  // Avec SkanFact, seulement si le nom compte ; annulée ou refusée, seulement s'il reste des documents.
  if (!s.documents.length && !arretee && (close || (skanfact && !(f || fact?.reglage || fact?.compte_pro)))) return null;

  const societe = f ? (
    <address className="bo-adresse">
      <strong>{f.raison_sociale}</strong>
      <br />
      MF {f.matricule_fiscal}
      <br />
      {f.adresse ? <>{f.adresse.ligne1}<br />{f.adresse.code_postal ? `${f.adresse.code_postal} ` : ""}{f.adresse.ville}</> : <span className="discret">Adresse : celle de la livraison</span>}
    </address>
  ) : null;

  return (
    <section className="carte bo-facture" aria-labelledby="facture-titre" id="facture">
      <h2 id="facture-titre" className="carte-titre-icone"><Icone nom="fichier" /> Facture</h2>

      {s.documents.length ? (
        <ul className="bo-facture-docs" role="list">
          {s.documents.map((d) => (
            <li key={d.numero}>
              <Link href={page(d.numero)} className="lien">{d.genre === "avoir" ? "Avoir" : "Facture"} {d.numero}</Link>
              <Prix millimes={d.genre === "avoir" ? -d.total_millimes : d.total_millimes} />
              <span className="bo-facture-dit"><Dits dits={ditsDocument(d, maintenant)} /></span>
            </li>
          ))}
        </ul>
      ) : null}

      {s.a_faire.map((a) => {
        const entiere = a.remboursement_id === null;
        const ouverte = entiere ? droits.annuler : droits.faire;
        return (
          <div key={a.remboursement_id ?? "tout"} className="message message-attention bo-facture-a-faire">
            <span>
              <strong>{a.raison === "annulee" ? "Commande annulée" : a.raison === "refusee" ? "Commande refusée" : a.mode && deduitDe({ ...a, mode: a.mode }) > 0 ? direRendu({ ...a, mode: a.mode }) : `${formatePrix(a.montant_millimes)} rendus au client`}</strong>{" "}
              {entiere ? "La facture doit l'être aussi, par un avoir." : `le ${jourFacture(a.le)} : la facture se corrige par un avoir.`}
              {!ouverte ? " La direction ou la comptabilité s'en occupe." : ""}
            </span>
            {ouverte ? (
              <Confirmation
                id={`avoir-${a.remboursement_id ?? "tout"}`} declencheur="Faire l'avoir" classeDeclencheur="btn btn-second btn-petit"
                titre={`Faire l'avoir de ${formatePrix(a.montant_millimes)} ?`}
                texte={`Il corrige la facture ${s.en_cours}, prend le numéro suivant et ne s'efface plus.`}
                action={action} champs={{ action: "avoir", facture: s.en_cours ?? "", ...(a.remboursement_id ? { remboursement: a.remboursement_id } : {}) }}
                bouton="Faire l'avoir" classeBouton="btn btn-primaire btn-petit"
              />
            ) : null}
          </div>
        );
      })}

      {/* Demandée au nom d'une société : sa page lui dit « la boutique vous la remet » (clients N049). Faite ici, chez
          SkanFact ou avec son propre logiciel : la boutique dit toujours quand elle l'a remise. Annulée et pas encore
          refaite, tout rendu sans facture, ou un échange où rien n'a été payé en plus, il n'y a rien à remettre
          (private.facture_a_remettre). */}
      {f && !close && (enCours || fact?.facturee || (!s.documents.length && total > 0 && (remise || !s.tout_rendu))) ? (
        <form action={action} method="post" className="bo-facture-remise">
          <input type="hidden" name="action" value="facture-remise" />
          <input type="hidden" name="remise" value={remise ? "0" : "1"} />
          {remise
            ? <span className="ui-etat ui-etat-vert"><Icone nom="coche" taille={12} /> Remise le {jourDit(remise)}</span>
            : <span className="ui-etat ui-etat-ambre">À remettre au client</span>}
          {droits.faire ? <button type="submit" className={remise ? "btn-lien text-petit" : "btn btn-second btn-petit"}>{remise ? "Pas encore remise" : "Je l'ai remise"}</button> : null}
        </form>
      ) : null}

      {enCours ? (
        <>
          <Link className="btn btn-second btn-bloc" href={page(enCours.numero)}><Icone nom="fichier" /> Imprimer ou envoyer</Link>
          {/* Tout est rendu : les avoirs proposés plus haut la soldent, il n'y en aura pas d'autre à refaire. */}
          {droits.annuler && !(s.tout_rendu && s.a_faire.length) && !s.a_faire.some((a) => a.remboursement_id === null) ? (
            <Confirmation
              id="facture-annuler" declencheur="Une erreur ? L'annuler" classeDeclencheur="btn-lien text-petit"
              titre={`Annuler la facture ${enCours.numero} ?`}
              texte="Une facture ne se corrige pas : un avoir l'annule, puis vous la refaites. Son numéro reste dans la suite."
              action={action} champs={{ action: "avoir", facture: enCours.numero }} bouton="Faire l'avoir"
            >
              <div className="champ">
                <label htmlFor="fa-motif">Pourquoi ? <span className="facultatif">(écrit sur l&apos;avoir)</span></label>
                <input id="fa-motif" name="motif" required minLength={2} maxLength={200} placeholder="Ex. Erreur sur le nom du client" />
              </div>
            </Confirmation>
          ) : null}
        </>
      ) : close ? null : (
        <>
          {/* Un échange sans rien de plus, ou tout rendu : pas de facture, donc pas de nom à choisir. */}
          {sansObjet ? null : f ? societe : (
            <p className="text-petit discret mt-2">
              {choix && !skanfact ? typographie(`Vous connaissez aussi sa société : ${choix.raison_sociale}.`) : <>Au nom {skanfact || !s.client.nom ? "de la personne qui commande" : deNom(s.client.nom)}.</>}
              {skanfact && fact?.compte_pro ? ` Son compte pro : ${fact.compte_pro.raison_sociale}.` : ""}
              {connue && !choix && !skanfact ? typographie(` Sa société, ${connue.raison_sociale}, n'a pas de matricule complet : notez-le pour la faire à son nom.`) : ""}
            </p>
          )}
          {fact?.facturee ? <p className="aide mt-2">Émise dans SkanFact : elle se corrige dans SkanFact.</p>
            : arretee ? <p className="message message-attention bo-facture-a-faire"><span>Vos factures se font dans SkanFact, qui est coupé.{droits.regler ? <> <Link className="lien" href={`/gestion/${slug}/skanfact`}>Le reconnecter</Link></> : " La direction le reconnecte."}</span></p>
            : skanfact ? null
            : s.empechee && !enRoute ? <Empechee s={s} slug={slug} regler={droits.regler} />
            : droits.faire ? (
              <>
                {enRoute ? <p className="message message-attention bo-facture-a-faire"><span>Elle partait vers SkanFact quand il a été débranché, et il n&apos;a pas répondu. Regardez d&apos;abord dans SkanFact&nbsp;: si elle y est, ne la refaites pas ici.</span></p> : null}
                {/* Une facture du carnet, notée avant que celles-ci existent : la même vente n'en a pas deux. */}
                {remise && !s.documents.length ? <p className="aide mt-2">Vous avez noté une facture remise le {jourDit(remise)}. Si elle vient de votre carnet ou d&apos;un autre logiciel, n&apos;en faites pas une seconde ici.</p> : null}
                <Confirmation
                  key={[s.client.nom, s.client.adresse, choix?.raison_sociale, choix?.matricule_fiscal].join("|")}
                  id="facture-faire" declencheur={<><Icone nom="fichier" /> {enRoute ? "Elle n'y est pas : la faire ici" : "Faire la facture"}</>} classeDeclencheur="btn btn-second btn-bloc"
                  titre="Faire la facture ?"
                  texte={typographie([
                    `${formatePrix(total)}${f ? `, au nom ${deNom(f.raison_sociale)}` : ""}. Elle prend le numéro suivant et ne se modifie plus : relisez ${f ? "le nom et le matricule" : "le nom"}.`,
                    s.timbre_millimes ? `Le timbre (${formatePrix(s.timbre_millimes)}) s'écrit en bas, à votre charge : le client paie ${formatePrix(total)}, rien de plus.`
                      : "Elle n'aura pas de timbre fiscal : il se règle dans Informations légales.",
                  ].filter(Boolean).join(" "))}
                  action={action} champs={{ action: "facture", ...(enRoute ? { verifiee: "1" } : {}) }} bouton="Faire la facture" classeBouton="btn btn-primaire btn-petit"
                >
                  {f ? (f.adresse ? null : <ChampAdresse adresse={s.client.adresse} />) : (
                    <>
                      {choix ? (
                        <fieldset className="bo-facture-pour" data-adresse={choix.adresse ? "" : undefined}>
                          <legend>Au nom de qui ?</legend>
                          <label className="opt">
                            <input type="radio" name="pour" value="societe" defaultChecked />
                            <span><b>{choix.raison_sociale}</b><span className="discret">MF {choix.matricule_fiscal}{choix.adresse ? ` · ${choix.adresse.ligne1}, ${choix.adresse.ville}` : ""}</span></span>
                          </label>
                          <label className="opt"><input type="radio" name="pour" value="personne" /> <span>{s.client.nom ?? "La personne qui commande"}</span></label>
                        </fieldset>
                      ) : null}
                      <div className="champ bo-facture-nom">
                        <label htmlFor="fa-nom">Nom du client</label>
                        <input type="hidden" name="nom_vue" value={s.client.nom ?? ""} />
                        {/* (masqué quand on choisit la société : une règle ici bloquerait l'envoi sans un mot ; la base la dit) */}
                        <input id="fa-nom" name="nom" required={!choix} minLength={choix ? undefined : 2} maxLength={120} defaultValue={s.client.nom ?? ""} autoComplete="off" />
                      </div>
                      <ChampAdresse adresse={s.client.adresse} />
                    </>
                  )}
                </Confirmation>
              </>
            ) : <p className="aide mt-2">Pas encore faite : l&apos;équipe qui vend la fait d&apos;ici.</p>}
          {!skanfact && (!s.empechee || enRoute) && droits.faire ? <SansTva s={s} slug={slug} regler={droits.regler} /> : null}
          {droits.nommer && !fact?.facturee && !sansObjet ? <AuNomDuneSociete f={f} connue={s.societe_connue ?? (fact?.compte_pro ? { ...fact.compte_pro, adresse: null } : null)} action={action} /> : null}
        </>
      )}
    </section>
  );
}

/** « Sans TVA », avant de la faire : attendu, ou à vérifier (alpha, console N100). */
function SansTva({ s, slug, regler }: { s: FactureDeCommande; slug: string; regler: boolean }) {
  const dit = sansTvaDit(s);
  if (!dit) return null;
  const geste = regler ? <> <Link className="lien" href={lienReglages(slug, "tva")}>{dit.geste}</Link></> : dit.attention ? " Demandez à la direction." : null;
  return dit.attention
    ? <p className="message message-attention bo-facture-a-faire"><span>{typographie(dit.phrase)}{geste}</span></p>
    : <p className="aide mt-2">{typographie(dit.phrase)}{geste}</p>;
}

function ditsDocument(d: FactureLue, maintenant: Date): (string | null)[] {
  const suite = d.annulee_par ? `Annulée par l'avoir ${d.annulee_par}` : d.envoyee_le ? `Envoyée à ${d.envoyee_a} ${quand(d.envoyee_le, maintenant)}` : d.genre === "avoir" ? d.motif : null;
  return [jourFacture(d.emise_le), suite];
}

function ChampAdresse({ adresse }: { adresse: string | null }) {
  return (
    <div className="champ bo-facture-ou">
      <label htmlFor="fa-adresse">Son adresse <span className="facultatif">(facultatif)</span></label>
      <input type="hidden" name="adresse_vue" value={adresse ?? ""} />
      <input id="fa-adresse" name="adresse" maxLength={300} defaultValue={adresse ?? ""} autoComplete="off" />
    </div>
  );
}

/** Ce qui manque pour la faire, et où l'écrire. */
function Empechee({ s, slug, regler }: { s: FactureDeCommande; slug: string; regler: boolean }) {
  const vers = (section: string, texte: string) => (regler ? <> <Link className="lien" href={lienReglages(slug, section)}>{texte}</Link></> : " Demandez à la direction.");
  switch (s.empechee) {
    case "vendeur": return <p className="message message-attention bo-facture-a-faire"><span>Il manque {enListe(s.manque.map((m) => MANQUE[m] ?? m))} : la loi demande de les lire sur la facture.{vers("legal", "Les écrire")}</span></p>;
    case "tva": return <p className="message message-attention bo-facture-a-faire"><span>Un article de la commande, ou la livraison, n&apos;a pas de taux de TVA : la facture serait fausse.{vers("tva", "Indiquer les taux")}</span></p>;
    case "statut": return <p className="aide mt-2">Elle se fait ici, une fois la commande confirmée.</p>;
    case "echange": return <p className="aide mt-2">{typographie("Rien n'a été payé en plus sur cet échange : il ne se facture pas. Tout se lit sur la première commande.")}</p>;
    case "rembourse": return <p className="aide mt-2">{typographie("Tout a été rendu au client : il n'y a plus rien à facturer.")}</p>;
    default: return <p className="aide mt-2">{typographie("Rien n'a été payé sur cette commande : il n'y a rien à facturer.")}</p>;
  }
}

/** Ce qui est demandé au nom d'une société : le noter (au téléphone), le corriger, le retirer. */
function AuNomDuneSociete({ f, connue, action }: { f: Facturation | null; connue: FactureDeCommande["societe_connue"]; action: string }) {
  const depart = f ?? (connue ? { ...connue, matricule_fiscal: connue.matricule_fiscal ?? "" } : null);
  return (
    <>
      <details className="bo-pli mt-2">
        <summary>{f ? <><Icone nom="crayon" /> Corriger</> : <><Icone nom="plus" /> Au nom d&apos;une société</>} <Icone nom="bas" className="bo-pli-chevron" /></summary>
        <form action={action} method="post" className="bo-formulaire bo-facture-form">
          <input type="hidden" name="action" value="facturation" />
          <div className="champ">
            <label htmlFor="fa-raison">Raison sociale</label>
            <input id="fa-raison" name="raison_sociale" required minLength={2} maxLength={120} defaultValue={depart?.raison_sociale ?? ""} autoComplete="organization" />
          </div>
          <div className="champ">
            <label htmlFor="fa-matricule">Matricule fiscal</label>
            <input id="fa-matricule" name="matricule_fiscal" required maxLength={30} defaultValue={depart?.matricule_fiscal ?? ""} placeholder="1234567A/M/000"
              aria-describedby="fa-matricule-aide" />
            <p id="fa-matricule-aide" className="aide">Sept chiffres et une lettre, puis le reste.</p>
          </div>
          <fieldset className="bo-facture-adresse">
            <legend>Adresse de facturation <span className="facultatif">(vide : celle de la livraison)</span></legend>
            <div className="champ">
              <label htmlFor="fa-ligne1">Rue</label>
              <input id="fa-ligne1" name="ligne1" maxLength={200} defaultValue={depart?.adresse?.ligne1 ?? ""} />
            </div>
            <div className="bo-facture-ligne">
              <div className="champ">
                <label htmlFor="fa-ville">Ville</label>
                <input id="fa-ville" name="ville" maxLength={80} defaultValue={depart?.adresse?.ville ?? ""} />
              </div>
              <div className="champ">
                <label htmlFor="fa-cp">Code postal</label>
                <input id="fa-cp" name="code_postal" inputMode="numeric" maxLength={4} defaultValue={depart?.adresse?.code_postal ?? ""} />
              </div>
            </div>
          </fieldset>
          <div className="bo-boutons">
            <button type="submit" className="btn btn-second btn-petit">{f ? "Enregistrer le nom" : "Noter la société"}</button>
          </div>
        </form>
      </details>
      {f ? (
        <form action={action} method="post" className="mt-2">
          <input type="hidden" name="action" value="facturation-retirer" />
          <button type="submit" className="btn btn-fantome btn-petit"><Icone nom="retirer" taille={14} /> Revenir au nom de la personne</button>
        </form>
      ) : null}
    </>
  );
}
