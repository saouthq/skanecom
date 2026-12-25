import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { AllumerOption, fermesDe } from "@/components/console/AllumerOption";
import { OptionFermee } from "@/components/console/OptionFermee";
import { OngletsPromotions } from "@/components/console/OngletsPromotions";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { quand } from "@/lib/gestion/libelles";
import { formateMontant } from "@/lib/prix";
import { nomsEquipe } from "@/lib/gestion/noms";
import { voirSurVitrine } from "@/lib/gestion/regard";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { libelleTaux } from "@/lib/gestion/achats";
import { jourDeTunis, jusquA, lignesDeSoldes, PEUT_PROMOUVOIR, phraseCodes, pluriel, type ApercuPrix, type EcranPrixBarres, type LigneSoldee, type OperationPrix } from "@/lib/gestion/promotions";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Prix barrés" };

/** Ce qui se voit d'emblée ; le reste se déplie. */
const PREMIERES = 12;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BARRES = "catalogue.afficher_prix_barres";

/* ============================================================================
   LES PRIX BARRÉS D'UN RAYON (module promotions) — « −30 % sur les robes » :
   on nomme l'opération, on choisit le rayon (ou tout le catalogue) et la
   remise, on voit ce que ça change, on lance ; chaque déclinaison prend son
   prix remisé, l'ancien est barré. Terminer rend les prix d'avant (sauf
   ceux que l'équipe a changés entre-temps). En deux temps, sans script :
   « Voir ce que ça change » revient sur cette page avec l'aperçu
   (?nom=…&rayon=…&remise=…), « Lancer » agit. Propriétaire et
   administrateur ; la lecture regarde.
   Un dernier jour, facultatif : à minuit, les prix d'avant reviennent
   d'eux-mêmes (134910), que la formule ouvre encore les promotions ou non.
   ========================================================================== */
export default async function PrixBarres({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; nom?: string; rayon?: string; remise?: string; jour?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [{ data, error }, cadre] = await Promise.all([
    sb.rpc("gestion_soldes", { p_boutique_id: boutique.boutique_id }),
    cadreDeGestion(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Prix barrés illisibles : ${error.message}`);
  const lu = data as EcranPrixBarres;
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const ecran = { ...lu, soldes: lu.soldes.map((s) => ({ ...s, lancees_par: nomDe(s.lancees_par), terminees_par: nomDe(s.terminees_par) })) };
  // Module coupé, sans opération : il reste peut-être des packs à voir.
  if (!ecran.actif && ecran.soldes.length === 0) redirect(`/gestion/${slug}/promotions/packs`);
  const hote = cadre?.boutique.hote_principal ?? null;
  const vitrine = hote ? slug : null;

  // Les prix barrés de la vitrine, hors formule : ni lien ni case à cocher, ils ne s'afficheraient pas.
  const fermes = ecran.prix_barres ? {} : await fermesDe(sb, boutique.boutique_id);
  const barresFermes = BARRES in fermes;

  const action = `/gestion/${slug}/promotions/prix-barres/action`;
  const direction = PEUT_PROMOUVOIR.includes(boutique.role);
  const regle = direction && ecran.actif;
  const maintenant = new Date();
  const enCours = ecran.soldes.filter((s) => s.statut === "en_cours");
  const finies = ecran.soldes.filter((s) => s.statut !== "en_cours");

  // Ce qui a été saisi (l'aperçu, ou un refus à corriger) revient dans l'adresse.
  const saisie = {
    nom: (recherche.nom ?? "").slice(0, 60),
    rayon: UUID.test(recherche.rayon ?? "") ? recherche.rayon! : "",
    remise: /^\d{1,2}$/.test(recherche.remise ?? "") ? recherche.remise! : "",
    jour: /^\d{4}-\d{2}-\d{2}$/.test(recherche.jour ?? "") ? recherche.jour! : "",
  };
  const aujourdhui = jourDeTunis(maintenant);
  const rayonChoisi = ecran.rayons.find((r) => r.id === saisie.rayon) ?? null;
  let apercu: ApercuPrix | null = null;
  let refusApercu: string | null = null;
  if (regle && saisie.remise && !recherche.erreur) {
    const r = await sb.rpc("gestion_apercu_soldes", {
      p_boutique_id: boutique.boutique_id, p_categorie_id: saisie.rayon || null, p_pourcentage: Number(saisie.remise),
    });
    if (r.error) refusApercu = r.error.message;
    else apercu = r.data as ApercuPrix;
  }
  const commun = { vitrine, maintenant, termine: direction, action, actif: ecran.actif };

  return (
    <>
      <EnTetePage
        titre="Promotions"
        description={
          ecran.actif
            ? "Les prix d'un rayon baissés d'un coup, l'ancien prix barré à côté. Le panier et la commande appliquent le nouveau prix tout de suite ; à la fin, les prix d'avant reviennent."
            : "Rien ne se lance plus. Une opération en cours garde ses prix jusqu'à son dernier jour, puis les rend ; sans dernier jour, c'est à vous de la terminer, ici."
        }
        actions={regle ? <a className="btn btn-primaire" href="#nouvelle"><Icone nom="etiquette" /> Nouvelle opération</a> : undefined}
      />
      <OngletsPromotions slug={slug} courant="prix-barres" />
      {!ecran.actif ? <OptionFermee slug={slug} boutique={boutique.nom} option="Promotions" direction={direction} /> : null}

      {recherche.ok ? <p className="message message-succes mb-4" role="status">{recherche.ok}</p> : null}
      {recherche.erreur ? <p className="message message-erreur mb-4" role="alert">{recherche.erreur}</p> : null}

      {!ecran.prix_barres ? (
        <p className="message pb-reglage mb-4">
          <span>
            La vitrine n&apos;affiche pas les prix barrés : vos clients voient le nouveau prix, sans l&apos;ancien à côté.
            {direction || barresFermes ? <> <AllumerOption slug={slug} role={boutique.role} fermes={fermes} droit={BARRES} reglages="vitrine" texte="Les afficher" />{barresFermes ? null : " (Réglages, Fonctions de la vitrine), ou cochez-le au lancement."}</> : null}
          </span>
        </p>
      ) : null}

      <section aria-labelledby="t-en-cours" className="pm-section">
        <h2 id="t-en-cours" className="pm-titre">En cours <span className="compte-onglet">{enCours.length}</span></h2>
        {enCours.length === 0 ? (
          <div className="vide cat-vide">
            <span className="vide-icone"><Icone nom="etiquette" taille={20} /></span>
            <strong>Aucune opération en cours</strong>
            <p>{regle ? "Lancez-en une ci-dessous : vous voyez ce qu'elle change avant qu'elle change quoi que ce soit." : ecran.actif ? "La direction de la boutique les lance." : "Elles se lancent de nouveau dès que l'option rouvre."}</p>
          </div>
        ) : (
          <ul className="pm-liste" role="list">
            {enCours.map((s) => <CarteOperation key={s.id} s={s} {...commun} />)}
          </ul>
        )}
        {enCours.some((s) => s.vendues > 0) ? <CeQuiSeCompte /> : null}
      </section>

      {regle ? (
        <section id="nouvelle" className="carte pm-nouveau" aria-labelledby="t-nouvelle">
          <div className="carte-tete">
            <div>
              <h2 id="t-nouvelle" className="carte-titre-icone"><Icone nom="etiquette" /> Nouvelle opération</h2>
              <p>Chaque version en vente du rayon (ses sous-rayons compris) prend le prix remisé, arrondi en dessous sans dépasser le pourcentage annoncé ; l&apos;ancien prix devient le prix barré.</p>
            </div>
          </div>
          <form action={action} method="post" className="pm-form">
            <input type="hidden" name="geste" value="apercu" />
            <div className="champ">
              <label htmlFor="pb-nom">Le nom de l&apos;opération</label>
              <input id="pb-nom" name="nom" required minLength={2} maxLength={60} placeholder="Ex. Promo de la rentrée" defaultValue={saisie.nom} aria-describedby="pb-nom-aide" />
              <p id="pb-nom-aide" className="aide">
                Pour l&apos;équipe et le journal. En Tunisie, les soldes se font aux périodes fixées chaque année par le ministère du Commerce ; hors de ces périodes, parlez plutôt de promotion.
              </p>
            </div>
            <div className="pm-grille pb-grille">
              <div className="champ">
                <label htmlFor="pb-rayon">Le rayon</label>
                {/* La clé : un select ne relit pas sa valeur par défaut ; après
                    l'aperçu, il repart de celle que l'adresse porte. */}
                <Liste id="pb-rayon" name="rayon" defaultValue={saisie.rayon} key={saisie.rayon}>
                  <option value="">Tout le catalogue ({pluriel(ecran.declinaisons, "version")})</option>
                  {ecran.rayons.map((r) => (
                    <option key={r.id} value={r.id}>{r.nom} ({pluriel(r.declinaisons, "version")})</option>
                  ))}
                </Liste>
              </div>
              <div className="champ">
                <label htmlFor="pb-remise">La remise</label>
                <span className="pm-unite">
                  <input id="pb-remise" name="remise" className="tabular-nums" required inputMode="numeric" placeholder="30" defaultValue={saisie.remise} aria-describedby="pb-remise-aide" />
                  <span aria-hidden="true">%</span>
                </span>
                <p id="pb-remise-aide" className="aide">De 5 à 90 %.</p>
              </div>
              <div className="champ">
                <label htmlFor="pb-jour">Dernier jour <span className="discret">(inclus, facultatif)</span></label>
                <input id="pb-jour" name="jour" type="date" min={aujourdhui} defaultValue={saisie.jour} aria-describedby="pb-jour-aide" />
                <p id="pb-jour-aide" className="aide">À minuit, les prix d&apos;avant reviennent tout seuls. Laissé vide&nbsp;: l&apos;opération dure jusqu&apos;à ce que vous la terminiez.</p>
              </div>
            </div>
            <div className="carte-pied">
              <span className="aide">Rien ne change avant « Lancer ».</span>
              <button className="btn btn-second"><Icone nom="oeil" taille={15} /> Voir ce que ça change</button>
            </div>
          </form>
        </section>
      ) : null}

      {apercu || refusApercu ? (
        <section id="apercu" className="carte pb-apercu" aria-labelledby="t-apercu">
          <div className="carte-tete">
            <div>
              <h2 id="t-apercu" className="carte-titre-icone">
                <Icone nom="oeil" /> {saisie.nom ? <>« {saisie.nom} »</> : "L'opération"} : −{saisie.remise}&nbsp;% sur {rayonChoisi ? rayonChoisi.nom : "tout le catalogue"}
              </h2>
              <p>Ce qui changera au lancement{saisie.jour ? `, ${jusquA(saisie.jour, maintenant)}` : ""}. Rien n&apos;a encore bougé.</p>
            </div>
          </div>
          {refusApercu ? (
            <p className="message message-erreur" role="alert">{refusApercu}</p>
          ) : apercu && apercu.declinaisons > 0 ? (
            <form action={action} method="post" className="pm-form">
              <input type="hidden" name="geste" value="lancer" />
              <input type="hidden" name="nom" value={saisie.nom} />
              <input type="hidden" name="rayon" value={saisie.rayon} />
              <input type="hidden" name="remise" value={saisie.remise} />
              <input type="hidden" name="jour" value={saisie.jour} />
              <p className="pb-apercu-total">
                <b className="tabular-nums">{pluriel(apercu.declinaisons, "version")}</b> de {pluriel(apercu.produits, "produit")} {apercu.declinaisons > 1 ? "passent" : "passe"} en prix barrés :
              </p>
              <AvantApres slug={slug} apercu={apercu} />
              {apercu.codes.length > 0 ? (
                <p className="message">
                  <span>
                    {phraseCodes(apercu.codes, Number(saisie.remise))} <Link href={`/gestion/${slug}/promotions`}>Voir les codes promo</Link>
                  </span>
                </p>
              ) : null}
              {apercu.deja_soldees > 0 ? (
                <p className="aide">
                  {pluriel(apercu.deja_soldees, "version est déjà", "versions sont déjà")} dans une autre opération en cours : {apercu.deja_soldees > 1 ? "elles restent telles quelles" : "elle reste telle quelle"}.
                </p>
              ) : null}
              {!ecran.prix_barres && !barresFermes ? (
                <label className="pm-case">
                  <input type="checkbox" name="afficher" value="1" defaultChecked />
                  <span>
                    <b>Afficher les prix barrés sur la vitrine</b>
                    <span className="aide">Le réglage de la boutique (Vitrine et contact) : sans lui, le nouveau prix paraît seul.</span>
                  </span>
                </label>
              ) : null}
              <div className="carte-pied">
                <span className="aide">{saisie.jour ? "Les prix d'avant reviendront tout seuls." : "Sans dernier jour, vous la terminerez à la main."} Vous pourrez changer d&apos;avis pendant l&apos;opération.</span>
                <button className="btn btn-primaire"><Icone nom="etiquette" taille={15} /> Lancer à −{saisie.remise}&nbsp;%</button>
              </div>
            </form>
          ) : (
            <p className="message">
              Rien à remiser ici : {apercu && apercu.deja_soldees > 0
                ? `${pluriel(apercu.deja_soldees, "version est déjà", "versions sont déjà")} dans une opération en cours.`
                : "aucune version en vente dans ce rayon."}
            </p>
          )}
        </section>
      ) : null}

      {finies.length > 0 ? (
        <section aria-labelledby="t-finies" className="pm-section">
          <h2 id="t-finies" className="pm-titre">Terminées <span className="compte-onglet">{finies.length}</span></h2>
          <ul className="pm-liste" role="list">
            {finies.map((s) => <CarteOperation key={s.id} s={s} {...commun} />)}
          </ul>
          {finies.some((s) => s.vendues > 0) && !enCours.some((s) => s.vendues > 0) ? <CeQuiSeCompte /> : null}
        </section>
      ) : null}
    </>
  );
}

/** Ce que veut dire « vendues » : en toutes lettres, une bulle au survol ne se lit pas au téléphone (alpha, Nadia N100). */
const CeQuiSeCompte = () => (
  <p className="aide">Les ventes se comptent sans les colis refusés ni les articles rendus. Un échange ne compte pas deux fois : la première vente reste, à son prix.</p>
);

/** Tous les prix, avant et après : on ne lance pas une remise sur trois exemples (bêta, Slim S032). */
function AvantApres({ slug, apercu }: { slug: string; apercu: ApercuPrix }) {
  const lignes = lignesDeSoldes(apercu);
  const aPerte = lignes.filter((l) => l.perte).length;
  const montrees = lignes.reduce((n, l) => n + l.versions, 0);
  const plusieurs = lignes.some((l) => l.versions > 1);
  const ligne = (l: LigneSoldee) => (
    <tr key={`${l.produit_id}-${l.avant}`} data-perte={l.perte ? "" : undefined}>
      <th scope="row">
        <Link href={`/gestion/${slug}/produits/${l.produit_id}`}>{l.nom}</Link>
        {plusieurs && l.versions > 1 ? <span className="discret"> {l.versions} versions</span> : null}
      </th>
      <td><s className="tabular-nums">{formateMontant(l.avant)}</s></td>
      <td><b className="tabular-nums">{formateMontant(l.apres)}</b></td>
      {apercu.achats ? (
        <td>
          {l.taux === null ? <span className="discret">prix d&apos;achat inconnu</span>
            : l.perte ? <strong className="pb-perte">à perte</strong>
              : <><span className="pb-mot">marge </span><span className="tabular-nums">{libelleTaux(l.taux)}</span></>}
        </td>
      ) : null}
    </tr>
  );
  const tete = (
    <thead>
      <tr>
        <th scope="col">Article</th>
        <th scope="col">Avant</th>
        <th scope="col">Après</th>
        {apercu.achats ? <th scope="col">Marge restante</th> : null}
      </tr>
    </thead>
  );
  return (
    <>
      {aPerte > 0 ? (
        <p className="message message-attention">
          {aPerte > 1 ? `${aPerte} articles se vendraient` : "Un article se vendrait"} moins cher que {aPerte > 1 ? "leur" : "son"} prix d&apos;achat. {aPerte > 1 ? "Ils sont marqués" : "Il est marqué"} « à perte » ci-dessous.
        </p>
      ) : null}
      <table className="mg-table pb-table">{tete}<tbody>{lignes.slice(0, PREMIERES).map(ligne)}</tbody></table>
      {lignes.length > PREMIERES ? (
        <details className="pm-pli pb-suite">
          <summary className="btn btn-second">Voir les {pluriel(lignes.length - PREMIERES, "autre prix", "autres prix")}</summary>
          <table className="mg-table pb-table">{tete}<tbody>{lignes.slice(PREMIERES).map(ligne)}</tbody></table>
        </details>
      ) : null}
      {montrees < apercu.declinaisons ? <p className="aide">La liste s&apos;arrête à {lignes.length} prix ; les autres suivent la même règle.</p> : null}
    </>
  );
}

/** Une opération : sa remise, son rayon, ce qu'elle a vendu, ses gestes. */
function CarteOperation({ s, vitrine, maintenant, termine, action, actif }: {
  /** La boutique (son nom dans l'adresse), si sa vitrine en a une. */
  s: OperationPrix; vitrine: string | null; maintenant: Date; termine: boolean; action: string;
  /** La formule ouvre-t-elle encore les promotions ? */
  actif: boolean;
}) {
  const enCours = s.statut === "en_cours";
  const rendues = s.declinaisons - s.gardees;
  const ou = s.rayon ? `/categorie/${s.rayon.slug}` : "/catalogue";
  return (
    <li className="carte pm-carte" data-etat={enCours ? "actif" : "termine"} id={`op-${s.id}`}>
      <div className="pm-tete">
        <h3 className="pb-nom">{s.nom}</h3>
        <span className={enCours ? "ui-etat ui-etat-point ui-etat-vert" : "ui-etat"}>{enCours ? "En cours" : "Terminée"}</span>
      </div>
      <p className="pm-offre">−{s.pourcentage}&nbsp;%</p>
      <p className="pm-conditions">
        <span className="ligne-points">
          <span>{s.rayon ? <>{s.rayon.nom}{s.rayon.sous_rayons > 0 ? <span className="discret"> (et ses sous-rayons)</span> : null}</> : "Tout le catalogue"}</span>
          <span>{pluriel(s.declinaisons, "version")} de {pluriel(s.produits, "produit")}</span>
          {enCours && s.dernier_jour ? <span><b>{jusquA(s.dernier_jour, maintenant)}</b></span> : null}
        </span>
      </p>
      {enCours && !s.dernier_jour && !actif ? (
        <p className="message">Votre formule n&apos;ouvre plus les promotions, et cette opération n&apos;a pas de dernier jour : ses prix restent baissés tant que vous ne la terminez pas.</p>
      ) : null}
      <div className="pm-chiffres">
        {s.vendues > 0 ? (
          <p>
            <span className="ligne-points">
              <span><b className="tabular-nums">{s.vendues}</b> pièce{s.vendues > 1 ? "s" : ""} vendue{s.vendues > 1 ? "s" : ""}</span>
              <span><b className="tabular-nums">{formateMontant(s.ventes_millimes)}</b> TND de ventes</span>
              {/* Pas encore reçu : le colis peut être refusé, et sortir des ventes (alpha, Nadia N100). */}
              {s.en_route > 0 ? <span>dont <b className="tabular-nums">{formateMontant(s.en_route_millimes)}</b> TND pas encore livrés</span> : null}
            </span>
          </p>
        ) : (
          <p className="discret">{enCours ? "Rien de vendu pour l'instant." : "Rien de vendu pendant l'opération."}</p>
        )}
        {!enCours ? (
          <p>
            {pluriel(rendues, "prix rendu", "prix rendus")}
            {s.gardees > 0 ? ` · ${pluriel(s.gardees, "prix gardé", "prix gardés")}, changé${s.gardees > 1 ? "s" : ""} à la main pendant l'opération` : ""}
          </p>
        ) : null}
        <p className="aide">
          Lancée {quand(s.lancees_le, maintenant)}{s.lancees_par && (enCours || s.lancees_par !== s.terminees_par) ? ` par ${s.lancees_par}` : ""}
          {!enCours && s.terminees_le ? ` · terminée ${quand(s.terminees_le, maintenant)}${s.d_office ? ", d'elle-même, à la date prévue" : s.terminees_par ? ` par ${s.terminees_par}` : ""}` : ""}
        </p>
      </div>

      {enCours && (vitrine || termine) ? (
        <div className="pm-gestes">
          {vitrine ? (
            <a className="btn btn-second" href={voirSurVitrine(vitrine, ou)} target="_blank" rel="noopener">
              <Icone nom="externe" /> Voir en vitrine
            </a>
          ) : null}
          {termine ? (
            <details className="pm-pli">
              <summary className="btn btn-second">{s.dernier_jour ? "Changer le dernier jour" : "Donner un dernier jour"}</summary>
              <form action={action} method="post" className="pb-terminer">
                <input type="hidden" name="geste" value="dater" />
                <input type="hidden" name="solde_id" value={s.id} />
                <div className="champ">
                  <label htmlFor={`jour-${s.id}`}>Dernier jour <span className="discret">(inclus)</span></label>
                  <input id={`jour-${s.id}`} name="jour" type="date" min={jourDeTunis(maintenant)} defaultValue={s.dernier_jour ?? ""} />
                  <p className="aide">À minuit, les prix d&apos;avant reviennent tout seuls. Laissé vide&nbsp;: elle dure jusqu&apos;à ce que vous la terminiez.</p>
                </div>
                <button className="btn btn-primaire"><Icone nom="coche" taille={15} /> Enregistrer</button>
              </form>
            </details>
          ) : null}
          {termine ? (
            <details className="pm-pli">
              <summary className="btn btn-second">Terminer</summary>
              <form action={action} method="post" className="pb-terminer">
                <input type="hidden" name="geste" value="terminer" />
                <input type="hidden" name="solde_id" value={s.id} />
                <p className="aide">
                  {s.declinaisons > 1 ? `Les ${s.declinaisons} versions retrouvent` : "La version retrouve"} leur prix d&apos;avant, sans prix barré s&apos;il n&apos;y en avait pas. Un prix changé à la main pendant l&apos;opération reste tel qu&apos;il a été saisi.
                </p>
                <button className="btn btn-primaire"><Icone nom="coche" taille={15} /> Terminer et rendre les prix</button>
              </form>
            </details>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
