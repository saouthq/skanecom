import type { Metadata } from "next";
import Link from "next/link";
import { exigeAdmin } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { ChoixMetier } from "@/components/console/ChoixMetier";
import { IdentifiantDepuisNom } from "@/components/console/IdentifiantDepuisNom";
import { AssistantCreation } from "@/components/console/AssistantCreation";
import type { Metier } from "@/lib/console/metiers";
import { LIBELLES_THEME } from "@/lib/console/libelles";
import { STRUCTURES_CONSOLE } from "@/lib/console/structures";
import { SANS_FORMULE, type DonneesFormules } from "@/lib/console/formules";
import { formateMontant } from "@/lib/prix";
import { gabaritProvisoire, configDomaines } from "@/lib/console/domaines-cloudflare";

export const metadata: Metadata = { title: "Nouvelle boutique" };

const ETAPES = ["Le client", "Le domaine", "Le métier", "L'apparence", "L'offre"];

/* C1 · Créer une boutique et lui attribuer son domaine, en cinq étapes
   (le client, le domaine, le métier, l'apparence, l'offre) et un
   récapitulatif. Le domaine : le sien (branché chez Cloudflare, les
   enregistrements à poser dits sur sa fiche), une adresse provisoire de la
   plateforme, ou un domaine acheté d'un geste (super-administrateur). Elle
   naît « en préparation » : rien n'est visible tant qu'on ne l'ouvre pas.
   Son métier, s'il est choisi, pose d'un geste ses rayons, ses
   caractéristiques, sa palette et sa structure (…_metiers.sql) ; sans
   métier, on choisit la structure et l'on part de zéro. La personne à
   appeler, notée ici, va dans « Le client » de sa fiche. */
export default async function NouvelleBoutique({ searchParams }: {
  searchParams: Promise<{ erreur?: string; nom?: string; slug?: string; hote?: string; domaine_mode?: string; achat?: string; etape?: string; theme?: string; metier?: string; demonstration?: string; formule?: string; modele?: string; contact_nom?: string; contact_telephone?: string; contact_email?: string; prospect?: string }>;
}) {
  const { user, role } = await exigeAdmin();
  const v = await searchParams;
  const [{ data }, { data: df }] = await Promise.all([
    clientService().rpc("console_metiers", { p_acteur: user.id }),
    clientService().rpc("console_formules", { p_acteur: user.id }),
  ]);
  const metiers = (data ?? []) as Metier[];
  // « À partir de » une boutique : sa configuration, à la place d'un métier et d'une structure.
  const { data: dmodele } = v.modele ? await clientService().rpc("console_boutique", { p_slug: v.modele }) : { data: null };
  const modele = dmodele ? (dmodele as { boutique: { slug: string; nom: string }; theme: { code: string } | null }) : null;
  const donneesFormules = (df ?? { formules: [], droits: [] }) as DonneesFormules;
  const formules = donneesFormules.formules;
  // Les modules construits, et les formules qui ouvrent chacun (pour dire, en direct, ceux qui seront un ajout).
  const modules = donneesFormules.droits.filter((d) => d.genre === "module" && d.disponible);
  const dom = configDomaines();
  const achatPossible = role === "super_admin" && dom.registrar.mode !== "aucun";
  // D'office, l'adresse gratuite de la plateforme : on crée la boutique tout de suite, son domaine
  // s'ajoute quand il existe (sa fiche → Domaines) et devient alors le principal.
  const gabarit = gabaritProvisoire();
  const mode = ["sien", "provisoire", "acheter"].includes(v.domaine_mode ?? "") && (v.domaine_mode !== "provisoire" || gabarit) ? v.domaine_mode! : gabarit ? "provisoire" : "sien";
  return (
    <div className="max-w-[48rem]">
      <EnTetePage
        avant={<Link href="/"><Icone nom="retour" taille={14} /> Boutiques</Link>}
        titre="Nouvelle boutique"
        description="Elle naîtra « en préparation » : la vitrine ne l'affiche qu'une fois ouverte."
      />

      <form action="/nouvelle-boutique/creer" method="post" className="carte formulaire nb-formulaire">
        <IdentifiantDepuisNom />
        {/* Créée depuis un prospect : il passera « gagné », sa boutique rattachée. */}
        {v.prospect && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.prospect) ? <input type="hidden" name="prospect" value={v.prospect} /> : null}
        {/* Quatre étapes, une à la fois (AssistantCreation) ; sans JavaScript, le formulaire entier. */}
        <AssistantCreation etapeInitiale={v.etape === "domaine" ? 1 : 0} />
        <ol className="nb-tete" aria-label="Les étapes">
          {ETAPES.map((e, i) => (
            <li key={e}>
              <button type="button" data-aller={i} className="nb-tete-etape" aria-current={i === 0 ? "step" : "false"}>
                <span className="nb-tete-numero" aria-hidden="true">{i + 1}</span>
                <span>{e}</span>
              </button>
            </li>
          ))}
        </ol>
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        {v.prospect && !v.erreur ? <p className="message">Pour le prospect « {v.nom} » : ce qu&apos;on sait de lui est déjà rempli. Créée, la boutique le fera passer « gagné ». Une boutique de démonstration, elle, le laisse où il en est : elle devient celle à lui montrer.</p> : null}

        <fieldset className="nb-etape" data-etape="client">
          <legend className="nb-etape-titre" tabIndex={-1}>1. Le client</legend>
          <div className="champ">
            <label htmlFor="nom">Nom de la boutique</label>
            <input id="nom" name="nom" required maxLength={80} defaultValue={v.nom ?? ""} autoFocus placeholder="Maymar" />
          </div>
          <div className="champ">
            <label htmlFor="slug">Identifiant</label>
            <input id="slug" name="slug" required pattern="[a-z0-9]([a-z0-9\-]{0,46}[a-z0-9])?" maxLength={48} defaultValue={v.slug ?? ""}
              aria-describedby="aide-slug" placeholder="maymar" />
            <p id="aide-slug" className="aide">Tiré du nom ; minuscules, chiffres et tirets. Il ne change plus ensuite.</p>
          </div>
          <div className="deux-colonnes">
            <div className="champ">
              <label htmlFor="contact_nom">Personne à appeler <span className="discret">(facultatif)</span></label>
              <input id="contact_nom" name="contact_nom" maxLength={120} defaultValue={v.contact_nom ?? ""} autoComplete="off" placeholder="Prénom Nom, son rôle" />
            </div>
            <div className="champ">
              <label htmlFor="contact_telephone">Son téléphone <span className="discret">(facultatif)</span></label>
              <input id="contact_telephone" name="contact_telephone" type="tel" inputMode="tel" defaultValue={v.contact_telephone ?? ""}
                pattern="[0-9+ .\(\)\-]{8,20}" title="Huit chiffres au moins, par exemple 20 123 456" autoComplete="off" placeholder="20 123 456" />
            </div>
          </div>
          <div className="champ">
            <label htmlFor="contact_email">Son e-mail <span className="discret">(facultatif)</span></label>
            <input id="contact_email" name="contact_email" type="email" maxLength={200} defaultValue={v.contact_email ?? ""} autoComplete="off" placeholder="prenom@exemple.tn" />
            <p className="aide">Proposé ensuite pour l&apos;inviter comme propriétaire.</p>
          </div>
          {/* Dit dès la première étape : une démonstration ne se prépare pas comme une cliente. */}
          <label className="choix-carte">
            <input type="checkbox" name="demonstration" value="1" defaultChecked={v.demonstration === "1"} />
            <span>
              <b>C&apos;est une boutique de démonstration</b>
              <span className="aide">Pour la montrer à un prospect, pas un client : jamais facturée, jamais référencée dans Google, ses commandes hors de la synthèse de la console. Cela se change ensuite sur sa page.</span>
            </span>
          </label>
          <div className="nb-nav"><span /><button type="button" data-suivant className="btn btn-primaire">Continuer <Icone nom="droite" taille={14} /></button></div>
        </fieldset>

        <fieldset className="nb-etape" data-etape="domaine">
          <legend className="nb-etape-titre" tabIndex={-1}>2. Le domaine</legend>
          <fieldset className="choix nb-domaines">
            <legend className="sr-only">D&apos;où vient son adresse</legend>
            {gabarit ? (
              <label className="choix-carte">
                <input type="radio" name="domaine_mode" value="provisoire" defaultChecked={mode === "provisoire"} />
                <span>
                  <b>Une adresse gratuite, tout de suite</b> <span className="ui-etat ui-etat-vert">Conseillé pour commencer</span>
                  <b className="nb-adresse" data-adresse-provisoire data-gabarit={gabarit}>{gabarit.replace("*", v.slug || "l'identifiant")}</b>
                  <span className="aide">Rien à acheter, rien à brancher. Son propre domaine s&apos;ajoutera plus tard, depuis sa fiche.</span>
                </span>
              </label>
            ) : null}
            <label className="choix-carte">
              <input type="radio" name="domaine_mode" value="sien" defaultChecked={mode === "sien"} />
              <span>
                <b>Il a déjà son domaine</b>
                <span className="aide">Un .tn ou un .com acheté chez un registrar. Il y posera deux enregistrements ; sa fiche les donnera, tout prêts.</span>
              </span>
            </label>
            <label className="choix-carte" data-indisponible={achatPossible ? undefined : ""}>
              <input type="radio" name="domaine_mode" value="acheter" defaultChecked={mode === "acheter" && achatPossible} disabled={!achatPossible} />
              <span>
                <b>En acheter un</b>
                <span className="aide">
                  {achatPossible ? "Un .com, .shop, .store… par Cloudflare, d'un geste, au prix du registre. Un .tn s'achète chez un registrar tunisien agréé."
                    : role !== "super_admin" ? "Réservé au super-administrateur (un achat engage SkanEcom)."
                    : "Non branché : le jeton Cloudflare aux droits « Registrar » (secret CLOUDFLARE_REGISTRAR) manque."}
                </span>
              </span>
            </label>
          </fieldset>
          <div className="nb-domaine-champs" data-pour="sien">
            <div className="champ">
              <label htmlFor="hote">Son domaine</label>
              <input id="hote" name="hote" required placeholder="www.maymar.tn" defaultValue={mode === "sien" ? v.hote ?? "" : ""}
                aria-describedby="aide-hote" autoComplete="off" spellCheck={false} />
              <p id="aide-hote" className="aide">
                Sans « https:// ». Conseillé : <b>www.</b> devant (la racine seule ne prend pas de CNAME chez la plupart des registrars ; elle s&apos;y redirige vers www).
                {dom.saas.mode === "aucun" ? " Le branchement chez Cloudflare n'est pas réglé : sa fiche dira quoi poser, à la main." : ""}
              </p>
            </div>
          </div>
          {achatPossible ? (
            <div className="nb-domaine-champs" data-pour="acheter" data-achat>
              <div className="champ">
                <label htmlFor="achat">Le domaine à acheter</label>
                <div className="nb-achat-ligne">
                  <input id="achat" name="achat" required placeholder="maymar-shop.com" defaultValue={v.achat ?? ""} autoComplete="off" spellCheck={false}
                    pattern="([a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z]{2,}" title="Un nom de domaine, par exemple maymar-shop.com" aria-describedby="nb-achat-etat" />
                  <button type="button" className="btn btn-second" data-verifier-achat>Vérifier</button>
                </div>
                <p id="nb-achat-etat" className="aide" data-achat-etat role="status">Vérifiez qu&apos;il est libre, et son prix, avant de continuer.</p>
              </div>
              <input type="hidden" name="achat_prix" data-achat-prix />
              <label className="choix-carte nb-achat-confirme" hidden data-achat-confirme>
                <input type="checkbox" name="achat_confirme" value="1" required />
                <span>
                  <b data-achat-phrase>Je confirme l&apos;achat.</b>
                  <span className="aide">Facturé au compte Cloudflare de SkanEcom à la création de la boutique ; un achat ne se rembourse pas. Renouvellement à régler chaque année.</span>
                </span>
              </label>
            </div>
          ) : null}
          <div className="nb-nav">
            <button type="button" data-precedent className="btn btn-fantome"><Icone nom="gauche" taille={14} /> Retour</button>
            <button type="button" data-suivant className="btn btn-primaire">Continuer <Icone nom="droite" taille={14} /></button>
          </div>
        </fieldset>

        <fieldset className="nb-etape" data-etape="metier">
          <legend className="nb-etape-titre" tabIndex={-1}>3. Le métier</legend>
          {modele ? (
            <div className="message nb-modele">
              <input type="hidden" name="modele" value={modele.boutique.slug} />
              <p>
                <b>À partir de {modele.boutique.nom}</b> : son apparence ({LIBELLES_THEME[modele.theme?.code ?? "editorial"] ?? modele.theme?.code}), ses réglages, sa livraison, ses rayons
                et leurs caractéristiques. Ni ses images, ni son catalogue, ni ses clients, ni ses informations légales.{" "}
                <Link href="/nouvelle-boutique" className="btn-lien whitespace-nowrap">Partir de zéro plutôt</Link>
              </p>
            </div>
          ) : <ChoixMetier metiers={metiers} choisi={v.metier} />}
          <div className="nb-nav">
            <button type="button" data-precedent className="btn btn-fantome"><Icone nom="gauche" taille={14} /> Retour</button>
            <button type="button" data-suivant className="btn btn-primaire">Continuer <Icone nom="droite" taille={14} /></button>
          </div>
        </fieldset>

        <fieldset className="nb-etape" data-etape="apparence">
          <legend className="nb-etape-titre" tabIndex={-1}>4. L&apos;apparence</legend>
          {modele ? <p className="aide">Celle de {modele.boutique.nom}, reprise telle quelle ; elle se change ensuite dans Marque.</p> : (
            <>
              {/* Un métier pose sa structure : le choix ne sert que pour « partir de zéro ». */}
              <p className="aide nb-structure-metier" data-structure-metier>La structure suit le métier choisi (indiquée sur sa carte) ; elle se change ensuite dans Marque.</p>
              <fieldset className="choix choix-2 mt-gabarit">
                <legend>Structure</legend>
                {STRUCTURES_CONSOLE.map((x) => (
                  <label key={x.code} className="choix-carte">
                    <input type="radio" name="theme" value={x.code} defaultChecked={(v.theme ?? "editorial") === x.code} />
                    <span>
                      <b>{LIBELLES_THEME[x.code]}</b>
                      <span className="aide">{x.aide}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <p className="aide">Le logo, les couleurs et les photos se posent ensuite, dans Marque, avec l&apos;aperçu.</p>
          <div className="nb-nav">
            <button type="button" data-precedent className="btn btn-fantome"><Icone nom="gauche" taille={14} /> Retour</button>
            <button type="button" data-suivant className="btn btn-primaire">Continuer <Icone nom="droite" taille={14} /></button>
          </div>
        </fieldset>

        <fieldset className="nb-etape" data-etape="offre">
          <legend className="nb-etape-titre" tabIndex={-1}>5. L&apos;offre</legend>
          {/* La formule vendue engage le client : le super-administrateur la pose (le support crée « sur mesure »). */}
          {role !== "super_admin" ? (
            <p className="aide">Elle naîtra « sur mesure » (tout ouvert) : un super-administrateur posera sa formule.</p>
          ) : <fieldset className="choix choix-2 nb-formules">
            <legend>Formule vendue</legend>
            {formules.map((f) => (
              <label key={f.code} className="choix-carte">
                <input type="radio" name="formule" value={f.code} defaultChecked={v.formule === f.code} />
                <span>
                  <b>{f.nom}{f.prix !== null ? <span className="discret"> · {formateMontant(f.prix)} TND HT / mois</span> : null}</b>
                  {f.description ? <span className="aide">{f.description}</span> : null}
                </span>
              </label>
            ))}
            <label className="choix-carte">
              <input type="radio" name="formule" value="" defaultChecked={!v.formule} />
              <span>
                <b>{SANS_FORMULE}</b>
                <span className="aide">Tout est ouvert. Pour une démonstration, ou un client dont l&apos;offre n&apos;est pas encore arrêtée.</span>
              </span>
            </label>
          </fieldset>}
          {role === "super_admin" && modules.length ? (
            <fieldset className="choix choix-2 nb-modules">
              <legend>Modules à activer dès maintenant <span className="aide">Ceux de la formule choisie sont cochés. Tout se change ensuite dans son onglet Modules.</span></legend>
              {modules.map((m) => (
                <label key={m.code} className="choix-carte nb-module"
                  data-formules={formules.filter((f) => f.droits.includes(m.code)).map((f) => f.code).join(" ")}>
                  <input type="checkbox" name="module" value={m.code.replace(/^module\./, "")} />
                  <span>
                    <b>{m.libelle}</b>
                    {m.description ? <span className="aide">{m.description}</span> : null}
                    <span className="ui-etat ui-etat-point ui-etat-ambre nb-hors">Hors de la formule choisie : lui sera ouvert en plus</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {/* « Hors formule », en direct : selon la formule cochée (sur mesure ouvre tout). */}
          <style>{formules.map((f) => `.nb-formulaire:has(input[name="formule"][value="${f.code}"]:checked) .nb-module:not([data-formules~="${f.code}"]):has(input:checked) .nb-hors { display: inline-flex; }`).join("\n")}</style>
          {/* Le récapitulatif, rempli par l'assistant avant de créer. */}
          <div className="nb-recap">
            <p className="nb-recap-titre">Avant de créer</p>
            <dl data-recap />
          </div>
          <div className="nb-nav">
            <button type="button" data-precedent className="btn btn-fantome"><Icone nom="gauche" taille={14} /> Retour</button>
            <button type="submit" className="btn btn-primaire">Créer la boutique</button>
          </div>
          <p className="aide nb-ensuite">Elle naît « en préparation ». Ensuite : la marque, le catalogue, l&apos;équipe.</p>
        </fieldset>
      </form>
    </div>
  );
}
