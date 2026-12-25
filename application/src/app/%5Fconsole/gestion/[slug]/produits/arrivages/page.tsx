import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { AllumerOption, fermesDe } from "@/components/console/AllumerOption";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { jourArrivage, joursAvant, type Arrivage, type EcranArrivages } from "@/lib/gestion/arrivages";
import { quand } from "@/lib/gestion/libelles";
import { Prix } from "@/components/Prix";
import { boutiqueSansTva, ditCorrection, etatAchats, montantAchat, sansCompter, ventesHt, type AchatsArrivages } from "@/lib/gestion/achats";
import { NavStock } from "@/components/console/NavStock";
import { lieuxActifs, lieuxDe, type Lieu } from "@/lib/gestion/stock";
import { lieuxDuMembre } from "@/lib/gestion/roles";
import { nomsEquipe } from "@/lib/gestion/noms";
import { ReceptionArrivage } from "@/components/console/ReceptionArrivage";
import { CorrigePrixArrivage } from "@/components/console/CorrigePrixArrivage";

export const metadata: Metadata = { title: "Arrivages" };

/* ============================================================================
   LES ARRIVAGES ANNONCÉS — Catalogue → Arrivages : le conteneur commandé au
   fournisseur, avant qu'il n'arrive. Son nom, sa date prévue, ce qu'il
   apporte. Avec le réglage « Précommandes sur arrivage », ses déclinaisons
   épuisées se précommandent sur la vitrine, dans la limite de ce qu'il
   apporte ; la commande attend, elle ne part pas.

   À la réception (les quantités vraiment reçues, celles annoncées d'abord),
   tout passe au journal du stock et les précommandes sont servies d'abord,
   dans l'ordre des commandes : elles passent « À préparer ». Un arrivage
   qui ne viendra pas s'annule ; ce qui y était précommandé attend le
   prochain stock, l'équipe prévient les clients.

   Propriétaire, administrateur, préparation ; la base revérifie
   (…_precommandes.sql, migration 88).
   ========================================================================== */

export default async function Arrivages({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const catalogue = `/gestion/${slug}/produits`;
  if (!PEUT_STOCKER.includes(boutique.role)) redirect(`${catalogue}?reserve=arrivages`);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_arrivages", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Arrivages illisibles : ${error.message}`);
  const ecran = data as EcranArrivages;
  const fermes = ecran.actif ? {} : await fermesDe(sb, boutique.boutique_id);
  // Le suivi des achats (réglage achats.suivi) : fournisseur, montant et reliquat de chaque arrivage.
  const etat = await etatAchats(sb, boutique.boutique_id);
  const [{ data: lusAchats }, { data: lusCouts }, horsTva, ventes] = etat.lisible
    ? await Promise.all([sb.rpc("gestion_arrivages_achats", { p_boutique_id: boutique.boutique_id }), sb.rpc("gestion_couts", { p_boutique_id: boutique.boutique_id }), boutiqueSansTva(sb, boutique.boutique_id), ventesHt(sb, boutique.boutique_id)])
    : [{ data: null }, { data: null }, false, {}];
  const couts = (lusCouts ?? {}) as Record<string, number | null>;
  const achats = lusAchats as AchatsArrivages | null;
  // Plusieurs lieux de stock (réglage stock.lieux) : la réception dit où entrent les pièces.
  const lieux = lieuxDuMembre(boutique, await lieuxDe(sb, boutique.boutique_id));
  const membre = await nomsEquipe(boutique.boutique_id);
  const base = `${catalogue}/arrivages`;
  const action = `${base}/action`;
  const attendus = ecran.arrivages.filter((a) => a.statut === "attendu");
  const passes = ecran.arrivages.filter((a) => a.statut !== "attendu");
  const maintenant = new Date();

  return (
    <>
      <EnTetePage
        avant={<Link href={catalogue}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Arrivages"
        description={`Le conteneur commandé, avant qu'il n'arrive : ce qu'il apporte et quand.${ecran.actif ? " Ses pièces épuisées se précommandent sur la vitrine ; à la réception, les précommandes sont servies d'abord." : " À la réception, il ne reste qu'à pointer."}`}
        actions={<>
          {achats ? <Link href={`${catalogue}/fournisseurs`} className="btn btn-second"><Icone nom="equipe" /> Fournisseurs</Link> : null}
          <Link href={`${base}/nouveau`} className="btn btn-primaire"><Icone nom="calendrier" /> Annoncer un arrivage</Link>
        </>}
      />
      <div className="pile">
        <NavStock slug={slug} actif="arrivages" lieux={await lieuxActifs(sb, boutique.boutique_id)} plusieurs={boutique.plusieurs_lieux} />
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {!ecran.actif ? (
          <p className="message ar-coupe">
            La vitrine ne propose pas de précommander ces arrivages : ils servent à préparer la réception.{" "}
            <AllumerOption slug={slug} role={boutique.role} fermes={fermes} droit="catalogue.precommandes" reglages="vitrine" texte="Allumer « Précommandes sur arrivage »" />
          </p>
        ) : null}
        {ecran.en_attente > 0 ? (
          <p className="message ar-attente">
            <span>
              <b>{ecran.en_attente}</b> commande{ecran.en_attente > 1 ? "s attendent" : " attend"} un arrivage.{" "}
              <Link href={`/gestion/${slug}?etape=precommandes`}>Voir les précommandes</Link>
            </span>
          </p>
        ) : null}

        <section aria-labelledby="t-attendus" className="pm-section">
          <h2 id="t-attendus" className="pm-titre">Attendus <span className="compte-onglet">{attendus.length}</span></h2>
          {attendus.length === 0 ? (
            <div className="vide bo-vide">
              <span className="vide-icone"><Icone nom="calendrier" taille={20} /></span>
              <strong>Aucun arrivage annoncé</strong>
              <p>Annoncez le prochain conteneur : {ecran.actif ? "ses pièces épuisées se précommandent dès l'annonce, " : ""}la réception sera prête à remplir.</p>
            </div>
          ) : (
            <ul className="pm-liste ar-liste" role="list">
              {attendus.map((a) => <CarteArrivage key={a.id} a={a} base={base} action={action} maintenant={maintenant} achat={achats?.arrivages[a.id]} horsTva={horsTva} lieux={lieux} suivi={etat.actif} couts={couts} ventes={ventes} membre={membre} precommandes={ecran.actif} />)}
            </ul>
          )}
        </section>

        {passes.length > 0 ? (
          <section aria-labelledby="t-passes" className="pm-section">
            <h2 id="t-passes" className="pm-titre">Reçus et annulés, ces 60 derniers jours <span className="compte-onglet">{passes.length}</span></h2>
            <ul className="pm-liste ar-liste" role="list">
              {passes.map((a) => <CarteArrivage key={a.id} a={a} base={base} action={action} maintenant={maintenant} achat={achats?.arrivages[a.id]} horsTva={horsTva} lieux={lieux} suivi={etat.actif} couts={couts} ventes={ventes} membre={membre} precommandes={ecran.actif} />)}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

/** Un arrivage : sa date, ce qu'il apporte, ce qui en est précommandé, ses gestes. */
function CarteArrivage({ a, base, action, maintenant, achat, horsTva, lieux, suivi, couts, ventes, membre, precommandes }: {
  /** La vitrine propose de précommander : sinon, rien n'en parle. */
  precommandes: boolean;
  lieux: Lieu[];
  /** Le suivi des achats est allumé : ce qui manque à la réception reste attendu. */
  suivi: boolean;
  /** Le prix d'achat connu de chaque version. */
  couts: Record<string, number | null>;
  /** Le prix de vente hors taxe de chaque version : un prix d'achat au-dessus surprend. */
  ventes: Record<string, number>;
  /** Le nom de qui a corrigé un prix. */
  membre: (qui: string) => string;
  a: Arrivage; base: string; action: string; maintenant: Date;
  /** Avec le suivi des achats : son fournisseur, ses prix d'achat, son reliquat. */
  achat?: AchatsArrivages["arrivages"][string];
  horsTva: boolean;
}) {
  const { montant, sans_prix } = montantAchat(a.lignes.map((l) => ({ quantite: l.quantite, prix: achat?.prix[l.variante_id] })));
  const attendu = a.statut === "attendu";
  const dans = joursAvant(a.date_prevue, maintenant);
  const pieces = a.lignes.reduce((s, l) => s + l.quantite, 0);
  const precommandees = a.lignes.reduce((s, l) => s + l.precommandees, 0);
  const etat = !attendu
    ? a.statut === "recu" ? `Reçu ${a.recu_le ? quand(a.recu_le, maintenant) : ""}` : "Annulé"
    : dans > 1 ? `Dans ${dans} jours` : dans === 1 ? "Demain" : dans === 0 ? "Aujourd'hui" : `En retard de ${-dans} jour${dans < -1 ? "s" : ""}`;
  // Ce qui est entré en stock : seul un prix qui a servi se corrige.
  const entrees = a.lignes.flatMap((l) => (achat?.recues?.[l.variante_id] ? [{ ...l, recue: achat.recues[l.variante_id] }] : []));
  const corrections = achat?.corrections ?? [];
  const nomDe = (id: string) => { const l = a.lignes.find((x) => x.variante_id === id); return l ? [l.produit, l.libelle ?? l.sku].filter(Boolean).join(", ") : "Un article"; };
  return (
    <li className="carte pm-carte ar-carte" data-etat={attendu ? (dans < 0 ? "retard" : "attendu") : a.statut} id={`arrivage-${a.id}`}>
      <div className="pm-tete">
        <h3 className="ar-nom">{a.nom}</h3>
        <span className={attendu ? (dans < 0 ? "ui-etat ui-etat-point ui-etat-ambre" : "ui-etat ui-etat-point ui-etat-bleu") : a.statut === "recu" ? "ui-etat ui-etat-point ui-etat-vert" : "ui-etat"}>{etat}</span>
      </div>
      <p className="ar-date"><Icone nom="calendrier" taille={15} /> Prévu le {jourArrivage(a.date_prevue)}</p>
      {achat && (achat.fournisseur || montant > 0 || achat.reliquat_de_nom) ? (
        <p className="ar-achat">
          {achat.fournisseur ? <span><Icone nom="equipe" taille={14} /> {achat.fournisseur}</span> : null}
          {montant > 0 ? <span>Commande de <Prix millimes={montant} />{horsTva ? "" : " HT"} au prix d&apos;achat{sans_prix ? `, ${sansCompter(sans_prix)}` : ""}</span> : null}
          {achat.reliquat_de_nom ? <span className="ar-reliquat">Reliquat de « {achat.reliquat_de_nom} »</span> : null}
        </p>
      ) : null}
      {achat?.reliquat ? (
        <p className="message ar-reliquat-msg">
          <span>
            Reçu en partie : <b className="tabular-nums">{achat.reliquat.pieces}</b> pièce{achat.reliquat.pieces > 1 ? "s" : ""} manquai{achat.reliquat.pieces > 1 ? "ent" : "t"}.{" "}
            {achat.reliquat.statut === "attendu"
              ? <><a href={`#arrivage-${achat.reliquat.id}`}>« {achat.reliquat.nom} »</a> {achat.reliquat.pieces > 1 ? "les attend" : "l'attend"} encore.</>
              : <>« {achat.reliquat.nom} » : {achat.reliquat.statut === "recu" ? "reçu depuis" : "annulé"}.</>}
          </span>
        </p>
      ) : null}
      {corrections.length ? (
        <ul className="ar-corrections" role="list" aria-label="Prix corrigés">
          {corrections.map((c, i) => (
            <li key={i}><Icone nom="crayon" taille={13} /> <span>{nomDe(c.variante_id)} : {ditCorrection(c.avant, c.apres)} <span className="discret">· corrigé {quand(c.le, maintenant)}{c.par ? ` par ${membre(c.par)}` : ""}</span></span></li>
          ))}
        </ul>
      ) : null}
      {a.note ? <p className="pm-conditions">{a.note}</p> : null}
      <ul className="ar-lignes" role="list" aria-label="Ce qu'il apporte">
        {a.lignes.map((l) => (
          <li key={l.variante_id} className="ar-ligne">
            <span className="ar-quoi">
              <b>{l.produit}</b>
              <span className="discret">{[l.libelle, l.sku].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="ar-chiffres tabular-nums">
              <span>{l.quantite} {attendu ? "attendue" : "annoncée"}{l.quantite > 1 ? "s" : ""}</span>
              {l.precommandees > 0 ? <span className="ar-pre">{l.precommandees} précommandée{l.precommandees > 1 ? "s" : ""}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <div className="pm-chiffres">
        <p>
          <span className="ligne-points">
            <span><b className="tabular-nums">{pieces}</b> pièce{pieces > 1 ? "s" : ""}</span>
            {precommandees > 0 ? (
              <span><b className="tabular-nums">{precommandees}</b> précommandée{precommandees > 1 ? "s" : ""} par <b className="tabular-nums">{a.commandes}</b> commande{a.commandes > 1 ? "s" : ""}</span>
            ) : attendu && precommandes ? <span>Rien de précommandé pour le moment</span> : null}
          </span>
        </p>
      </div>

      {attendu ? (
        <div className="pm-gestes">
          <details className="pm-pli ar-pli">
            <summary className="btn btn-primaire"><Icone nom="colis" taille={15} /> Réceptionner</summary>
            <ReceptionArrivage action={action} arrivageId={a.id} lignes={a.lignes} lieux={lieux} reliquat={suivi}
              achats={achat ? { prix: achat.prix, couts, ventes, sans_tva: horsTva } : undefined} />
          </details>
          <Link href={`${base}/${a.id}`} className="btn btn-second"><Icone nom="crayon" taille={14} /> Changer</Link>
          <details className="pm-pli ar-pli">
            <summary className="btn btn-second">Annuler l&apos;arrivage</summary>
            <form method="post" action={action} className="ar-annuler">
              <input type="hidden" name="geste" value="annuler" />
              <input type="hidden" name="arrivage_id" value={a.id} />
              <p className="aide">
                {a.commandes > 0
                  ? `${a.commandes} commande${a.commandes > 1 ? "s l'attendent" : " l'attend"} : elle${a.commandes > 1 ? "s" : ""} attendr${a.commandes > 1 ? "ont" : "a"} le prochain stock. Prévenez les clients, ou annulez leur commande.`
                  : precommandes ? "Plus rien ne s'y précommandera. Rien n'est encore précommandé." : "Personne ne l'attend : il sort de la liste des arrivages attendus."}
              </p>
              <button type="submit" className="btn btn-danger">Oui, il ne viendra pas</button>
            </form>
          </details>
        </div>
      ) : achat && entrees.length ? (
        <div className="pm-gestes">
          {/* Un prix corrigé : le volet revient fermé, ses cases aux nouveaux prix. */}
          <details key={corrections.length} className="pm-pli ar-pli">
            <summary className="btn btn-second"><Icone nom="crayon" taille={14} /> Corriger un prix</summary>
            <CorrigePrixArrivage action={action} arrivageId={a.id} lignes={entrees} achats={{ prix: achat.prix, couts, ventes, sans_tva: horsTva }} />
          </details>
        </div>
      ) : null}
    </li>
  );
}
