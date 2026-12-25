import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { Confirmation } from "@/components/console/Confirmation";
import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { deNom } from "@/lib/console/libelles";
import { COOKIE_LIEN, ROLES_EQUIPE, SANS_LIEN, VALIDITE_LIEN, lienWhatsAppPartage, messageLien } from "@/lib/console/equipe";
import { DEXECUTION } from "@/lib/gestion/roles";
import { ChampLieu, ListeLieu } from "@/components/console/LieuDuMembre";
import { ChampNom, NomDuMembre } from "@/components/console/NomDuMembre";
import { lieuxDe } from "@/lib/gestion/stock";
import { modeRemise } from "@/lib/console/equipe-serveur";
import { cheminEquipeBoutique, lienEncoreUtile, lienRemis, type MembreBoutique } from "@/lib/gestion/equipe";
import { LIBELLES_ROLE, quand } from "@/lib/gestion/libelles";
import type { AccesSupport } from "@/lib/console/support";
import { ListeAcces } from "@/components/console/AccesSupport";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Équipe" };

function etatDe(m: MembreBoutique): { texte: string; classe: string } {
  if (!m.actif) return { texte: "Accès retiré", classe: "ui-etat ui-etat-point" };
  if (m.en_attente) return { texte: "Invitation en attente", classe: "ui-etat ui-etat-point ui-etat-ambre" };
  return { texte: "Actif", classe: "ui-etat ui-etat-point ui-etat-vert" };
}

/* ============================================================================
   L'ÉQUIPE DE LA BOUTIQUE (B7) — le propriétaire invite ses employés, change
   leur rôle, retire ou rend un accès, remet un lien à un compte né de son
   invitation et jamais connecté (invitation expirée). Le lien part par e-mail
   à la personne (audit de sécurité du 07/12) ; il ne s'affiche ici que si la
   plateforme le permet. L'administrateur voit l'équipe sans la changer ; les
   autres rôles n'ont pas cette page. En bas, les accès du support SkanEcom
   (C7) : qui est entré, quand, dans quel mode et pourquoi.
   ========================================================================== */
/** « vu aujourd'hui à 05:02 », « vu hier à 23:51 », « vu le 27 sept. à 18:40 ». */
function vuLe(iso: string): string {
  const q = quand(iso);
  return /^(aujourd|hier)/.test(q) ? `vu ${q}` : `vu le ${q}`;
}

export default async function EquipeBoutique({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; email?: string; nom?: string; role?: string; lieu?: string; carte?: string; la_votre?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  if (boutique.role !== "proprietaire" && boutique.role !== "admin") redirect(`/gestion/${slug}?reserve=equipe`);
  const gere = boutique.role === "proprietaire";

  const sb = await clientSession();
  const [{ data, error }, { data: dataSupport, error: erreurSupport }, { data: da }, remise, { data: vus }] = await Promise.all([
    sb.rpc("gestion_equipe", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_acces_support", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_double_auth", { p_boutique_id: boutique.boutique_id }),
    modeRemise(),
    // La dernière page ouverte par chacun : la connexion, elle, peut dater de la veille.
    sb.rpc("gestion_equipe_vus", { p_boutique_id: boutique.boutique_id }),
  ]);
  const activite = (m: MembreBoutique) => [m.derniere_connexion, (vus as Record<string, string> | null)?.[m.user_id]]
    .filter((x): x is string => Boolean(x)).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
  // La double authentification des propriétaires et administrateurs : exigée ou proposée (réglage du propriétaire).
  // SkanEcom peut l'imposer à toutes les boutiques (…_double_auth_boutiques) : le choix de la boutique n'y change rien.
  const impose = (da as { impose?: boolean } | null)?.impose === true;
  const obligatoire = impose || (da as { obligatoire?: boolean } | null)?.obligatoire === true;
  // Le retour de ce réglage s'affiche dans sa carte, là où l'on a cliqué.
  const dansCarte = messages.carte === "double-auth";
  if (error) throw new Error(`Équipe illisible : ${error.message}`);
  if (erreurSupport) throw new Error(`Accès du support illisibles : ${erreurSupport.message}`);
  const equipe = (data ?? []) as MembreBoutique[];
  const support = (dataSupport ?? []) as AccesSupport[];
  // Un lien remis s'affiche seulement si la plateforme le permet (réglage « invitations.lien_affiche ») :
  // éteint, même celui d'avant (son cookie vit un quart d'heure) ne se montre plus.
  const lien = gere && remise === "afficher" ? lienEncoreUtile(lienRemis((await cookies()).get(COOKIE_LIEN)?.value), equipe) : null;
  // Tous les rôles, même à une boutique d'un seul stock : une petite boutique a sa comptable aussi (alpha, N069).
  const roles = ROLES_EQUIPE;
  // Plusieurs lieux de stock : où chacun travaille (à un seul, rien à dire).
  const lieux = boutique.plusieurs_lieux ? await lieuxDe(sb, boutique.boutique_id) : [];
  const actifs = equipe.filter((m) => m.actif).length;
  const action = cheminEquipeBoutique(slug);

  return (
    <>
      <EnTetePage
        titre="Équipe"
        description={`${actifs} ${actifs > 1 ? "personnes ont" : "personne a"} accès au backoffice ${deNom(boutique.nom)}. Chacune a son compte : personne ne connaît le mot de passe d'un autre.`}
      />

      <div className="pile">
        {messages.ok && !dansCarte ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur && !dansCarte ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {!gere ? <p className="message">Lecture seule : le propriétaire de la boutique gère son équipe.</p> : null}

        {lien ? (
          <section id="lien" className="carte carte-lien" aria-labelledby="t-lien">
            <div className="carte-tete">
              <div>
                <h2 id="t-lien" className="carte-titre-icone">
                  <Icone nom="lien" /> {lien.type === "invite" ? "Le lien d'invitation" : "Le lien pour choisir un mot de passe"} de {lien.email}
                </h2>
                <p>À envoyer à cette personne seulement. Il sert une seule fois, pendant {VALIDITE_LIEN} ; il reste affiché ici un quart d&apos;heure.</p>
              </div>
            </div>
            <div className="lien-acces-rang">
              <div className="champ lien-acces">
                <label className="sr-only" htmlFor="lien-acces">Lien</label>
                <input id="lien-acces" className="code-secret" readOnly value={lien.lien} />
              </div>
              <BoutonCopier texte={lien.lien} />
              <a className="btn btn-succes" href={lienWhatsAppPartage(messageLien(lien))} target="_blank" rel="noopener noreferrer">
                <Icone nom="message" /> Envoyer par WhatsApp
              </a>
              <form action={`/gestion/${slug}/equipe/envoyer-lien`} method="post">
                <button type="submit" className="btn btn-second"><Icone nom="courriel" /> Envoyer par e-mail</button>
              </form>
            </div>
          </section>
        ) : null}

        {/* La colonne de gauche : les membres, puis l'invitation, sans attendre la carte de droite. */}
        <div className="grille-2">
          <div className="pile">
          <section className="carte" aria-labelledby="t-membres">
            <div className="carte-tete">
              <div>
                <h2 id="t-membres" className="carte-titre-icone"><Icone nom="equipe" /> Membres</h2>
                <p>{obligatoire
                  ? `Le propriétaire et l'administrateur se connectent avec une double authentification : ${impose ? "SkanEcom l'exige de toutes les boutiques" : "la boutique l'exige"}.`
                  : "La double authentification est proposée au propriétaire et à l'administrateur ; chacun l'active depuis « Mon compte »."}</p>
              </div>
            </div>
            <ul className="equipe" role="list">
              {equipe.map((m) => {
                const etat = etatDe(m);
                const adresse = m.email ?? m.telephone ?? "compte sans adresse";
                const qui = m.nom ?? nomDe(m.email) ?? adresse;
                const aal2 = m.role === "proprietaire" || m.role === "admin";
                return (
                  <li key={m.user_id} className={`membre${m.actif ? "" : " membre-inactif"}`}>
                    <div className="membre-qui">
                      <span className="avatar" style={styleAvatar(qui)} aria-hidden="true">{initiales(qui)}</span>
                      <div>
                        <p className="membre-nom">{qui}{m.vous ? <span className="ui-etat eq-vous">Vous</span> : null}</p>
                        {qui !== adresse ? <p className="membre-infos">{adresse}</p> : null}
                        <p className="membre-infos">
                          <span className={etat.classe}>{etat.texte}</span>
                          {!gere || !m.actif ? <span>{[LIBELLES_ROLE[m.role] ?? m.role, lieux.find((l) => l.id === m.lieu_id)?.nom].filter(Boolean).join(" · ")}</span> : null}
                          {m.actif && !m.en_attente
                            ? <span>{activite(m) ? vuLe(activite(m)!) : "jamais connecté"}</span>
                            : null}
                          {m.actif && aal2 ? (
                            <span className="inline-flex items-center gap-1">
                              <Icone nom="bouclier" taille={13} />
                              {m.double_auth ? "double authentification active" : "double authentification pas encore activée"}
                            </span>
                          ) : null}
                        </p>
                        {/* Sans nom, son adresse signe tout ce qu'elle fait (alpha, mourad N012). */}
                        {m.vous && !m.nom_choisi ? <div className="membre-infos"><Link href={`/gestion/${slug}/compte#nom`} className="btn-lien">Écrire votre nom</Link></div>
                          : gere && m.nom !== undefined && !m.nom_choisi && !m.vous
                            ? <div className="membre-infos"><NomDuMembre userId={m.user_id} adresse={adresse} nom={m.nom} action={`${action}/nommer`} /></div> : null}
                      </div>
                    </div>
                    {gere ? (
                      <div className="membre-gestes">
                        {m.actif ? (
                          <form action={`${action}/modifier`} method="post" className={lieux.length && DEXECUTION.includes(m.role) ? "membre-role membre-role-lieu" : "membre-role"}>
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <label className="sr-only" htmlFor={`role-${m.user_id}`}>Rôle de {qui}</label>
                            <Liste id={`role-${m.user_id}`} name="role" defaultValue={m.role} className="entree">
                              {roles.map((r) => <option key={r.code} value={r.code}>{LIBELLES_ROLE[r.code]}</option>)}
                            </Liste>
                            {lieux.length && DEXECUTION.includes(m.role) ? <ListeLieu userId={m.user_id} qui={qui} lieux={lieux} valeur={m.lieu_id} /> : null}
                            <button type="submit" className="btn btn-second btn-petit">Changer</button>
                          </form>
                        ) : null}
                        {m.actif && !m.vous ? (
                          m.lien_possible ? (
                            <form action={`${action}/lien`} method="post">
                              <input type="hidden" name="user_id" value={m.user_id} />
                              <button type="submit" className="btn btn-second btn-petit">
                                <Icone nom={m.en_attente ? "lien" : "cle"} taille={14} />
                                {m.en_attente ? "Nouvelle invitation" : "Lien de mot de passe"}
                              </button>
                            </form>
                          ) : (
                            <span className="aide eq-ailleurs" title={SANS_LIEN}>Lien : « Mot de passe oublié »</span>
                          )
                        ) : null}
                        {!m.vous && m.actif ? (
                          // Un des gestes les plus lourds de l'écran : il demande d'abord, comme tous les retraits.
                          <Confirmation
                            id={`retirer-acces-${m.user_id}`}
                            declencheur={<><Icone nom="retirer" taille={14} /> Retirer l&apos;accès</>}
                            classeDeclencheur="btn btn-petit btn-danger"
                            titre={`Retirer l'accès de ${qui} ?`}
                            texte="Cette personne ne pourra plus ouvrir le backoffice de la boutique. Ce qu'elle a fait reste à l'historique, et « Rendre l'accès » le lui rouvre quand vous voulez."
                            action={`${action}/modifier`}
                            champs={{ user_id: m.user_id, actif: "0" }}
                            bouton="Oui, retirer l'accès"
                          />
                        ) : !m.vous ? (
                          <form action={`${action}/modifier`} method="post">
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <input type="hidden" name="actif" value="1" />
                            <button type="submit" className="btn btn-petit btn-second">
                              <Icone nom="rendre" taille={14} /> Rendre l&apos;accès
                            </button>
                          </form>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
          {gere ? (
            <section className="carte" aria-labelledby="t-inviter">
              <div className="carte-tete">
                <div>
                  <h2 id="t-inviter" className="carte-titre-icone"><Icone nom="plus" /> Inviter une personne</h2>
                  <p>{remise === "afficher"
                    ? "Son compte est créé et vous recevez un lien à lui envoyer : elle y choisit son mot de passe, puis arrive dans le backoffice."
                    : remise === "courriel"
                      ? "Elle reçoit son invitation par e-mail, à elle seule : elle y choisit son mot de passe, puis arrive dans le backoffice."
                      : "Aucun e-mail ne part encore de la plateforme : l'invitation est enregistrée, et partira quand SkanEcom aura branché l'envoi."}</p>
                </div>
              </div>
              <form action={`${action}/inviter`} method="post" className="formulaire">
                <div className="champ">
                  <label htmlFor="email">Adresse e-mail</label>
                  <input id="email" name="email" type="email" required autoComplete="off" defaultValue={messages.email ?? ""} placeholder="prenom@exemple.tn" />
                  <p className="aide">{remise === "afficher"
                    ? "Son identifiant. Le lien d'invitation s'affiche ensuite : vous l'envoyez par e-mail d'un clic, ou le transmettez vous-même (WhatsApp, SMS)."
                    : "Son identifiant : l'invitation part à cette adresse, et à elle seule."}</p>
                </div>
                {equipe.some((m) => m.nom !== undefined) ? <ChampNom valeur={messages.nom} /> : null}
                <fieldset className="choix">
                  <legend>Rôle</legend>
                  {roles.map((r) => (
                    <label key={r.code} className="choix-carte role-choix">
                      <input type="radio" name="role" value={r.code} required data-execution={DEXECUTION.includes(r.code) ? "" : undefined} defaultChecked={(messages.role ?? "confirmateur") === r.code} />
                      <span>
                        <b>{LIBELLES_ROLE[r.code]}</b>
                        <span className="aide">{r.aide}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {lieux.length ? <ChampLieu lieux={lieux} valeur={messages.lieu} /> : null}
                <button type="submit" className="btn btn-primaire btn-bloc">Inviter</button>
              </form>
            </section>
          ) : null}
          </div>

          {gere ? (
            <section className="carte" aria-labelledby="t-double-auth" id="double-auth">
              <div className="carte-tete">
                <div>
                  <h2 id="t-double-auth" className="carte-titre-icone"><Icone nom="bouclier" /> Double authentification</h2>
                  <p>Pour le propriétaire et l&apos;administrateur, qui ont la main sur toute la boutique. Qui l&apos;a activée donne toujours son code.</p>
                </div>
              </div>
              {dansCarte && messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
              {dansCarte && messages.erreur ? (
                <p className="message message-erreur" role="alert">
                  <span>
                    {messages.erreur}
                    {/* Sans la sienne : le chemin pour l'activer, d'un clic. */}
                    {messages.la_votre ? <> : <a href={`/gestion/${slug}/compte#double-auth`} className="btn-lien">l&apos;activer maintenant</a>.</> : null}
                  </span>
                </p>
              ) : null}
              {impose ? (
                <p className="message" role="note">
                  Exigée par SkanEcom pour toutes les boutiques&nbsp;: le propriétaire et l&apos;administrateur donnent toujours le code de leur application. Un mot de passe volé ne suffit pas pour entrer.
                </p>
              ) : (
              <form action={`${action}/double-auth`} method="post" className="formulaire">
                <fieldset className="choix">
                  <legend className="sr-only">Double authentification du propriétaire et de l&apos;administrateur</legend>
                  <label className="choix-carte">
                    <input type="radio" name="obligatoire" value="" defaultChecked={!obligatoire} />
                    <span><b>Proposée</b><span className="aide">À la connexion, avec « Plus tard » ; chacun l&apos;active depuis « Mon compte ».</span></span>
                  </label>
                  <label className="choix-carte">
                    <input type="radio" name="obligatoire" value="1" defaultChecked={obligatoire} />
                    <span><b>Exigée</b><span className="aide">Plus sûr : un mot de passe volé ne suffit plus pour entrer. Activez d&apos;abord la vôtre.</span></span>
                  </label>
                </fieldset>
                <button type="submit" className="btn btn-second">Enregistrer</button>
              </form>
              )}
            </section>
          ) : null}

        </div>

        <section className="carte" aria-labelledby="t-support">
          <div className="carte-tete">
            <div>
              <h2 id="t-support" className="carte-titre-icone"><Icone nom="support" /> Le support SkanEcom</h2>
              <p>
                {support.length === 0
                  ? "Personne de SkanEcom n'est entré dans votre backoffice."
                  : "Quand vous faites appel à SkanEcom, son équipe peut entrer ici le temps de vous aider : avec un motif, pour une durée limitée, et chacun de ses gestes porte son nom."}
              </p>
            </div>
          </div>
          {support.length ? <ListeAcces acces={support} maintenant={new Date()} fermer={gere ? `${action}/support` : undefined} /> : null}
        </section>
      </div>
    </>
  );
}
