import type { Metadata } from "next";
import Link from "next/link";
import { Prix } from "@/components/Prix";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { ListePreparation } from "@/components/console/ListePreparation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { telephoneLisible } from "@/lib/gestion/libelles";
import type { ArticleAPrendre } from "@/lib/gestion/envois";
import { piecesEnClair, type EchangeLu } from "@/lib/gestion/echange";
import { ouPrendre, sommePrises, type ChoixLieu, type Prise } from "@/lib/gestion/lieux";
import { parMoyen, type ReglementConvenu } from "@/lib/reglement";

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
};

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

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

/* ============================================================================
   LES BORDEREAUX DE LIVRAISON (B5, en attendant les transporteurs branchés)
   — deux par feuille A4, à découper et coller sur le colis : qui expédie,
   qui reçoit (le téléphone en grand : le livreur appelle), le numéro de la
   commande, ce que contient le colis, et le montant à encaisser.

   /gestion/<boutique>/bordereaux?etape=a_preparer  — toutes les commandes
   confirmées ; ?n=MAY-2026-00001&n=…  — celles-là.
   ========================================================================== */
export default async function Bordereaux({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ n?: string | string[]; etape?: string; vue?: string; lieu?: string }>;
}) {
  const [{ slug }, q] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const numeros = q.n ? (Array.isArray(q.n) ? q.n : [q.n]).filter((n) => /^[A-Z0-9-]{3,40}$/.test(n)).slice(0, 200) : null;
  const ici = /^[0-9a-f-]{36}$/.test(q.lieu ?? "") ? q.lieu! : null;
  const etape = numeros?.length ? null : q.etape === "expediees" ? "expediees" : "a_preparer";

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_bordereaux", {
    p_boutique_id: boutique.boutique_id, p_numeros: numeros?.length ? numeros : null, p_etape: etape, p_lieu: ici,
  });
  if (error) throw new Error(`Bordereaux illisibles : ${error.message}`);
  const d = data as Donnees;
  const exp = d.expediteur;
  const n = d.commandes.length;
  // Les échanges parmi ces colis : la pièce que le livreur doit reprendre, écrite sur le colis (…_echange_contre).
  const { data: ech } = n ? await sb.rpc("gestion_echanges", { p_boutique_id: boutique.boutique_id, p_numeros: d.commandes.map((c) => c.numero) }) : { data: null };
  const echanges = (ech ?? {}) as Record<string, EchangeLu>;
  const retour = numeros?.length === 1 ? `/gestion/${slug}/commandes/${numeros[0]}` : `/gestion/${slug}?etape=a_preparer${ici ? `&lieu=${ici}` : ""}`;
  // La liste de préparation : tout ce qu'il faut sortir des étagères pour ces colis, regroupé par
  // article (joué le 30/11 : cinq colis, cinq bordereaux à lire pour remplir un carton).
  const liste = q.vue === "liste";
  const adresse = (vue: string, lieu = ici) => {
    const p = new URLSearchParams();
    for (const x of numeros ?? []) p.append("n", x);
    if (!numeros?.length && etape) p.set("etape", etape);
    if (vue === "liste") p.set("vue", "liste");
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
  // « Ben Arous » et « ben-arous » sont le même lieu : sans accents, tirets ni majuscules.
  const pareil = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-\s]+/g, " ").trim().toLowerCase();

  return (
    <>
      <div className="bdx-ecran">
        <EnTetePage
          avant={<Link href={retour}><Icone nom="retour" taille={14} /> {numeros?.length === 1 ? numeros[0] : "Commandes"}</Link>}
          titre={liste ? "Liste de préparation" : n === 1 ? "Bordereau de livraison" : `${n} bordereaux de livraison`}
          description={
            <>
              {nCommandes === 0
                ? "Aucune commande à livrer : rien à imprimer."
                : liste
                  ? `Tout ce qu'il faut sortir des étagères${nomIci ? ` de ${nomIci}` : ""} pour ${nRetraits ? `${nCommandes} commande${nCommandes > 1 ? "s" : ""}, dont ${nRetraits} à retirer au magasin` : `${n} colis`}, article par article. Cochez au fur et à mesure, ou imprimez-la.`
                  : "Deux par feuille A4, à découper et coller sur le colis. Dans la boîte d'impression, « Enregistrer en PDF » en fait un fichier."}
              {d.retraits > 0 && !nRetraits
                ? ` ${d.retraits} commande${d.retraits > 1 ? "s" : ""} à retirer en magasin : pas de bordereau, elle${d.retraits > 1 ? "s" : ""} attend${d.retraits > 1 ? "ent" : ""} au comptoir.`
                : ""}
            </>
          }
          actions={nCommandes > 0 ? (
            <>
              {n > 1 || d.a_retirer?.length ? (
                <nav className="segments bdx-vues" aria-label="Ce qu'on imprime">
                  <Link href={adresse("bordereaux")} aria-current={liste ? undefined : "page"}>Bordereaux</Link>
                  <Link href={adresse("liste")} aria-current={liste ? "page" : undefined}>Liste de préparation</Link>
                </nav>
              ) : null}
              {liste || n > 0 ? <BoutonImprimer libelle={liste ? "Imprimer la liste" : n === 1 ? "Imprimer le bordereau" : `Imprimer les ${n} bordereaux`} /> : null}
            </>
          ) : null}
        />
      </div>

      {/* Plusieurs lieux : chacun imprime ce qui part de chez lui. */}
      {d.lieux?.length && !numeros?.length ? (
        <nav className="bo-filtre-moi bdx-ecran" aria-label="Par lieu">
          <Link href={adresse(liste ? "liste" : "bordereaux", null)} className="ui-puce" aria-pressed={!ici}>Tous les lieux</Link>
          {d.lieux.map((l) => <Link key={l.id} href={adresse(liste ? "liste" : "bordereaux", l.id)} className="ui-puce" aria-pressed={ici === l.id}><Icone nom="lieu" taille={14} /> {l.nom}</Link>)}
        </nav>
      ) : null}

      {/* Promises à un autre magasin : elles sortent d'ici aussi, pour y être envoyées. */}
      {aEnvoyer.length ? (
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

      {liste && !nCommandes ? null : liste ? (
        <section className="carte bdx-liste" aria-label="Liste de préparation">
          {/* À l'impression, l'en-tête de l'écran disparaît : la feuille garde son titre. */}
          <h2 className="bdx-liste-imprime">Liste de préparation{nomIci ? `, ${nomIci}` : ""} : {nRetraits ? `${nCommandes} commandes` : `${n} colis`}</h2>
          <p className="bdx-liste-tete discret">{pieces} pièce{pieces > 1 ? "s" : ""} · {articles.length} article{articles.length > 1 ? "s" : ""} · {nRetraits ? `${nCommandes} commande${nCommandes > 1 ? "s" : ""}` : `${n} colis`}</p>
          <ListePreparation articles={articles.map((a) => ({
            cle: `${a.reference}|${a.produit}|${a.declinaison}`, produit: a.produit, declinaison: a.declinaison,
            reference: a.reference, quantite: a.quantite, colis: a.colis, ouPrendre: ouPrendre(a.prises), code: a.reference ? codeDeRef.get(a.reference.toUpperCase()) ?? null : null,
          }))} />
        </section>
      ) : (

      <div className="bdx-feuilles">
        {d.commandes.map((c) => {
          // « Déjà payé » seulement si l'argent est reçu : un paiement en ligne non abouti reste à encaisser.
          const aEncaisser = c.statut_paiement !== "paye" && !c.reglement;
          const pieces = c.lignes.reduce((s, l) => s + l.quantite, 0);
          const echange = echanges[c.numero] as EchangeLu | undefined;
          const aReprendre = (echange?.rendues ?? []).filter((p) => p.attendue);
          const rien = aEncaisser && echange !== undefined && c.total === 0;
          return (
            <article key={c.numero} className="bdx" aria-label={`Bordereau ${c.numero}`}>
              <header className="bdx-tete">
                <div className="bdx-expediteur">
                  <p className="bdx-etiquette">Expéditeur</p>
                  <p className="bdx-exp-nom">{exp.nom}</p>
                  {exp.raison_sociale && exp.raison_sociale !== exp.nom ? <p>{exp.raison_sociale}</p> : null}
                  {/* Le colis part d'un magasin : c'est là que le livreur le prend, et le rapporte s'il est refusé. */}
                  {c.lieu?.adresse ? <p>{c.lieu.nom}, {c.lieu.adresse}, {c.lieu.ville}</p> : exp.adresse ? <p>{exp.adresse}</p> : null}
                  {c.lieu?.telephone ?? exp.telephone ? <p>{telephoneLisible((c.lieu?.telephone ?? exp.telephone)!)}</p> : null}
                </div>
                <div className="bdx-numero">
                  <p className="bdx-etiquette">{echange ? "Échange" : "Commande"}</p>
                  <p className="bdx-num">{c.numero}</p>
                  <p>{DATE.format(new Date(c.cree_le))}</p>
                </div>
              </header>

              <section className="bdx-destinataire">
                <p className="bdx-etiquette">Destinataire</p>
                <p className="bdx-dest-nom">{c.nom}</p>
                <p className="bdx-dest-tel">{telephoneLisible(c.telephone)}</p>
                <p className="bdx-adresse">
                  {c.ligne1}{c.ligne2 ? <><br />{c.ligne2}</> : null}
                  <br />
                  <b>{[c.code_postal, c.ville].filter(Boolean).join(" ")}</b>
                  {/* « Kairouan — Kairouan » : la ville qui porte le nom de son gouvernorat ne le répète pas. */}
                  {c.gouvernorat && pareil(c.gouvernorat) !== pareil(c.ville ?? "") ? <> — {c.gouvernorat}</> : null}
                </p>
                {c.note_client ? <p className="bdx-note">« {c.note_client} »</p> : null}
              </section>

              <div className="bdx-bas">
                <section className="bdx-contenu">
                  <p className="bdx-etiquette">Contenu · {pieces} pièce{pieces > 1 ? "s" : ""}</p>
                  <ul>
                    {c.lignes.map((l, i) => (
                      <li key={i}>
                        <b>{l.quantite} ×</b> {l.produit}{l.declinaison ? ` — ${l.declinaison}` : ""}
                        {l.reference ? <span className="bdx-ref"> {l.reference}</span> : null}
                      </li>
                    ))}
                  </ul>
                  {aReprendre.length ? <p className="bdx-reprendre"><b>À reprendre au client :</b> {piecesEnClair(aReprendre)}. Sans elle, ne pas remettre le colis.</p> : null}
                </section>
                <section className={aEncaisser && !rien ? "bdx-montant" : "bdx-montant bdx-paye"}>
                  <p className="bdx-etiquette">{rien ? "Échange" : aEncaisser ? "À encaisser" : c.reglement && c.statut_paiement !== "paye" ? "Réglé plus tard" : "Déjà payé"}</p>
                  <p className="bdx-somme">{aEncaisser && !rien ? <Prix millimes={c.total} /> : "Rien à encaisser"}</p>
                  <p>{rien ? "Même prix : ne rien demander au client." : aEncaisser ? "En espèces, à la remise. Refus : ne rien encaisser." : c.reglement ? `Règlement ${parMoyen(c.reglement.moyen)}, à la boutique\u00a0: ne rien demander au client.` : "Payé en ligne : ne rien demander au client."}</p>
                </section>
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
      </div>
      )}
    </>
  );
}
