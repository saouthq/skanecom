import type { Metadata } from "next";
import Link from "next/link";
import { Prix } from "@/components/Prix";
import { formatePrix } from "@/lib/prix";
import { sortiDe } from "@/lib/rendu";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { ListePreparation } from "@/components/console/ListePreparation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { telephoneLisible } from "@/lib/gestion/libelles";
import type { ArticleAPrendre } from "@/lib/gestion/envois";
import { aRemettre, piecesEnClair, RENDU_PAR, type EchangeLu } from "@/lib/gestion/echange";
import { ouPrendre, sommePrises, type ChoixLieu, type Prise } from "@/lib/gestion/lieux";
import { parMoyen, type ReglementConvenu } from "@/lib/reglement";
import { enNombre } from "@/lib/gestion/mots";
import { aEncaisser as sommeDue, ceQuiManque, lienTournee, messagesTournee, plusAPorter, pourquoiRien, pretsAPartir, type Attente } from "@/lib/gestion/tournee";
import { repriseEnTournee, type Reprise } from "@/lib/gestion/reprise";
import { notesARelire, quiEcrit, surLEtiquette } from "@/lib/gestion/cadeau";
import { CONSIGNER } from "@/lib/gestion/roles";
import { dateFr } from "@/lib/dates";

export const metadata: Metadata = { title: "Bordereaux" };

type Bordereau = {
  numero: string;
  statut: string;
  cree_le: string;
  nom: string;
  telephone: string;
  ligne1: string;
  ligne2: string | null;
  ville: string;
  gouvernorat: string;
  code_postal: string | null;
  zone: string | null;
  note_client: string | null;
  /** Ce que la boutique dit au livreur de cette commande (…_ecrire_a_la_boutique). */
  consigne?: string | null;
  /** Un cadeau : l'étiquette ne dit ni le prix, ni le contenu, ni la phrase du client (…_cadeau). */
  cadeau?: boolean;
  /** Faux : l'équipe a gardé la note du client pour elle. */
  note_au_livreur?: boolean;
  /** Qui a commandé, quand ce n'est pas qui reçoit (…_a_qui_on_livre). */
  commande_par?: { nom: string; telephone: string } | null;
  transporteur: string | null;
  suivi: string | null;
  paiement: string;
  statut_paiement: string;
  /** Le client règle la boutique, par chèque ou virement : le livreur n'encaisse rien (…_paiement_a_echeance). */
  reglement?: ReglementConvenu | null;
  total: number;
  lignes: { produit: string; declinaison: string | null; reference: string | null; quantite: number; prises?: Prise[] | null }[];
  /** Le lieu d'où part le colis ; null à un seul lieu (…_lieu_des_commandes). */
  lieu?: { nom: string; adresse: string | null; ville: string | null; telephone: string | null } | null;
} & Attente;

type Donnees = {
  expediteur: { nom: string; raison_sociale: string | null; adresse: string | null; telephone: string | null };
  commandes: Bordereau[];
  /** Les commandes à retirer en magasin, qui n'ont pas de bordereau. */
  retraits: number;
  lieux?: ChoixLieu[] | null;
  /** Plusieurs lieux : les retraits à préparer (rien à coller dessus, mais des pièces à sortir), et ce que ce lieu
   *  doit envoyer à un autre (…_envois_entre_magasins) ; null à un seul lieu. */
  a_retirer?: { numero: string; lignes: Bordereau["lignes"] }[] | null;
  a_envoyer?: (ArticleAPrendre & { numero: string; quantite: number; vers: string })[] | null;
};

const DATE = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

type Chez = Pick<Bordereau, "nom" | "telephone" | "ligne1" | "ligne2" | "ville" | "code_postal" | "consigne" | "commande_par" | "cadeau" | "note_au_livreur"> & { gouvernorat: string | null; note_client?: string | null };

// « Ben Arous » et « ben-arous » sont le même lieu : sans accents, tirets ni majuscules.
const pareil = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-\s]+/g, " ").trim().toLowerCase();

/** « 3 bordereaux de livraison », « 4 bordereaux, dont 1 de reprise ». */
const titreBordereaux = (n: number, reprises: number) =>
  !n && reprises ? (reprises > 1 ? `${reprises} bordereaux de reprise` : "Bordereau de reprise")
    : reprises ? `${n + reprises} bordereaux, dont ${reprises} de reprise` : n === 1 ? "Bordereau de livraison" : `${n} bordereaux de livraison`;

/** Qui expédie (ou à qui rapporter), et le numéro. */
function Entete({ exp, titre = "Expéditeur", lieu, quoi, numero, le }: { exp: Donnees["expediteur"]; titre?: string; lieu?: Bordereau["lieu"]; quoi: string; numero: string; le: string }) {
  const telephone = lieu?.telephone ?? exp.telephone;
  return (
    <header className="bdx-tete">
      <div className="bdx-expediteur">
        <p className="bdx-etiquette">{titre}</p>
        <p className="bdx-exp-nom">{exp.nom}</p>
        {exp.raison_sociale && exp.raison_sociale !== exp.nom ? <p>{exp.raison_sociale}</p> : null}
        {/* Le colis part d'un magasin : c'est là que le livreur le prend, et le rapporte s'il est refusé. */}
        {lieu?.adresse ? <p>{lieu.nom}, {lieu.adresse}, {lieu.ville}</p> : exp.adresse ? <p>{exp.adresse}</p> : null}
        {telephone ? <p>{telephoneLisible(telephone)}</p> : null}
      </div>
      <div className="bdx-numero">
        <p className="bdx-etiquette">{quoi}</p>
        <p className="bdx-num">{numero}</p>
        <p>{DATE.format(new Date(le))}</p>
      </div>
    </header>
  );
}

/** Chez qui, à quel numéro, où. */
function Adresse({ c, titre }: { c: Chez; titre: string }) {
  const { consigne, note } = surLEtiquette(c);
  return (
    <section className="bdx-destinataire">
      <p className="bdx-etiquette">{titre}</p>
      <p className="bdx-dest-nom">{c.nom}</p>
      <p className="bdx-dest-tel">{telephoneLisible(c.telephone)}</p>
      {c.commande_par ? <p className="bdx-commande-par">Commandé par {c.commande_par.nom}, {telephoneLisible(c.commande_par.telephone)}</p> : null}
      <p className="bdx-adresse">
        {c.ligne1}{c.ligne2 ? <><br />{c.ligne2}</> : null}
        <br />
        <b>{[c.code_postal, c.ville].filter(Boolean).join(" ")}</b>
        {/* « Kairouan — Kairouan » : la ville qui porte le nom de son gouvernorat ne le répète pas. */}
        {c.gouvernorat && pareil(c.gouvernorat) !== pareil(c.ville ?? "") ? <> — {c.gouvernorat}</> : null}
      </p>
      {/* Une seule consigne (alpha, Mourad N075) : celle de la boutique remplace la note du client, dont elle est partie. */}
      {consigne ? <p className="bdx-note bdx-consigne"><b>Pour le livreur :</b> {consigne}</p>
        : note ? <p className="bdx-note">« {note} »</p> : null}
    </section>
  );
}

/* ============================================================================
   LES BORDEREAUX DE LIVRAISON (B5, en attendant les transporteurs branchés)
   — deux par feuille A4, à découper et coller sur le colis : qui expédie,
   qui reçoit (le téléphone en grand : le livreur appelle), le numéro de la
   commande, ce que contient le colis, et le montant à encaisser.

   /gestion/<boutique>/bordereaux?etape=a_preparer  — toutes les commandes
   confirmées ; ?n=MAY-2026-00001&n=…  — celles-là ; ?reprise=MAY-2026-00001 —
   le livreur va y reprendre une pièce, sans rien livrer (…_reprise).
   ========================================================================== */
export default async function Bordereaux({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ n?: string | string[]; reprise?: string; etape?: string; vue?: string; lieu?: string; livreur?: string }>;
}) {
  const [{ slug }, q] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const seule = /^[A-Z0-9-]{3,40}$/.test(q.reprise ?? "") ? q.reprise! : null;
  const numeros = seule ? [seule] : q.n ? (Array.isArray(q.n) ? q.n : [q.n]).filter((n) => /^[A-Z0-9-]{3,40}$/.test(n)).slice(0, 200) : null;
  const ici = /^[0-9a-f-]{36}$/.test(q.lieu ?? "") ? q.lieu! : null;
  const etape = numeros?.length ? null : q.etape === "expediees" ? "expediees" : "a_preparer";

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_bordereaux", {
    p_boutique_id: boutique.boutique_id, p_numeros: numeros?.length ? numeros : null, p_etape: etape, p_lieu: ici,
  });
  if (error) throw new Error(`Bordereaux illisibles : ${error.message}`);
  const lus = data as Donnees;
  // Annulée ou refusée depuis que cette adresse a été ouverte : rien à porter, et surtout rien à demander au client (alpha, Nadia N108).
  const arretees = lus.commandes.filter(plusAPorter);
  lus.commandes = lus.commandes.filter((c) => !plusAPorter(c));
  if (seule) Object.assign(lus, { commandes: [], retraits: 0, a_retirer: null, a_envoyer: null });
  // Les pièces à reprendre chez des clients : avec les colis à porter, le même livreur y passe.
  const { data: lr } = seule || !numeros?.length
    ? await sb.rpc("gestion_reprises", { p_boutique_id: boutique.boutique_id, p_numero: seule, p_lieu: ici })
    : { data: null };
  const toutesReprises = (lr ?? []) as Reprise[];
  // En route, chaque livreur a sa tournée : ses colis à lui, pas ceux du voisin.
  const livreurs = [...new Set(lus.commandes.map((c) => (c.transporteur ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const livreur = q.vue === "tournee" && livreurs.includes(q.livreur ?? "") ? q.livreur! : null;
  const choisies = livreur ? lus.commandes.filter((c) => (c.transporteur ?? "").trim() === livreur) : lus.commandes;
  // Ce qui n'est pas prêt n'est pas de la tournée : elle annonçait huit colis et leur total, la liste en remettait sept.
  const { prets, attendent } = pretsAPartir(choisies);
  const d: Donnees = { ...lus, commandes: q.vue === "tournee" ? prets : choisies };
  const exp = d.expediteur;
  const n = d.commandes.length;
  // En route, leurs bordereaux sont déjà imprimés : il ne reste que le message au livreur, et pas la tournée d'un seul transporteur.
  const reprises = q.vue === "liste" || (etape === "expediees" && q.vue !== "tournee") || livreur ? [] : toutesReprises;
  const nR = reprises.length;
  // Les échanges parmi ces colis : la pièce que le livreur doit reprendre, écrite sur le colis (…_echange_contre).
  const { data: ech } = n ? await sb.rpc("gestion_echanges", { p_boutique_id: boutique.boutique_id, p_numeros: d.commandes.map((c) => c.numero) }) : { data: null };
  const echanges = (ech ?? {}) as Record<string, EchangeLu>;
  const retour = numeros?.length === 1 ? `/gestion/${slug}/commandes/${numeros[0]}` : `/gestion/${slug}?etape=${etape ?? "a_preparer"}${ici ? `&lieu=${ici}` : ""}`;
  // La liste de préparation : tout ce qu'il faut sortir des étagères pour ces colis, regroupé par
  // article (joué le 30/11 : cinq colis, cinq bordereaux à lire pour remplir un carton).
  const liste = q.vue === "liste";
  // La tournée en message : les mêmes colis, pour qui n'a pas d'imprimante (lib/gestion/tournee.ts).
  const tournee = q.vue === "tournee";
  // Avant d'imprimer : ce que les clients ont écrit, et les cadeaux dont l'étiquette ne dit rien (alpha, Nadia N106).
  const aRelire = liste || tournee ? [] : notesARelire(d.commandes);
  const cadeaux = liste || tournee ? [] : d.commandes.filter((c) => c.cadeau);
  const peutOter = CONSIGNER.includes(boutique.role);
  const suite = new URLSearchParams([...(numeros ?? []).map((x) => ["n", x]), ...(etape ? [["etape", etape]] : []), ...(ici ? [["lieu", ici]] : [])]).toString();
  const vueLue = liste ? "liste" : tournee ? "tournee" : "bordereaux";
  const messages = tournee ? messagesTournee(exp.nom, [...d.commandes.map((c) => {
    const aReprendre = (echanges[c.numero]?.rendues ?? []).filter((p) => p.attendue);
    return { ...c, echange: c.numero in echanges, a_reprendre: aReprendre.length ? piecesEnClair(aReprendre) : null, a_rendre: aRemettre(echanges[c.numero]) };
  }), ...reprises.map(repriseEnTournee)]) : [];
  const aRapporter = d.commandes.reduce((t, c) => t + sommeDue(c) - aRemettre(echanges[c.numero]), 0);
  const adresse = (vue: string, lieu = ici, l: string | null = livreur) => {
    const p = new URLSearchParams();
    if (seule) p.set("reprise", seule);
    else for (const x of numeros ?? []) p.append("n", x);
    if (!numeros?.length && etape) p.set("etape", etape);
    if (vue !== "bordereaux") p.set("vue", vue);
    if (vue === "tournee" && l) p.set("livreur", l);
    if (lieu) p.set("lieu", lieu);
    return `/gestion/${slug}/bordereaux?${p}`;
  };
  // Un seul lieu regardé : ce qui sort de SES étagères. Une pièce prise ailleurs est à l'autre magasin de la sortir.
  const nomIci = d.lieux?.find((l) => l.id === ici)?.nom ?? boutique.lieu ?? null;
  const aSortir = [...d.commandes, ...(liste ? d.a_retirer ?? [] : [])].flatMap((c) => c.lignes.map((l) => ({ ...l, numero: c.numero })))
    .map((l) => (nomIci && l.prises ? { ...l, quantite: l.prises.filter((p) => p.lieu === nomIci).reduce((n, p) => n + p.quantite, 0), prises: l.prises.filter((p) => p.lieu === nomIci) } : l))
    .filter((l) => l.quantite > 0);
  const aEnvoyer = d.a_envoyer ?? [];
  const nRetraits = liste ? d.a_retirer?.length ?? 0 : 0;
  const nCommandes = n + nRetraits;
  const articles = [...aSortir
    .reduce((m, l) => {
      const cle = `${l.reference ?? ""}|${l.produit}|${l.declinaison ?? ""}`;
      const a = m.get(cle) ?? { produit: l.produit, declinaison: l.declinaison, reference: l.reference, quantite: 0, colis: [] as string[], prises: [] as Prise[] };
      a.quantite += l.quantite;
      a.prises = sommePrises([a.prises, l.prises]);
      a.colis.push(l.quantite > 1 ? `${l.numero} (×${l.quantite})` : l.numero);
      return m.set(cle, a);
    }, new Map<string, { produit: string; declinaison: string | null; reference: string | null; quantite: number; colis: string[]; prises: Prise[] }>()).values()]
    .sort((a, b) => a.produit.localeCompare(b.produit, "fr"));
  const pieces = articles.reduce((t, a) => t + a.quantite, 0);
  // Les codes-barres des références à préparer : scanner une pièce la compte.
  const { data: lusCodes } = liste && articles.length
    ? await sb.from("variantes").select("sku, code_barres").eq("boutique_id", boutique.boutique_id)
        .in("sku", articles.map((a) => a.reference).filter((r): r is string => Boolean(r))).not("code_barres", "is", null)
    : { data: null };
  const codeDeRef = new Map(((lusCodes ?? []) as { sku: string; code_barres: string }[]).map((x) => [x.sku.toUpperCase(), x.code_barres]));

  return (
    <>
      <div className="bdx-ecran">
        <EnTetePage
          avant={<Link href={retour}><Icone nom="retour" taille={14} /> {numeros?.length === 1 ? numeros[0] : "Commandes"}</Link>}
          titre={liste ? "Liste de préparation" : tournee ? "Tournée du livreur" : titreBordereaux(n, nR)}
          description={
            <>
              {nCommandes === 0 && nR
                ? tournee ? "Qui, où, à quel numéro et quoi reprendre : le message part sur WhatsApp, sans rien imprimer."
                  : `À donner au livreur : ce qu'il reprend chez le client, et ce qu'il lui remet. Rien à livrer.`
                : nCommandes === 0
                ? tournee ? (attendent.length ? "Aucun colis n'est prêt à partir : pas de tournée à envoyer." : "Aucune commande à livrer : pas de tournée à envoyer.") : "Aucune commande à livrer : rien à imprimer."
                : liste
                  ? `Tout ce qu'il faut sortir des étagères${nomIci ? ` de ${nomIci}` : ""} pour ${nRetraits ? `${nCommandes} commande${nCommandes > 1 ? "s" : ""}, dont ${nRetraits} à retirer au magasin` : `${n} colis`}, article par article. Cochez au fur et à mesure, ou imprimez-la.`
                  : tournee
                    ? "Qui, où, à quel numéro et combien encaisser : le message part sur WhatsApp, ou s'imprime."
                    : "Deux par feuille A4, à découper et coller sur le colis. Dans la boîte d'impression, «\u00a0Enregistrer en PDF\u00a0» en fait un fichier."}
              {d.retraits > 0 && !nRetraits
                ? ` ${d.retraits} commande${d.retraits > 1 ? "s" : ""} à retirer en magasin : pas de bordereau, elle${d.retraits > 1 ? "s" : ""} attend${d.retraits > 1 ? "ent" : ""} au comptoir.`
                : ""}
            </>
          }
          actions={nCommandes + nR + attendent.length > 0 ? (
            <>
              <nav className="segments bdx-vues" aria-label="Ce qu'on prépare">
                <Link href={adresse("bordereaux")} aria-current={vueLue === "bordereaux" ? "page" : undefined}>{choisies.length + nR > 1 ? "Bordereaux" : "Bordereau"}</Link>
                {choisies.length > 1 || d.a_retirer?.length ? <Link href={adresse("liste")} aria-current={liste ? "page" : undefined}>Liste de préparation</Link> : null}
                {choisies.length + nR > 0 ? <Link href={adresse("tournee")} aria-current={tournee ? "page" : undefined}>Pour le livreur</Link> : null}
              </nav>
              {n + nR === 0 && !liste ? null : <BoutonImprimer libelle={liste ? "Imprimer la liste" : tournee ? "Imprimer la tournée" : n + nR === 1 ? "Imprimer le bordereau" : `Imprimer les ${n + nR} bordereaux`} />}
            </>
          ) : null}
        />
      </div>

      {/* Plusieurs lieux : chacun imprime ce qui part de chez lui. */}
      {d.lieux?.length && !numeros?.length ? (
        <nav className="bo-filtre-moi bdx-ecran" aria-label="Par lieu">
          <Link href={adresse(vueLue, null)} className="ui-puce" aria-pressed={!ici}>Tous les lieux</Link>
          {d.lieux.map((l) => <Link key={l.id} href={adresse(vueLue, l.id)} className="ui-puce" aria-pressed={ici === l.id}><Icone nom="lieu" taille={14} /> {l.nom}</Link>)}
        </nav>
      ) : null}

      {/* Promises à un autre magasin : elles sortent d'ici aussi, pour y être envoyées. */}
      {aEnvoyer.length && !tournee ? (
        <section className="carte bdx-envois" aria-labelledby="t-a-envoyer">
          <h2 id="t-a-envoyer" className="carte-titre-icone"><Icone nom="echange" /> À envoyer à un autre magasin</h2>
          <ul className="em-liste" role="list">
            {aEnvoyer.map((a) => (
              <li key={`${a.numero}-${a.variante_id}`}>
                <span className="em-ligne">
                  <b className="em-qte tabular-nums">{a.quantite} ×</b>
                  <span className="em-quoi"><span><b>{a.nom}</b>{a.libelle ? ` · ${a.libelle}` : ""}</span><span className="discret">{a.sku ? <span className="em-ref">{a.sku}</span> : null}{a.sku ? " · " : ""}pour {a.numero}, à {a.vers}</span></span>
                </span>
              </li>
            ))}
          </ul>
          <Link className="btn btn-second btn-petit bdx-ecran" href={`/gestion/${slug}/stock/envois${ici ? `?lieu=${ici}` : ""}`}><Icone nom="echange" taille={14} /> Noter l&apos;envoi</Link>
        </section>
      ) : null}

      {arretees.length ? (
        <section className="carte bdx-attendent bdx-ecran" aria-labelledby="t-arretees">
          <h2 id="t-arretees" className="carte-titre-icone"><Icone nom="croix" /> {arretees.length === 1 ? "1 commande n'est plus à livrer" : `${enNombre(arretees.length)} commandes ne sont plus à livrer`}</h2>
          <ul role="list">
            {arretees.map((c) => <li key={c.numero}><Link className="lien" href={`/gestion/${slug}/commandes/${c.numero}`}>{c.numero}</Link>, {c.nom} : {c.statut === "annulee" ? "annulée" : "refusée à la livraison"}</li>)}
          </ul>
        </section>
      ) : null}

      {/* Pas prêts : nommés, avec ce qui leur manque, pour qu'on ne les croie pas oubliés. */}
      {attendent.length && !liste ? (
        <section className="carte bdx-attendent bdx-ecran" aria-labelledby="t-attendent">
          <h2 id="t-attendent" className="carte-titre-icone"><Icone nom="horloge" /> {attendent.length === 1 ? "1 colis n'est pas prêt à partir" : `${enNombre(attendent.length)} colis ne sont pas prêts à partir`}</h2>
          <ul role="list">
            {attendent.map((c) => <li key={c.numero}><Link className="lien" href={`/gestion/${slug}/commandes/${c.numero}`}>{c.numero}</Link>, {c.nom} : {ceQuiManque(c)}</li>)}
          </ul>
          <p className="discret">
            {tournee ? `Le message et le total à rapporter ne ${attendent.length > 1 ? "les" : "le"} comptent pas.`
              : attendent.length > 1 ? "Leur bordereau est plus bas : à coller quand tout est là." : "Son bordereau est plus bas : à coller quand tout est là."}
          </p>
        </section>
      ) : null}

      {cadeaux.length ? (
        <section className="carte bdx-relire bdx-ecran" aria-labelledby="t-cadeaux">
          <h2 id="t-cadeaux" className="carte-titre-icone"><Icone nom="cadeau" /> {cadeaux.length === 1 ? "1 cadeau" : `${enNombre(cadeaux.length)} cadeaux`}</h2>
          <p className="discret">
            {cadeaux.length === 1 ? "Son étiquette ne dit" : "Leur étiquette ne dit"} ni le prix, ni ce qu&apos;il y a dans le colis.{" "}
            {cadeaux.some((c) => pourquoiRien(c) === null) ? <>Le livreur lit le montant dans <Link className="lien" href={adresse("tournee")}>sa tournée</Link>{"\u00a0"}: envoyez-la, ou imprimez-la.</> : null}
          </p>
          <ul role="list">
            {cadeaux.map((c) => (
              <li key={c.numero}>
                <span><Link className="lien" href={`/gestion/${slug}/commandes/${c.numero}`}>{c.numero}</Link>, {c.nom}</span>
                <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/commandes/${c.numero}/recu?prix=non`}><Icone nom="fichier" taille={14} /> Papier sans prix</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {aRelire.length ? (
        <section className="carte bdx-relire bdx-ecran" aria-labelledby="t-notes">
          <h2 id="t-notes" className="carte-titre-icone"><Icone nom="message" /> {aRelire.length === 1 ? "Un client vous a écrit" : `${enNombre(aRelire.length)} clients vous ont écrit`}</h2>
          <p className="discret">{aRelire.length === 1 ? "Sa note s'imprime sur l'étiquette, et qui reçoit le colis la lit. Gardez-la pour vous si elle n'est pas pour le livreur."
            : "Leur note s'imprime sur l'étiquette, et qui reçoit le colis la lit. Gardez pour vous celle qui n'est pas pour le livreur."}</p>
          <ul role="list">
            {aRelire.map((c) => {
              const imprimee = c.note_au_livreur !== false;
              return (
                <li key={c.numero}>
                  <span>
                    <Link className="lien" href={`/gestion/${slug}/commandes/${c.numero}`}>{c.numero}</Link>, {quiEcrit(c)} : {`«\u00a0${c.note_client}\u00a0»`}
                    {imprimee ? null : <b> Pas imprimée.</b>}
                  </span>
                  {peutOter ? (
                    <form action={`/gestion/${slug}/commandes/${c.numero}/action`} method="post">
                      <input type="hidden" name="action" value="note-livreur" />
                      <input type="hidden" name="au_livreur" value={imprimee ? "non" : "oui"} />
                      <input type="hidden" name="bordereaux" value={suite} />
                      <button type="submit" className="btn btn-second btn-petit">{imprimee ? "Ne pas l'imprimer" : "L'imprimer"}<span className="sr-only"> : {c.numero}</span></button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {tournee && livreurs.length > 1 ? (
        <nav className="bo-filtre-moi bdx-ecran" aria-label="Par livreur">
          <Link href={adresse("tournee", ici, null)} className="ui-puce" aria-pressed={!livreur}>Tous</Link>
          {livreurs.map((l) => <Link key={l} href={adresse("tournee", ici, l)} className="ui-puce" aria-pressed={livreur === l}><Icone nom="camion" taille={14} /> {l}</Link>)}
        </nav>
      ) : null}

      {tournee ? (
        n + nR > 0 ? (
          <section className="carte bdx-tournee" aria-label="Tournée du livreur">
            <p className="bdx-liste-tete discret">
              {[n ? `${n} colis` : null, nR ? `${nR} reprise${nR > 1 ? "s" : ""}` : null].filter(Boolean).join(" et ")} · {aRapporter > 0 ? <><Prix millimes={aRapporter} /> à rapporter</> : aRapporter < 0 ? <><Prix millimes={-aRapporter} /> à rendre aux clients</> : "rien à encaisser"}
              {messages.length > 1 ? ` · ${messages.length} messages, à envoyer l'un après l'autre` : ""}
            </p>
            {messages.map((m, i) => (
              <div key={i} className="bdx-message">
                <div className="bdx-message-gestes">
                  <a className="btn btn-primaire" href={lienTournee(m)} target="_blank" rel="noopener">
                    <Icone nom="message" /> {messages.length > 1 ? `Envoyer le message ${i + 1}` : "Envoyer sur WhatsApp"}
                  </a>
                  <BoutonCopier texte={m} libelle="Copier le texte" classe="btn btn-second" />
                </div>
                <p className="bdx-message-texte">{m}</p>
              </div>
            ))}
            <p className="discret">WhatsApp vous demande à qui l&apos;envoyer : choisissez votre livreur. Le nom et l&apos;adresse de vos clients ne vont qu&apos;à la personne que vous choisissez.</p>
          </section>
        ) : null
      ) : liste && !nCommandes ? null : liste ? (
        <section className="carte bdx-liste" aria-label="Liste de préparation">
          {/* À l'impression, l'en-tête de l'écran disparaît : la feuille garde son titre. */}
          <h2 className="bdx-liste-imprime">Liste de préparation{nomIci ? `, ${nomIci}` : ""} : {nRetraits ? `${nCommandes} commandes` : `${n} colis`}</h2>
          <p className="bdx-liste-tete discret">{pieces} pièce{pieces > 1 ? "s" : ""} · {articles.length} article{articles.length > 1 ? "s" : ""} · {nRetraits ? `${nCommandes} commande${nCommandes > 1 ? "s" : ""}` : `${n} colis`}</p>
          <ListePreparation base={`/gestion/${slug}`} articles={articles.map((a) => ({
            cle: `${a.reference}|${a.produit}|${a.declinaison}`, produit: a.produit, declinaison: a.declinaison,
            reference: a.reference, quantite: a.quantite, colis: a.colis, ouPrendre: ouPrendre(a.prises), code: a.reference ? codeDeRef.get(a.reference.toUpperCase()) ?? null : null,
          }))} />
        </section>
      ) : (

      <div className="bdx-feuilles">
        {d.commandes.map((c) => {
          const pieces = c.lignes.reduce((s, l) => s + l.quantite, 0);
          const echange = echanges[c.numero] as EchangeLu | undefined;
          const aReprendre = (echange?.rendues ?? []).filter((p) => p.attendue);
          // « Déjà payé » seulement si l'argent est reçu : un paiement en ligne non abouti reste à encaisser.
          const pourquoi = pourquoiRien({ ...c, echange: echange !== undefined });
          const rien = pourquoi === "echange";
          const aEncaisser = pourquoi === null;
          const rendre = aRemettre(echange);
          // Un cadeau : qui le reçoit lit l'étiquette. La somme et le contenu sont sur la tournée du livreur.
          const taire = Boolean(c.cadeau);
          return (
            <article key={c.numero} className="bdx" aria-label={`Bordereau ${c.numero}`}>
              <Entete exp={exp} lieu={c.lieu} quoi={echange ? "Échange" : "Commande"} numero={c.numero} le={c.cree_le} />
              <Adresse c={c} titre="Destinataire" />

              <div className="bdx-bas">
                <section className="bdx-contenu">
                  <p className="bdx-etiquette">Contenu · {pieces} pièce{pieces > 1 ? "s" : ""}</p>
                  {taire ? <p>Cadeau</p> : null}
                  <ul>
                    {(taire ? [] : c.lignes).map((l, i) => (
                      <li key={i}>
                        <b>{l.quantite} ×</b> {l.produit}{l.declinaison ? ` — ${l.declinaison}` : ""}
                        {l.reference ? <span className="bdx-ref"> {l.reference}</span> : null}
                      </li>
                    ))}
                  </ul>
                  {aReprendre.length ? <p className="bdx-reprendre"><b>À reprendre au client :</b> {piecesEnClair(aReprendre)}. Sans elle, ne pas remettre le colis.</p> : null}
                </section>
                {taire && (rendre || aEncaisser) ? (
                  <section className="bdx-montant bdx-paye">
                    <p className="bdx-etiquette">Pour le livreur</p>
                    <p className="bdx-somme">Voir la tournée</p>
                    <p>Ce qu&apos;il y a à demander est sur votre feuille, à la commande <span className="whitespace-nowrap">{c.numero}</span>.</p>
                  </section>
                ) : (
                <section className={rendre || aEncaisser ? "bdx-montant" : "bdx-montant bdx-paye"}>
                  <p className="bdx-etiquette">{rendre ? "À rendre au client" : rien ? "Échange" : aEncaisser ? "À encaisser" : pourquoi === "plus_tard" ? "Réglé plus tard" : "Déjà payé"}</p>
                  <p className="bdx-somme">{rendre ? <Prix millimes={rendre} /> : aEncaisser ? <Prix millimes={c.total} /> : "Rien à encaisser"}</p>
                  <p>{rendre ? "Échange contre moins cher\u00a0: lui remettre cette somme, en espèces. Ne rien encaisser."
                    : rien ? (taire ? "Ne rien demander au client." : echange?.rendu && !sortiDe(echange.rendu) ? `Ne rien demander au client : l'écart, ${formatePrix(echange.rendu.montant_millimes)}, est déduit de ce qu'il devait à la boutique.` : echange?.rendu ? `Ne rien demander au client : la boutique lui rend ${formatePrix(sortiDe(echange.rendu))} ${RENDU_PAR[echange.rendu.mode] ?? ""}.` : "Ne rien demander au client.") : aEncaisser ? "En espèces, à la remise. Refus : ne rien encaisser." : c.reglement ? `Règlement ${parMoyen(c.reglement.moyen)}, à la boutique\u00a0: ne rien demander au client.` : "Payé en ligne : ne rien demander au client."}</p>
                </section>
                )}
              </div>

              {c.transporteur || c.suivi || c.zone ? (
                <footer className="bdx-pied">
                  {c.transporteur ? <span>Transporteur : <b>{c.transporteur}</b></span> : null}
                  {c.suivi ? <span>Suivi : <b>{c.suivi}</b></span> : null}
                  {c.zone ? <span>Zone : <b>{c.zone}</b></span> : null}
                </footer>
              ) : null}
            </article>
          );
        })}
        {reprises.map((r) => (
          <article key={`r-${r.numero}`} className="bdx" aria-label={`Reprise ${r.numero}`}>
            <Entete exp={exp} titre="À rapporter à" quoi="Reprise" numero={r.numero} le={r.cree_le} />
            <Adresse c={r} titre="Chez le client" />
            <div className="bdx-bas">
              <section className="bdx-contenu">
                <p className="bdx-etiquette">À reprendre</p>
                <ul>
                  {r.pieces.map((p) => (
                    <li key={p.ligne_id}><b>{p.quantite} ×</b> {p.nom}{p.libelle ? ` — ${p.libelle}` : ""}{p.sku ? <span className="bdx-ref"> {p.sku}</span> : null}</li>
                  ))}
                </ul>
                <p className="bdx-reprendre"><b>Rien à livrer.</b> {r.a_rendre_millimes ? "Sans la pièce, ne pas rendre l'argent." : "À rapporter à la boutique."}</p>
              </section>
              <section className={r.a_rendre_millimes ? "bdx-montant" : "bdx-montant bdx-paye"}>
                <p className="bdx-etiquette">{r.a_rendre_millimes ? "À rendre au client" : "Reprise"}</p>
                <p className="bdx-somme">{r.a_rendre_millimes ? <Prix millimes={r.a_rendre_millimes} /> : "Rien à encaisser"}</p>
                <p>{r.a_rendre_millimes ? "En espèces, contre la pièce. L'argent est confié au livreur à son départ." : "Ni argent à demander, ni argent à remettre."}</p>
              </section>
            </div>
          </article>
        ))}
      </div>
      )}
    </>
  );
}
