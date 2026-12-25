import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { dateJournal, deNom } from "@/lib/console/libelles";
import { COOKIE_LIEN, ROLES_EQUIPE, SANS_LIEN, VALIDITE_LIEN, cheminEquipe, lienWhatsAppPartage, messageLien, type LienRemis, type MembreEquipe } from "@/lib/console/equipe";
import { sansRole } from "@/lib/console/relance";
import { boutiqueDe, equipeDe, modeRemise } from "@/lib/console/equipe-serveur";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { initiales, styleAvatar } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Confirmation } from "@/components/console/Confirmation";
import { BoitePerdue } from "@/components/console/BoitePerdue";
import { ReinitialiserDoubleAuth } from "@/components/console/ReinitialiserDoubleAuth";
import { titreBoutique } from "@/lib/console/titre-boutique";
import { Liste } from "@/components/console/Liste";
import { ChampLieu, ListeLieu } from "@/components/console/LieuDuMembre";
import { ChampNom, NomDuMembre } from "@/components/console/NomDuMembre";
import { DEXECUTION } from "@/lib/gestion/roles";
import type { ChoixLieu } from "@/lib/gestion/lieux";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params, "Équipe") };
}

function lienRemis(valeur: string | undefined): LienRemis | null {
  if (!valeur) return null;
  try {
    const l = JSON.parse(decodeURIComponent(valeur)) as LienRemis;
    return typeof l.lien === "string" && typeof l.email === "string" ? l : null;
  } catch {
    return null;
  }
}

/** Le lien n'est plus montré une fois qu'il a servi : l'invitation est
 *  acceptée, ou la personne s'est connectée depuis qu'il a été remis. */
function lienEncoreUtile(l: LienRemis | null, equipe: MembreEquipe[]): LienRemis | null {
  if (!l) return null;
  const m = equipe.find((x) => x.user_id === l.userId);
  if (!m || !m.actif) return null;
  if (l.type === "invite") return m.en_attente ? l : null;
  return m.derniere_connexion && new Date(m.derniere_connexion) > new Date(l.emis) ? null : l;
}

function etatDe(m: MembreEquipe): { texte: string; classe: string } {
  if (!m.actif) return { texte: "Accès retiré", classe: "ui-etat ui-etat-point" };
  if (m.en_attente) return { texte: "Invitation en attente", classe: "ui-etat ui-etat-point ui-etat-ambre" };
  return { texte: "Actif", classe: "ui-etat ui-etat-point ui-etat-vert" };
}

/** Les lieux où une personne peut travailler : ceux d'une boutique qui range son stock en plusieurs lieux, sinon aucun. */
async function lieuxDeTravail(boutiqueId: string): Promise<ChoixLieu[]> {
  const svc = clientService();
  const [{ data: reglage }, { data: lieux }] = await Promise.all([
    svc.from("reglages").select("valeur").eq("boutique_id", boutiqueId).eq("cle", "stock.lieux").maybeSingle(),
    svc.from("lieux_stock").select("id, nom").eq("boutique_id", boutiqueId).order("position").order("created_at"),
  ]);
  return reglage?.valeur === true && (lieux?.length ?? 0) > 1 ? (lieux as ChoixLieu[]) : [];
}

/* C4 · L'équipe d'une boutique : qui entre dans son backoffice, avec quel
   rôle. L'administrateur invite par adresse e-mail ; le lien part par e-mail
   à la personne (audit de sécurité du 07/12), ou s'affiche ici pour qu'il le
   transmette lui-même si la plateforme le permet (réglage
   « invitations.lien_affiche »). Il change un rôle, retire ou rend un accès,
   remet un nouveau lien à un compte né de l'invitation de cette boutique et
   jamais connecté (invitation expirée) ; les autres passent par « Mot de
   passe oublié ». */
export default async function Equipe({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; email?: string; nom?: string; role?: string; lieu?: string }>;
}) {
  const { role: roleAdmin, user } = await exigeAdmin();
  // Le support n'ouvre ni ne touche les rôles qui engagent la boutique (la base le redit).
  const superAdmin = roleAdmin === "super_admin";
  const engage = (r: string) => r === "proprietaire" || r === "admin";
  const rolesPermis = superAdmin ? ROLES_EQUIPE : ROLES_EQUIPE.filter((r) => !engage(r.code));
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const boutique = await boutiqueDe(slug);
  if (!boutique) notFound();
  const [equipe, remise, lieux, { data: fiche }] = await Promise.all([
    equipeDe(boutique.id), modeRemise(), lieuxDeTravail(boutique.id), clientService().rpc("console_contact", { p_acteur: user.id, p_boutique_id: boutique.id }),
  ]);
  const contact = fiche as { nom: string | null; telephone: string | null; whatsapp: string | null; email: string | null } | null;
  // Une boutique sans propriétaire : c'est lui qu'on invite d'abord.
  const roleParDefaut = equipe.some((m) => m.role === "proprietaire") ? "confirmateur" : "proprietaire";
  // Un lien remis s'affiche seulement si la plateforme le permet (réglage « invitations.lien_affiche ») :
  // éteint, même celui d'avant (son cookie vit un quart d'heure) ne se montre plus.
  const lien = remise === "afficher" ? lienEncoreUtile(lienRemis((await cookies()).get(COOKIE_LIEN)?.value), equipe) : null;
  const actifs = equipe.filter((m) => m.actif).length;
  const action = cheminEquipe(slug);

  return (
    <div className="pile">
      {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
      {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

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
            <a className="btn btn-succes" href={lienWhatsAppPartage(messageLien(lien), contact?.email && contact.email === lien.email ? contact.whatsapp ?? contact.telephone : null)} target="_blank" rel="noopener noreferrer">
              <Icone nom="message" /> Envoyer par WhatsApp
            </a>
            <form action={`/boutiques/${slug}/equipe/envoyer-lien`} method="post">
              <button type="submit" className="btn btn-second"><Icone nom="courriel" /> Envoyer par e-mail</button>
            </form>
          </div>
        </section>
      ) : null}

      <div className="grille-2">
        <section className="carte" aria-labelledby="t-membres">
          <div className="carte-tete">
            <div>
              <h2 id="t-membres">Membres</h2>
              <p>
                {actifs} {actifs > 1 ? "personnes ont" : "personne a"} accès au backoffice {deNom(boutique.nom)}. Chacune a son compte ; vous ne
                connaissez jamais son mot de passe.
              </p>
            </div>
          </div>
          {equipe.length === 0 ? (
            <div className="vide">
              <span className="vide-icone"><Icone nom="equipe" taille={20} /></span>
              <strong>Personne encore</strong>
              <p>Invitez le propriétaire de la boutique : il recevra un lien pour choisir son mot de passe.</p>
            </div>
          ) : (
            <ul className="equipe" role="list">
              {equipe.map((m) => {
                const etat = etatDe(m);
                const adresse = m.email ?? m.telephone ?? "compte sans adresse";
                const qui = m.nom ?? adresse;
                const aal2 = m.role === "proprietaire" || m.role === "admin";
                return (
                  <li key={m.user_id} className={`membre${m.actif ? "" : " membre-inactif"}`}>
                    <div className="membre-qui">
                      <span className="avatar" style={styleAvatar(qui)} aria-hidden="true">{initiales(qui)}</span>
                      <div>
                        <p className="membre-nom">{qui}</p>
                        {qui !== adresse ? <p className="membre-infos">{adresse}</p> : null}
                        <p className="membre-infos">
                          <span className={etat.classe}>{etat.texte}</span>
                          {m.actif && !m.en_attente
                            ? <span title="Sa dernière visite du backoffice">{m.vu_le ?? m.derniere_connexion ? `vu le ${dateJournal((m.vu_le ?? m.derniere_connexion)!)}` : "jamais connecté"}</span>
                            : null}
                          {m.actif && (aal2 || m.double_auth) ? (
                            <span className="inline-flex items-center gap-1">
                              <Icone nom="bouclier" taille={13} />
                              {m.double_auth ? "double authentification active" : "double authentification pas encore activée"}
                            </span>
                          ) : null}
                        </p>
                        {m.nom !== undefined && !m.nom_choisi ? <div className="membre-infos"><NomDuMembre userId={m.user_id} adresse={adresse} nom={m.nom} action={`${action}/nommer`} /></div> : null}
                      </div>
                    </div>
                    {!superAdmin && engage(m.role) ? (
                      <div className="membre-gestes"><span className="ui-etat">{LIBELLES_ROLE[m.role] ?? m.role}</span></div>
                    ) : <div className="membre-gestes">
                      {m.actif ? (
                        <form action={`${action}/modifier`} method="post" className={lieux.length && DEXECUTION.includes(m.role) ? "membre-role membre-role-lieu" : "membre-role"}>
                          <input type="hidden" name="user_id" value={m.user_id} />
                          <label className="sr-only" htmlFor={`role-${m.user_id}`}>Rôle de {qui}</label>
                          <Liste id={`role-${m.user_id}`} name="role" defaultValue={m.role} className="entree">
                            {rolesPermis.map((r) => <option key={r.code} value={r.code}>{LIBELLES_ROLE[r.code]}</option>)}
                          </Liste>
                          {lieux.length && DEXECUTION.includes(m.role) ? <ListeLieu userId={m.user_id} qui={qui} lieux={lieux} valeur={m.lieu_id} /> : null}
                          <button type="submit" className="btn btn-second btn-petit">Changer</button>
                        </form>
                      ) : (
                        <span className="ui-etat">{LIBELLES_ROLE[m.role] ?? m.role}</span>
                      )}
                      {m.actif && m.lien_possible !== false ? (
                        <form action={`${action}/lien`} method="post">
                          <input type="hidden" name="user_id" value={m.user_id} />
                          <button type="submit" className="btn btn-second btn-petit">
                            <Icone nom={m.en_attente ? "lien" : "cle"} taille={14} />
                            {m.en_attente ? "Nouvelle invitation" : "Lien de mot de passe"}
                          </button>
                        </form>
                      ) : m.actif ? (
                        <span className="aide eq-ailleurs" title={SANS_LIEN}>Lien : « Mot de passe oublié »</span>
                      ) : null}
                      {m.actif ? (
                        <Confirmation
                          id={`retirer-${m.user_id}`}
                          declencheur={<><Icone nom="retirer" taille={14} /> Retirer l&apos;accès</>}
                          classeDeclencheur="btn btn-danger btn-petit"
                          titre={`Retirer l'accès de ${qui} ?`}
                          texte={`Cette personne n'entre plus dans le backoffice ${deNom(boutique.nom)}. Ce qu'elle a fait reste à son nom, et l'accès se rend d'un geste.`}
                          action={`${action}/modifier`}
                          champs={{ user_id: m.user_id, actif: "0" }}
                          bouton="Retirer l'accès"
                        />
                      ) : (
                        <form action={`${action}/modifier`} method="post">
                          <input type="hidden" name="user_id" value={m.user_id} />
                          <input type="hidden" name="actif" value="1" />
                          <button type="submit" className="btn btn-petit btn-second"><Icone nom="rendre" taille={14} /> Rendre l&apos;accès</button>
                        </form>
                      )}
                      {superAdmin && m.actif && !m.en_attente && m.email ? (
                        <BoitePerdue userId={m.user_id} email={m.email} action={`${action}/adresse`} client={contact} />
                      ) : null}
                      {superAdmin && m.actif && m.double_auth && m.email ? (
                        <ReinitialiserDoubleAuth userId={m.user_id} email={m.email} retour={`/boutiques/${slug}/equipe`} client={contact} />
                      ) : null}
                    </div>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="carte" aria-labelledby="t-inviter">
          <div className="carte-tete">
            <div>
              <h2 id="t-inviter" className="carte-titre-icone"><Icone nom="plus" /> Inviter une personne</h2>
              <p>{remise === "afficher"
                ? "La console crée son compte et vous donne un lien à lui envoyer : elle y choisit son mot de passe, puis arrive dans le backoffice."
                : remise === "courriel"
                  ? "La console crée son compte et lui envoie son lien par e-mail, à elle seule : elle y choisit son mot de passe, puis arrive dans le backoffice."
                  : "Aucun e-mail ne part encore de la plateforme : l'invitation est enregistrée, et partira quand l'envoi sera branché (ou montrez les liens : Équipe SkanEcom → Sécurité)."}</p>
            </div>
          </div>
          <form action={`${action}/inviter`} method="post" className="formulaire">
            <div className="champ">
              <label htmlFor="email">Adresse e-mail</label>
              <input id="email" name="email" type="email" required autoComplete="off" defaultValue={messages.email ?? (roleParDefaut === "proprietaire" ? contact?.email ?? "" : "")} placeholder="prenom@exemple.tn" />
              <p className="aide">{remise === "afficher"
                ? "Son identifiant. Le lien d'invitation s'affiche ensuite : vous l'envoyez par e-mail d'un clic, ou le transmettez vous-même (WhatsApp, SMS)."
                : "Son identifiant : l'invitation part à cette adresse, et à elle seule."}</p>
            </div>
            <ChampNom valeur={messages.nom ?? (roleParDefaut === "proprietaire" ? sansRole(contact?.nom)?.slice(0, 60) : "")} />
            <fieldset className="choix">
              <legend>Rôle</legend>
              {rolesPermis.map((r) => (
                <label key={r.code} className="choix-carte role-choix">
                  <input type="radio" name="role" value={r.code} required data-execution={DEXECUTION.includes(r.code) ? "" : undefined} defaultChecked={(messages.role ?? roleParDefaut) === r.code} />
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
      </div>
    </div>
  );
}
