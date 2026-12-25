import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { Prix } from "@/components/Prix";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { lieu, type Magasin } from "@/lib/commande";
import { boutiqueSansTva } from "@/lib/gestion/achats";
import { telephoneLisible } from "@/lib/gestion/libelles";
import { urlFichier } from "@/lib/photos";
import { deduitDe, partsEchange, sortiDe } from "@/lib/rendu";
import { aRemettre, type EtatEchange } from "@/lib/gestion/echange";
import { ecartRecu, ligneFinale, phraseRecu } from "@/lib/gestion/recu";
import { ouFaireLaFacture, type EtatFacture, type EtatFactureSimple } from "@/lib/gestion/facture-ou";
import { FACTURER } from "@/lib/gestion/roles";
import { resteDe, type ReglementConvenu } from "@/lib/reglement";
import { dateFr } from "@/lib/dates";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   LE REÇU D'UNE COMMANDE — à remettre au client : au comptoir surtout (il
   repart avec ses articles et un papier), mais aussi glissé dans un colis
   ou tendu au retrait. Qui vend (le logo, la raison sociale, l'adresse, le
   matricule fiscal s'ils sont renseignés), à qui, quoi, à quel prix, et ce
   qui est payé ou reste à payer.

   Sans les prix (?prix=non, et d'office pour un cadeau) : le même papier, à
   glisser dans le colis de quelqu'un d'autre, avec le mot de qui l'offre.

   Ce n'est pas une facture : le reçu le dit, et l'écran
   dit où elle se fait (lib/gestion/facture-ou.ts). Format A5,
   fluide : sur une feuille A4 il se découpe, sur un rouleau de 80 mm il
   prend la largeur. Une commande annulée ou refusée n'en a pas.
   ========================================================================== */

type Fiche = {
  numero: string;
  statut: string;
  sur_place: boolean;
  cree_le: string;
  livree_le: string | null;
  /** Au magasin : espèces (null), carte, chèque ou virement (…_caisse_du_magasin). */
  paye_par?: string | null;
  paye_reference?: string | null;
  mode_paiement: string;
  statut_paiement: string;
  /** Par chèque ou virement, à échéance (paiement.echeance) ; null : à la livraison ou en ligne. */
  reglement?: ReglementConvenu | null;
  mode_livraison: "domicile" | "retrait";
  retrait: Magasin | null;
  /** D'où elle est partie, avec son adresse (…_recu_du_magasin) ; null à un seul lieu. */
  lieu?: { nom: string; adresse: string | null; telephone: string | null } | null;
  contact: { nom: string; telephone: string };
  /** Un cadeau (…_cadeau) : le papier du colis n'a pas de prix. */
  cadeau?: boolean;
  cadeau_mot?: string | null;
  /** Avec le nom de qui reçoit, quand ce n'est pas qui commande (…_a_qui_on_livre). */
  livraison: { nom?: string | null; ligne1: string | null; ville: string | null; gouvernorat: string | null };
  sous_total_millimes: number;
  frais_livraison_millimes: number;
  remise_millimes: number;
  code_promo: string | null;
  /** La part réglée avec un avoir : elle est dans le total TTC, le reste est en argent. */
  par_avoir_millimes: number;
  total_millimes: number;
  lignes: {
    produit_nom: string;
    variante_libelle: string | null;
    sku: string | null;
    quantite: number;
    prix_unitaire_millimes: number;
    total_ligne_millimes: number;
    lot: string | null;
    remise_lot_millimes: number;
  }[];
};

/** Ce que le client a rapporté, ce qu'on lui a rendu (gestion_retours_commande). */
type Retours = {
  retours: { nom: string; libelle: string | null; quantite: number; /** Le numéro de l'échange qui la remplace. */ echange?: string }[];
  remboursements: { montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number; mode: string; le: string; avoir?: { code: string } }[];
  /** La pièce d'un échange, rapportée depuis : ce qu'il devait ici s'en est déduit. */
  deduits_depuis?: { numero: string; montant_millimes: number; le: string }[];
};
const RENDU: Record<string, string> = { especes: "en espèces", carte: "sur sa carte", virement: "par virement", avoir: "en avoir" };

type Facturation = { raison_sociale: string; matricule_fiscal: string; adresse: { ligne1: string; ville: string; code_postal: string | null } | null };

const DATE_HEURE = dateFr({ day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });
const DATE = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

/** Le prix de l'article : celui du pack est fondu dans la ligne, le reçu le rend et montre le pack en remise. */
function unitaire(l: Fiche["lignes"][number]): number {
  return Math.round((l.total_ligne_millimes + l.remise_lot_millimes) / Math.max(1, l.quantite));
}

const IDENTITE = ["legal.raison_sociale", "legal.adresse", "legal.matricule_fiscal", "contact.telephone", "legal.email"];

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: `Reçu ${(await params).numero}` };
}

export default async function Recu({ params, searchParams }: { params: Promise<{ slug: string; numero: string }>; searchParams: Promise<{ prix?: string }> }) {
  const [{ slug, numero }, { prix }] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [{ data, error }, { data: reglages }, { data: theme }, { data: fa }, { data: le }, { data: sf }, { data: fs }, horsTva] = await Promise.all([
    sb.rpc("gestion_commande", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    sb.from("reglages").select("cle, valeur").eq("boutique_id", boutique.boutique_id).in("cle", IDENTITE),
    sb.from("themes").select("logo_chemin, logo_ratio, logo_mode").eq("boutique_id", boutique.boutique_id).maybeSingle(),
    sb.rpc("gestion_facturation", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    sb.rpc("gestion_echange", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    sb.rpc("gestion_skanfact_commande", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    sb.rpc("gestion_facture_commande", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    boutiqueSansTva(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Commande illisible : ${error.message}`);
  if (!data) notFound();
  const f = data as Fiche;
  const fiche = `/gestion/${slug}/commandes/${f.numero}`;
  const r = new Map((reglages ?? []).map((x) => [x.cle as string, typeof x.valeur === "string" ? x.valeur.trim() : ""]));
  const societe = (fa as { facturation: Facturation | null } | null)?.facturation ?? null;
  // Un SVG n'a souvent pas de taille propre : le rapport largeur/hauteur du thème la donne (comme à la vitrine).
  const ratio = Number(theme?.logo_ratio);
  const logo = typeof theme?.logo_chemin === "string" && theme.logo_chemin
    ? { src: urlFichier(theme.logo_chemin), image: theme.logo_mode === "image", ratio: Number.isFinite(ratio) && ratio >= 0.2 && ratio <= 20 ? ratio : 5 }
    : null;

  if (f.statut === "annulee" || f.statut === "refusee") {
    return (
      <EnTetePage
        avant={<Link href={fiche}><Icone nom="retour" taille={14} /> {f.numero}</Link>}
        titre="Pas de reçu"
        description={f.statut === "annulee" ? "La commande est annulée : rien à remettre au client." : "La commande n'a pas été remise : rien à remettre au client."}
      />
    );
  }

  const retrait = f.mode_livraison === "retrait";
  const remiseLots = f.lignes.reduce((s, l) => s + l.remise_lot_millimes, 0);
  // Un client professionnel qui règle à échéance : ni le livreur ni le comptoir n'encaisse, le reçu ne le dit donc pas.
  const convenu = f.reglement ?? null;
  // Un avoir est un paiement : le total reste le prix de la commande, puis ce que l'avoir en a réglé.
  const parAvoir = f.par_avoir_millimes;
  const totalTtc = f.total_millimes + parAvoir;
  const recu = convenu?.regle_millimes ?? 0;
  const paye = (f.sur_place && !convenu) || f.statut_paiement === "paye";
  // Un échange : payé avec l'ancienne pièce, ce n'est pas une remise ; et pour zéro dinar, personne n'a payé le livreur (bêta, Slim S027).
  const echange = (le as EtatEchange | null)?.lui ?? null;
  // La vente d'origine se réglait plus tard : l'écart s'en déduit d'abord, le reste seul lui est rendu.
  const ecart = ecartRecu(f, echange);
  const parts = partsEchange(f, echange?.credit_millimes);
  const resteDu = convenu ? resteDe(convenu, f.total_millimes) : 0;
  const payeLe = DATE.format(new Date(f.livree_le ?? f.cree_le));
  const phrasePaiement = phraseRecu(f, echange, payeLe);
  // Rapporté et remboursé depuis : le reçu dit ce qui a été rendu, et ce qui reste payé.
  const { data: lr } = f.statut === "livree" ? await sb.rpc("gestion_retours_commande", { p_boutique_id: boutique.boutique_id, p_numero: numero }) : { data: null };
  const retours = lr as Retours | null;
  const rendus = (retours?.remboursements ?? []).filter((x) => x.montant_millimes > 0);
  // L'écart d'un échange que le livreur n'a pas encore porté : à rendre, pas rendu.
  const enChemin = ((le as EtatEchange | null)?.echanges ?? []).filter((x) => aRemettre(x) > 0 && !["livree", "annulee", "refusee"].includes(x.statut));
  const pasEncoreRendu = (x: Retours["remboursements"][number]) => enChemin.some((e) => aRemettre(e) === sortiDe(x) && Date.parse(e.cree_le) === Date.parse(x.le));
  const depuis = retours?.deduits_depuis ?? [];
  const totalDepuis = depuis.reduce((s, x) => s + x.montant_millimes, 0);
  const totalRendu = rendus.reduce((s, x) => s + x.montant_millimes, totalDepuis);
  const finale = ligneFinale(f, rendus, echange ? parts.ancienne : 0, totalDepuis);
  const enPieces = (liste: Retours["retours"]) => [...liste.reduce((m, x) => {
    const quoi = `${x.nom}${x.libelle ? ` (${x.libelle})` : ""}`;
    return m.set(quoi, (m.get(quoi) ?? 0) + x.quantite);
  }, new Map<string, number>())].map(([quoi, n]) => `${n} × ${quoi}`);
  const rapportees = enPieces((retours?.retours ?? []).filter((x) => !x.echange));
  const echangees = [...new Set((retours?.retours ?? []).flatMap((x) => (x.echange ? [x.echange] : [])))]
    .map((n) => ({ numero: n, pieces: enPieces((retours?.retours ?? []).filter((x) => x.echange === n)) }));
  const raison = r.get("legal.raison_sociale");
  // Vendue ou retirée dans un magasin : le sien se lit, avec l'adresse de la société (alpha, Mourad N074).
  const vendeur = (f.sur_place || retrait) && f.lieu?.adresse ? f.lieu : null;
  const siege = r.get("legal.adresse") ?? "";
  const adresse = siege || (vendeur ? "" : f.retrait ? `${f.retrait.adresse}, ${f.retrait.ville}` : "");

  const sansPrix = prix === "non" || (Boolean(f.cadeau) && prix !== "oui");
  const telephoneBoutique = r.get("contact.telephone");
  // Offert par qui : son mot le dit, ou à défaut son nom.
  const mot = f.cadeau ? f.cadeau_mot?.trim() || null : null;
  const recoit = f.livraison.nom ?? null;
  const offertPar = f.cadeau && !mot && recoit ? f.contact.nom : null;

  const facture = ouFaireLaFacture({
    slug, numero: f.numero, sf: sf as EtatFacture, simple: fs as EtatFactureSimple,
    peutFaire: FACTURER.includes(boutique.role), peutRelier: ["proprietaire", "admin"].includes(boutique.role),
  });

  return (
    <>
      <div className="rcu-ecran">
        <EnTetePage
          avant={<Link href={fiche}><Icone nom="retour" taille={14} /> {f.numero}</Link>}
          titre={sansPrix ? "Papier sans prix" : "Reçu"}
          description={sansPrix
            ? `À mettre dans le colis${f.cadeau ? " : c'est un cadeau" : " quand quelqu'un d'autre le reçoit"}. Il dit ce qu'il y a dedans, et à qui parler pour l'échanger.`
            : "À remettre au client. Dans la boîte d'impression, « Enregistrer en PDF » en fait un fichier à lui envoyer."}
          actions={
            <>
              <nav className="segments bdx-vues" aria-label="Avec ou sans les prix">
                <Link href={`${fiche}/recu?prix=oui`} aria-current={sansPrix ? undefined : "page"}>Avec les prix</Link>
                <Link href={`${fiche}/recu?prix=non`} aria-current={sansPrix ? "page" : undefined}>Sans les prix</Link>
              </nav>
              <BoutonImprimer libelle={sansPrix ? "Imprimer le papier" : "Imprimer le reçu"} />
            </>
          }
        />
        {f.cadeau && !sansPrix ? <p className="message rcu-facture" role="note"><span><b>C&apos;est un cadeau.</b> Ce reçu dit les prix : il est pour {recoit ? f.contact.nom : "la personne qui offre"}, pas pour le colis.</span></p> : null}
        {sansPrix ? null : <p className="message rcu-facture" role="note">
          <span><b>Le client veut une facture ?</b> {typographie(facture.phrase)}{facture.lien ? <> <Link href={facture.lien.href}>{facture.lien.texte}</Link></> : null}</span>
        </p>}
      </div>

      <article className="rcu" aria-label={sansPrix ? `Papier sans prix de la commande ${f.numero}` : `Reçu de la commande ${f.numero}`}>
        <header className="rcu-tete">
          <div className="rcu-vendeur">
            {logo ? (
              // Le logo tel que la vitrine le montre ; monochrome, il s'imprime en noir.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo.src} alt={boutique.nom} className={logo.image ? "rcu-logo" : "rcu-logo rcu-logo-mono"}
                   style={{ aspectRatio: String(logo.ratio), inlineSize: `min(42mm, ${(12 * logo.ratio).toFixed(1)}mm)` }} />
            ) : (
              <p className="rcu-nom">{boutique.nom}</p>
            )}
            {raison && raison !== boutique.nom ? <p>{raison}</p> : null}
            {adresse && adresse !== vendeur?.adresse ? <p>{adresse}</p> : null}
            {vendeur ? <p>{vendeur.nom} : {vendeur.adresse}{vendeur.telephone && vendeur.telephone !== r.get("contact.telephone") ? `, ${telephoneLisible(vendeur.telephone)}` : ""}</p> : null}
            {r.get("contact.telephone") ? <p>{telephoneLisible(r.get("contact.telephone")!)}</p> : null}
            {r.get("legal.matricule_fiscal") && !sansPrix ? <p>Matricule fiscal : {r.get("legal.matricule_fiscal")}</p> : null}
          </div>
          <div className="rcu-ref">
            <p className="rcu-titre">{sansPrix ? "Commande" : "Reçu"}</p>
            <p className="rcu-num">{f.numero}</p>
            <p>{(sansPrix ? DATE : DATE_HEURE).format(new Date(f.cree_le))}</p>
          </div>
        </header>

        {sansPrix ? (
          <>
            {recoit ? (
              <section className="rcu-client" aria-label="Pour qui">
                <p><span className="rcu-etiquette">Pour</span> {recoit}</p>
                {offertPar ? <p><span className="rcu-etiquette">De la part de</span> {offertPar}</p> : null}
              </section>
            ) : null}
            {mot ? <p className="rcu-mot">{mot}</p> : null}
            <table className="rcu-lignes rcu-sans-prix">
              <thead><tr><th scope="col">Article</th><th scope="col">Qté</th></tr></thead>
              <tbody>
                {f.lignes.map((l, i) => (
                  <tr key={i}>
                    <td>
                      {l.produit_nom}
                      {l.variante_libelle || l.sku ? <span className="rcu-detail">{l.variante_libelle}{l.variante_libelle && l.sku ? " · " : ""}{l.sku ? <span className="rcu-sku">{l.sku}</span> : null}</span> : null}
                    </td>
                    <td>{l.quantite}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <footer className="rcu-pied">
              <p>{typographie("Une question, un échange ?")} {telephoneBoutique ? <>Appelez le <span className="whitespace-nowrap">{telephoneLisible(telephoneBoutique)}</span></> : <>Écrivez à {boutique.nom}</>} et donnez le numéro <span className="whitespace-nowrap">{f.numero}</span>.</p>
            </footer>
          </>
        ) : (
        <>
        <section className="rcu-client" aria-label="Client">
          <p><span className="rcu-etiquette">Client</span> {f.contact.nom}{f.contact.telephone ? ` · ${telephoneLisible(f.contact.telephone)}` : ""}</p>
          {societe ? (
            <p><span className="rcu-etiquette">Société</span> {societe.raison_sociale} · MF {societe.matricule_fiscal}</p>
          ) : null}
        </section>

        <table className="rcu-lignes">
          <thead>
            <tr><th scope="col">Article</th><th scope="col">Qté</th><th scope="col">Prix</th><th scope="col">Total</th></tr>
          </thead>
          <tbody>
            {f.lignes.map((l, i) => (
              <tr key={i}>
                <td>
                  {l.produit_nom}
                  {l.variante_libelle || l.sku ? (
                    <span className="rcu-detail">
                      {l.variante_libelle}{l.variante_libelle && l.sku ? " · " : ""}{l.sku ? <span className="rcu-sku">{l.sku}</span> : null}
                    </span>
                  ) : null}
                  {l.lot && l.remise_lot_millimes > 0 ? <span className="rcu-detail">Pack {l.lot}</span> : null}
                  {/* Étroit (téléphone, rouleau de 80 mm) : la colonne Prix se replie ici. */}
                  {l.quantite > 1 ? <span className="rcu-detail rcu-pu">{l.quantite} × <Prix millimes={unitaire(l)} /></span> : null}
                </td>
                <td>{l.quantite}</td>
                <td><Prix millimes={unitaire(l)} /></td>
                <td><Prix millimes={l.total_ligne_millimes + l.remise_lot_millimes} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="rcu-totaux">
          {f.sous_total_millimes !== totalTtc || remiseLots > 0 ? (
            <div><dt>Sous-total</dt><dd><Prix millimes={f.sous_total_millimes + remiseLots} /></dd></div>
          ) : null}
          {remiseLots > 0 ? <div><dt>Packs</dt><dd><Prix millimes={-remiseLots} /></dd></div> : null}
          {f.remise_millimes > parAvoir ? (
            <div><dt>{echange ? (ecart.deduit || echange.doit?.du_millimes ? "Couvert par l'ancienne pièce" : "Payé avec l'ancienne pièce") : f.code_promo ? `Code ${f.code_promo}` : "Remise"}</dt><dd><Prix millimes={-parts.ancienne - ecart.rendu} /></dd></div>
          ) : null}
          {parts.offert > 0 ? <div><dt>Écart offert</dt><dd><Prix millimes={-parts.offert} /></dd></div> : null}
          {f.sur_place ? null : retrait ? (
            <div><dt>{f.retrait?.nom ? `Retrait · ${f.retrait.nom}` : "Retrait en magasin"}</dt><dd>Gratuit</dd></div>
          ) : (
            <div><dt>Livraison{f.livraison.ville ? ` · ${lieu(f.livraison.ville, f.livraison.gouvernorat)}` : ""}</dt><dd>{parts.livraison > 0 ? <Prix millimes={parts.livraison} /> : "Offerte"}</dd></div>
          )}
          {ecart.rendu ? <div><dt>{ecart.aPorter ? "À rendre" : "Rendu"} au client</dt><dd><Prix millimes={ecart.rendu} /></dd></div> : null}
          <div className="rcu-total"><dt>{horsTva ? "Total" : "Total TTC"}</dt><dd><Prix millimes={totalTtc} /></dd></div>
          {parAvoir > 0 ? (
            <>
              <div><dt>Réglé avec un avoir <span className="rcu-code">({f.code_promo})</span></dt><dd><Prix millimes={-parAvoir} /></dd></div>
              {f.total_millimes > 0 ? <div className="rcu-total"><dt>{paye ? "Payé" : convenu ? (convenu.avance ? "À régler à la boutique" : "À régler plus tard") : "Reste à payer"}</dt><dd><Prix millimes={f.total_millimes} /></dd></div> : null}
            </>
          ) : null}
          {rendus.map((x) => (
            <Fragment key={x.le}>
              {deduitDe(x) > 0 ? <div><dt>Déduit le {DATE.format(new Date(x.le))}</dt><dd><Prix millimes={-deduitDe(x)} /></dd></div> : null}
              {sortiDe(x) > 0 ? <div><dt>{pasEncoreRendu(x) ? "À rendre par le livreur" : `Rendu le ${DATE.format(new Date(x.le))}`}{RENDU[x.mode] ? `, ${RENDU[x.mode]}` : ""}{x.avoir ? ` (${x.avoir.code})` : ""}</dt><dd><Prix millimes={-sortiDe(x)} /></dd></div> : null}
            </Fragment>
          ))}
          {depuis.map((x) => <div key={`${x.numero} ${x.le}`}><dt>Déduit le {DATE.format(new Date(x.le))}, échange {x.numero}</dt><dd><Prix millimes={-x.montant_millimes} /></dd></div>)}
          {/* Réglée plus tard : ce qu'il a déjà donné, et ce qu'il doit encore (relecture de la facture simple). */}
          {resteDu > 0 && recu > 0 && (totalRendu || parAvoir > 0) ? <div><dt>Déjà réglé</dt><dd><Prix millimes={-recu} /></dd></div> : null}
          {finale ? <div className="rcu-total"><dt>{finale.libelle}</dt><dd><Prix millimes={finale.montant} /></dd></div> : null}
        </dl>

        <p className={paye ? "rcu-paiement rcu-paye" : "rcu-paiement"}>
          {phrasePaiement}
        </p>
        {rapportees.length ? <p className="rcu-rapporte">Rapporté depuis : {rapportees.join(", ")}.</p> : null}
        {echangees.map((x) => <p key={x.numero} className="rcu-rapporte">Remplacé par l&apos;échange {x.numero} : {x.pieces.join(", ")}.</p>)}
        {/* Plusieurs magasins : où venir la retirer (…_magasins_retrait). */}
        {retrait && !f.sur_place && f.retrait?.nom ? (
          <p className="rcu-magasin">À retirer : {f.retrait.nom}, {f.retrait.adresse}, {f.retrait.ville}{f.retrait.horaires ? ` (${f.retrait.horaires})` : ""}.</p>
        ) : null}

        <footer className="rcu-pied">
          <p>Merci{f.sur_place ? " de votre visite" : " pour votre commande"}.</p>
          <p>Ce reçu ne vaut pas facture.</p>
        </footer>
        </>
        )}
      </article>
    </>
  );
}
