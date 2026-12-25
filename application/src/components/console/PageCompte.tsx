import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { ChampMotDePasse } from "@/components/console/ChampMotDePasse";
import { Confirmation } from "@/components/console/Confirmation";
import { LONGUEUR_MOT_DE_PASSE } from "@/lib/console/equipe";
import { InstallerApplication } from "@/components/console/ApplicationBackoffice";
import type { AdresseEnCours } from "@/lib/console/adresse";
import { PrevenirAppareil, type EtatAppareils } from "@/components/console/PrevenirAppareil";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   MON COMPTE — la même page pour l'équipe SkanEcom (/compte) et pour celle
   d'une boutique (/gestion/<boutique>/compte) : qui l'on est, son adresse de
   connexion, son mot de passe, sa double authentification et ses codes de secours, ses sessions.
   Chaque carte dit le résultat de son geste à sa place (?carte=…).
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });
const QUAND = dateFr({ day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

export type DonneesCompte = {
  email: string;
  /** Le nom que l'on s'est donné (lu à la place de l'adresse), s'il y en a un. */
  nom: string | null;
  /** Ce qu'on lit de lui quand le champ est vide : son adresse, ou le nom que sa boutique lui a donné (écran Équipe). */
  nomVide?: string;
  role: string;
  retour: string;
  /** Une application enregistrée (un facteur validé). */
  doubleAuth: boolean;
  codes: { restants: number; crees_le: string | null };
  codesNeufs: string[] | null;
  messages: { ok?: string; erreur?: string; carte?: string; nouvelle?: string };
  /** Une nouvelle adresse de connexion demandée, qui attend ses deux confirmations. */
  adresse?: AdresseEnCours | null;
  /** Un compte de démonstration, ouvert à tous : son adresse ne se change pas. */
  demonstration?: boolean;
  /** Ce qui s'installe sur le téléphone ou l'ordinateur, en tête de phrase (« Le backoffice de Maymar »,
   *  « La console SkanEcom ») ; rien pendant un accès support, par la porte de la console. */
  application?: string | null;
  /** Être prévenu d'une commande sur cet appareil (…_notifications) ; rien pour un rôle qui n'en traite pas. */
  prevenir?: { slug: string; cle: string; etat: EtatAppareils } | null;
};

function Retour({ carte, messages }: { carte: string; messages: DonneesCompte["messages"] }) {
  if (messages.carte !== carte) return null;
  if (messages.erreur) return <p className="message message-erreur bt-retour" role="alert">{messages.erreur}</p>;
  if (messages.ok) return <p className="message message-succes bt-retour" role="status">{messages.ok}</p>;
  return null;
}

export function PageCompte({ d }: { d: DonneesCompte }) {
  return (
    <>
      <EnTetePage titre="Mon compte" description={`Ce que vous réglez pour vous seul : votre mot de passe, ${d.doubleAuth ? "vos codes de secours" : "votre double authentification"}, vos appareils.`} />
      <div className="cp-grille">
        <section className="carte cp-qui" aria-label="Vous">
          <span className="avatar avatar-grand" style={styleAvatar(d.email)} aria-hidden="true">{initiales(d.nom ?? d.email)}</span>
          <div>
            <p className="cp-email">{d.nom ?? d.email}</p>
            <p className="aide">{d.nom ? <>{d.email} · </> : null}{d.role}{d.doubleAuth ? <> · <span className="ep-ok"><Icone nom="bouclier" taille={12} /> double authentification</span></> : null}</p>
          </div>
        </section>

        {d.application ? <InstallerApplication quoi={d.application} /> : null}
        {d.prevenir ? <PrevenirAppareil slug={d.prevenir.slug} cle={d.prevenir.cle} depart={d.prevenir.etat} /> : null}

        <section className="carte" aria-labelledby="t-nom" id="nom">
          <div className="carte-tete">
            <div>
              <h2 id="t-nom" className="carte-titre-icone"><Icone nom="personne" /> Votre nom</h2>
              <p>Il se lit à la place de votre adresse e-mail : dans l&apos;équipe, dans l&apos;historique des commandes et du stock, dans l&apos;assistance.</p>
            </div>
          </div>
          <Retour carte="nom" messages={d.messages} />
          <form action="/compte/nom" method="post" className="formulaire cp-nom">
            <input type="hidden" name="retour" value={d.retour} />
            <div className="champ">
              <label htmlFor="cp-nom">Prénom et nom</label>
              <input id="cp-nom" name="nom" maxLength={60} defaultValue={d.nom ?? ""} autoComplete="name" placeholder="Karim Ben Salah" aria-describedby="cp-nom-aide" />
              <span className="aide" id="cp-nom-aide">{d.nomVide ?? "Laissez vide pour apparaître par votre adresse."}</span>
            </div>
            <div className="carte-pied">
              <button type="submit" className="btn btn-primaire">Enregistrer</button>
            </div>
          </form>
        </section>

        {d.demonstration ? null : (
          <section className="carte" aria-labelledby="t-adresse" id="adresse">
            <div className="carte-tete">
              <div>
                <h2 id="t-adresse" className="carte-titre-icone"><Icone nom="courriel" /> Adresse de connexion</h2>
                <p>Aujourd&apos;hui : <b>{d.email}</b>. Pour en changer, confirmez dans les deux boîtes, l&apos;ancienne et la nouvelle.</p>
              </div>
            </div>
            <Retour carte="adresse" messages={d.messages} />
            {d.adresse ? (
              <div className="cp-adresse-attente">
                <p><b>{d.adresse.nouvelle}</b> attend ses confirmations, jusqu&apos;au {QUAND.format(new Date(d.adresse.expire_le))} :</p>
                <ul role="list">
                  {[[d.email, d.adresse.ancienne_ok], [d.adresse.nouvelle, d.adresse.nouvelle_ok]].map(([a, ok]) => (
                    <li key={String(a)}><span className={`ui-etat ui-etat-point ${ok ? "ui-etat-vert" : "ui-etat-ambre"}`}>{ok ? "Confirmé" : "En attente"}</span> <span>{a}</span></li>
                  ))}
                </ul>
                <form action="/compte/adresse" method="post">
                  <input type="hidden" name="retour" value={d.retour} />
                  <button type="submit" name="geste" value="annuler" className="btn btn-second">Annuler la demande</button>
                </form>
              </div>
            ) : (
              <details className="cp-adresse" open={d.messages.carte === "adresse" && Boolean(d.messages.erreur)}>
                <summary className="btn btn-second">Changer d&apos;adresse</summary>
                <form action="/compte/adresse" method="post" className="formulaire" noValidate>
                  <input type="hidden" name="retour" value={d.retour} />
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="cp-nouvelle">Nouvelle adresse e-mail</label>
                      <input id="cp-nouvelle" name="nouvelle" type="email" inputMode="email" autoComplete="off" defaultValue={d.messages.nouvelle ?? ""} placeholder="prenom@exemple.tn" />
                    </div>
                    <div className="champ">
                      <label htmlFor="cp-adresse-actuel">Votre mot de passe</label>
                      <ChampMotDePasse id="cp-adresse-actuel" name="actuel" autoComplete="current-password" />
                    </div>
                  </div>
                  <p className="aide">Votre mot de passe, vos accès et votre double authentification ne changent pas.{d.retour === "/compte" ? null : <> Vous n&apos;ouvrez plus l&apos;ancienne boîte ? <a className="lien" href={d.retour.replace(/compte$/, "assistance/nouveau")}>Écrivez-nous</a>, nous vous rappelons.</>}</p>
                  <div><button type="submit" className="btn btn-primaire">Envoyer les deux e-mails</button></div>
                </form>
              </details>
            )}
          </section>
        )}

        <section className="carte" aria-labelledby="t-mot-de-passe" id="mot-de-passe">
          <div className="carte-tete">
            <div>
              <h2 id="t-mot-de-passe" className="carte-titre-icone"><Icone nom="cle" /> Mot de passe</h2>
              <p>L&apos;actuel d&apos;abord, puis le nouveau, deux fois ({LONGUEUR_MOT_DE_PASSE} caractères au moins).</p>
            </div>
          </div>
          <Retour carte="mot-de-passe" messages={d.messages} />
          <form action="/compte/mot-de-passe" method="post" className="formulaire" noValidate>
            <input type="hidden" name="retour" value={d.retour} />
            {/* (l'adresse, pour que le gestionnaire de mots de passe sache à quel compte il touche) */}
            <input type="email" name="email" value={d.email} autoComplete="username" readOnly hidden />
            <div className="champ">
              <label htmlFor="cp-actuel">Mot de passe actuel</label>
              <ChampMotDePasse id="cp-actuel" name="actuel" autoComplete="current-password" autoFocus={d.messages.carte === "mot-de-passe" && Boolean(d.messages.erreur)} />
            </div>
            <div className="grille-champs">
              <div className="champ">
                <label htmlFor="cp-nouveau">Nouveau mot de passe</label>
                <ChampMotDePasse id="cp-nouveau" name="nouveau" autoComplete="new-password" minLength={LONGUEUR_MOT_DE_PASSE} />
              </div>
              <div className="champ">
                <label htmlFor="cp-confirmation">Le nouveau, encore</label>
                <ChampMotDePasse id="cp-confirmation" name="confirmation" autoComplete="new-password" minLength={LONGUEUR_MOT_DE_PASSE} />
              </div>
            </div>
            <div><button type="submit" className="btn btn-primaire">Changer le mot de passe</button></div>
          </form>
        </section>

        {/* Pas encore de double authentification : la carte propose de l'activer
            (elle n'est exigée que si un réglage le veut). */}
        {!d.doubleAuth ? (
          <section className="carte" aria-labelledby="t-double-auth" id="double-auth">
            <div className="carte-tete">
              <div>
                <h2 id="t-double-auth" className="carte-titre-icone"><Icone nom="bouclier" /> Double authentification</h2>
                <p>Pas encore activée : aujourd&apos;hui, votre mot de passe suffit pour entrer dans votre compte.</p>
              </div>
            </div>
            <div className="cp-codes-etat">
              <p className="aide">Une application sur votre téléphone (Google Authenticator, Aegis, 1Password…) donne un code à six chiffres, demandé à chaque connexion : un mot de passe volé ne suffit plus.</p>
              <a href={`/double-authentification?${new URLSearchParams({ activer: "1", retour: d.retour })}`} className="btn btn-primaire">
                <Icone nom="bouclier" taille={14} /> Activer la double authentification
              </a>
            </div>
          </section>
        ) : null}

        {d.doubleAuth ? (
          <section className="carte" aria-labelledby="t-secours" id="secours">
            <div className="carte-tete">
              <div>
                <h2 id="t-secours" className="carte-titre-icone"><Icone nom="bouclier" /> Codes de secours</h2>
                <p>Si vous perdez votre téléphone : un code remplace celui de l&apos;application, une seule fois, et vous enregistrez la nouvelle.</p>
              </div>
            </div>
            <Retour carte="secours" messages={d.messages} />
            {d.codesNeufs ? (
              <div className="cp-codes-neufs">
                <p className="message message-attention" role="status">
                  Notez-les maintenant : ils ne seront plus montrés. Rangez-les loin du téléphone qui porte votre application : sur papier, ou dans un gestionnaire de mots de passe.
                </p>
                <ol className="cp-codes" aria-label="Vos dix codes de secours">
                  {d.codesNeufs.map((c) => <li key={c}><code>{c}</code></li>)}
                </ol>
                <div className="cp-gestes">
                  <BoutonCopier texte={d.codesNeufs.join("\n")} libelle="Copier les dix codes" classe="btn btn-second" />
                  <BoutonImprimer libelle="Imprimer" classe="btn btn-second" />
                  <form action="/compte/codes-secours" method="post">
                    <input type="hidden" name="retour" value={d.retour} />
                    <button type="submit" name="geste" value="noter" className="btn btn-primaire">C&apos;est noté</button>
                  </form>
                </div>
              </div>
            ) : (
              <div className="cp-codes-etat">
                {d.codes.restants > 0 && d.codes.restants <= 3 ? (
                  <p className="message message-attention">Plus que {d.codes.restants} code{d.codes.restants > 1 ? "s" : ""} de secours : remplacez-les avant d&apos;en manquer.</p>
                ) : d.codes.restants > 0 ? (
                  <p>
                    <b>{d.codes.restants} code{d.codes.restants > 1 ? "s" : ""}</b> encore valable{d.codes.restants > 1 ? "s" : ""}
                    {d.codes.crees_le ? <span className="discret">, créés le {JOUR.format(new Date(d.codes.crees_le))}</span> : null}.
                  </p>
                ) : d.messages.carte === "secours" && d.messages.ok ? null : (
                  // Juste après l'activation, le message vert dit déjà qu'il faut les créer.
                  <p className="message message-attention">Aucun code de secours : un téléphone perdu, et il faudra qu&apos;un super-administrateur réinitialise votre double authentification.</p>
                )}
                {d.codes.restants > 0 ? (
                  <Confirmation
                    id="cp-remplacer"
                    declencheur="Remplacer mes codes"
                    classeDeclencheur={d.codes.restants <= 3 ? "btn btn-primaire" : "btn btn-second"}
                    titre="Remplacer vos codes de secours ?"
                    texte="Dix nouveaux codes, montrés une seule fois. Les anciens, ceux que vous avez notés, ne valent plus."
                    action="/compte/codes-secours"
                    champs={{ retour: d.retour, geste: "creer" }}
                    bouton="Remplacer"
                  />
                ) : (
                  <form action="/compte/codes-secours" method="post">
                    <input type="hidden" name="retour" value={d.retour} />
                    <button type="submit" name="geste" value="creer" className="btn btn-primaire">Créer mes codes de secours</button>
                  </form>
                )}
              </div>
            )}
          </section>
        ) : null}

        <section className="carte" aria-labelledby="t-sessions" id="sessions">
          <div className="carte-tete">
            <div>
              <h2 id="t-sessions" className="carte-titre-icone"><Icone nom="ecran" /> Vos appareils</h2>
              <p>Un téléphone perdu, un ordinateur prêté : fermez toutes vos sessions d&apos;un geste, celle-ci comprise.</p>
            </div>
          </div>
          <Confirmation
            id="cp-deconnexion"
            declencheur={<><Icone nom="sortie" taille={14} /> Se déconnecter de tous les appareils</>}
            classeDeclencheur="btn btn-second"
            titre="Se déconnecter de tous les appareils ?"
            texte="Chaque session ouverte avec ce compte se ferme, ici comme ailleurs. Vous vous reconnecterez avec votre mot de passe et votre double authentification."
            action="/compte/deconnexion"
            champs={{ retour: d.retour }}
            bouton="Tout déconnecter"
          />
        </section>
      </div>
    </>
  );
}
