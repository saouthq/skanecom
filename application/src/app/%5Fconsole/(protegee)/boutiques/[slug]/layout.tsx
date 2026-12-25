import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import { clientService } from "@/lib/console/service";
import { boutiqueConsole } from "@/lib/console/boutique-lue";
import { exigeAdmin } from "@/lib/console/session";
import { DONNEES_EFFACEES, LIBELLES_STATUT, POUR_EQUIPE, MOTIFS_SUSPENSION, adresseVitrine, deNom } from "@/lib/console/libelles";
import { equipeDe } from "@/lib/console/equipe-serveur";
import { enCoursDit, enumere, type DepartLu, type EnCours } from "@/lib/console/depart";
import { Icone } from "@/components/console/Icone";
import { Onglets } from "@/components/console/Onglets";
import { themeDeLaBoutique } from "@/lib/theme";
import { urlFichier } from "@/lib/photos";
import { attendOuverture, etatMaintenance } from "@/lib/maintenance";
import { ETAPES_MISE_EN_PLACE, SANS_CONTACT, conseilsAvantOuverture, detailEtape, injoignable, type CleEtape, type MiseEnPlace } from "@/lib/console/mise-en-place";
import { Liste } from "@/components/console/Liste";

/** Ce sans quoi une vitrine ouverte déçoit ou trompe : rien à vendre, personne pour répondre, ni mentions ni conditions, ni livreur. */
const ESSENTIELLES: CleEtape[] = ["catalogue", "equipe", "legal", "conditions", "branchements"];

/* L'en-tête commun des pages d'une boutique dans la console : son nom, son
   état, sa vitrine, et les onglets (vue d'ensemble, équipe, marque,
   modules, catalogue, facturation, support). La lecture se fait avec la clé service_role : l'administrateur
   est revérifié ici aussi. */
export default async function Boutique({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { role } = await exigeAdmin();
  const { slug } = await params;
  const { data } = await boutiqueConsole(slug);
  if (!data) notFound();
  const { boutique: b, domaines, theme } = data as {
    boutique: { id: string; slug: string; nom: string; statut: string; demonstration: boolean };
    domaines: { hote: string; principal: boolean }[];
    theme: { code: string; couleurs: Record<string, string> | null; monogramme_chemin: string | null } | null;
  };
  // Le monogramme de la boutique, à sa couleur : le même repère que sa tuile à l'accueil.
  const accent = themeDeLaBoutique({ code: theme?.code ?? "editorial", couleurs: theme?.couleurs ?? null }).couleurs.accent;
  const principal = domaines.find((d) => d.principal)?.hote;
  const hoteConsole = (await headers()).get("host");
  const enPreparation = b.statut === "en_preparation";
  // Ouverte « pour l'équipe seulement » : active, mais ses visiteurs voient la page « Ouverture prochaine ».
  const equipeSeule = b.statut === "active" && attendOuverture((await etatMaintenance()).boutiques[b.slug]?.message);
  const [equipe, { data: modules }, { data: mep }, { data: reste }, { data: departs }, { data: facturation }] = await Promise.all([
    equipeDe(b.id),
    clientService().rpc("console_modules", { p_boutique_id: b.id }),
    // Ouvrir pour la première fois, ou au public après l'équipe : ce qui manque encore, dit avant
    // (revue de Luna n° 2, P5 — depuis « pour l'équipe », le public s'ouvrait d'un clic, sans rappel).
    enPreparation || equipeSeule ? clientService().rpc("console_mise_en_place", { p_boutique_id: b.id }) : Promise.resolve({ data: null }),
    // Avant de suspendre : ce qui attend encore quelqu'un (alpha, N066).
    role === "super_admin" && b.statut === "active" ? clientService().rpc("console_en_cours", { p_boutique_id: b.id }) : Promise.resolve({ data: null }),
    b.statut === "fermee" ? clientService().rpc("console_departs") : Promise.resolve({ data: null }),
    // Un contrat court-il chez SkanFact ? Sans lui, il n'y a pas d'abonnement à suspendre.
    role === "super_admin" && b.statut === "active" && !b.demonstration ? clientService().rpc("console_facturation", { p_boutique_id: b.id }) : Promise.resolve({ data: null }),
  ]);
  const contrat = Boolean((facturation as { lien?: { contrat?: string | null } | null } | null)?.lien?.contrat);
  const enCours = reste ? enCoursDit(reste as EnCours) : [];
  // Fermée : son départ a une page. Effacée : il ne reste d'elle que ce départ, son contrat et le journal.
  const effacee = Boolean(((departs ?? []) as DepartLu[]).find((d) => d.id === b.id)?.efface_le);
  const actifs = equipe.filter((m) => m.actif).length;
  const modulesActifs = ((modules ?? []) as { actif: boolean }[]).filter((m) => m.actif).length;
  const base = `/boutiques/${b.slug}`;
  const manques = ((mep as MiseEnPlace | null)?.etapes ?? [])
    .filter((e) => !e.fait && ESSENTIELLES.includes(e.cle))
    .map((e) => ({ cle: e.cle, titre: ETAPES_MISE_EN_PLACE[e.cle].titre, detail: detailEtape(e) }));
  // Ni téléphone, ni WhatsApp, ni e-mail : une cliente ne s'ouvre pas au public sans ça (statut/route.ts le redit).
  const muette = !b.demonstration && injoignable(mep as MiseEnPlace | null);
  // Ce qui n'empêche pas d'ouvrir, mais se verra le premier jour : photos, descriptions, commande d'essai.
  const conseils = conseilsAvantOuverture((mep as MiseEnPlace | null)?.etapes ?? []);

  return (
    <>
      <div className="page-tete">
        <div className="page-avant">
          <Link href="/"><Icone nom="retour" taille={14} /> Boutiques</Link>
        </div>
        <div className="page-tete-rang">
          <div className="cellule-titre">
            <span className="initiale initiale-l bt-monogramme" aria-hidden="true" style={{ "--pl-accent": accent } as React.CSSProperties}>
              {theme?.monogramme_chemin ? (
                <span className="pl-masque" style={{ maskImage: `url("${urlFichier(theme.monogramme_chemin)}")`, WebkitMaskImage: `url("${urlFichier(theme.monogramme_chemin)}")` }} />
              ) : b.nom.trim().charAt(0).toUpperCase()}
            </span>
            <span>
              <h1>
                {b.nom}
                {equipeSeule
                  ? <span className="statut statut-en_preparation">{POUR_EQUIPE}</span>
                  : <span className={`statut statut-${b.statut}`}>{effacee ? DONNEES_EFFACEES : LIBELLES_STATUT[b.statut] ?? b.statut}</span>}
                {b.demonstration ? <span className="pl-demo">Démonstration</span> : null}
              </h1>
              <span className="discret">
                {b.slug}
                {principal ? <> · {principal}</> : null}
              </span>
            </span>
          </div>
          <div className="page-actions">
            {principal ? (
              <a className="btn btn-second" href={adresseVitrine(principal, hoteConsole)} target="_blank" rel="noopener">
                Voir la vitrine <Icone nom="externe" taille={14} />
              </a>
            ) : null}
            {/* Ouvrir ou suspendre engage la boutique : le super-administrateur seul (la base le redit). */}
            {role === "super_admin" && equipeSeule ? (
              <form action={`${base}/statut`} method="post">
                <input type="hidden" name="boutique_id" value={b.id} />
                {/* Le même pli qu'à la première ouverture : ce qui manque, puis le geste. */}
                <details key="ouvrir-au-public" className="bt-confirmer" data-reste-ouvert>
                  <summary className="btn btn-primaire"><Icone nom="alimentation" taille={16} /> Ouvrir au public</summary>
                  <div className="bt-confirmer-panneau" role="group" aria-label="Confirmer l'ouverture au public">
                    {manques.length ? (
                      <>
                        <p><b>Sa mise en place n&apos;est pas finie.</b> Ouverte au public, sa vitrine est servie à tous, telle quelle :</p>
                        <ul className="bt-manques">
                          {manques.map((m) => <li key={m.cle}><b>{m.titre}</b>{m.detail ? <> : {m.detail}</> : null}</li>)}
                        </ul>
                      </>
                    ) : conseils.length ? (
                      <>
                        <p><b>Elle peut ouvrir.</b> Sa page d&apos;attente se lève pour tous ; il reste :</p>
                        <ul className="bt-manques">{conseils.map((c) => <li key={c}>{c}</li>)}</ul>
                      </>
                    ) : <p><b>Tout est prêt.</b> Sa page d&apos;attente se lève : la vitrine est servie à tous.</p>}
                    {muette ? <p className="message message-attention">{SANS_CONTACT}</p> : (
                      <div className="bt-ouvrir-choix">
                        <button type="submit" name="statut" value="public" className={manques.length ? "btn btn-second btn-petit" : "btn btn-primaire btn-petit"}>
                          {manques.length ? "Ouvrir au public quand même" : "Ouvrir au public"}
                        </button>
                      </div>
                    )}
                    {b.demonstration || muette ? null : <p className="aide">Ses propriétaires l&apos;apprennent par e-mail, avec l&apos;adresse à envoyer à leurs clients.</p>}
                  </div>
                </details>
              </form>
            ) : null}
            {role === "super_admin" ? <form action={`${base}/statut`} method="post">
              <input type="hidden" name="boutique_id" value={b.id} />
              {b.statut === "active" ? (
                // Suspendre retire une vitrine en ligne : un second geste le confirme.
                <details key="suspendre" className="bt-confirmer" data-reste-ouvert>
                  <summary className="btn btn-second"><Icone nom="alimentation" taille={16} /> Suspendre la boutique</summary>
                  <div className="bt-confirmer-panneau fb-suspendre" role="group" aria-label="Confirmer la suspension">
                    <p>Sa vitrine cesse d&apos;être servie aux visiteurs. Les commandes déjà passées restent à traiter au backoffice ; la boutique se rouvre d&apos;un geste.</p>
                    {/* Des clients attendent encore : le dire avant, avec les comptes (alpha, N066). */}
                    {enCours.length ? <p className="message message-attention">En ce moment : {enumere(enCours)}. Son équipe devra les finir, vitrine fermée.</p> : null}
                    {/* La vitrine et l'abonnement sont deux gestes : le dire avant, pas à la facture suivante (alpha) ; rien à dire sans contrat (N103). */}
                    {contrat ? <p className="aide">Son abonnement SkanFact, lui, continue : pour ne plus la facturer, suspendez-le aussi dans <Link href={`${base}/facturation`}>Facturation</Link>.</p> : null}
                    <input type="hidden" name="confirme" value="1" />
                    <div className="champ">
                      <label htmlFor="su-motif">Pourquoi</label>
                      <Liste id="su-motif" name="motif" className="entree" required defaultValue="">
                        <option value="" disabled>Choisir un motif…</option>
                        {Object.entries(MOTIFS_SUSPENSION).map(([cle, titre]) => <option key={cle} value={cle}>{titre}</option>)}
                      </Liste>
                    </div>
                    <div className="champ">
                      <label htmlFor="su-message">Le message à son équipe <span className="discret">(lu en tête de son backoffice)</span></label>
                      <textarea id="su-message" name="message" className="entree" rows={3} maxLength={600}
                        placeholder="Votre abonnement d'octobre reste à régler : appelez-nous pour rouvrir la vitrine." />
                    </div>
                    {b.demonstration ? null : (
                      <label className="opt"><input type="checkbox" name="prevenir" value="1" defaultChecked /> Prévenir ses propriétaires par e-mail : la raison, le message, ce qui reste à faire</label>
                    )}
                    <button type="submit" name="statut" value="suspendue" className="btn btn-danger btn-petit">Suspendre maintenant</button>
                  </div>
                </details>
              ) : effacee ? null : b.statut === "suspendue" || b.statut === "fermee" ? (
                // Déjà ouverte un jour : elle se rouvre d'un geste, telle qu'elle était (ses propriétaires l'apprennent).
                <>
                  <input type="hidden" name="prevenir" value="1" />
                  <button type="submit" name="statut" value="active" className="btn btn-primaire"><Icone nom="alimentation" taille={16} /> Rouvrir la boutique</button>
                </>
              ) : b.demonstration ? (
                // Une démonstration n'a ni mentions légales ni livreur à régler : elle s'ouvre telle quelle.
                <details className="bt-confirmer" data-reste-ouvert>
                  <summary className="btn btn-primaire"><Icone nom="alimentation" taille={16} /> Ouvrir la boutique</summary>
                  <div className="bt-confirmer-panneau" role="group" aria-label="Ouvrir la démonstration">
                    <p><b>Boutique de démonstration.</b> Elle s&apos;ouvre telle quelle : jamais référencée dans Google, jamais facturée.
                      Ses mentions légales, son livreur et son équipe peuvent attendre.</p>
                    <div className="bt-ouvrir-choix">
                      <button type="submit" name="statut" value="active" className="btn btn-primaire btn-petit">Ouvrir au public</button>
                      <button type="submit" name="statut" value="active-equipe" className="btn btn-second btn-petit">Pour l&apos;équipe seulement</button>
                    </div>
                  </div>
                </details>
              ) : manques.length ? (
                // Sa mise en place n'est pas finie : ce qui manque, dit avant d'ouvrir (ouvrir quand même reste possible).
                <details className="bt-confirmer" data-reste-ouvert>
                  <summary className="btn btn-primaire"><Icone nom="alimentation" taille={16} /> Ouvrir la boutique</summary>
                  <div className="bt-confirmer-panneau" role="group" aria-label="Confirmer l'ouverture">
                    <p><b>Sa mise en place n&apos;est pas finie.</b> Ouverte, sa vitrine est servie à tous, telle quelle :</p>
                    <ul className="bt-manques">
                      {manques.map((m) => <li key={m.cle}><b>{m.titre}</b>{m.detail ? <> : {m.detail}</> : null}</li>)}
                    </ul>
                    {muette ? <p className="message message-attention">{SANS_CONTACT}</p> : null}
                    <div className="bt-ouvrir-choix">
                      <button type="submit" name="statut" value="active-equipe" className="btn btn-primaire btn-petit">Ouvrir pour l&apos;équipe seulement</button>
                      {muette ? null : <button type="submit" name="statut" value="active" className="btn btn-second btn-petit">Ouvrir au public quand même</button>}
                    </div>
                    <p className="aide">« Pour l&apos;équipe seulement » : les visiteurs voient une page d&apos;attente ; l&apos;équipe voit la vitrine dans son éditeur et finit de la régler. « Au public » : ses propriétaires l&apos;apprennent par e-mail.</p>
                  </div>
                </details>
              ) : (
                <details className="bt-confirmer" data-reste-ouvert>
                  <summary className="btn btn-primaire"><Icone nom="alimentation" taille={16} /> Ouvrir la boutique</summary>
                  <div className="bt-confirmer-panneau" role="group" aria-label="Ouvrir la boutique">
                    {conseils.length ? (
                      <>
                        <p><b>Elle peut ouvrir.</b> Avant de la montrer à tous, il reste :</p>
                        <ul className="bt-manques">{conseils.map((c) => <li key={c}>{c}</li>)}</ul>
                      </>
                    ) : <p><b>Tout est prêt.</b> Ouverte au public, sa vitrine est servie à tous dès maintenant.</p>}
                    <div className="bt-ouvrir-choix">
                      <button type="submit" name="statut" value="active" className="btn btn-primaire btn-petit">Ouvrir au public</button>
                      <button type="submit" name="statut" value="active-equipe" className="btn btn-second btn-petit">Pour l&apos;équipe seulement</button>
                    </div>
                    <p className="aide">« Pour l&apos;équipe seulement » : les visiteurs voient une page d&apos;attente, le temps d&apos;un dernier regard sur la vitrine. « Au public » : ses propriétaires l&apos;apprennent par e-mail.</p>
                  </div>
                </details>
              )}
            </form> : null}
          </div>
        </div>
      </div>
      <Onglets
        libelle={`Pages ${deNom(b.nom)}`}
        onglets={effacee ? [
          { href: `${base}/depart`, libelle: "Départ", icone: "sortie" },
          { href: `${base}/facturation`, libelle: "Facturation", icone: "billet" },
        ] : [
          { href: base, libelle: "Vue d'ensemble", icone: "apercu", exact: true },
          ...(b.statut === "fermee" ? [{ href: `${base}/depart`, libelle: "Départ", icone: "sortie" as const }] : []),
          { href: `${base}/equipe`, libelle: "Équipe", icone: "equipe", compte: actifs },
          { href: `${base}/marque`, libelle: "Marque", icone: "marque" },
          { href: `${base}/droits`, libelle: "Formule", icone: "etiquette" },
          { href: `${base}/modules`, libelle: "Modules", icone: "modules", compte: modulesActifs },
          { href: `${base}/courriels`, libelle: "E-mails", icone: "courriel" },
          { href: `${base}/import`, libelle: "Catalogue", icone: "importer" },
          { href: `${base}/facturation`, libelle: "Facturation", icone: "billet" },
          { href: `${base}/support`, libelle: "Support", icone: "support" },
          { href: `${base}/diagnostic`, libelle: "Diagnostic", icone: "jauge" },
        ]}
      />
      {children}
    </>
  );
}
