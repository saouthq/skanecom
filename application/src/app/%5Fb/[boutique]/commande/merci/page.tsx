import type { Metadata } from "next";
import Image from "@/components/ImageFichier";
import { cookies } from "next/headers";
import { Gabarit } from "@/components/Gabarit";
import { FinDeCommande } from "@/components/FinDeCommande";
import { GarderCommande } from "@/components/GarderCommande";
import { CorrigerApresAchat } from "@/components/CorrigerApresAchat";
import { Calendrier, Coche } from "@/components/Icones";
import { Prix } from "@/components/Prix";
import { cadre as chargeCadre } from "@/lib/boutique";
import { jourPrevu } from "@/lib/catalogue";
import { supabase } from "@/lib/supabase";
import { COOKIE_COMMANDE, coordonneesDiscretes, lieu, prenomDe, telephoneDiscret, telephoneLisible, type CommandeSuivie } from "@/lib/commande";
import { champsDe } from "@/lib/correction";
import { urlFichier } from "@/lib/photos";
import { lignesPub } from "@/lib/pixels";
import { formatePrix } from "@/lib/prix";
import { delaiDeZone } from "@/lib/delais";
import { phraseColis } from "@/lib/colis";
import { t } from "@/lib/i18n";
import { pretDans } from "@/lib/magasins";
import { relirePaiement } from "@/lib/paiement/commande";
import { verificationDe } from "@/lib/connexion";
import { direReglement } from "@/lib/reglement";

/* ============================================================================
   LA PAGE DE FIN DE COMMANDE — ce qui a été commandé, où, pour combien, et
   la suite (appel de confirmation si la boutique le pratique, expédition,
   paiement au livreur ; ou, en retrait, préparation et paiement au comptoir).

   Elle lit « numéro.jeton » dans le cookie HttpOnly posé par
   /commande/passer, puis public.commande_suivie : sans le bon jeton, la
   base ne rend rien. Jamais en cache (cookie, et `no-store` de la façade).
   ========================================================================== */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t.commande.merciMeta,
  robots: { index: false, follow: false },
};

type Etape = { titre: string; texte: string; fait: boolean };

type Facturation = { raison_sociale: string; matricule_fiscal: string; adresse: { ligne1: string; ville: string; code_postal: string | null } | null };

/** Le paiement en ligne de la commande (public.vitrine_paiement, migration …_konnect). */
type EtatPaiement = {
  mode_paiement: string; statut_paiement: string; total_millimes: number; cod_actif: boolean; konnect_pret: boolean;
  paiement: { reference: string; adresse: string | null; statut: string } | null;
};

export default async function Merci({ params, searchParams }: {
  params: Promise<{ boutique: string }>;
  searchParams: Promise<{ paiement?: string }>;
}) {
  const [{ boutique }, sp] = await Promise.all([params, searchParams]);
  const cadre = await chargeCadre(boutique);
  // « numéro.jeton », ou « numéro.jeton.devis » pour la commande d'un devis
  // accepté, « numéro.jeton.express » pour un achat express : celles-là ne
  // vident pas le panier du moment.
  const [numero, jeton, origine] = ((await cookies()).get(COOKIE_COMMANDE)?.value ?? "").split(".");

  let commande: CommandeSuivie | null = null;
  if (numero && jeton) {
    const { data } = await supabase.rpc("commande_suivie", {
      p_boutique_id: cadre.boutique.id,
      p_numero: numero,
      p_jeton: jeton,
    });
    commande = (data as CommandeSuivie | null) ?? null;
  }
  // Le paiement en ligne : au retour de Konnect, ou tant qu'il attend, on le
  // relit chez Konnect avant de dire quoi que ce soit.
  let paiement: EtatPaiement | null = null;
  if (commande && numero && jeton) {
    const { data } = await supabase.rpc("vitrine_paiement", { p_boutique_id: cadre.boutique.id, p_numero: numero, p_jeton: jeton });
    paiement = (data as EtatPaiement | null) ?? null;
    if (paiement?.paiement?.statut === "en_attente") {
      const r = await relirePaiement(paiement.paiement.reference, cadre.boutique.id);
      if (r && r.statut !== paiement.paiement.statut) {
        paiement = { ...paiement, statut_paiement: r.statut === "paye" ? "paye" : r.statut === "echoue" ? "echoue" : paiement.statut_paiement,
          paiement: { ...paiement.paiement, statut: r.statut } };
      }
    }
  }
  // La facture au nom d'une société, si elle a été demandée (migration …_facturation_commande).
  let facture: Facturation | null = null;
  if (commande && numero && jeton) {
    const { data } = await supabase.rpc("vitrine_facturation", { p_boutique_id: cadre.boutique.id, p_numero: numero, p_jeton: jeton });
    facture = (data as Facturation | null) ?? null;
  }
  // Passé un jour, la page ne redonne plus les coordonnées (lib/commande.ts) : ni la facturation.
  const discret = commande ? coordonneesDiscretes(commande.cree_le) : false;
  if (discret) facture = null;
  const telephone = commande ? (discret ? telephoneDiscret(commande.contact.telephone) : telephoneLisible(commande.contact.telephone)) : "";
  const enLigne = paiement?.mode_paiement === "konnect";
  const payee = enLigne && paiement?.statut_paiement === "paye";
  const enAttente = enLigne && !payee && paiement?.paiement?.statut === "en_attente";

  if (!commande) {
    return (
      <Gabarit className="enveloppe flex-1 merci-page">
        <div className="listing-vide merci-aucune">
          <h1>{t.commande.aucune}</h1>
          <p>{t.commande.aucuneTexte}</p>
          <a className="btn btn-primaire" href="/">{t.commande.continuer}</a>
        </div>
      </Gabarit>
    );
  }

  const aConfirmer = commande.statut === "recue" || commande.statut === "a_arbitrer";
  const retrait = commande.mode_livraison === "retrait";
  // Les codes partent par SMS : un numéro vérifié retrouve ses commandes.
  const suiviInvite = verificationDe(cadre.reglages) !== "email";
  const magasin = commande.retrait;
  // Le délai suit les pièces réellement prises : une seule venue d'un autre lieu, et la page le dit.
  const delaiRetrait = pretDans(magasin?.a_faire_venir, magasin?.delai_heures ?? 24);
  const zone = cadre.zones.find((z) => (z.nom_fr ?? z.nom_ar) === commande.livraison.zone);
  const jours = delaiDeZone(zone, cadre.livraison.delaiAilleurs);
  const delai = jours ? t.commande.delai(jours.min, jours.max) : undefined;
  const suite: Etape[] = [
    { titre: t.commande.suiteRecue, texte: retrait ? t.commande.suiteRecueTexteRetrait : t.commande.suiteRecueTexte, fait: true },
    ...(payee ? [{ titre: t.commande.suitePayee, texte: t.commande.suitePayeeFaite(formatePrix(commande.total_millimes)), fait: true }] : []),
    ...(cadre.livraison.rappel && aConfirmer
      ? [{
          titre: t.commande.suiteAppel,
          texte: (retrait ? t.commande.suiteAppelTexteRetrait : t.commande.suiteAppelTexte)(telephone),
          fait: false,
        }]
      : []),
    // Une précommande : elle attend son arrivage avant de partir (migration 88).
    ...(commande.attend_pieces
      ? [{ titre: t.precommande.suiteTitre, texte: t.precommande.merci(commande.arrivage_prevu ? jourPrevu(commande.arrivage_prevu) : null, enLigne), fait: false }]
      : []),
    // Pas encore payée en ligne : le paiement attend, ou a échoué.
    ...(enLigne && !payee ? [{ titre: t.commande.suitePaiement, texte: enAttente ? t.commande.paiementAttente : t.commande.paiementEchoue, fait: false }] : []),
    ...(retrait
      ? [
          { titre: t.commande.suitePreparation,
            texte: (commande.attend_pieces ? t.commande.suitePreparationTexteArrivage : aConfirmer ? t.commande.suitePreparationTexte : t.commande.suitePreparationTexteConfirmee)(delaiRetrait), fait: false },
          payee || commande.reglement
            ? { titre: t.commande.suiteRemiseRetrait, texte: t.commande.suitePayeeTexteRetrait, fait: false }
            : { titre: t.commande.suiteRetrait, texte: commande.total_millimes === 0 ? t.commande.suiteRetraitRien : t.commande.suiteRetraitTexte(formatePrix(commande.total_millimes)), fait: false },
        ]
      : ([
          { titre: t.commande.suiteExpedition,
            // Confirmée d'office (réglage) : elle n'attend plus de confirmation.
            texte: commande.attend_pieces ? t.commande.suiteExpeditionTexteArrivage(delai) : aConfirmer ? t.commande.suiteExpeditionTexte(delai) : t.commande.suiteExpeditionTexteConfirmee(delai), fait: false },
          payee || commande.reglement
            ? { titre: t.commande.suiteRemise, texte: t.commande.suitePayeeTexte, fait: false }
            : enLigne ? null
            : { titre: t.commande.suiteLivraison, texte: commande.total_millimes === 0 ? t.commande.suiteLivraisonRien : commande.livraison.nom ? t.recoit.suitePaie(formatePrix(commande.total_millimes)) : t.commande.suiteLivraisonTexte(formatePrix(commande.total_millimes), phraseColis(cadre)), fait: false },
        ] as (Etape | null)[]).filter((x): x is Etape => x !== null)),
  ];
  // Convenu avec un client professionnel : ni le livreur ni le comptoir n'encaisse, le règlement a son étape.
  if (commande.reglement) {
    suite.push({ titre: t.commande.suiteReglement, texte: t.commande.suiteReglementTexte(formatePrix(commande.total_millimes), direReglement(commande.reglement)), fait: false });
  }
  const l = commande.livraison;
  // Tant que la boutique n'a pas confirmé, une faute se corrige ici même (N007, bêta H006) ; passé un jour, là où l'on prouve qui on est.
  // Dans son compte, il la corrige lui-même ; au suivi, il le demande (clients N062).
  const auCompte = cadre.reglages["compte.obligatoire"] !== false;
  const corriger = !commande.corrigeable ? null : discret ? (
    <p className="legende merci-corriger">
      {t.corriger.uneFaute} <a className="lien-souligne" href={auCompte ? "/compte#commandes" : "/suivi"}>
        {auCompte ? (retrait ? t.corriger.ouvrirNom : t.corriger.ouvrir) : retrait ? t.corriger.ouvrirNomSuivi : t.corriger.ouvrirSuivi}
      </a>
    </p>
  ) : (
    <CorrigerApresAchat numero={commande.numero} retrait={retrait} adresse={champsDe({ nom: commande.contact.nom, telephone: commande.contact.telephone, recoit_nom: l.nom, recoit_telephone: l.telephone,
      ligne1: l.ligne1, ligne2: l.ligne2, ville: l.ville, gouvernorat: l.gouvernorat_code, code_postal: l.code_postal })} />
  );

  return (
    <Gabarit className="enveloppe flex-1 merci-page">
      <FinDeCommande boutique={cadre.boutique.slug} numero={commande.numero} creeLe={commande.cree_le} videLePanier={origine !== "express" && origine !== "devis"}
        achat={cadre.pixels && origine !== "devis" ? { numero: commande.numero, lignes: lignesPub(commande.lignes) } : undefined} />
      <section className="merci" aria-labelledby="merci-titre">
        <header className="merci-tete">
          <p className="etiquette merci-etiquette">
            <Coche taille={16} />
            {aConfirmer ? t.commande.merciEtiquette : t.commande.merciEtiquetteConfirmee}
          </p>
          <h1 id="merci-titre">{t.commande.merciTitre(prenomDe(commande.contact.nom))}</h1>
          <p className="chapo">{t.commande.merciNumero(commande.numero)}</p>
        </header>

        {payee ? (
          <p className="merci-paiement merci-paiement-ok" role="status">
            <Coche taille={16} /> {(retrait ? t.commande.paiementRecuRetrait : t.commande.paiementRecu)(formatePrix(commande.total_millimes))}
          </p>
        ) : enLigne ? (
          <div className="merci-paiement" role="status">
            <p>{enAttente ? t.commande.paiementAttente : sp.paiement === "indisponible" ? t.commande.paiementIndisponibleSeul : t.commande.paiementEchoue}</p>
            <div className="merci-paiement-gestes">
              {enAttente && paiement?.paiement?.adresse ? (
                <a className="btn btn-primaire" href={paiement.paiement.adresse}>{t.commande.payerMaintenant}</a>
              ) : (
                <form action="/commande/paiement" method="post">
                  <button type="submit" name="geste" value="reessayer" className="btn btn-primaire">{t.commande.reessayerPaiement}</button>
                </form>
              )}
              {paiement?.cod_actif ? (
                <form action="/commande/paiement" method="post">
                  <button type="submit" name="geste" value="livraison" className="btn btn-second">
                    {retrait ? t.commande.payerAuRetrait : t.commande.payerALaLivraison}
                  </button>
                </form>
              ) : null}
            </div>
          </div>
        ) : sp.paiement === "indisponible" ? (
          <p className="merci-paiement" role="status">{t.commande.paiementIndisponible}</p>
        ) : sp.paiement === "livraison" ? (
          <p className="merci-paiement merci-paiement-ok" role="status">
            <Coche taille={16} /> {(retrait ? t.commande.paiementAuRetraitNote : commande.livraison.nom ? t.recoit.paieNote : t.commande.paiementALaLivraisonNote)(formatePrix(commande.total_millimes))}
          </p>
        ) : null}

        <div className="merci-grille">
          <div className="merci-suite">
            <h2>{t.commande.laSuite}</h2>
            <ol>
              {suite.map((etape, i) => (
                <li key={etape.titre} data-fait={etape.fait ? "" : undefined}>
                  <span className="merci-puce" aria-hidden="true">
                    {etape.fait ? <Coche taille={14} /> : i + 1}
                  </span>
                  <div>
                    <strong>{etape.titre}</strong>
                    <p>{etape.texte}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="merci-actions">
              <a className="btn btn-primaire merci-continuer" href="/">{t.commande.continuer}</a>
              {cadre.reglages["compte.obligatoire"] !== false || suiviInvite ? <a className="btn-lien" href="/compte#commandes">{t.compte.suivre}</a> : null}
            </p>
            {["livree", "refusee", "annulee"].includes(commande.statut) || !commande.confirmation ? null : (
              <GarderCommande numero={commande.numero} retrait={retrait} confirmation={commande.confirmation} email={discret ? null : commande.contact.email}
                whatsapp={cadre.whatsapp ? `https://wa.me/${cadre.whatsapp}?text=${encodeURIComponent(t.garder.messageWhatsapp(commande.numero, formatePrix(commande.total_millimes)))}` : null} />
            )}
            {/* Commandée sans compte : elle se retrouve dans « Mes commandes » en s'y
                connectant avec ce numéro (le code SMS le prouve ; migration
                …_rattacher_client). « Gardez une trace » le dit déjà quand il est là. */}
            {!commande.confirmation && suiviInvite && cadre.reglages["compte.obligatoire"] === false ? (
              <p className="legende merci-suivre">{t.commande.suivreInvite(telephone)}</p>
            ) : null}
          </div>

          <div className="merci-recap">
            <h2>{t.commande.articles}</h2>
            <ul className="tunnel-lignes">
              {commande.lignes.map((ligne, i) => (
                <li key={`${ligne.sku}-${i}`} className="tunnel-ligne">
                  <span className="tunnel-vignette">
                    {ligne.image ? (
                      <Image src={urlFichier(ligne.image)} alt="" fill sizes="64px" />
                    ) : (
                      <span className="attente-photo" aria-hidden="true">
                        <span className="filigrane" />
                      </span>
                    )}
                    <span className="tunnel-vignette-n" aria-hidden="true">{ligne.quantite}</span>
                  </span>
                  <span className="tunnel-ligne-corps">
                    <span className="tunnel-ligne-nom">{ligne.produit_nom}</span>
                    {ligne.variante_libelle ? <span className="legende">{ligne.variante_libelle}</span> : null}
                    <span className="legende">{t.commande.quantite(ligne.quantite)}</span>
                    {ligne.precommande ? (
                      <span className="tunnel-ligne-precommande"><Calendrier taille={13} /> {t.precommande.ligneCourte}</span>
                    ) : null}
                  </span>
                  <span className="tunnel-ligne-prix">
                    <Prix millimes={ligne.total_ligne_millimes} />
                    {ligne.lot ? <span className="tunnel-ligne-palier">{t.commande.lot(ligne.lot)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="tunnel-totaux">
              <div>
                <dt>{t.commande.sousTotal}</dt>
                <dd><Prix millimes={commande.sous_total_millimes} /></dd>
              </div>
              <div>
                <dt>{retrait ? (magasin?.nom ? t.commande.retraitChez(magasin.nom) : t.commande.modeRetrait) : l.gouvernorat ? t.commande.livraisonVers(l.gouvernorat) : t.commande.livraison}</dt>
                <dd>
                  {retrait ? t.commande.gratuit
                    : commande.frais_livraison_millimes === 0 ? t.commande.livraisonOfferte : <Prix millimes={commande.frais_livraison_millimes} />}
                </dd>
              </div>
              {commande.remise_millimes > 0 ? (
                <div className="tunnel-remise">
                  <dt>{commande.code_promo ? /^AVOIR-/.test(commande.code_promo) ? t.promo.ligneAvoir : t.promo.ligne(commande.code_promo) : t.promo.libelle.promo}</dt>
                  <dd>−<Prix millimes={commande.remise_millimes} /></dd>
                </div>
              ) : null}
              <div className="tunnel-total">
                <dt>
                  {t.commande.total} <span className="ttc">{t.commande.ttc}</span>
                </dt>
                <dd><Prix millimes={commande.total_millimes} fort /></dd>
              </div>
            </dl>
            {/* Un cadeau : ce que la boutique en fera, et son mot tel qu'il sera imprimé (…_cadeau). */}
            {commande.cadeau ? (
              <p className="legende merci-cadeau">
                {retrait ? t.cadeau.aideRetrait : t.cadeau.merci}
                {commande.cadeau_mot && !discret ? <><br />{t.cadeau.merciMot(commande.cadeau_mot)}</> : null}
              </p>
            ) : null}
            {retrait ? (
              <>
                <h3>{t.commande.aRetirerA}</h3>
                <address className="merci-adresse">
                  {magasin ? (
                    <>
                      {magasin.nom ? <><b>{magasin.nom}</b><br /></> : null}
                      {magasin.adresse}
                      <br />
                      {magasin.ville}
                      {magasin.horaires ? (
                        <>
                          <br />
                          {magasin.horaires}
                        </>
                      ) : null}
                      {magasin.telephone ? <><br /><bdi>{telephoneLisible(magasin.telephone)}</bdi></> : null}
                      <br />
                    </>
                  ) : null}
                  {discret ? null : <>{commande.contact.nom} · <bdi>{telephone}</bdi></>}
                </address>
                {corriger}
              </>
            ) : discret ? (
              <>
                <p className="legende merci-discret">{t.commande.coordonneesMasquees}</p>
                {corriger}
              </>
            ) : (
              <>
                <h3>{t.commande.livreeA}</h3>
                <address className="merci-adresse">
                  {l.nom ?? commande.contact.nom}
                  <br />
                  {l.ligne1}
                  {l.ligne2 ? (
                    <>
                      <br />
                      {l.ligne2}
                    </>
                  ) : null}
                  <br />
                  {l.code_postal ? `${l.code_postal} ` : ""}
                  {lieu(l.ville, l.gouvernorat)}
                  <br />
                  <bdi>{l.telephone ? telephoneLisible(l.telephone) : telephone}</bdi>
                </address>
                {corriger}
              </>
            )}
            {/* Ce qu'il a écrit pour le livreur ou le magasin : il ne savait pas si c'était passé (alpha, clients N078). */}
            {commande.note_client && !discret ? (
              <>
                <h3>{t.commande.votrePrecision}</h3>
                <p className="merci-note">« {commande.note_client} »</p>
                <p className="legende">{t.commande.votrePrecisionLue}</p>
              </>
            ) : null}
            {facture ? (
              <>
                <h3>{t.facture.auNomDe}</h3>
                <address className="merci-adresse">
                  {facture.raison_sociale}
                  <br />
                  {t.facture.matriculeCourt(facture.matricule_fiscal)}
                  {facture.adresse ? (
                    <>
                      <br />
                      {facture.adresse.ligne1}
                      <br />
                      {facture.adresse.code_postal ? `${facture.adresse.code_postal} ` : ""}
                      {facture.adresse.ville}
                    </>
                  ) : null}
                </address>
              </>
            ) : null}
            <p className="legende">
              {(retrait ? t.commande.statutRetrait[commande.statut] : undefined) ?? t.commande.statut[commande.statut] ?? commande.statut}
            </p>
          </div>
        </div>
      </section>
    </Gabarit>
  );
}
