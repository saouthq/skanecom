import { request as requeteHttp } from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DE COMMANDE — un acheteur qui commande pour de vrai, dans les deux
   gabarits : panier, « Commander », numéro de téléphone, code reçu par SMS,
   adresse, frais du gouvernorat, confirmation, page de fin. Puis le même sur
   téléphone, avec les erreurs d'un formulaire envoyé vide.

     cd application && bun run parcours:commande     # vitrine sur 127.0.0.1:4200

   Le « fournisseur de SMS » local est le relais de l'API (outils/api-locale.sh) :
   le code se relit sur http://127.0.0.1:54321/sms-dev/dernier?telephone=…
   De même pour les e-mails (connexion par code e-mail, réglage
   compte.verification) : http://127.0.0.1:54321/email-dev/dernier?email=…
   Jeu de démo requis (supabase/seed.sql), base fraîche de préférence : les
   numéros de commande vérifiés sont les premiers de chaque boutique.
   PARTIES=selma,telephone,promo,pack,precommande,reponse,quincaillerie,compte,acheteur,suites,prix,jour,texte :
   n'en jouer que certaines (« compte » annule la commande de « selma »).
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape, envoie } = t;
const S = t.adresse("mode.localhost");
const Q = t.adresse("quincaillerie.localhost");
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const navigateur = await t.navigateur();
const annee = new Date().getFullYear();
const PARTIES = (process.env.PARTIES ?? "selma,telephone,promo,pack,precommande,reponse,quincaillerie,compte,acheteur,suites,prix,jour,texte").split(",").map((x) => x.trim());
const joue = (partie) => PARTIES.includes(partie);

async function codeRecu(numero) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/sms-dev/dernier?telephone=216${numero}`).catch(() => null);
    if (r?.ok) return (await r.json()).code;
    await pause(250);
  }
  throw new Error(`aucun SMS pour le ${numero}`);
}

async function codeEmail(adresse) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/email-dev/dernier?email=${encodeURIComponent(adresse)}`).catch(() => null);
    if (r?.ok) return (await r.json()).code;
    await pause(250);
  }
  throw new Error(`aucun e-mail pour ${adresse}`);
}

/** « Prévenir l'équipe : aussi par e-mail » (commande.courriel_equipe) chez la quincaillerie, comme le réglerait son gérant. */
async function previensEquipe(oui) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  await fetch(`${RELAIS}/rest/v1/reglages?on_conflict=boutique_id,cle`, {
    method: "POST", headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal,resolution=merge-duplicates" },
    body: JSON.stringify({ boutique_id: "00000000-0000-4000-8000-000000000002", cle: "commande.courriel_equipe", valeur: oui }),
  });
}

/** Toutes ces commandes partent du même poste, en moins d'une heure : la borne par visiteur (dix) s'ôte le temps du parcours,
 *  puis revient à son défaut. Elle a son test (supabase/tests/220_reglages_deux_etats.sql). */
async function borneParVisiteur(oui) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const headers = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal,resolution=merge-duplicates" };
  const boutiques = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  await (oui
    ? fetch(`${RELAIS}/rest/v1/reglages?cle=eq.commande.max_par_visiteur&boutique_id=in.(${boutiques})`, { method: "DELETE", headers })
    : fetch(`${RELAIS}/rest/v1/reglages?on_conflict=boutique_id,cle`, { method: "POST", headers, body: JSON.stringify(boutiques.map((b) => ({ boutique_id: b, cle: "commande.max_par_visiteur", valeur: 0 }))) }));
}
await borneParVisiteur(false);

/** Le dernier e-mail reçu à cette adresse dont le sujet contient ce mot (dix secondes au plus). */
async function courrielRecu(adresse, mot) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`).catch(() => null);
    const e = r?.ok ? await r.json() : null;
    if (e && JSON.stringify(e).includes(mot)) return e;
    await pause(250);
  }
  return null;
}

/** Pendant le code faux tapé exprès : le refus du serveur (403 sur /auth/v1/verify) et sa ligne de console sont attendus. */
let codeFauxEnCours = false;
const refusDuCodeFaux = (url, texte) => codeFauxEnCours && (/\/auth\/v1\/verify/.test(url) || /status of 403/.test(texte));

/** Le numéro, le code du SMS, puis « Numéro confirmé ». */
async function confirmeNumero(page, numero, lisible, { fauteDabord = false } = {}) {
  await clic(page, page.getByLabel("Téléphone"));
  await tape(page, lisible);
  await clic(page, page.getByRole("button", { name: "Recevoir le code" }));
  await page.getByLabel("Code reçu par SMS").waitFor();
  verifie((await page.locator(".tunnel-etape").first().innerText()).includes("Code envoyé au +216"), "le SMS est annoncé avec le numéro");
  const code = await codeRecu(numero);
  note("INFO  ", `code reçu : ${code}`);
  if (fauteDabord) {
    // Une faute de frappe : refusé, dit ; le code refusé reste lisible mais sélectionné — le code juste se retape par-dessus.
    const faux = `${(Number(code[0]) + 1) % 10}${code.slice(1)}`;
    codeFauxEnCours = true;
    await tape(page, faux);
    const champ = page.getByLabel("Code reçu par SMS");
    await page.getByText("Code incorrect ou expiré").waitFor({ timeout: 8000 });
    await pause(300);
    codeFauxEnCours = false;
    const sel = await champ.evaluate((e) => [e.value, e.selectionStart, e.selectionEnd, e === document.activeElement]);
    verifie(sel[0] === faux && sel[1] === 0 && sel[2] === 6 && sel[3], `un code faux : refusé, dit, et sélectionné pour être retapé (${JSON.stringify(sel)})`);
  }
  await tape(page, code);
  await page.locator(".tunnel-identite").waitFor({ timeout: 8000 });
  verifie((await page.locator(".tunnel-identite").innerText()).includes("Numéro confirmé"), "six chiffres tapés : le numéro est confirmé, sans autre clic");
}

async function remplitAdresse(page, { nom, adresse, ville, gouvernorat }) {
  await clic(page, page.getByLabel("Nom et prénom"));
  await tape(page, nom);
  await clic(page, page.getByLabel(/^Adresse/));
  await tape(page, adresse);
  await clic(page, page.getByLabel("Ville ou délégation"));
  await tape(page, ville);
  await page.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: gouvernorat });
  await page.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
}

/* ------------------------------------------------------------------ */
if (joue("selma")) {
  console.log("\n== 1. Maison Selma (gabarit éditorial), grand écran ==");
  // Cette cliente a accepté les pixels de Selma (supabase/seed-pixels.sql) : le
  // tunnel et la page de fin leur disent la commande (scripts : le bouchon du testeur).
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", consentementPub: "accepte" });
  const filesPub = (page) => page.evaluate(() => ({
    meta: (window.fbq?.queue ?? []).filter((a) => a[0] === "track").map((a) => ({ nom: a[1], ids: a[2]?.content_ids ?? [], valeur: a[2]?.value, evenement: a[3]?.eventID })),
    tiktok: (Array.isArray(window.ttq) ? window.ttq : []).filter((a) => a[0] === "track").map((a) => ({ nom: a[1], valeur: a[2]?.value, evenement: a[3]?.event_id })),
  }));
  const page = await ctx.newPage();
  t.espion(page, "selma-commande", refusDuCodeFaux);

  await etape("la recherche : la couleur est dans les versions, le nom non", async () => {
    for (const [mots, piece, dit] of [["pull vert", "Pull col rond en laine mérinos", "il existe en « Vert olive »"], ["robbe noire", "Robe midi en jersey", "une lettre de trop, et la boutique écrit « Noir »"]]) {
      await page.goto(`${S}/recherche?q=${encodeURIComponent(mots)}`, { waitUntil: "networkidle" });
      const bilan = (await page.locator(".recherche-bilan").innerText()).trim();
      verifie((await page.locator(".recherche-resultats").innerText().catch(() => "")).includes(piece) && bilan.includes(mots) && !/^Rien/.test(bilan), `« ${mots} » trouve ${piece} : ${dit} (« ${bilan} »)`);
    }
  });

  await etape("fiche → panier → « Commander »", async () => {
    await page.goto(S + "/produit/robe-bretelles-terracotta", { waitUntil: "networkidle" });
    await clic(page, page.locator(".valeur", { hasText: /^M$/ }));
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    const commander = page.locator(".confirmation-ajout").getByRole("link", { name: /^Commander/ });
    verifie(await commander.isVisible(), "la confirmation de l'ajout propose « Commander »");
    await capture(page, "selma-confirmation-commander");
    await clic(page, commander);
    await page.waitForURL(/\/commande$/);
    await page.locator(".tunnel-ligne").first().waitFor();
    await page.locator(".tunnel-totaux").waitFor();
    verifie(await page.evaluate(() => window.scrollY) === 0, "la page de commande s'ouvre en haut");
    verifie((await page.locator(".tunnel-choix").count()) === 0, "sans le module retrait en magasin : pas de choix, la livraison à domicile");
    const debut = (await filesPub(page)).meta.find((e) => e.nom === "InitiateCheckout");
    verifie(debut && debut.ids.join(",") === "SEL01-TER-M" && debut.valeur === 229 && (await page.locator(".pub-consentement").count()) === 0,
      `pixels acceptés : la commande ouverte (InitiateCheckout, ${debut?.ids.join(",")}, ${debut?.valeur} TND), aucun bandeau dans le tunnel`);
  });

  await etape("la page de commande : récapitulatif relu en base", async () => {
    const ligne = await page.locator(".tunnel-ligne").first().innerText();
    verifie(ligne.includes("Robe à bretelles en lin") && ligne.includes("229,000"), "la ligne dit le produit et le prix lu en base");
    // Selma a un seul tarif : ses frais et le vrai total se lisent avant l'adresse, sans nommer un gouvernorat (console N077).
    const totaux = page.locator(".tunnel-totaux");
    await totaux.filter({ hasText: "7,000" }).waitFor();
    verifie((await totaux.innerText()).includes("236,000") && (await page.locator(".tunnel-livraison").count()) === 0,
      "un seul tarif de livraison : 7,000 TND et le total de 236,000 TND avant même l'adresse, aucun gouvernorat deviné");
    const titres = await page.locator(".tunnel-etape > legend").allInnerTexts();
    verifie(titres.join("|").replace(/\s+/g, " ") === "1Vos coordonnées|2Livraison|3Paiement".replace(/\s+/g, " ") || titres.length === 3, `trois temps : ${titres.map((x) => x.replace(/\s+/g, " ").trim()).join(" · ")}`);
    await capture(page, "selma-commande-vide");
  });

  await etape("numéro confirmé par SMS", async () => {
    await confirmeNumero(page, "20555123", "20 555 123", { fauteDabord: true });
    // Selma relance ses paniers abandonnés (supabase/seed-paniers.sql) : la
    // cliente connectée le lit sous son identité, avant de rien remplir.
    const relance = page.locator(".tunnel-relance");
    verifie(await relance.isVisible() && (await relance.innerText()).includes("pourra vous écrire une fois"),
      "connectée : le tunnel dit que la boutique pourra lui rappeler son panier, une fois");
    await capture(page, "selma-commande-numero-confirme");
  });

  await etape("adresse et gouvernorat : les frais arrivent", async () => {
    await remplitAdresse(page, { nom: "Amel Ben Salah", adresse: "12 rue de Marseille, 3e étage", ville: "Tunis", gouvernorat: "Tunis" });
    const livraison = await page.locator(".tunnel-livraison").innerText();
    note("INFO  ", `livraison : ${livraison.replace(/\s+/g, " ")}`);
    verifie(/7,000/.test(livraison), "Tunis : les frais de la boutique (7,000 TND) s'affichent sous le gouvernorat");
    const total = await page.locator(".tunnel-total").innerText();
    verifie(/236,000/.test(total), `le total suit : 229,000 + 7,000 (${total.replace(/\s+/g, " ")})`);
    verifie((await page.locator(".tunnel-bouton").innerText()).includes("236,000"), "le bouton annonce le montant");
    await capture(page, "selma-commande-remplie");
    await capture(page, "selma-commande-remplie-pleine", true);
  });

  await etape("un téléphone réglé en très gros (240 px de large) : la page de commande tient", async () => {
    const avant = page.viewportSize();
    for (const l of [300, 240]) {
      await page.setViewportSize({ width: l, height: 720 });
      await pause(300);
      const trop = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      verifie(trop <= 0, `${l} px : rien à pousser de côté (${trop} de trop)`);
    }
    await capture(page, "selma-commande-tres-gros", true);
    await page.setViewportSize(avant);
    await pause(200);
  });

  await etape("les conditions de vente, acceptées explicitement", async () => {
    await clic(page, page.locator(".tunnel-bouton"));
    await pause(300);
    verifie((await page.locator(".tunnel-alerte").innerText()).includes("acceptez les conditions de vente"), "sans la case cochée, la commande ne part pas");
    verifie(await page.evaluate(() => document.activeElement?.getAttribute("type")) === "checkbox", "le focus va à la case à cocher");
    const conditions = page.locator(".tunnel-conditions");
    verifie((await conditions.innerText()).includes("rétracter dans les 10 jours ouvrables"), "le délai de rétractation est rappelé");
    verifie(await conditions.locator("a[href='/conditions-de-vente']").count() === 1 && await conditions.locator("a[href='/confidentialite']").count() === 1,
      "les conditions et la politique de confidentialité sont à un clic");
    verifie(await conditions.locator("label a").count() === 0, "la phrase de la case n'a pas de lien : la toucher coche la case (au téléphone, elle ouvrait un onglet)");
    await capture(page, "selma-commande-conditions");
    await clic(page, conditions.locator("input[type=checkbox]"));
  });

  await etape("confirmer : la page de fin", async () => {
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    await pause(400);
    verifie(await page.evaluate(() => window.scrollY) === 0, "la page de fin s'ouvre en haut, le titre visible");
    const texte = await page.locator(".merci").innerText();
    verifie(texte.includes("Merci, Amel."), "« Merci, Amel. »");
    verifie(texte.includes(`SEL-${annee}-00001`), "le numéro de la commande est donné");
    verifie(texte.includes("Appel de confirmation") && texte.includes("+216 20 555 123"), "la suite annonce l'appel de confirmation, au bon numéro");
    verifie(texte.includes("236,000"), "le montant à régler au livreur est rappelé");
    verifie((await page.locator("header .bouton-panier-compte").innerText().catch(() => "")) === "0", "le panier s'est vidé");
    const achat = await filesPub(page);
    const meta = achat.meta.find((e) => e.nom === "Purchase");
    const tiktok = achat.tiktok.find((e) => e.nom === "CompletePayment");
    verifie(meta?.evenement === `SEL-${annee}-00001` && meta?.valeur === 229 && tiktok?.evenement === `SEL-${annee}-00001`,
      `l'achat, une fois, chez Meta (Purchase) et TikTok (CompletePayment), le numéro pour identifiant (${meta?.evenement}, ${meta?.valeur} TND)`);
    await capture(page, "selma-merci");
    await capture(page, "selma-merci-pleine", true);
  });

  await etape("« Retour » après la commande : elle est enregistrée, rien ne repart", async () => {
    const numero = (await page.locator(".merci").innerText()).match(/SEL-\d{4}-\d{5}/)?.[0];
    let envois = 0;
    const compte = (r) => { if (r.method() === "POST" && /\/commande\/passer/.test(r.url())) envois++; };
    page.on("request", compte);
    await page.goBack({ waitUntil: "networkidle" });
    await page.waitForURL(/\/commande$/);
    const vide = page.locator(".tunnel-vide");
    await vide.waitFor();
    const texte = (await vide.innerText()).replace(/\s+/g, " ");
    verifie(!!numero && texte.includes(`Votre commande ${numero} est enregistrée`) && !texte.includes("panier est vide"),
      `le tunnel ne dit pas « panier vide » : « ${texte.slice(0, 80)} »`);
    verifie(await vide.locator(".tunnel-deja-numero").evaluate((e) => e.getClientRects().length === 1), "le numéro se lit d'un seul tenant");
    await capture(page, "selma-retour-apres-commande");
    await clic(page, vide.getByRole("link", { name: "Revoir ma commande" }));
    await page.waitForURL(/\/commande\/merci$/);
    verifie((await page.locator(".merci").innerText()).includes(numero), "« Revoir ma commande » : la page de fin, la même commande");
    page.off("request", compte);
    verifie(envois === 0, "rien n'a été renvoyé");
  });

  await etape("un jour plus tard, sur le même appareil : la commande se relit, plus ses coordonnées", async () => {
    const numero = (await page.locator(".merci").innerText()).match(/SEL-\d{4}-\d{5}/)?.[0];
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const dater = (le) => fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/commandes?numero=eq.${numero}`, {
      method: "PATCH", headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ created_at: le }),
    });
    const adresse = (await page.locator(".merci-adresse").first().innerText()).replace(/\s+/g, " ");
    const telephone = adresse.match(/\+216 \d{2} \d{3} \d{3}/)?.[0];
    verifie(Boolean(telephone), `le jour même, la page redonne l'adresse et le téléphone (${telephone})`);
    const r = await dater(new Date(Date.now() - 25 * 3600 * 1000).toISOString());
    verifie(r.ok, `la commande vieillie de vingt-cinq heures (HTTP ${r.status})`);
    await page.reload({ waitUntil: "networkidle" });
    const apres = (await page.locator(".merci").innerText()).replace(/\s+/g, " ");
    verifie(apres.includes(numero) && apres.includes("ne s'affichent plus ici"), "la commande se relit toujours, et la page dit pourquoi les coordonnées n'y sont plus");
    verifie(await page.locator(".merci-adresse").count() === 0 && !apres.includes(telephone), "ni adresse, ni téléphone entier : quiconque reprend ce téléphone ne les relit pas");
    // Le lien mène à son compte, où elle corrige elle-même : il ne dit pas « Faire corriger » (clients N062).
    const faute = page.locator(".merci-corriger a");
    verifie(await faute.getAttribute("href") === "/compte#commandes" && (await faute.innerText()).trim() === "Corriger le nom, le téléphone ou l'adresse", `une faute à corriger : « ${(await faute.innerText()).trim()} »`);
    await capture(page, "selma-merci-un-jour-apres");
    await dater(new Date().toISOString());
    await page.reload({ waitUntil: "networkidle" });
    verifie(await page.locator(".merci-adresse").count() > 0, "remise à aujourd'hui pour la suite du parcours");
  });

  await etape("les pages légales, depuis le pied de page", async () => {
    await page.goto(S + "/", { waitUntil: "networkidle" });
    const pied = page.locator("footer .pied-legal");
    verifie((await pied.locator("a").allInnerTexts()).join(" · ") === "Conditions de vente · Mentions légales · Confidentialité",
      "le pied de page mène aux trois pages");
    await clic(page, pied.getByRole("link", { name: "Conditions de vente" }));
    await page.waitForURL(/\/conditions-de-vente$/);
    await page.waitForLoadState("networkidle");
    await pause(1200); // (le défilement en douceur remonte la page)
    verifie(await page.evaluate(() => window.scrollY) < 10, `la page s'ouvre en haut (${await page.evaluate(() => window.scrollY)})`);
    const cgv = await page.locator("main").innerText();
    verifie((await page.locator("h1").innerText()) === "Conditions de vente", "les conditions de vente");
    verifie(cgv.includes("10 jours ouvrables") && cgv.includes("loi n° 2000-83"), "la rétractation, selon la loi n° 2000-83");
    verifie(cgv.includes("à la livraison, en espèces") && cgv.includes("Les frais de livraison sont de 7,000"), "ce que fait vraiment la boutique : paiement à la livraison, 7,000 TND de livraison");
    verifie(cgv.includes("refuser le colis"), "le refus à la livraison est dit");
    await capture(page, "selma-conditions-de-vente");
    await capture(page, "selma-conditions-de-vente-pleine", true);
    await page.goto(S + "/mentions-legales", { waitUntil: "networkidle" });
    verifie((await page.locator("main").innerText()).includes("Maison Selma") && (await page.locator("main").innerText()).includes("SkanEcom"),
      "les mentions légales : l'éditeur et la plateforme");
    await page.goto(S + "/confidentialite", { waitUntil: "networkidle" });
    const conf = await page.locator("main").innerText();
    verifie(conf.includes("2004-63") && conf.includes("Union européenne"), "la confidentialité : la loi, et où sont les données");
    verifie(!conf.includes("INPDP), sous la référence"), "aucune déclaration INPDP n'est annoncée tant qu'elle n'est pas renseignée");
    verifie(conf.includes("le texte et les photos jointes"), "elle dit que les photos jointes à un avis sont gardées et publiées avec lui");
  });

  await etape("livrée : l'avis avec une photo, réduite par le navigateur", async () => {
    // Une commande livrée pour Amel, connectée (numéro confirmé plus haut) :
    // posée par la clé de service de l'API locale, comme la vivrait l'équipe.
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const rest = async (chemin, methode = "GET", corps) => {
      const r = await fetch(`${RELAIS}/rest/v1/${chemin}`, {
        method: methode,
        headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" },
        body: corps ? JSON.stringify(corps) : undefined,
      });
      return r.ok ? r.json() : Promise.reject(new Error(`${methode} ${chemin} : ${r.status} ${await r.text()}`));
    };
    const SELMA = "00000000-0000-4000-8000-000000000003";
    const [client] = await rest(`clients?boutique_id=eq.${SELMA}&telephone=eq.%2B21620555123&user_id=not.is.null&select=id`);
    const [chemise] = await rest(`variantes?boutique_id=eq.${SELMA}&sku=eq.SEL13-BLA-M&select=id,prix_millimes`);
    const [commande] = await rest("commandes", "POST", {
      boutique_id: SELMA, numero: `SEL-${annee}-00991`, origine: "vitrine", client_id: client.id, contact_nom: "Amel Ben Salah",
      contact_telephone: "+21620555123", livraison_ligne1: "12 rue de Marseille", livraison_ville: "Tunis", livraison_gouvernorat: "tunis",
    });
    await rest("commande_lignes", "POST", {
      boutique_id: SELMA, commande_id: commande.id, variante_id: chemise.id, produit_nom: "Chemise ample en lin", variante_libelle: "Blanc, M",
      sku: "SEL13-BLA-M", prix_unitaire_millimes: chemise.prix_millimes, quantite: 1, total_ligne_millimes: chemise.prix_millimes,
    });
    await rest("confirmations", "POST", { boutique_id: SELMA, commande_id: commande.id, canal: "appel", resultat: "confirmee" });
    for (const etat of [{ statut: "confirmee" }, { statut: "expediee", transporteur: "Aramex", numero_suivi: "TN47999002" }, { statut: "livree", statut_paiement: "paye" }]) {
      await rest(`commandes?id=eq.${commande.id}`, "PATCH", etat);
    }
    await page.goto(S + "/compte#commandes", { waitUntil: "networkidle" });
    const bloc = page.locator(".compte-carte", { hasText: `SEL-${annee}-00991` }).locator(".avis-commande");
    await bloc.waitFor({ timeout: 8000 });
    await clic(page, bloc.getByRole("button", { name: "Donner mon avis" }));
    const f = bloc.locator(".avis-formulaire");
    await clic(page, f.locator(".avis-saisie-etoiles label").nth(4));
    await clic(page, f.getByLabel(/Votre avis/));
    await tape(page, "Le lin est doux, la coupe ample.");
    // Une photo de téléphone : 2 400 × 1 800, lourde ; le navigateur la réduit avant l'envoi.
    const lourde = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 2400; c.height = 1800;
      const g = c.getContext("2d");
      for (let i = 0; i < 2400; i += 3) { g.fillStyle = `hsl(${18 + (i % 23)}, 55%, ${45 + (i % 17)}%)`; g.fillRect(i, 0, 3, 1800); }
      const b = await new Promise((r) => c.toBlob(r, "image/png"));
      return [...new Uint8Array(await b.arrayBuffer())];
    });
    await f.locator("input[type=file]").setInputFiles({ name: "IMG_2041.png", mimeType: "image/png", buffer: Buffer.from(lourde) });
    await f.locator(".avis-depot-apercu").waitFor({ timeout: 3000 });
    verifie((await f.locator(".avis-depot-apercu").count()) === 1 && (await f.getByRole("button", { name: "Retirer la photo 1" }).count()) === 1,
      "la photo choisie se voit avant l'envoi, et se retire");
    await capture(page, "selma-avis-photo-choisie");
    await clic(page, f.getByRole("button", { name: "Publier mon avis" }));
    await bloc.locator(".avis-merci").waitFor({ timeout: 15000 });
    verifie((await bloc.locator(".avis-merci").innerText()).includes("Avec 1 photo."), "« Merci ! … Avec 1 photo. »");
    const photos = await rest(`avis_photos?boutique_id=eq.${SELMA}&select=chemin,largeur,hauteur,avis!inner(commande_id)&avis.commande_id=eq.${commande.id}`);
    verifie(photos.length === 1 && /^maison-selma\/avis\/[0-9a-f-]{36}\/[a-z0-9]{12}\.(webp|jpg)$/.test(photos[0].chemin) && photos[0].largeur <= 1600,
      `en base : rangée sous le dossier de l'avis, réduite (${photos[0]?.chemin} ${photos[0]?.largeur}×${photos[0]?.hauteur})`);
    const fichier = await fetch(`${process.env.NEXT_PUBLIC_FICHIERS_URL ?? `${RELAIS}/fichiers`}/${photos[0]?.chemin}`);
    const poids = (await fichier.arrayBuffer()).byteLength;
    verifie(fichier.ok && poids < lourde.length / 3, `le fichier est déposé, bien plus léger que l'original (${poids} octets contre ${lourde.length})`);
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("telephone")) {
  console.log("\n== 2. Maison Selma, sur téléphone ==");
  const ctx = await navigateur.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR",
  });
  const page = await ctx.newPage();
  t.espion(page, "selma-telephone", (url, texte) => /\/commande\/passer/.test(url) && texte === "409");

  await etape("un article, puis la commande", async () => {
    await page.goto(S + "/produit/robe-bretelles-terracotta", { waitUntil: "networkidle" });
    await page.locator(".valeur", { hasText: /^S$/ }).tap();
    await page.locator(".achat .btn-ajout").tap();
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    await page.locator(".confirmation-ajout").getByRole("link", { name: /^Commander/ }).tap();
    await page.waitForURL(/\/commande$/);
    await page.locator(".tunnel-recap-bascule").waitFor();
    await pause(500);
    verifie(await page.evaluate(() => window.scrollY) === 0, "sur téléphone aussi, la page s'ouvre en haut (quittée défilée)");
    verifie(!(await page.locator(".tunnel-recap-corps").isVisible()), "sur téléphone, le récapitulatif est replié");
    // Le montant est chiffré par la base à l'ouverture : on l'attend (cinq secondes au plus), on ne le devine pas à 500 ms.
    await page.locator(".tunnel-recap-bascule", { hasText: "TND" }).waitFor({ timeout: 5000 }).catch(() => {});
    verifie(/TND/.test(await page.locator(".tunnel-recap-bascule").innerText()), "le montant reste visible en tête");
    await capture(page, "selma-telephone-commande");
    await page.locator(".tunnel-recap-bascule").tap();
    await pause(300);
    verifie(await page.locator(".tunnel-recap-corps").isVisible(), "un appui le déplie");
    await capture(page, "selma-telephone-recap-ouvert");
  });

  await etape("envoyé vide : les erreurs, au bon endroit", async () => {
    await page.locator(".tunnel-bouton").tap();
    await pause(400);
    verifie((await page.locator(".tunnel-alerte").innerText()).includes("Quelques informations manquent"), "une alerte résume");
    const erreurs = await page.locator(".champ-erreur:not(:empty)").allInnerTexts();
    verifie(erreurs.length >= 4, `chaque champ manquant dit ce qu'il attend (${erreurs.length})`);
    const actif = await page.evaluate(() => document.activeElement?.getAttribute("type") ?? document.activeElement?.tagName);
    note("INFO  ", `focus après l'envoi : ${actif}`);
    await capture(page, "selma-telephone-erreurs", true);
  });

  await etape("une page légale sur téléphone", async () => {
    await page.goto(S + "/conditions-de-vente", { waitUntil: "networkidle" });
    const deborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    verifie(!deborde, "rien ne déborde en largeur");
    await capture(page, "selma-telephone-conditions");
  });

  await etape("achat express : un autre article, droit à la commande, le panier intact", async () => {
    // Selma a le réglage commande.achat_express (jeu de démo) ; la robe S de
    // l'étape d'avant attend dans le panier.
    await page.goto(S + "/produit/robe-longue-boheme", { waitUntil: "networkidle" });
    await page.locator(".valeur", { hasText: /^M$/ }).tap();
    const express = page.locator(".fiche-express .btn-express");
    verifie((await express.innerText()).includes("Commander maintenant"), "la fiche propose « Commander maintenant » sous l'ajout au panier");
    await capture(page, "selma-telephone-fiche-express");
    await express.tap();
    await page.waitForURL(/\/commande\?article=/);
    await page.locator(".tunnel-recap-bascule").waitFor();
    verifie((await page.locator(".tunnel-tete").innerText()).includes("votre panier n'est pas touché"), "le tunnel dit que le panier n'est pas touché");
    await page.locator(".tunnel-recap-bascule").tap();
    const recap = page.locator(".tunnel-recap-corps");
    verifie((await recap.locator(".tunnel-ligne").count()) === 1 && (await recap.innerText()).includes("Robe longue"), "le récapitulatif : cette robe seule");
    verifie((await page.getByRole("button", { name: "Modifier le panier" }).count()) === 0, "rien à modifier : l'article vient de sa fiche");
    await capture(page, "selma-telephone-tunnel-express");
    await confirmeNumero(page, "20555777", "20 555 777");
    await remplitAdresse(page, { nom: "Leila Gharbi", adresse: "3 avenue Habib Bourguiba", ville: "Sousse", gouvernorat: "Sousse" });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await page.locator(".tunnel-bouton").tap();
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    verifie((await page.locator(".merci").innerText()).includes("289,000"), "la commande : la robe longue, à son prix");
    await pause(400);
    verifie((await page.locator("header .bouton-panier-compte").innerText().catch(() => "")).trim() === "1", "le panier garde la robe S de tout à l'heure");
    await capture(page, "selma-telephone-merci-express");
  });

  await etape("par e-mail : un code sans SMS, puis le numéro du livreur", async () => {
    // Selma garde le réglage par défaut : SMS ou e-mail, au choix.
    await page.goto(S + "/commande", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Changer de numéro" }).tap();
    await page.locator(".identification-canaux").waitFor();
    verifie(await page.getByRole("radio", { name: "SMS" }).isChecked(), "deux façons de recevoir le code : le SMS d'abord");
    await capture(page, "selma-telephone-connexion-choix");
    await page.getByRole("radio", { name: "E-mail" }).check();
    const adresse = page.getByLabel("Adresse e-mail");
    await adresse.tap();
    await tape(page, "Leila.Gharbi@exemple.tn");
    await page.getByRole("button", { name: "Recevoir le code" }).tap();
    await page.getByLabel("Code reçu par e-mail").waitFor();
    verifie((await page.locator(".tunnel-etape").first().innerText()).includes("Code envoyé à leila.gharbi@exemple.tn"), "l'e-mail est annoncé, à l'adresse en minuscules");
    await capture(page, "selma-telephone-code-email");
    // Huit chiffres par e-mail (mailer_otp_length, audit de sécurité du 07/12) ; six par SMS.
    const code = await codeEmail("leila.gharbi@exemple.tn");
    verifie(/^\d{8}$/.test(code), `un code à huit chiffres par e-mail (${code.length})`);
    await tape(page, code);
    await page.locator(".tunnel-identite").waitFor({ timeout: 8000 });
    verifie((await page.locator(".tunnel-identite").innerText()).includes("E-mail confirmé : leila.gharbi@exemple.tn"), "huit chiffres tapés : l'e-mail est confirmé");
    const numero = page.getByLabel("Téléphone");
    verifie(await numero.isVisible() && (await numero.inputValue()) === "", "reste le numéro du livreur, à saisir : un compte e-mail n'en a pas");
    verifie(await page.getByLabel("Nom et prénom").inputValue() === "" && await page.getByLabel("Adresse", { exact: true }).inputValue() === "", "le nom et l'adresse du compte d'avant ne passent pas à celui-ci");
    await page.getByLabel("Nom et prénom").fill("Leila Gharbi");
    await page.getByLabel("Adresse", { exact: true }).fill("3 avenue Habib Bourguiba");
    await page.getByLabel("Ville ou délégation").fill("Sousse");
    await page.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: "Sousse" });
    await page.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await page.locator(".tunnel-bouton").tap();
    await pause(300);
    verifie((await page.locator(".tunnel-etape").first().innerText()).includes("Numéro tunisien à 8 chiffres attendu"), "sans numéro, la commande ne part pas");
    verifie(await page.evaluate(() => document.activeElement?.getAttribute("type")) === "tel", "le focus va au numéro");
    await tape(page, "50 111 222");
    const sousEntete = await page.evaluate(() => {
      const champ = document.activeElement?.getBoundingClientRect();
      const entete = document.querySelector("header")?.getBoundingClientRect();
      return Boolean(champ && entete && champ.top < entete.bottom);
    });
    verifie(!sousEntete, "le champ du numéro reste visible sous l'en-tête collant");
    await capture(page, "selma-telephone-identite-email");
    await page.locator(".tunnel-bouton").tap();
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    verifie((await page.locator(".merci").innerText()).includes("+216 50 111 222"), "l'appel de confirmation se fera au numéro saisi");
  });

  await etape("mes commandes, connectée par e-mail", async () => {
    await page.goto(S + "/compte#commandes", { waitUntil: "networkidle" });
    await page.locator(".compte-carte").first().waitFor({ timeout: 8000 });
    verifie((await page.locator(".compte-moi").innerText()).includes("leila.gharbi@exemple.tn"), "le compte, c'est l'adresse e-mail");
    // Un réseau lent entre la session fermée et la page rechargée : la connexion ne doit paraître qu'une fois,
    // sinon ce qu'on y tape s'efface.
    await page.route("**/commande/oublier", async (r) => { await pause(1500); await r.continue(); });
    await page.getByRole("button", { name: "Se déconnecter" }).tap();
    await page.locator(".compte-connexion").waitFor();
    verifie((await page.locator(".compte-connexion").innerText()).includes("par SMS ou par e-mail"), "on se reconnecte comme à la commande, par SMS ou par e-mail");
    await page.getByRole("radio", { name: "E-mail" }).check();
    await page.getByLabel("Adresse e-mail").fill("leila.gharbi@exemple.tn");
    await pause(2000);
    verifie(await page.getByLabel("Adresse e-mail").inputValue().catch(() => "") === "leila.gharbi@exemple.tn", "déconnectée, l'adresse tapée aussitôt reste dans le champ");
    await page.unroute("**/commande/oublier");
    await page.getByRole("button", { name: "Recevoir le code" }).tap();
    // Le champ du code d'abord : le relais garde encore le code d'avant tant que le nouveau n'est pas parti.
    const champCode = page.getByLabel("Code reçu par e-mail");
    await champCode.waitFor();
    await champCode.fill(await codeEmail("leila.gharbi@exemple.tn"));
    await page.locator(".compte-carte").first().waitFor({ timeout: 8000 });
    verifie((await page.locator(".compte-carte").count()) === 1, "sa commande est là (celles du compte SMS sont à part)");
    await capture(page, "selma-telephone-mes-commandes-email");
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("promo")) {
  console.log("\n== 2 bis. Maison Selma : un code promo, au clavier ==");
  // Selma a le module promotions (supabase/seed-promotions.sql) : BIENVENUE10
  // (−10 % dès 100 TND, une fois par client), LIVRAISON (offerte dès 150 TND).
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "selma-code-promo");
  const retirer = () => page.locator(".tunnel-promo-applique").getByRole("button", { name: "Retirer le code" });
  const dansLeChamp = () => page.evaluate(() => Boolean(document.activeElement?.id?.endsWith("-code")));

  await etape("le code, replié tant qu'on n'en a pas", async () => {
    await page.goto(S + "/produit/robe-bretelles-terracotta", { waitUntil: "networkidle" });
    await clic(page, page.locator(".valeur", { hasText: /^M$/ }));
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    await clic(page, page.locator(".confirmation-ajout").getByRole("link", { name: /^Commander/ }));
    await page.waitForURL(/\/commande$/);
    await page.locator(".tunnel-totaux").waitFor();
    await confirmeNumero(page, "20555999", "20 555 999");
    await remplitAdresse(page, { nom: "Emna Trabelsi", adresse: "8 rue d'Alger", ville: "Tunis", gouvernorat: "Tunis" });
    const lien = page.locator(".tunnel-promo-ouvrir");
    verifie((await lien.innerText()).includes("Vous avez un code promo ?") && (await page.locator(".tunnel-promo input").count()) === 0,
      "un lien discret, pas un champ vide qui enverrait chercher un code ailleurs");
    await lien.focus();
    await page.keyboard.press("Enter");
    await pause(150);
    verifie(await dansLeChamp(), "Entrée l'ouvre, le focus dans le champ");
  });

  await etape("un code inconnu, puis BIENVENUE10", async () => {
    await tape(page, "noel");
    await page.keyboard.press("Enter");
    await page.locator(".tunnel-promo .champ-erreur:not(:empty)").waitFor({ timeout: 5000 });
    verifie(/\/commande$/.test(page.url()) && (await page.locator(".tunnel-promo .champ-erreur").innerText()).includes("n'existe pas"),
      "Entrée applique le code sans envoyer la commande ; inconnu, c'est dit sous le champ");
    await page.keyboard.press("Control+A");
    await tape(page, "bienvenue10");
    await page.keyboard.press("Enter");
    await page.locator(".tunnel-promo-applique").waitFor({ timeout: 5000 });
    verifie((await page.locator(".tunnel-promo-applique").innerText()).includes("Vous économisez 22,900"), "tapé en minuscules, reconnu : −10 %, soit 22,900 TND");
    verifie(await page.evaluate(() => Boolean(document.activeElement?.classList.contains("tunnel-promo-applique"))), "le focus passe à la pastille (lue aux lecteurs d'écran)");
    const totaux = (await page.locator(".tunnel-totaux").innerText()).replace(/\s+/g, " ");
    verifie(totaux.includes("Code BIENVENUE10") && totaux.includes("213,100"), `le récapitulatif : la remise, le total (${totaux})`);
    verifie((await page.locator(".tunnel-bouton").innerText()).includes("213,100"), "le bouton annonce le montant remisé");
    await capture(page, "selma-code-promo");
  });

  await etape("la livraison offerte, puis la commande", async () => {
    await clic(page, retirer());
    await pause(150);
    verifie(await dansLeChamp(), "retiré : le focus revient au champ");
    await page.keyboard.press("Control+A");
    await tape(page, "LIVRAISON");
    await page.keyboard.press("Enter");
    await page.locator(".tunnel-promo-applique").waitFor({ timeout: 5000 });
    verifie((await page.locator(".tunnel-total").innerText()).includes("229,000") && (await page.locator(".tunnel-livraison").innerText()).includes("Offerte"),
      "LIVRAISON : les frais s'effacent (229,000 TND)");
    await clic(page, retirer());
    await pause(150);
    await page.keyboard.press("Control+A");
    await tape(page, "BIENVENUE10");
    await page.keyboard.press("Enter");
    await page.locator(".tunnel-promo-applique").waitFor({ timeout: 5000 });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    const recap = (await page.locator(".merci-recap").innerText()).replace(/\s+/g, " ");
    verifie(recap.includes("Code BIENVENUE10") && recap.includes("213,100"), "la page de fin : le code, la remise, le total");
    await capture(page, "selma-code-promo-merci");
  });

  await etape("une fois par client", async () => {
    await page.goto(S + "/produit/robe-longue-boheme", { waitUntil: "networkidle" });
    await clic(page, page.locator(".valeur", { hasText: /^M$/ }));
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.goto(S + "/commande", { waitUntil: "networkidle" });
    await page.locator(".tunnel-totaux").waitFor();
    await clic(page, page.locator(".tunnel-promo-ouvrir"));
    await pause(150);
    await tape(page, "BIENVENUE10");
    await page.keyboard.press("Enter");
    await page.locator(".tunnel-promo .champ-erreur:not(:empty)").waitFor({ timeout: 5000 });
    verifie((await page.locator(".tunnel-promo .champ-erreur").innerText()).includes("déjà utilisé"), "le même compte ne le reprend pas : « déjà utilisé »");
    // Les paniers abandonnés : ce panier laissé en route est gardé par la
    // base (le récapitulatif d'une cliente connectée), pour une relance.
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const garde = await (await fetch(`${RELAIS}/rest/v1/paniers_suivis?boutique_id=eq.00000000-0000-4000-8000-000000000003&telephone=eq.${encodeURIComponent("+21620555999")}&select=articles,sous_total_millimes,relance_le`, {
      headers: { apikey: cle, authorization: `Bearer ${cle}` },
    })).json();
    verifie(Array.isArray(garde) && garde.length === 1 && garde[0].articles === 1 && garde[0].sous_total_millimes === 289000 && garde[0].relance_le === null,
      `commandé puis rempli de nouveau : un panier neuf, relançable (${JSON.stringify(garde).slice(0, 90)})`);
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("pack")) {
  console.log("\n== 2 ter. Maison Selma : un pack, commandé ==");
  // Selma a ses packs (supabase/seed-lots.sql) : « La tenue du week-end », la
  // chemise en lin et les mocassins, 359,000 au lieu de 408,000.
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "selma-pack");
  const sansEspaces = (s) => s.replace(/[\s  ]/g, "");

  await etape("la fiche propose le pack ; les tailles se choisissent dans sa carte", async () => {
    await page.goto(S + "/produit/chemise-lin-ample", { waitUntil: "networkidle" });
    const appel = page.locator(".fiche-appel-lot");
    verifie(sansEspaces(await appel.innerText()).includes("359,000"), "sous le bloc d'achat : « En pack · La tenue du week-end · 359,000 »");
    await clic(page, appel);
    const carte = page.locator(".lot-carte", { hasText: "La tenue du week-end" });
    await carte.waitFor();
    verifie(sansEspaces(await carte.innerText()).includes("Vouséconomisez49,000"), "la carte du pack : « Vous économisez 49,000 TND »");
    await clic(page, carte.getByRole("button", { name: "Ajouter le pack au panier" }));
    verifie(await carte.locator(".lot-manque").isVisible(), "sans taille choisie, la carte le demande au lieu d'ajouter");
    for (let i = 0; i < 2; i++) await carte.locator("select").nth(i).selectOption({ index: 1 });
    await clic(page, carte.getByRole("button", { name: "Ajouter le pack au panier" }));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
    const confirmation = sansEspaces(await page.locator(".confirmation-ajout .confirmation-prix").innerText());
    verifie(confirmation.includes("359,000") && confirmation.includes("Lepack·2articles") && !confirmation.includes("718"),
      `la confirmation dit le prix du pack, pas deux fois (« ${confirmation} »)`);
    await capture(page, "selma-pack-fiche");
  });

  await etape("le tiroir l'applique, la commande le garde", async () => {
    await clic(page, page.locator(".confirmation-ajout").getByRole("button", { name: /Voir le panier/ }));
    await page.locator(".panier-lot-remise").waitFor({ timeout: 8000 });
    const tiroir = sansEspaces(await page.locator(".tiroir-panier").innerText());
    verifie(tiroir.includes("−49,000") && tiroir.includes("Totaldesarticles359,000"), "le tiroir : le pack, −49,000 ; le total 359,000");
    await clic(page, page.locator(".panier-commander"));
    await page.waitForURL(/\/commande$/);
    await page.locator(".tunnel-lot").waitFor({ timeout: 8000 });
    verifie(sansEspaces(await page.locator(".tunnel-recap").innerText()).includes("Vouséconomisez49,000"), "la page de commande relit le pack en base");
    await confirmeNumero(page, "20555444", "20 555 444");
    await remplitAdresse(page, { nom: "Sonia Mejri", adresse: "4 rue de Palestine", ville: "Tunis", gouvernorat: "Tunis" });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    const merci = await page.locator(".merci").innerText();
    verifie(merci.includes("Pack « La tenue du week-end »") && sansEspaces(merci).includes("359,000"), "la page de fin : chaque pièce dit son pack, 359,000 TND");
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const lignes = await (await fetch(`${RELAIS}/rest/v1/commande_lignes?boutique_id=eq.00000000-0000-4000-8000-000000000003&lot_nom=eq.${encodeURIComponent("La tenue du week-end")}&select=sku,remise_lot_millimes`, {
      headers: { apikey: cle, authorization: `Bearer ${cle}` },
    })).json();
    verifie(Array.isArray(lignes) && lignes.length === 2 && lignes.reduce((s, l) => s + l.remise_lot_millimes, 0) === 49000,
      `en base : deux lignes, le pack leur retire 49,000 en tout (${JSON.stringify(lignes)})`);
    await capture(page, "selma-pack-merci");
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("precommande")) {
  console.log("\n== 2 quater. Maison Selma : une précommande sur arrivage ==");
  // Selma a allumé les précommandes et annoncé « Le conteneur de Marseille »
  // (supabase/seed-precommandes.sql) : le polo vert olive XL, épuisé, en
  // apporte six. La fiche le propose, la commande attend l'arrivage.
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "selma-precommande");

  await etape("épuisée mais annoncée : la fiche propose la précommande, avec sa date", async () => {
    await page.goto(S + "/produit/polo-coton-pique", { waitUntil: "networkidle" });
    await clic(page, page.getByRole("button", { name: "Vert olive", exact: true }));
    await clic(page, page.locator(".valeur", { hasText: /^XL/ }));
    const bloc = page.locator(".fiche-precommande");
    await bloc.waitFor({ timeout: 5000 });
    verifie((await bloc.innerText()).includes("En précommande · arrivée prévue vers le"), `le bloc : « ${(await bloc.innerText()).split("\n")[0]} »`);
    verifie((await page.locator(".achat .btn-ajout").innerText()).trim() === "Précommander", "le bouton dit « Précommander »");
    await capture(page, "selma-precommande-fiche");
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
  });

  await etape("le tunnel le dit, la commande attend son arrivage", async () => {
    await page.goto(S + "/commande", { waitUntil: "networkidle" });
    await page.locator(".tunnel-precommande").waitFor({ timeout: 8000 });
    verifie((await page.locator(".tunnel-precommande").innerText()).includes("elle part dès l'arrivage"), "le récapitulatif : « elle part dès l'arrivage, prévu vers le … »");
    await confirmeNumero(page, "20555888", "20 555 888");
    await remplitAdresse(page, { nom: "Nadia Sassi", adresse: "15 rue de Hollande", ville: "Tunis", gouvernorat: "Tunis" });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    const merci = await page.locator(".merci").innerText();
    verifie(merci.includes("L'arrivage") && merci.includes("À recevoir"), "la page de fin : l'étape « L'arrivage », la ligne « À recevoir »");
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const [c] = await (await fetch(`${RELAIS}/rest/v1/commandes?boutique_id=eq.00000000-0000-4000-8000-000000000003&contact_telephone=eq.%2B21620555888&select=en_attente_arrivage`, {
      headers: { apikey: cle, authorization: `Bearer ${cle}` },
    })).json();
    verifie(c?.en_attente_arrivage === true, "en base : la commande attend son arrivage");
    await pause(1200);
    await capture(page, "selma-precommande-merci");
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("reponse")) {
  console.log("\n== 2 quinquies. Maison Selma : la réponse se perd, la commande non ==");
  // Alpha du 04/01 (clients N058, nadia N086) : la page fermée pendant « Envoi de la commande », la commande
  // était passée, le panier restait plein, et l'on commandait deux fois.
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  // (un numéro à elle : on compte ses commandes, et d'autres parties du parcours en passent sous le 20 555 999)
  const passees = async () => (await fetch(`${RELAIS}/rest/v1/commandes?boutique_id=eq.00000000-0000-4000-8000-000000000003&contact_telephone=eq.%2B21620555666&select=numero&order=created_at`, {
    headers: { apikey: cle, authorization: `Bearer ${cle}` },
  })).json();
  const remplis = async (page) => {
    await page.goto(S + "/produit/pull-merinos", { waitUntil: "networkidle" });
    await clic(page, page.locator(".valeur", { hasText: /^M/ }).first());
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
    await page.goto(S + "/commande", { waitUntil: "networkidle" });
  };
  const confirme = async (page) => {
    // La seconde fois, l'adresse est déjà là.
    if (!(await page.getByLabel("Nom et prénom").inputValue())) await remplitAdresse(page, { nom: "Amel Trabelsi", adresse: "3 rue du Lac", ville: "Tunis", gouvernorat: "Tunis" });
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await clic(page, page.locator(".tunnel-bouton"));
  };
  // L'envoi arrive au serveur, sans que la page reçoive sa réponse. Par node:http, vers 127.0.0.1 : « route.fetch » ne connaît pas *.localhost.
  const arrive = async (route) => {
    const q = route.request();
    const u = new URL(q.url());
    const entetes = { ...(await q.allHeaders()), host: u.host };
    for (const k of Object.keys(entetes)) if (k.startsWith(":")) delete entetes[k];
    return new Promise((ok, non) => {
      const envoi = requeteHttp({ host: "127.0.0.1", port: u.port, path: u.pathname, method: "POST", headers: entetes }, (rep) => { rep.resume(); rep.on("end", () => ok(rep.statusCode)); });
      envoi.on("error", non);
      envoi.end(q.postDataBuffer());
    });
  };
  let numero = "";

  await etape("la page fermée pendant l'envoi : au retour, la boutique dit que la commande est passée, le panier est vide", async () => {
    const page = await ctx.newPage();
    t.espion(page, "selma-reponse-fermee", () => true);
    await remplis(page);
    await confirmeNumero(page, "20555666", "20 555 666");
    const arrivee = new Promise((ok) => void page.route("**/commande/passer", async (r) => ok(await arrive(r))));
    await confirme(page);
    verifie((await arrivee) === 200, "la commande arrive au serveur");
    await page.close({ runBeforeUnload: false });
    [{ numero } = { numero: "" }] = await passees();
    verifie(/^SEL-/.test(numero), `la commande est en base (${numero}), la page n'en a rien su`);
    const retour = await ctx.newPage();
    t.espion(retour, "selma-reponse-retour");
    await retour.goto(S + "/", { waitUntil: "networkidle" });
    const ligne = retour.locator(".commande-retrouvee");
    await ligne.waitFor({ timeout: 8000 });
    verifie((await ligne.innerText()).replace(/\s+/g, " ").includes(`Votre commande ${numero} est bien enregistrée`), `l'accueil : « ${(await ligne.innerText()).replace(/\s+/g, " ").trim()} »`);
    verifie(await retour.evaluate(() => document.documentElement.scrollWidth) <= 390, "rien ne déborde en largeur");
    await capture(retour, "selma-commande-retrouvee");
    await retour.goto(S + "/commande", { waitUntil: "networkidle" });
    verifie((await retour.locator(".tunnel-deja-numero").innerText()) === numero, "la page de commande : « Votre commande … est enregistrée », le panier est vide");
    await clic(retour, retour.getByRole("link", { name: "Revoir ma commande" }));
    await retour.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    verifie((await retour.locator(".merci").innerText()).includes(numero), "et la page de fin s'ouvre");
    // Lue, c'est-à-dire active : sur une machine chargée, le texte du serveur s'affiche bien avant.
    await retour.waitForFunction(() => Object.entries(localStorage).some(([k, v]) => k.startsWith("skanecom.commande-passee.") && JSON.parse(v).vue === true), null, { timeout: 10000 });
    await retour.goto(S + "/catalogue", { waitUntil: "networkidle" });
    verifie((await retour.locator(".commande-retrouvee").count()) === 0, "la page de fin vue, on ne le redit plus");
    await retour.close();
  });

  await etape("la réponse arrivée, la page fermée avant la page de fin : dit sur toutes les pages et dans tous les onglets, jusqu'à la croix (alpha, clients N058)", async () => {
    const page = await ctx.newPage();
    t.espion(page, "selma-coupee-avant-la-fin", () => true);
    await remplis(page);
    // La page de fin ne vient jamais : la réponse est lue, puis l'onglet se ferme.
    await page.route("**/commande/merci**", () => {});
    const reponse = page.waitForResponse((r) => r.url().endsWith("/commande/passer"));
    await confirme(page);
    verifie((await (await reponse).json()).ok === true, "la réponse est arrivée à la page");
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("skanecom.commande-passee.")), null, { timeout: 5000 });
    await page.close({ runBeforeUnload: false });
    const derniere = (await passees()).at(-1).numero;
    const [un, deux] = [await ctx.newPage(), await ctx.newPage()];
    t.espion(un, "selma-coupee-retour"); t.espion(deux, "selma-coupee-autre-onglet");
    await un.goto(S + "/", { waitUntil: "networkidle" });
    await deux.goto(S + "/catalogue", { waitUntil: "networkidle" });
    for (const [q, ou] of [[un, "l'accueil"], [deux, "un autre onglet"]]) {
      verifie((await q.locator(".commande-retrouvee").innerText()).replace(/\s+/g, " ").includes(`Votre commande ${derniere} est bien enregistrée`), `${ou} le dit`);
    }
    await un.goto(S + "/panier", { waitUntil: "networkidle" });
    // Le tiroir s'ouvre par-dessus la ligne : il dit lui-même pourquoi il est vide.
    const tiroir = un.locator(".tiroir-panier", { hasText: "Votre panier est vide" });
    await tiroir.waitFor({ timeout: 5000 });
    verifie((await tiroir.innerText()).replace(/\s+/g, " ").includes(`Votre commande ${derniere} est bien enregistrée`), "le tiroir du panier vide le dit aussi");
    await capture(un, "selma-panier-vide-commande-passee");
    await un.keyboard.press("Escape");
    await tiroir.waitFor({ state: "hidden", timeout: 5000 });
    await clic(un, un.locator(".commande-retrouvee-fermer"));
    await deux.locator(".commande-retrouvee").waitFor({ state: "detached", timeout: 5000 });
    verifie((await un.locator(".commande-retrouvee").count()) === 0, "la croix la referme, dans les deux onglets");
    await un.close(); await deux.close();
  });

  await etape("le réseau coupé avant la réponse : la page de fin s'ouvre quand même ; coupé avant l'envoi : le panier reste", async () => {
    const page = await ctx.newPage();
    t.espion(page, "selma-reponse-coupee", () => true);
    const avant = (await passees()).length;
    await remplis(page);
    await page.route("**/commande/passer", (r) => r.abort("connectionreset"), { times: 1 });
    await confirme(page);
    await page.locator(".tunnel [role=alert]", { hasText: /connexion|réseau|hors ligne/i }).first().waitFor({ timeout: 8000 });
    verifie((await passees()).length === avant && (await page.locator(".tunnel-ligne").count()) === 1, "rien n'est arrivé : la page le dit, le panier reste");
    await page.route("**/commande/passer", async (r) => { await arrive(r); await r.abort("connectionreset"); }, { times: 1 });
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    const apres = await passees();
    verifie(apres.length === avant + 1 && (await page.locator(".merci").innerText()).includes(apres.at(-1).numero), `arrivée, la réponse perdue : la page de fin de ${apres.at(-1)?.numero} s'ouvre, une seule commande`);
    await page.close();
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (joue("quincaillerie")) {
  console.log("\n== 3. Quincaillerie du Sud (gabarit technique), grand écran ==");
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "quincaillerie-commande");

  await etape("fiche perceuse → panier → commande", async () => {
    await page.goto(Q + "/produit/perceuse-visseuse-14v", { waitUntil: "networkidle" });
    const kit = page.locator(".valeur", { hasText: /Kit 2 batteries/ });
    if (await kit.count()) await clic(page, kit);
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    await clic(page, page.locator(".confirmation-ajout").getByRole("link", { name: /^Commander/ }));
    await page.waitForURL(/\/commande$/);
    await page.locator(".tunnel-totaux").waitFor();
    await capture(page, "quincaillerie-commande-vide");
  });

  await etape("numéro, adresse à Sfax, puis le retrait en magasin", async () => {
    await confirmeNumero(page, "98765432", "98 765 432");
    verifie((await page.locator(".tunnel-relance").count()) === 0, "la quincaillerie ne relance pas ses paniers : le tunnel n'en dit rien");
    const choix = page.locator(".tunnel-choix");
    verifie((await choix.count()) === 1 && (await choix.locator('input[value="domicile"]').isChecked()),
      "le retrait est proposé ; la livraison à domicile reste le choix par défaut");
    verifie(/Retrait au magasin de Sfax\s+Vous venez la chercher\. Prête sous 2 heures/.test(await choix.innerText()), `le magasin et son temps de préparation : « ${(await choix.locator(".tunnel-mode").nth(1).innerText()).replace(/\s+/g, " ")} »`);
    await remplitAdresse(page, { nom: "Karim Trabelsi", adresse: "Route de Gabès km 4", ville: "Sfax", gouvernorat: "Sfax" });
    note("INFO  ", `livraison : ${(await page.locator(".tunnel-livraison").innerText()).replace(/\s+/g, " ")}`);
    await capture(page, "quincaillerie-commande-remplie");
    const totalDomicile = await page.locator(".tunnel-bouton").innerText();

    // Finalement, il passe au comptoir.
    await clic(page, choix.getByText("Retrait au magasin de Sfax"));
    await page.waitForFunction(() => document.querySelector(".tunnel-totaux")?.textContent?.includes("Gratuit"), null, { timeout: 5000 }).catch(() => {});
    const sousTotal = (await page.locator(".tunnel-totaux > div").first().innerText()).replace(/\D/g, "");
    const totalRetrait = await page.locator(".tunnel-bouton").innerText();
    verifie((await page.locator(`input[autocomplete="address-line1"]`).count()) === 0 && (await page.locator(".tunnel-magasin").innerText()).includes("Route de Tunis, km 3"),
      "plus d'adresse à saisir : le magasin à la place, avec ses horaires");
    verifie((await page.locator(".tunnel-totaux").innerText()).includes("Retrait en magasin") && totalRetrait.replace(/\D/g, "") === sousTotal && totalRetrait !== totalDomicile,
      `le récapitulatif relu en base : retrait gratuit, total ${totalRetrait.replace(/\s+/g, " ")} (au lieu de ${totalDomicile.replace(/\s+/g, " ")})`);
    verifie((await page.locator(".tunnel-mode").last().innerText()).includes("au comptoir"), "le paiement se fait au comptoir");
    await clic(page, page.getByLabel(/^Une précision pour la boutique/));
    await tape(page, "Mon frère Sami passera vers 17 h");
    await capture(page, "quincaillerie-commande-retrait", true);
    await clic(page, page.locator(".tunnel-conditions input[type=checkbox]"));
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    await pause(400);
    const merci = await page.locator(".merci").innerText();
    verifie(merci.includes(`QDS-${annee}-00001`), "numéro de commande de la quincaillerie (son préfixe, son compteur)");
    verifie(merci.includes("À retirer au magasin") && merci.includes("Route de Tunis, km 3") && merci.includes("Retrait et paiement"),
      "la page de fin : où la retirer, et le paiement au comptoir");
    verifie(merci.includes("Votre précision") && merci.includes("Mon frère Sami passera vers 17 h"), "la précision écrite se relit : elle est bien passée (alpha, clients N078)");
    await capture(page, "quincaillerie-merci");
  });

  await etape("mes commandes : la commande, où la retirer ; puis un autre numéro", async () => {
    await clic(page, page.locator(".merci-actions").getByRole("link", { name: "Suivre mes commandes" }));
    await page.waitForURL(/\/compte#commandes$/);
    await page.locator(".compte-carte").first().waitFor({ timeout: 8000 });
    const carte = await page.locator(".compte-carte").first().innerText();
    verifie(carte.includes(`QDS-${annee}-00001`) && carte.includes("À retirer : Route de Tunis, km 3, Sfax")
      && carte.includes("La boutique vous appelle pour la confirmer"),
      "sa commande, où la retirer, et où elle en est");
    verifie(carte.includes("Votre précision : « Mon frère Sami passera vers 17 h »"), "son compte garde aussi la précision qu'il a écrite");
    const liens = await page.locator(".compte-carte").first().locator(".compte-joindre a").evaluateAll((l) => l.map((a) => decodeURIComponent(a.href)));
    verifie(liens.length === 2 && liens[0].includes(`ma commande QDS-${annee}-00001`) && liens[1].startsWith("tel:"),
      `pas encore partie : « Écrire à la boutique » pour la changer ou l'annuler, le numéro de commande déjà écrit, ou l'appeler (${liens.join(" · ")})`);
    verifie((await page.locator(".compte-moi").innerText()).includes("+216 98 765 432"), "connecté avec le numéro confirmé au tunnel");
    const etapeDuMoment = page.locator(".compte-carte").first().locator(".compte-frise [aria-current=step]");
    verifie((await etapeDuMoment.innerText()).trim() === "Reçue", "la frise de suivi marque « Reçue » (retrait : Reçue, Confirmée, Prête, Retirée)");
    await capture(page, "quincaillerie-mes-commandes");
    // Un autre numéro, sans commande : la connexion par SMS, puis la liste vide.
    await clic(page, page.getByRole("button", { name: "Se déconnecter" }));
    await page.locator(".compte-connexion").waitFor();
    await clic(page, page.getByLabel("Téléphone"));
    await tape(page, "22 333 444");
    await clic(page, page.getByRole("button", { name: "Recevoir le code" }));
    await page.getByLabel("Code reçu par SMS").waitFor();
    await tape(page, await codeRecu("22333444"));
    await page.locator(".compte-vide").waitFor({ timeout: 8000 });
    verifie((await page.locator(".compte-vide").innerText()).includes("Aucune commande"), "un numéro sans commande : la page le dit, et propose le catalogue");
    await capture(page, "quincaillerie-mes-commandes-vide");
  });

  await etape("la même commande, suivie sans compte : qui prévenir pour la changer", async () => {
    await page.goto(Q + "/suivi", { waitUntil: "networkidle" });
    await clic(page, page.locator("#suivi-numero"));
    await tape(page, `QDS-${annee}-00001`);
    await clic(page, page.locator("#suivi-telephone"));
    await tape(page, "98 765 432");
    await page.keyboard.press("Enter");
    const resultat = page.locator(".suivi-resultat");
    await resultat.waitFor({ timeout: 8000 });
    const liens = await resultat.locator(".compte-joindre a").evaluateAll((l) => l.map((a) => decodeURIComponent(a.href)));
    verifie(liens.length === 2 && liens[0].includes(`ma commande QDS-${annee}-00001`) && liens[1].startsWith("tel:"),
      `suivie par numéro : « Écrire à la boutique » aussi, le numéro de commande déjà écrit, ou l'appeler (${liens.join(" · ")})`);
    verifie(!(await resultat.innerText()).includes("Sami"), "le suivi sans compte ne montre pas la précision écrite : elle peut dire un étage, un code, un absent");
    await capture(page, "quincaillerie-suivi-joindre");
    // Son numéro et son téléphone, d'autres les connaissent (alpha, clients N062) : la suivre, oui ; la changer, dans son compte.
    verifie(await resultat.getByRole("button", { name: /corriger|livrer plutôt|annul/i }).count() === 0, "la commande d'un compte ne se change pas d'ici");
    verifie(/connectez-vous : un code vous est envoyé/.test(await resultat.locator(".suivi-connexion").innerText()), "la page dit pourquoi, et propose de se connecter");
    await clic(page, resultat.getByRole("link", { name: "Me connecter avec un code" }));
    await page.waitForURL(/\/compte#commandes$/);
  });

  await etape("connecté : la faire livrer plutôt, les frais d'abord", async () => {
    await clic(page, page.getByRole("button", { name: "Se déconnecter" }));
    await page.locator(".compte-connexion").waitFor();
    await clic(page, page.getByLabel("Téléphone"));
    await tape(page, "98 765 432");
    await clic(page, page.getByRole("button", { name: "Recevoir le code" }));
    await page.getByLabel("Code reçu par SMS").waitFor();
    await tape(page, await codeRecu("98765432"));
    const carte = page.locator(".compte-carte").first();
    await carte.waitFor({ timeout: 8000 });
    // Il ne pourra pas venir (bêta, Hajer H036) : les frais se lisent d'abord, rien n'a changé tant qu'il n'accepte pas.
    await clic(page, carte.getByRole("button", { name: "La faire livrer plutôt" }));
    const chezLui = carte.locator(".corriger-ouvert");
    await clic(page, chezLui.getByLabel("Adresse", { exact: true }));
    await tape(page, "8 rue Ibn Khaldoun");
    await clic(page, chezLui.getByLabel("Ville"));
    await tape(page, "Hammam-Lif");
    await chezLui.getByLabel("Gouvernorat").selectOption({ label: "Ben Arous" });
    await clic(page, chezLui.getByRole("button", { name: "Voir les frais" }));
    await chezLui.locator(".corriger-accord").waitFor({ timeout: 8000 });
    const accord = (await chezLui.locator(".corriger-accord p").innerText()).replace(/\s+/g, " ");
    verifie(/TND.*TND/.test(accord), `à livrer plutôt : les frais et le nouveau total avant d'accepter (« ${accord} »)`);
    await capture(page, "quincaillerie-compte-a-livrer");
    await clic(page, chezLui.getByRole("button", { name: "Garder le retrait" }));
    verifie((await carte.innerText()).includes("À retirer : Route de Tunis, km 3, Sfax"), "« Garder le retrait » : elle attend toujours au magasin");
  });

  await etape("retirée : un problème avec un article (service après-vente)", async () => {
    // La commande est retirée au comptoir : la base le note (clé de service
    // de l'API locale, comme le ferait le backoffice).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const r = await fetch(`${RELAIS}/rest/v1/commandes?numero=eq.QDS-${annee}-00001`, {
      method: "PATCH",
      headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ statut: "livree" }),
    });
    verifie(r.ok, `la commande est retirée (${r.status})`);
    await page.reload({ waitUntil: "networkidle" });
    const carte = page.locator(".compte-carte").first();
    await carte.locator(".sav-signaler").waitFor({ timeout: 8000 });
    await clic(page, carte.getByRole("button", { name: "Un problème avec un article ?" }));
    const formulaire = carte.locator(".sav-formulaire");
    verifie((await formulaire.innerText()).includes("Perceuse"), "l'article de la commande est là, sans rien à chercher");
    await clic(page, formulaire.getByLabel("Ce qui ne va pas"));
    await tape(page, "Ne marche");
    await clic(page, formulaire.getByRole("button", { name: "Envoyer la demande" }));
    verifie((await formulaire.getByRole("alert").innerText()).includes("10 caractères"), "une description trop courte est signalée, rien ne part");
    await tape(page, " plus : la batterie ne tient pas la charge plus de dix minutes.");
    await clic(page, formulaire.getByLabel(/Numéro de série/));
    await tape(page, "PV14-2026-0457");
    await capture(page, "quincaillerie-sav-formulaire");
    await clic(page, formulaire.getByRole("button", { name: "Envoyer la demande" }));
    await carte.locator(".sav-envoyee").waitFor({ timeout: 8000 });
    verifie((await carte.locator(".sav-envoyee").innerText()).includes("Demande SAV-00001 envoyée"), "la demande est numérotée, la boutique rappelle");
    await page.locator(".sav-mes").waitFor({ timeout: 8000 });
    verifie((await page.locator(".sav-mes").innerText()).includes("Reçue : la boutique vous rappelle"), "« Mes demandes » dit où elle en est");
    verifie((await carte.innerText()).includes("Retirée au magasin : Route de Tunis, km 3, Sfax"), "la commande dit qu'elle a été retirée");
    verifie((await carte.locator(".compte-frise [data-faite]").count()) === 4 && (await carte.locator(".compte-frise [aria-current=step]").innerText()).trim() === "Retirée",
      "la frise est complète, jusqu'à « Retirée »");
    await capture(page, "quincaillerie-sav-envoyee", true);
    // Une seconde demande sur le même article : plus de formulaire qui ne
    // pourrait rien envoyer — la carte dit la demande en cours.
    verifie((await carte.getByRole("button", { name: "Un problème avec un article ?" }).count()) === 0,
      "l'article a sa demande : plus de « Un problème… », qui ouvrait un formulaire sans issue");
    await page.reload({ waitUntil: "networkidle" });
    const deja = page.locator(".compte-carte").first().locator(".sav-deja");
    await deja.waitFor({ timeout: 8000 });
    verifie((await deja.innerText()).includes("demande SAV-00001 en cours"), "la page rouverte : la demande en cours sur l'article");
    await page.goto(Q + "/garantie-et-sav", { waitUntil: "networkidle" });
    const g = await page.locator("main").innerText();
    verifie(g.includes("Garantie 12 mois") && g.includes("Revendeur officiel Atelier Pro") && g.includes("Faire une demande"),
      "la page Garantie et SAV : la garantie annoncée, le revendeur officiel, comment faire");
    await capture(page, "quincaillerie-garantie-sav", true);
  });

  await etape("retirée : l'avis sur l'article reçu, relu, puis sur la fiche", async () => {
    await page.goto(Q + "/compte#commandes", { waitUntil: "networkidle" });
    const bloc = page.locator(".compte-carte").first().locator(".avis-commande");
    await bloc.waitFor({ timeout: 8000 });
    verifie((await bloc.innerText()).includes("Perceuse"), "sous la commande retirée : l'article reçu, à noter");
    // Au clavier : le bouton pressé disparaît, le curseur doit suivre (il tombait sur la page).
    const noter = bloc.getByRole("button", { name: "Donner mon avis" });
    await noter.focus();
    await page.keyboard.press("Enter");
    const f = bloc.locator(".avis-formulaire");
    await f.waitFor();
    await pause(200);
    verifie(await page.evaluate(() => document.activeElement?.closest(".avis-formulaire") !== null && document.activeElement?.getAttribute("type") === "radio"),
      "ouvert au clavier : le curseur est sur les étoiles");
    await clic(page, f.getByRole("button", { name: "Annuler" }));
    await pause(200);
    verifie(await page.evaluate(() => document.activeElement?.textContent?.trim() === "Donner mon avis"), "« Annuler » : le curseur revient sur « Donner mon avis »");
    await clic(page, noter);
    await clic(page, f.getByRole("button", { name: "Publier mon avis" }));
    verifie((await f.getByRole("alert").innerText()).includes("Choisissez une note"), "sans note, rien ne part");
    await clic(page, f.locator(".avis-saisie-etoiles label").nth(4));
    verifie((await f.locator(".avis-saisie-mot").innerText()).includes("Excellent"), "cinq étoiles : « Excellent »");
    await clic(page, f.getByLabel(/Votre avis/));
    await tape(page, "Puissante et légère, la batterie de rechange change tout sur un chantier.");
    await capture(page, "quincaillerie-avis-formulaire");
    await clic(page, f.getByRole("button", { name: "Publier mon avis" }));
    await bloc.locator(".avis-merci").waitFor({ timeout: 8000 });
    verifie((await bloc.locator(".avis-merci").innerText()).includes("après relecture"), "l'avis part, relu avant publication (réglage par défaut)");
    verifie(await page.evaluate(() => document.activeElement?.classList.contains("avis-merci") === true), "envoyé : le curseur est sur le remerciement");
    await pause(600);
    verifie((await bloc.innerText()).includes("En relecture"), "l'article dit « En relecture »");
    // Ce que la vitrine lit (public.avis_produit, la fonction de la fiche — la
    // page, elle, se renouvelle dans les cinq minutes de son cache).
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
    const lue = async () => (await (await fetch(`${RELAIS}/rest/v1/rpc/avis_produit`, {
      method: "POST",
      headers: { apikey: anon, authorization: `Bearer ${anon}`, "content-type": "application/json" },
      body: JSON.stringify({ p_boutique_id: "00000000-0000-4000-8000-000000000002",
        p_produit_id: (await (await fetch(`${RELAIS}/rest/v1/vitrine_produits?boutique_id=eq.00000000-0000-4000-8000-000000000002&slug=eq.perceuse-visseuse-14v&select=id`,
          { headers: { apikey: anon, authorization: `Bearer ${anon}` } })).json())[0]?.id }),
    })).json());
    verifie((await lue()).total === 0, "en relecture : la vitrine n'en montre rien");
    // La boutique le publie (clé de service de l'API locale, comme le ferait le backoffice).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const r = await fetch(`${RELAIS}/rest/v1/avis?boutique_id=eq.00000000-0000-4000-8000-000000000002&statut=eq.en_attente`, {
      method: "PATCH",
      headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ statut: "publie", modere_le: new Date().toISOString() }),
    });
    verifie(r.ok, `la boutique le publie (${r.status})`);
    const publie = await lue();
    verifie(publie.total === 1 && publie.moyenne === 5 && publie.avis[0].texte.includes("la batterie de rechange change tout") && !("client" in publie.avis[0]),
      "publié : la vitrine lit la note et l'avis (sans rien du client que son prénom)");
  });

  await etape("les conditions de vente, gabarit technique", async () => {
    await page.goto(Q + "/conditions-de-vente", { waitUntil: "networkidle" });
    verifie((await page.locator("main").innerText()).includes("offerte à partir de 500,000"), "le seuil de livraison offerte de la quincaillerie");
    verifie((await page.locator("main").innerText()).includes("retirer sa commande au magasin, sans frais : Route de Tunis, km 3, Sfax"),
      "et le retrait en magasin, avec son adresse");
    await capture(page, "quincaillerie-conditions-de-vente");
  });

  await etape("compte professionnel : demandé, validé, prix pro jusqu'au devis", async () => {
    await page.goto(Q + "/compte#commandes", { waitUntil: "networkidle" });
    const espace = page.locator(".pro-espace");
    await espace.waitFor({ timeout: 8000 });
    verifie((await espace.innerText()).includes("Vous êtes un professionnel"), "« Mes commandes » invite à demander un compte pro");
    // Le même lien, au pied de la page, quand on est déjà dans « Mon compte » : l'écran y va.
    const pied = page.locator("footer").getByRole("link", { name: "Vous êtes un professionnel ?" });
    await pied.scrollIntoViewIfNeeded();
    await clic(page, pied);
    verifie(await page.waitForFunction(() => { const r = document.getElementById("pro")?.getBoundingClientRect(); return Boolean(r && r.top >= 0 && r.top < innerHeight / 2); }, null, { timeout: 4000 }).then(() => true, () => false),
      "le lien du pied de page y mène, même depuis « Mon compte »");
    await clic(page, espace.getByRole("button", { name: "Demander un compte pro" }));
    await clic(page, page.getByLabel("Raison sociale"));
    await tape(page, "Atelier Hédi");
    // Le même contrôle qu'à la facture (testeurs du 23/12, N031) : sans sa lettre, le matricule est refusé ici, pas à la commande.
    await clic(page, page.getByLabel("Matricule fiscal"));
    await tape(page, "7654321");
    await clic(page, espace.getByRole("button", { name: "Envoyer la demande" }));
    verifie((await espace.innerText()).includes("sept chiffres et une lettre") && await page.evaluate(() => document.activeElement?.getAttribute("name")) === "matricule_fiscal",
      "un matricule sans sa lettre : refusé tout de suite, le curseur dessus");
    await page.keyboard.press("End");
    await tape(page, "B/A/000");
    await previensEquipe(true);
    await clic(page, espace.getByRole("button", { name: "Envoyer la demande" }));
    await page.locator(".pro-espace[data-statut=demande]").waitFor({ timeout: 8000 });
    verifie((await espace.innerText()).includes("Demande envoyée"), "la demande part, la page le dit");
    verifie(await courrielRecu("gerant@quincaillerie.test", "Atelier Hédi demande un compte professionnel"), "le gérant l'apprend par e-mail aussitôt (« Prévenir l'équipe : aussi par e-mail »)");
    await capture(page, "quincaillerie-compte-pro-demande");
    // La boutique valide (clé de service de l'API locale, comme le ferait le backoffice).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const r = await fetch(`${RELAIS}/rest/v1/comptes_pro?raison_sociale=eq.${encodeURIComponent("Atelier Hédi")}`, {
      method: "PATCH",
      headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ statut: "valide", decide_le: new Date().toISOString() }),
    });
    verifie(r.ok, `la boutique valide le compte (${r.status})`);
    await page.goto(Q + "/produit/perceuse-visseuse-14v", { waitUntil: "networkidle" });
    const bloc = page.locator(".fiche-prix-pro");
    await bloc.waitFor({ timeout: 8000 });
    const texte = (await bloc.innerText()).replace(/\s+/g, " ");
    verifie(texte.includes("131,000") && texte.includes("149,000"), `la fiche : le prix pro, le public barré à côté (${texte})`);
    await capture(page, "quincaillerie-fiche-prix-pro");
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    verifie((await page.locator(".confirmation-ajout").innerText()).includes("131,000"), "la confirmation de l'ajout : au prix pro");
    await clic(page, page.locator(".confirmation-ajout").getByRole("button", { name: /^Voir le panier/ }));
    await page.locator(".tiroir-panier[role=dialog]").waitFor();
    verifie((await page.locator(".tiroir-panier .panier-ligne").first().innerText()).includes("131,000"), "le panier : au prix pro");
    await clic(page, page.locator(".tiroir-panier").getByRole("link", { name: "Commander" }));
    await page.waitForURL(/\/commande$/);
    // Le devis lit la session de l'acheteur, comme la commande : même prix des deux côtés.
    await page.locator(".tunnel-tarif-pro").waitFor({ timeout: 8000 });
    verifie((await page.locator(".tunnel-tarif-pro").innerText()).includes("18,000"), "le récapitulatif : tarif pro, 18 TND d'économie");
    // La facture reprend la société du compte professionnel (N032).
    await clic(page, page.getByLabel(/Je veux une facture au nom d'une société/));
    const societe = await page.locator(".tunnel-facture-champs input:not([type=checkbox])").evaluateAll((l) => l.map((x) => x.value));
    verifie(societe[0] === "Atelier Hédi" && societe[1] === "7654321B/A/000" && (await page.locator(".tunnel-facture-champs").innerText()).includes("Reprise de votre compte professionnel"),
      `la facture au nom de sa société, sans rien retaper (${societe.join(" · ")})`);
    await capture(page, "quincaillerie-tunnel-tarif-pro");
    // Les cartes d'un rayon aussi : « Pro » et le prix pro, en une lecture pour la page.
    await page.goto(Q + "/categorie/outillage", { waitUntil: "networkidle" });
    const carte = page.locator(".te-carte", { hasText: "Perceuse-visseuse" });
    await carte.locator(".carte-pro").waitFor({ timeout: 8000 });
    verifie((await carte.locator(".te-carte-prix").innerText()).includes("131,000"), "les cartes du rayon : la pastille « Pro », dès le prix pro");
    verifie((await page.locator(".te-carte [data-pro]").count()) === (await page.locator(".te-carte").count()), "chaque carte du rayon a son prix pro");
    await capture(page, "quincaillerie-rayon-prix-pro");
  });

  await etape("panier du pro : une promotion passe sous son prix, puis finit", async () => {
    // La hausse se taisait, et l'« avant » était un prix qu'il n'avait jamais payé.
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const coute = async (prix) => {
      const r = await fetch(`${RELAIS}/rest/v1/variantes?sku=eq.PV14-SEULE`, { method: "PATCH", headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" },
        body: JSON.stringify({ prix_millimes: prix }) });
      if (!r.ok) throw new Error(`prix : ${r.status}`);
    };
    const tiroir = page.locator(".tiroir-panier[role=dialog]");
    const lit = async () => {
      await page.goto(Q + "/", { waitUntil: "networkidle" });
      await clic(page, page.locator("header button[aria-label*='anier'], header .bouton-panier").first());
      await tiroir.locator(".panier-ligne").first().waitFor({ timeout: 8000 });
      await pause(900);
      return { dit: (await tiroir.locator(".panier-change").allInnerTexts()).join(" ").replace(/\s+/g, " "), total: (await tiroir.locator(".panier-total").first().innerText()).replace(/\s+/g, " ") };
    };
    try {
      await coute(120000);
      const promo = await lit();
      verifie(promo.dit.includes("était à 131,000 TND, il est à 120,000 TND") && promo.total.includes("120,000"), `la promotion lui profite aussi : « ${promo.dit} », ${promo.total}`);
      await coute(149000);
      const fini = await lit();
      verifie(fini.dit.includes("était à 120,000 TND, il est à 131,000 TND") && fini.total.includes("131,000"), `elle finit : son prix pro revient, et c'est dit (« ${fini.dit} », ${fini.total})`);
      const apres = await lit();
      verifie(apres.total.includes("131,000") && !apres.dit.includes("149,000"), `il ne lit jamais le prix public comme le sien (${apres.dit || "rien à dire"})`);
    } finally { await coute(149000); }
  });

  await etape("devis : le panier demandé, chiffré, accepté au tunnel", async () => {
    // Le panier : dix forets seulement (la perceuse de l'étape d'avant en sort), envoyés en demande de devis.
    await page.goto(Q + "/produit/forets-metal-cobalt", { waitUntil: "networkidle" });
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("skanecom.panier.")) localStorage.removeItem(k); });
    await page.reload({ waitUntil: "networkidle" });
    for (let i = 0; i < 9; i++) await page.locator(".achat .qte button").last().click();
    await clic(page, page.locator(".achat .btn-ajout"));
    await page.locator(".confirmation-ajout").waitFor({ timeout: 3000 });
    await clic(page, page.locator(".confirmation-ajout").getByRole("button", { name: /^Voir le panier/ }));
    const tiroir = page.locator(".tiroir-panier[role=dialog]");
    await tiroir.waitFor();
    await clic(page, tiroir.locator(".panier-devis"));
    await page.waitForURL(/\/devis$/);
    await page.locator(".devis-formulaire").waitFor({ timeout: 8000 });
    verifie((await page.locator(".devis-ligne").count()) >= 1, "la page de demande reprend le panier");
    await clic(page, page.getByLabel(/Votre chantier/));
    await tape(page, "Atelier à Gabès, livraison avant la fin du mois");
    await clic(page, page.getByRole("button", { name: "Envoyer la demande de devis" }));
    await page.locator(".devis-envoyee").waitFor({ timeout: 8000 });
    const numero = (await page.locator(".devis-envoyee h2").innerText()).match(/DEV-\d+/)?.[0] ?? "";
    verifie(/^DEV-\d{5}$/.test(numero), `la demande part (${numero}), le panier devient une demande`);
    verifie(await courrielRecu("gerant@quincaillerie.test", `Demande de devis ${numero} d'Atelier Hédi`), "et le gérant reçoit la liste par e-mail, sans ouvrir son backoffice");
    await previensEquipe(false);
    await capture(page, "quincaillerie-devis-envoye");
    // La boutique chiffre et envoie (clé de service de l'API locale, comme le ferait le backoffice).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" };
    const ici = "boutique_id=eq.00000000-0000-4000-8000-000000000002";
    const [{ id }] = await (await fetch(`${RELAIS}/rest/v1/devis?${ici}&numero=eq.${numero}&select=id`, { headers: entetes })).json();
    await fetch(`${RELAIS}/rest/v1/devis_lignes?${ici}&devis_id=eq.${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ prix_devis_millimes: 3500 }) });
    const valide = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const r = await fetch(`${RELAIS}/rest/v1/devis?${ici}&id=eq.${id}`, { method: "PATCH", headers: entetes,
      body: JSON.stringify({ statut: "envoye", envoye_le: new Date().toISOString(), valide_jusqu_au: valide, frais_livraison_millimes: 0, note_boutique: "Prix atelier" }) });
    verifie(r.ok, `la boutique l'envoie (${r.status})`);
    // « Mes devis » : prêt, accepté au tunnel, à ses prix.
    await page.goto(Q + "/compte#commandes", { waitUntil: "networkidle" });
    const carte = page.locator(".devis-carte", { hasText: numero });
    await carte.waitFor({ timeout: 8000 });
    verifie((await carte.innerText()).includes("Prêt") && (await carte.innerText()).includes("35,000"), "« Mes devis » : prêt, 10 × 3,500 = 35,000 TND");
    await capture(page, "quincaillerie-mes-devis");
    await clic(page, carte.getByRole("link", { name: "Accepter et commander" }));
    await page.waitForURL(/\/commande\?devis=/);
    await page.locator(".tunnel-tarif-devis").waitFor({ timeout: 8000 });
    verifie((await page.getByRole("button", { name: "Modifier le panier" }).count()) === 0, "au tunnel du devis, ses lignes sont figées");
    for (const [label, valeur] of [["Nom et prénom", "Hédi Mansouri"], [/^Adresse/, "Zone industrielle, lot 12"], ["Ville ou délégation", "Gabès"]]) {
      await page.getByLabel(label).fill(valeur);
    }
    await page.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: "Gabès" });
    await page.waitForTimeout(800);
    verifie((await page.locator(".tunnel-totaux").innerText()).includes("35,000"), "le récapitulatif : les prix du devis, livraison offerte");
    await capture(page, "quincaillerie-tunnel-devis");
    await page.locator(".tunnel-conditions input[type=checkbox]").check();
    await clic(page, page.locator(".tunnel-bouton"));
    await page.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
    await page.locator(".merci").waitFor();
    verifie((await page.locator(".merci").innerText()).includes("35,000"), "la commande naît aux prix du devis (35,000 TND)");
    await capture(page, "quincaillerie-merci-devis");
  });

  await etape("devis : le lien ouvert sans session, la connexion sur place", async () => {
    // L'électricienne du jeu de démo (compte relié par outils/api-locale.sh) ouvre
    // le lien de son devis sur un autre téléphone : pas de session.
    const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const p = await tel.newPage();
    await p.goto(Q + "/commande?devis=DEV-00002", { waitUntil: "networkidle" });
    const connexion = p.locator(".tunnel-vide .compte-connexion");
    await connexion.waitFor({ timeout: 8000 });
    verifie((await connexion.innerText()).includes("Votre devis vous attend"), "sans session : la connexion par SMS, pas une erreur");
    await p.getByLabel("Téléphone").fill("22 345 002");
    await p.getByRole("button", { name: "Recevoir le code" }).click();
    await p.getByLabel("Code reçu par SMS").fill(await codeRecu("22345002"));
    await p.locator(".tunnel-tarif-devis").waitFor({ state: "attached", timeout: 8000 });
    verifie((await p.locator(".tunnel-recap").textContent()).includes("Prix du devis DEV-00002"), "connectée : le devis s'ouvre, à ses prix");
    await capture(p, "quincaillerie-devis-lien-connexion");
    await tel.close();
  });
  await ctx.close();
}

if (joue("compte")) {
  console.log("\n== Supprimer mon compte, au téléphone (Maymar) ==");
  const M = t.adresse("maymar.localhost");
  const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const p = await tel.newPage();
  const connecte = async (lisible, numero) => {
    await p.goto(M + "/compte#commandes", { waitUntil: "networkidle" });
    await clic(p, p.getByLabel("Téléphone"));
    await tape(p, lisible);
    await clic(p, p.getByRole("button", { name: "Recevoir le code" }));
    await p.getByLabel("Code reçu par SMS").waitFor();
    await tape(p, await codeRecu(numero));
    await p.locator(".compte-liste, .compte-vide").first().waitFor({ timeout: 10000 });
  };
  // « Supprimer mon compte » est dans « Mes données » (le menu du compte), confirmé d'un second geste.
  const demande = async () => {
    await clic(p, p.locator(".compte-nav a", { hasText: "Mes données" }));
    await clic(p, p.getByRole("button", { name: "Supprimer mon compte…" }));
    await p.locator(".compte-supprimer-confirmer").waitFor();
    await clic(p, p.getByRole("button", { name: "Oui, supprimer mon compte" }));
    await p.waitForFunction(() => document.querySelector(".compte-supprimer-cadre [role=alert]") || document.querySelector(".compte-vide[role=status]"), null, { timeout: 10000 });
  };
  await etape("une commande encore en cours : la suppression est refusée, et dite", async () => {
    await connecte("22 487 190", "22487190"); // sa commande est « reçue » (jeu de démo)
    await demande();
    verifie((await p.locator(".compte-supprimer-cadre").innerText()).includes("C'est définitif"), "« Supprimer mon compte » dans « Mes données », confirmé d'un second geste");
    verifie((await p.locator(".compte-supprimer-cadre [role=alert]").innerText()).includes("Une commande est encore en cours"), "refusée : la commande en cours est la raison dite");
    await capture(p, "compte-supprimer-refus");
    await clic(p, p.getByRole("button", { name: "Garder mon compte" }));
    await clic(p, p.locator(".compte-sortie"));
    await p.getByLabel("Téléphone").waitFor();
  });
  await etape("plus rien en cours : supprimé, le message sous les yeux", async () => {
    await connecte("23 119 065", "23119065"); // sa seule commande est annulée
    await demande();
    const h = p.locator(".compte-vide[role=status] h2");
    verifie((await h.innerText()) === "Votre compte est supprimé.", "« Votre compte est supprimé. »");
    verifie(await h.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "le message est à l'écran, pas resté sous le pli");
    verifie(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde en largeur");
    await capture(p, "compte-supprimer-fait");
    await p.reload({ waitUntil: "networkidle" });
    verifie(await p.getByLabel("Téléphone").count() === 1, "rechargée : plus de session, la connexion par code");
  });
  await etape("la boutique permet l'annulation : la cliente annule elle-même sa commande pas encore confirmée", async () => {
    // « Je me suis trompée » : Amel annule la commande qu'elle a passée chez
    // Maison Selma au début de ce parcours (reçue, pas encore confirmée) — pas
    // une commande du jeu de démo de Maymar, que le parcours de gestion compte.
    // Le réglage, comme la gérante l'allume (Réglages → Commandes) : ici par l'API, la scène est celle de la cliente.
    const reglage = (valeur) => fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL ?? RELAIS}/rest/v1/reglages?on_conflict=boutique_id,cle`, {
      method: "POST",
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
                 "content-type": "application/json", prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ boutique_id: "00000000-0000-4000-8000-000000000003", cle: "commande.annulation_client", valeur }),
    });
    await reglage(true);
    // (le compte de l'étape d'avant est supprimé : plus de session à fermer)
    await p.goto(S + "/compte#commandes", { waitUntil: "networkidle" });
    await clic(p, p.getByLabel("Téléphone"));
    await tape(p, "20 555 123");
    await clic(p, p.getByRole("button", { name: "Recevoir le code" }));
    await p.getByLabel("Code reçu par SMS").waitFor();
    await tape(p, await codeRecu("20555123"));
    await p.locator(".compte-liste").waitFor({ timeout: 10000 });
    const num = `SEL-${annee}-00001`;
    const carte = p.locator(".compte-carte", { hasText: num });
    await clic(p, carte.getByRole("button", { name: "Annuler ma commande" }));
    verifie((await carte.locator(".compte-annuler-ouvert").innerText()).includes("pas encore confirmée"), "une confirmation d'abord, qui dit pourquoi c'est possible");
    await capture(p, "compte-annuler-confirmer");
    await clic(p, carte.getByRole("button", { name: "Oui, l'annuler" }));
    await p.waitForFunction(() => !document.querySelector(".compte-annuler-ouvert"), null, { timeout: 10000 });
    await pause(400);
    verifie((await p.locator(".compte-carte", { hasText: num }).innerText()).includes("Annulée"), "la commande se lit « Annulée », sans recharger");
    verifie(await p.locator(".compte-carte", { hasText: num }).getByRole("button", { name: "Annuler ma commande" }).count() === 0, "et le bouton n'y est plus");
    await capture(p, "compte-annulee");
    await reglage(false);
  });
  await etape("livrée il y a peu : le droit de se rétracter est dit, avec de quoi l'exercer", async () => {
    await clic(p, p.getByRole("button", { name: "Se déconnecter" }));
    await p.getByLabel("Téléphone").waitFor();
    await connecte("21 778 804", "21778804"); // MAY-…-00005, livrée aujourd'hui (jeu de démo)
    const r = p.locator(".compte-carte", { hasText: "00005" }).locator(".compte-retractation");
    // (une seule date, celle que la base accepte : private.fin_retractation ; clients N067)
    verifie(/Reçue le \S+ \S+ : vous pouvez vous rétracter jusqu'au (1er|\d+) \S+,/.test((await r.innerText()).replace(/\s+/g, " ")), `sous la commande livrée : « ${(await r.innerText()).replace(/\s+/g, " ").slice(0, 110)}… »`);
    verifie(await r.locator("a").count() === 1, "avec un lien pour l'exercer");
    await capture(p, "compte-retractation");
  });
  await etape("la commande en détail, son reçu, et ce qu'on veut rendre (bêta, Hajer H013 et H031)", async () => {
    const plat = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
    const carte = p.locator(".compte-carte", { hasText: "00005" });
    await carte.locator(".compte-detail > summary").tap();
    const detail = await plat(carte.locator(".compte-detail"));
    verifie(/\d × [\d ,]+ TND/.test(detail) && /Articles/.test(detail) && /Livraison/.test(detail) && /Total/.test(detail), `le détail se déplie : « ${detail.slice(0, 160)}… »`);
    await capture(p, "compte-detail");
    const total = (await plat(carte.locator(".compte-detail-total dd")));
    // Une seule pièce : rien à cocher. Rien n'est envoyé ici, la commande sert aux étapes d'après.
    const r = carte.locator(".compte-retractation");
    await r.locator("button.btn-lien").first().tap();
    verifie(await r.locator("input[type=checkbox]").count() === 0, "une seule pièce : rien à cocher");
    verifie(/TND/.test(await plat(r.locator("[role=status]"))) && /retour/.test(await plat(r.locator("[role=status]"))), `ce qu'il recevra, et qui paie le retour : « ${await plat(r.locator("[role=status]"))} »`);
    await capture(p, "compte-retractation-choix");
    await r.locator(".compte-supprimer-actions .btn-second").tap();
    await carte.locator(".compte-detail a.btn-lien").tap();
    await p.waitForURL(/\/compte\/recu\?n=/, { timeout: 10000 });
    const recu = p.locator("article.fd");
    await recu.waitFor({ timeout: 10000 });
    verifie((await plat(recu)).includes(total), `le reçu porte le même total : ${total}`);
    verifie(/ne vaut pas facture/.test(await plat(recu)), "et dit qu'il n'est pas une facture");
    await capture(p, "compte-recu", true);
    await p.goto(p.url().replace(/\/recu.*$/, "#commandes"), { waitUntil: "networkidle" });
    await p.locator(".compte-carte").first().waitFor({ timeout: 10000 });
  });
  await etape("« Commander à nouveau » : la commande livrée revient au panier, au prix du jour", async () => {
    const carte = p.locator(".compte-carte", { hasText: "00005" });
    const bouton = carte.getByRole("button", { name: "Commander à nouveau" });
    verifie(await bouton.count() === 1, "la commande livrée propose « Commander à nouveau »");
    verifie(await p.locator(".compte-carte:not([data-statut='livree'])").getByRole("button", { name: "Commander à nouveau" }).count() === 0,
      "pas sur une commande en cours");
    await bouton.tap();
    const tiroir = p.locator("dialog[open], [role=dialog]").filter({ hasText: /Panier \(\d+\)/ }).first();
    await tiroir.waitFor({ timeout: 8000 });
    const contenu = (await tiroir.innerText()).replace(/\s+/g, " ");
    verifie(/Panier \(\d+\)/.test(contenu) && /TND/.test(contenu), `le tiroir du panier s'ouvre, l'article dedans (« ${contenu.slice(0, 90)}… »)`);
    await capture(p, "compte-commander-a-nouveau");
  });
  await tel.close();
}

/* ------------------------------------------------------------------
   Ce que vit l'acheteur (testeurs du 23/12) : au téléphone d'abord, puis au
   bureau. Chaque passage a son numéro ; le stock et la commande sont rendus.
   ------------------------------------------------------------------ */
if (joue("acheteur")) {
  const SELMA = "00000000-0000-4000-8000-000000000003";
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const service = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" };
  const lis = async (chemin) => (await fetch(`${RELAIS}/rest/v1/${chemin}`, { headers: service })).json();
  /** Le stock d'une déclinaison, mené à n par la voie prévue (public.mouvement_stock) ; rend celui d'avant. */
  const stock = async (sku, n) => {
    const [v] = await lis(`variantes?boutique_id=eq.${SELMA}&sku=eq.${sku}&select=id,stock`);
    if (v.stock !== n) {
      const r = await fetch(`${RELAIS}/rest/v1/rpc/mouvement_stock`, { method: "POST", headers: service,
        body: JSON.stringify({ p_boutique_id: SELMA, p_variante_id: v.id, p_delta: n - v.stock, p_motif: "correction", p_commentaire: "parcours de commande" }) });
      if (!r.ok) throw new Error(`stock ${sku} : ${await r.text()}`);
    }
    return v.stock;
  };
  const plat = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();

  // Un numéro neuf à chaque passage : l'adresse d'un passage d'avant reviendrait dans les champs.
  const neuf = Number(String(Date.now()).slice(-5));
  for (const [nom, options, rang] of [
    ["au téléphone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 1],
    ["au bureau", { viewport: { width: 1440, height: 900 } }, 2],
  ]) {
    const numero = `26${rang}${String(neuf).padStart(5, "0")}`;
    const lisible = numero.replace(/(\d{2})(\d{3})(\d{3})/, "$1 $2 $3");
    console.log(`\n== 4. Ce que vit l'acheteur, ${nom} (Maison Selma) ==`);
    const ctx = await navigateur.newContext({ locale: "fr-FR", ...options });
    const p = await ctx.newPage();
    // Le stock qui manque se dit par un 409 du serveur : c'est ce qu'on éprouve.
    t.espion(p, `acheteur-${options.isMobile ? "tel" : "bureau"}`, (_url, texte) => /status of 409/.test(texte));
    const vue = options.isMobile ? "tel" : "bureau";
    const taille = (x) => p.locator(".fiche-achat button.valeur", { hasText: new RegExp(`^${x}$`) });
    const etat = () => plat(p.locator(".fiche-stock"));
    const quantite = () => p.locator(".achat .qte-saisie");
    const dansLePanier = () => p.locator(".bouton-panier").first().getAttribute("aria-label");
    let commande = null;
    const avant = { L: await stock("SEL01-TER-L", 1), S: await stock("SEL01-TER-S", 6) };
    // « Commander pour offrir » (éteint d'office), comme la gérante l'allume dans Réglages → Commandes.
    const offrir = (oui) => fetch(`${RELAIS}/rest/v1/reglages?on_conflict=boutique_id,cle`, { method: "POST",
      headers: { ...service, prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ boutique_id: SELMA, cle: "commande.cadeau", valeur: oui }) });
    await offrir(true);

    await etape("la fiche : le stock d'une taille quand on l'a choisie, et celui de maintenant", async () => {
      await p.goto(S + "/produit/robe-bretelles-terracotta", { waitUntil: "networkidle" });
      verifie(await etat() === "En stock", `aucune taille choisie : pas de nombre (« ${await etat()} »)`);
      await clic(p, taille("L"));
      verifie(await etat() === "Dernière pièce en L", `L choisie : « ${await etat()} »`);
      await capture(p, `acheteur-${vue}-fiche-taille`);
      // Une autre cliente la prend : la page servie est la même (cinq minutes de cache), le stock non.
      await stock("SEL01-TER-L", 0);
      await p.reload({ waitUntil: "networkidle" });
      await taille("L").waitFor();
      await p.waitForFunction(() => [...document.querySelectorAll(".fiche-achat button.valeur")].some((b) => b.textContent?.trim().startsWith("L") && (b.disabled || b.hasAttribute("data-epuise") || /épuis/i.test(b.getAttribute("aria-label") ?? ""))), null, { timeout: 8000 });
      verifie(true, "vendue entre-temps : rechargée, la page dit L épuisée");
    });

    await etape("une quantité mal tapée, un bouton appuyé deux fois", async () => {
      await clic(p, taille("S"));
      await quantite().fill("2,5");
      await p.keyboard.press("Enter");
      verifie(await quantite().inputValue() === "2" && await p.locator(".fiche-achat .qte-note").count() === 1, `« 2,5 » : 2, et la fiche le dit (« ${await plat(p.locator(".fiche-achat .qte-note"))} »)`);
      await quantite().fill("1");
      await p.keyboard.press("Enter");
      await p.locator(".achat .btn-ajout").dblclick();
      await p.locator(".confirmation-ajout").waitFor({ timeout: 4000 });
      verifie(/1 article/.test(await dansLePanier() ?? ""), `deux appuis coup sur coup : un seul article (« ${await dansLePanier()} »)`);
    });

    await etape("le panier dit ce qui reste ; « retour » le referme sans quitter la fiche", async () => {
      await pause(900);
      await p.goto(S + "/produit/robe-bretelles-terracotta?taille=S", { waitUntil: "networkidle" });
      await clic(p, p.locator(".bouton-panier").first());
      const tiroir = p.locator(".tiroir-panier[role=dialog]");
      await tiroir.waitFor();
      await tiroir.locator(".qte-saisie").first().fill("20");
      await p.keyboard.press("Enter");
      const ramener = tiroir.getByRole("button", { name: /^Ramener à 6/ });
      await ramener.waitFor({ timeout: 8000 });
      verifie(/6/.test(await plat(tiroir.locator(".panier-manque").first())), `vingt demandées, six en stock : « ${await plat(tiroir.locator(".panier-manque").first())} »`);
      await capture(p, `acheteur-${vue}-panier-manque`);
      await clic(p, ramener);
      await p.waitForFunction(() => document.querySelector(".tiroir-panier .qte-saisie")?.value === "6", null, { timeout: 5000 });
      verifie(await tiroir.locator(".panier-manque").count() === 0, "ramenée à six d'un geste, l'alerte s'en va");
      await tiroir.locator(".qte-saisie").first().fill("1");
      await p.keyboard.press("Enter");
      await pause(500);
      await p.goBack();
      await tiroir.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
      verifie(await tiroir.count() === 0 && /robe-bretelles/.test(p.url()), "« retour » ferme le panier ; la fiche est toujours là");
    });

    await etape("la commande : un nom qui n'en est pas un, puis la page de fin", async () => {
      await p.goto(S + "/commande", { waitUntil: "networkidle" });
      await confirmeNumero(p, numero, lisible);
      await remplitAdresse(p, { nom: "98104566", adresse: "12 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis" });
      verifie((await plat(p.locator(".tunnel-livraison"))).includes("Livraison vers Tunis"), `la région du client, pas le nom de la zone (« ${await plat(p.locator(".tunnel-livraison"))} »)`);
      // Quelqu'un d'autre reçoit : la page dit que c'est à lui qu'on demandera l'argent (alpha, clients N074).
      const autre = p.getByLabel("Quelqu'un d'autre reçoit le colis");
      await clic(p, autre);
      const paie = p.locator(".tunnel-autrui");
      verifie(/La personne qui reçoit/.test(await plat(paie)) && /\d,\d{3} TND/.test(await plat(paie)), `le colis à quelqu'un d'autre : « ${await plat(paie)} »`);
      await capture(p, `acheteur-${vue}-autrui`);
      await clic(p, autre);
      // Et c'est un cadeau : son mot part avec la commande (alpha, Nadia N106).
      await p.getByLabel(/C'est un cadeau/).check();
      await p.getByLabel(/Votre mot à joindre/).fill("Joyeux anniversaire Zohra. Amira");
      // Et c'est elle qui l'offre : personne ne doit demander l'argent à Zohra (alpha, clients N074).
      await clic(p, p.getByLabel(/C'est moi qui paie/));
      verifie(/Vous payez \d+,\d{3} TND avant l'envoi/.test(await plat(p.locator(".tunnel-case-suite"))), `« C'est moi qui paie » : la page dit combien, et quand (« ${await plat(p.locator(".tunnel-case-suite"))} »)`);
      await capture(p, `acheteur-${vue}-cadeau`);
      await p.locator(".tunnel-conditions input[type=checkbox]").check();
      await clic(p, p.locator(".tunnel-bouton"));
      await p.locator(".tunnel-doute").waitFor({ timeout: 5000 });
      verifie(!/merci/.test(p.url()), `un numéro à la place du nom : la page demande d'abord (« ${(await plat(p.locator(".tunnel-doute"))).slice(0, 90)} »)`);
      await capture(p, `acheteur-${vue}-doute`);
      await p.getByLabel("Nom et prénom").fill("Amira Gharbi");
      await clic(p, p.locator(".tunnel-bouton"));
      await p.waitForURL(/\/commande\/merci/, { timeout: 15000 });
      await p.locator(".garder").waitFor({ timeout: 8000 });
      commande = (await p.locator(".garder").innerText()).match(/SEL-\d{4}-\d{5}/)?.[0] ?? null;
      verifie(Boolean(commande) && await p.locator(".merci").getByRole("button", { name: /Corriger le nom/ }).count() === 1, `la page de fin : le numéro à garder (${commande}), et de quoi corriger une faute`);
      verifie(/^(Sans e-mail, aucun message|Cette boutique n'envoie pas de message)/.test(await plat(p.locator(".garder-rien"))), "sans e-mail ni SMS, la page dit qu'aucun message ne viendra (bêta, H035)");
      verifie(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde en largeur");
      const [k] = await lis(`commandes?numero=eq.${commande}&select=cadeau,cadeau_mot,cadeau_je_paie`);
      verifie(k.cadeau_je_paie === true && /Vous payez \d+,\d{3} TND avant l'envoi : passez à la boutique/.test(await plat(p.locator(".merci"))), "la boutique sait que c'est elle qui paie, et la page de fin lui dit comment");
      verifie(k.cadeau === true && k.cadeau_mot === "Joyeux anniversaire Zohra. Amira" && /C'est un cadeau/.test(await plat(p.locator(".merci"))), "le cadeau et son mot sont dans la commande, et la page de fin le redit");
      await capture(p, `acheteur-${vue}-merci`, true);
      await offrir(false);
    });

    await etape("la page de fin : tout est déjà rempli, et quelqu'un d'autre reçoit le colis (bêta, H006 et S015)", async () => {
      const f = p.locator(".merci .corriger");
      await clic(p, f.getByRole("button", { name: /Corriger le nom/ }));
      verifie(await f.getByLabel("Nom et prénom").inputValue() === "Amira Gharbi" && (await f.getByLabel(/^Adresse/).first().inputValue()).length > 3 && (await f.getByLabel("Téléphone", { exact: true }).inputValue()).includes(lisible),
        "rien à retaper : le nom, le téléphone et l'adresse de la commande sont dans les champs");
      verifie(await f.locator("button[type=submit]").isDisabled(), "rien de changé : rien à enregistrer");
      await clic(p, f.getByLabel("Quelqu'un d'autre reçoit le colis"));
      await f.getByLabel("Qui reçoit le colis").fill("Zohra Gharbi");
      await f.getByLabel(/^Son téléphone/).fill("55 310 882");
      await capture(p, `acheteur-${vue}-merci-corriger`);
      await clic(p, f.locator("button[type=submit]"));
      await p.locator(".corriger-faite").waitFor({ timeout: 8000 });
      const [c] = await lis(`commandes?numero=eq.${commande}&select=contact_nom,livraison_nom,livraison_telephone`);
      verifie(c.livraison_nom === "Zohra Gharbi" && c.livraison_telephone === "+21655310882" && c.contact_nom === "Amira Gharbi", `le colis va à ${c.livraison_nom}, la commande reste à ${c.contact_nom}`);
      // La page se relit après l'enregistrement : quelques instants, sans rechargement.
      const dite = await p.locator(".merci-adresse", { hasText: "Zohra Gharbi" }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
      verifie(dite, "la page le dit, sans la recharger");
      verifie(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde en largeur");
    });

    await etape("« Mes commandes » : corriger l'adresse avant l'appel", async () => {
      await p.goto(S + "/compte#commandes", { waitUntil: "networkidle" });
      const carte = p.locator(".compte-carte", { hasText: commande });
      await clic(p, carte.getByRole("button", { name: /Corriger le nom/ }));
      const f = p.locator(".corriger");
      await f.getByLabel(/^Adresse/).first().fill("14 avenue Habib Bourguiba");
      await capture(p, `acheteur-${vue}-corriger`);
      await clic(p, f.locator("button[type=submit]"));
      await p.locator(".corriger-faite").waitFor({ timeout: 8000 });
      const [c] = await lis(`commandes?numero=eq.${commande}&select=livraison_ligne1,contact_nom`);
      verifie(c.livraison_ligne1 === "14 avenue Habib Bourguiba" && c.contact_nom === "Amira Gharbi", `« ${await plat(p.locator(".corriger-faite"))} » : la boutique lit la bonne adresse (${c.livraison_ligne1})`);
    });

    await etape("sans se connecter : l'exemple d'un vrai numéro, la commande, et rien à y changer", async () => {
      const autre = await navigateur.newContext({ locale: "fr-FR", ...options });
      const q = await autre.newPage();
      t.espion(q, `suivi-${vue}`);
      await q.goto(S + "/suivi", { waitUntil: "networkidle" });
      verifie(await q.locator("#suivi-numero").getAttribute("placeholder") === `SEL-${annee}-00012`, "l'exemple porte le début des numéros de la boutique, pas « CMD »");
      await clic(q, q.locator("#suivi-numero"));
      await tape(q, commande);
      await clic(q, q.locator("#suivi-telephone"));
      await tape(q, lisible);
      await q.keyboard.press("Enter");
      const r = q.locator(".suivi-resultat");
      await r.waitFor({ timeout: 8000 });
      verifie(!(await r.innerText()).includes("Bourguiba"), "un numéro et un téléphone ne suffisent pas à lire l'adresse");
      // Un proche, le livreur : ils ont ce numéro et ce téléphone. La commande d'un compte se change connecté (alpha, clients N062).
      verifie(await r.getByRole("button", { name: /corriger|annul/i }).count() === 0 && /connectez-vous : un code vous est envoyé/.test(await r.locator(".suivi-connexion").innerText()), "ni à la corriger, ni à l'annuler : la page propose de se connecter");
      verifie(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde en largeur");
      await capture(q, `acheteur-${vue}-suivi-connexion`);
      await autre.close();
    });

    await etape("se déconnecter ne laisse rien sur l'appareil", async () => {
      await p.goto(S + "/commande/merci", { waitUntil: "networkidle" });
      verifie((await p.locator("main").innerText()).includes(commande), "connectée : sa page de fin est encore là");
      await p.goto(S + "/compte#commandes", { waitUntil: "networkidle" });
      // (la connexion paraît, puis la page se recharge d'elle-même : on attend ce chargement avant d'aller ailleurs)
      const rechargee = p.waitForEvent("load", { timeout: 15000 });
      await clic(p, p.getByRole("button", { name: "Se déconnecter" }).first());
      await rechargee;
      await p.getByLabel("Téléphone").waitFor({ timeout: 10000 });
      await p.goto(S + "/commande/merci", { waitUntil: "networkidle" });
      const reste = await p.locator("main").innerText();
      verifie(!reste.includes(commande) && !reste.includes("Amira"), "déconnectée : ni le numéro, ni le nom");
    });

    if (!options.isMobile) await etape("la recherche : une souris posée là ne choisit pas à sa place (Quincaillerie du Sud)", async () => {
      const page = Q + "/recherche?q=vis";
      const champ = p.locator("#q-entete, #q").locator("visible=true").first();
      const lignes = p.locator(".recherche-suggestions[data-ouvert] .suggestion");
      const choisies = p.locator(".recherche-suggestions [aria-selected=true]");
      const cherche = async () => {
        await p.goto(page, { waitUntil: "networkidle" });
        await champ.fill("");
        await tape(p, "perceuse");
        await lignes.nth(1).waitFor({ timeout: 5000 });
        await pause(700);
      };
      await cherche();
      const b = await lignes.nth(1).boundingBox();
      // Posée là où une ligne va s'ouvrir, et plus un geste : « Entrée » cherche, elle n'ouvre pas la fiche dessous (N012).
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
      await cherche();
      verifie(await choisies.count() === 0, `${await lignes.count()} suggestions sous la souris immobile : aucune n'est choisie`);
      await p.mouse.move(b.x + b.width / 2 + 8, b.y + b.height / 2 + 4, { steps: 3 });
      verifie(await choisies.count() === 1, "la souris bouge : la ligne qu'elle vise est choisie");
      await cherche();
      await p.keyboard.press("Enter");
      await p.waitForURL((u) => u.searchParams.get("q") === "perceuse", { timeout: 8000 });
      verifie(new URL(p.url()).pathname === "/recherche", "« Entrée » : les résultats de ce qu'elle a tapé, pas une fiche");
    });

    await etape("le filtre de prix compte juste ; les cartes se comprennent à l'oreille ; la bulle ne cache rien", async () => {
      await p.goto(S + "/catalogue", { waitUntil: "networkidle" });
      const carte = await p.locator(".ed-carte", { hasText: "Robe à bretelles en lin" }).first().ariaSnapshot();
      verifie(/\d TND/.test(carte) && /Noté \d,\d sur 5, \d+ avis/.test(carte) && !/\dTND/.test(carte), "au lecteur d'écran : le prix et sa monnaie séparés, la note dite une fois");
      await clic(p, p.locator(".btn-filtrer").first());
      const f = p.locator(".tiroir-filtres");
      const voir = f.locator("[data-voir]");
      const tous = Number((await plat(voir)).match(/\d+/)?.[0]);
      await clic(p, f.locator("input[name=max]"));
      await tape(p, "200");
      await p.waitForFunction((n) => { const m = document.querySelector(".tiroir-filtres [data-voir]")?.textContent?.match(/\d+/); return m && Number(m[0]) < n; }, tous, { timeout: 8000 });
      const annonces = Number((await plat(voir)).match(/\d+/)?.[0]);
      verifie(await p.evaluate(() => document.activeElement?.getAttribute("name")) === "max", "le curseur n'a pas quitté le champ");
      await capture(p, `acheteur-${vue}-filtre-prix`);
      await clic(p, voir);
      await p.waitForURL(/prix=/);
      await p.waitForLoadState("networkidle");
      verifie(await p.locator(".ed-listing .ed-carte").count() === annonces, `« Voir les ${annonces} résultats » (sur ${tous}) : on en trouve ${await p.locator(".ed-listing .ed-carte").count()}`);
      await p.goto(S + "/", { waitUntil: "networkidle" });
      let cache = 0;
      for (let y = 0; y < 3600; y += 600) {
        // Au téléphone, elle revient quand on remonte un peu.
        await p.evaluate((v) => { scrollTo({ top: v + 60, behavior: "instant" }); }, y);
        await pause(80);
        await p.evaluate((v) => { scrollTo({ top: v, behavior: "instant" }); }, y);
        await pause(750);
        cache += await p.evaluate(() => {
          const b = document.querySelector(".whatsapp-flottant");
          if (!b || getComputedStyle(b).opacity === "0") return 0;
          const r = b.getBoundingClientRect();
          const dessous = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => !e.closest(".whatsapp-flottant"));
          const geste = dessous?.closest("button, input, select, label, summary, a[href]");
          return geste && !(geste.matches("a") && geste.getBoundingClientRect().height > 120) ? 1 : 0;
        });
      }
      verifie(cache === 0, "à chaque arrêt, la bulle WhatsApp ne couvre aucun bouton");
    });

    // Rendre : la commande annulée (son stock revient), les deux tailles comme avant.
    if (commande) {
      await fetch(`${RELAIS}/rest/v1/commandes?numero=eq.${commande}`, { method: "PATCH", headers: { ...service, prefer: "return=minimal" }, body: JSON.stringify({ statut: "annulee" }) });
    }
    await stock("SEL01-TER-L", avant.L);
    await stock("SEL01-TER-S", avant.S);
    await ctx.close();
  }
}

/* ------------------------------------------------------------------
   Ce qui suit la commande (alpha, clients N038 à N040, N047 à N050 ; nadia
   N060, N066, N072) : la cliente et la boutique, chacune à son écran, au
   téléphone puis au bureau. Les commandes sont saisies par l'équipe avec un
   numéro neuf, et rendues à la fin (annulées, ou leur pièce remise en vente).
   ------------------------------------------------------------------ */
if (joue("suites")) {
  const C = t.adresse("gestion.localhost");
  const SELMA = "00000000-0000-4000-8000-000000000003";
  const QUINC = "00000000-0000-4000-8000-000000000002";
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const service = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" };
  const lis = async (chemin) => (await fetch(`${RELAIS}/rest/v1/${chemin}`, { headers: service })).json();
  const change = (chemin, valeurs) => fetch(`${RELAIS}/rest/v1/${chemin}`, { method: "PATCH", headers: { ...service, prefer: "return=minimal" }, body: JSON.stringify(valeurs) });
  const regle = (boutique, nom, valeur) => fetch(`${RELAIS}/rest/v1/reglages?on_conflict=boutique_id,cle`, {
    method: "POST", headers: { ...service, prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ boutique_id: boutique, cle: nom, valeur }) });
  /** Les gestes de l'équipe qui ne sont pas le sujet (saisir, expédier), par la même porte que ses écrans : sa session. */
  const equipe = async (email) => {
    const r = await fetch(`${RELAIS}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? cle, "content-type": "application/json" },
      body: JSON.stringify({ email, password: "equipe-locale-skanecom" }) });
    const { access_token: jeton } = await r.json();
    return async (fonction, args) => {
      const x = await fetch(`${RELAIS}/rest/v1/rpc/${fonction}`, { method: "POST", headers: { ...service, authorization: `Bearer ${jeton}` }, body: JSON.stringify(args) });
      const corps = await x.text();
      if (!x.ok) throw new Error(`${fonction} : ${corps}`);
      return corps ? JSON.parse(corps) : null;
    };
  };
  const plat = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
  const neuf = Number(String(Date.now()).slice(-5));

  for (const [vue, options, rang] of [
    ["tel", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 1],
    ["bureau", { viewport: { width: 1280, height: 900 } }, 2],
  ]) {
    console.log(`\n== 5. Ce qui suit la commande, ${vue === "tel" ? "au téléphone" : "au bureau"} (Maison Selma, Quincaillerie du Sud) ==`);
    const numero = `25${rang}${String(neuf).padStart(5, "0")}`;
    const lisible = numero.replace(/(\d{2})(\d{3})(\d{3})/, "$1 $2 $3");
    const selma = await equipe("gerant@selma.test");
    const quinc = await equipe("gerant@quincaillerie.test");
    const cliente = await (await navigateur.newContext({ locale: "fr-FR", timezoneId: "Africa/Tunis", ...options })).newPage();
    const gerante = await (await navigateur.newContext({ locale: "fr-FR", timezoneId: "Africa/Tunis", ...options })).newPage();
    t.espion(cliente, `suites-cliente-${vue}`);
    t.espion(gerante, `suites-gerante-${vue}`);
    // (la largeur de l'appareil, pas `innerWidth` : au téléphone, une page qui déborde l'agrandit)
    const sansDebord = async (p, ou) => verifie(await p.evaluate(() => document.documentElement.scrollWidth) <= options.viewport.width, `${ou} : rien ne déborde en largeur`);
    const saisir = async (qui, boutique, sku, livraison, quantite = 1, client = { nom: "Ines Trabelsi", telephone: lisible }) => {
      const [v] = await lis(`variantes?boutique_id=eq.${boutique}&sku=eq.${encodeURIComponent(sku)}&select=id,prix_millimes`);
      const lignes = [{ variante_id: v.id, quantite }];
      const c = await qui("gestion_chiffrer_saisie", { p_boutique_id: boutique, p_telephone: client.telephone, p_lignes: lignes, p_livraison: livraison, p_ajustements: {} });
      const args = { p_boutique_id: boutique, p_cle_idempotence: `suites-${vue}-${sku}-${Date.now()}`, p_canal: "telephone", p_client: client,
        p_lignes: lignes, p_livraison: livraison, p_ajustements: {}, p_confirmee: false, p_note: null, p_total_attendu_millimes: c.total_millimes };
      const r = await qui("gestion_saisir_commande", args);
      return r.numero ?? r.commande?.numero;
    };
    const domicile = { mode: "domicile", ligne1: "12 rue de Marseille", ville: "Tunis", gouvernorat: "tunis" };
    const entreBackoffice = async (email) => {
      await gerante.context().clearCookies();
      await gerante.goto(C + "/connexion", { waitUntil: "networkidle" });
      await clic(gerante, gerante.locator("#email")); await tape(gerante, email);
      await clic(gerante, gerante.locator("#mot_de_passe")); await tape(gerante, "equipe-locale-skanecom");
      await gerante.keyboard.press("Enter");
      await gerante.waitForURL(/\/(gestion\/|double-authentification)/, { timeout: 15000 });
      // La double authentification est proposée : cette scène n'en parle pas.
      if (/double-authentification/.test(gerante.url())) await clic(gerante, gerante.getByText("Plus tard").first());
      await gerante.waitForLoadState("networkidle");
    };
    const fiche = (slug, n) => gerante.goto(`${C}/gestion/${slug}/commandes/${n}`, { waitUntil: "networkidle" });
    const connecte = async (origine) => {
      await cliente.goto(origine + "/compte#commandes", { waitUntil: "networkidle" });
      await clic(cliente, cliente.getByLabel("Téléphone")); await tape(cliente, lisible);
      await clic(cliente, cliente.getByRole("button", { name: "Recevoir le code" }));
      await cliente.getByLabel("Code reçu par SMS").waitFor();
      await tape(cliente, await codeRecu(numero));
      await cliente.locator(".compte-liste").waitFor({ timeout: 10000 });
    };
    const mesCommandes = async (origine) => {
      await cliente.goto(origine + "/compte", { waitUntil: "networkidle" });
      await cliente.goto(origine + "/compte#commandes");
      await cliente.reload({ waitUntil: "networkidle" }); // la même adresse ne se relit pas toute seule
      await cliente.locator(".compte-liste").waitFor({ timeout: 10000 });
    };
    const carte = (n) => cliente.locator(".compte-carte").filter({ has: cliente.locator(".compte-numero", { hasText: n }) });
    let n1 = null; let nEchange = null; let n2 = null;
    /** Le stock d'une version, mené à n par la voie prévue ; rend celui d'avant. */
    const mene = async (boutique, sku, n) => {
      const [v] = await lis(`variantes?boutique_id=eq.${boutique}&sku=eq.${sku}&select=id,stock`);
      if (n !== undefined && v.stock !== n) await fetch(`${RELAIS}/rest/v1/rpc/mouvement_stock`, { method: "POST", headers: service,
        body: JSON.stringify({ p_boutique_id: boutique, p_variante_id: v.id, p_delta: n - v.stock, p_motif: "correction", p_commentaire: "parcours de commande" }) });
      return v.stock;
    };
    const avantScene = { M: await mene(SELMA, "SEL01-TER-M", 4), S: await mene(SELMA, "SEL01-TER-S", 6) };

    await etape("la note de la cliente est sous les yeux avant d'appeler ; injoignable, une autre passe devant", async () => {
      n1 = await saisir(selma, SELMA, "SEL01-TER-M", domicile);
      await change(`commandes?numero=eq.${n1}`, { note_client: "Appelez avant 18h svp, je travaille à l'hôpital", created_at: new Date(Date.now() - 90 * 86_400_000).toISOString() });
      await entreBackoffice("gerant@selma.test");
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      const prochain = gerante.locator(".jd-prochain");
      verifie((await plat(prochain)).includes(n1) && (await plat(prochain)).includes("Appelez avant 18h"), `« Le prochain appel » : ${n1}, et ce qu'elle a écrit`);
      await capture(gerante, `suites-${vue}-prochain-appel`);
      await fiche("maison-selma", n1);
      const action = gerante.locator(".bo-action").first();
      const note = await action.locator(".bo-note-client").boundingBox();
      // Au téléphone, « Appeler » est dans la barre du bas, toujours là ; au bureau, sous la note.
      const appeler = await (vue === "tel" ? gerante.locator(".bo-barre-mobile a").first() : action.locator(".bo-contact a").first()).boundingBox();
      verifie(note && appeler && note.y + note.height <= appeler.y + 1 && appeler.y - note.y < 300, "sur la fiche, sa note se lit au-dessus du bouton « Appeler »");
      await capture(gerante, `suites-${vue}-fiche-note`);
      await envoie(gerante, gerante.getByRole("button", { name: "Injoignable" }));
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      const apres = await gerante.locator(".jd-prochain").count() ? await plat(gerante.locator(".jd-prochain")) : "";
      verifie(!apres.includes(n1) || /à rappeler/i.test(apres), `notée injoignable : elle ne revient pas « à appeler » tout de suite (« ${apres.slice(0, 90)} »)`);
    });

    await etape("l'adresse changée par la boutique : la fiche dit qui prévenir, sa page dit ce qui a changé", async () => {
      await fiche("maison-selma", n1);
      await clic(gerante, gerante.getByRole("button", { name: "Changer l'adresse" }));
      const f = gerante.locator(".bo-modif");
      await f.getByLabel("Adresse", { exact: true }).fill("3 rue du Lac");
      await f.getByLabel("Ville").fill("Sfax");
      await clic(gerante, f.getByRole("button", { name: /Voir les frais/ }));
      await clic(gerante, f.getByRole("button", { name: /^Enregistrer/ }));
      await gerante.waitForURL(/fait=adresse/, { timeout: 10000 });
      await gerante.waitForLoadState("networkidle");
      const bloc = gerante.locator(".bo-prevenir").first();
      verifie(/Prévenir Ines : sa commande a changé/.test(await plat(bloc)) && /n'a pas donné d'adresse e-mail/.test(await plat(bloc)), `« ${(await plat(bloc)).slice(0, 150)}… »`);
      const lien = decodeURIComponent(await bloc.locator("a[href*='wa.me']").first().getAttribute("href"));
      verifie(/3 rue du Lac/.test(lien) && lien.includes(n1), `le message WhatsApp est écrit : « ${lien.split("text=")[1].slice(0, 130)}… »`);
      await capture(gerante, `suites-${vue}-prevenir`);
      await envoie(gerante, bloc.getByRole("button", { name: "prévenu au téléphone" }));
      verifie(/client prévenu au téléphone par/.test(await plat(gerante.locator(".bo-prevenir").first())), `et c'est retenu : « ${await plat(gerante.locator(".bo-prevenir").first())} »`);
      await sansDebord(gerante, "la fiche");
      await connecte(S);
      const c = carte(n1);
      verifie(/La boutique a changé l'adresse le/.test(await plat(c)) && /12 rue de Marseille/.test(await plat(c)), "sa page : la boutique a changé l'adresse, quand, et l'ancienne");
      await capture(cliente, `suites-${vue}-changee`);
    });

    await etape("un chiffre faux, un cadeau : la boutique corrige qui commande et qui reçoit (bêta, S018 et S015)", async () => {
      const contact = async (remplir) => {
        await fiche("maison-selma", n1);
        await clic(gerante, gerante.getByRole("button", { name: "Corriger le nom ou le téléphone" }));
        const f = gerante.locator(".bo-modif", { hasText: "Corriger le nom ou le téléphone" });
        await remplir(f);
        await clic(gerante, f.getByRole("button", { name: "Enregistrer" }));
      };
      await contact((f) => f.getByLabel("Son téléphone", { exact: true }).fill("20 12"));
      const refus = gerante.locator(".bo-modif [role=alert]");
      await refus.waitFor({ timeout: 8000 });
      verifie(/huit chiffres/.test(await plat(refus)), `un numéro trop court est refusé : « ${await plat(refus)} »`);
      await contact(async (f) => {
        await clic(gerante, f.getByLabel("Quelqu'un d'autre reçoit le colis"));
        await f.getByLabel("Qui reçoit", { exact: true }).fill("Zohra Trabelsi");
        await f.getByLabel("Son téléphone, pour le livreur").fill("55 310 882");
      });
      await gerante.waitForURL(/fait=contact/, { timeout: 10000 });
      await gerante.waitForLoadState("networkidle");
      verifie(/Zohra Trabelsi reçoit le colis/.test(await plat(gerante.locator(".bo-fiche-cote"))), "la fiche : qui commande, et qui reçoit");
      await capture(gerante, `suites-${vue}-contact`);
      await sansDebord(gerante, "la fiche");
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n1}`, { waitUntil: "networkidle" });
      const bordereau = await plat(gerante.locator("main"));
      verifie(/Destinataire Zohra Trabelsi \+216 55 310 882/i.test(bordereau) && /Commandé par Ines Trabelsi/.test(bordereau), "le bordereau : le livreur appelle celle qui reçoit, et sait qui a commandé");

      // Sa note est écrite à la boutique : elle se relit avant d'imprimer, et s'ôte d'un geste (alpha, clients N074).
      const etiquette = () => plat(gerante.locator("article.bdx").first());
      const relire = gerante.locator(".bdx-relire", { hasText: "vous a écrit" });
      verifie(/Ines Trabelsi : « Appelez avant 18h/.test(await plat(relire)) && /Appelez avant 18h/.test(await etiquette()), "avant d'imprimer, la page montre la note qui ira sur le colis, et qui l'a écrite");
      await capture(gerante, `suites-${vue}-note-a-relire`);
      await envoie(gerante, relire.getByRole("button", { name: /Ne pas l'imprimer/ }));
      verifie(!/Appelez avant 18h/.test(await etiquette()) && /Pas imprimée/.test(await plat(relire)), "gardée pour la boutique : l'étiquette ne la porte plus");
      await envoie(gerante, relire.getByRole("button", { name: /^L'imprimer/ }));
      verifie(/Appelez avant 18h/.test(await etiquette()), "et elle revient du même geste");

      // Un cadeau : le prix n'est ni sur le colis, ni dedans ; le livreur l'a sur sa tournée (alpha, Nadia N106).
      await fiche("maison-selma", n1);
      await clic(gerante, gerante.locator("summary", { hasText: "C'est un cadeau ?" }));
      await gerante.getByLabel("Un mot à joindre (facultatif)").fill("Joyeux Aïd Zohra. Ines");
      await envoie(gerante, gerante.getByRole("button", { name: "Marquer comme cadeau" }));
      verifie(/C'est un cadeau/.test(await plat(gerante.locator(".bo-cadeau"))) && /Joyeux Aïd Zohra/.test(await plat(gerante.locator(".bo-cadeau"))), "la fiche le garde, avec le mot à joindre");
      await capture(gerante, `suites-${vue}-cadeau`);
      await sansDebord(gerante, "la fiche");
      const [du] = await lis(`commandes?numero=eq.${n1}&boutique_id=eq.${SELMA}&select=total_millimes`);
      const somme = `${Math.floor(du.total_millimes / 1000)},${String(du.total_millimes % 1000).padStart(3, "0")}`;
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n1}`, { waitUntil: "networkidle" });
      const colis = await etiquette();
      verifie(!colis.includes(somme) && !/Robe|Appelez avant 18h/.test(colis) && /Voir la tournée/.test(colis) && /Zohra Trabelsi/.test(colis), `l'étiquette ne dit ni le prix, ni l'article, ni la note : « ${colis.slice(0, 220)} »`);
      await capture(gerante, `suites-${vue}-etiquette-cadeau`, true);
      await sansDebord(gerante, "les bordereaux");
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n1}&vue=tournee`, { waitUntil: "networkidle" });
      const tournee = await plat(gerante.locator(".bdx-message-texte").first());
      verifie(tournee.includes(`À encaisser : ${somme} TND Cadeau : ne pas parler du prix`), `le livreur sait quoi demander, et se taire : « ${tournee.slice(-170)} »`);
      await gerante.goto(`${C}/gestion/maison-selma/commandes/${n1}/recu`, { waitUntil: "networkidle" });
      const papier = await plat(gerante.locator(".rcu"));
      verifie(/Joyeux Aïd Zohra/.test(papier) && /Robe/.test(papier) && !/TND/.test(papier), "le papier du colis : son mot, l'article, aucun prix");
      await capture(gerante, `suites-${vue}-papier-sans-prix`);
      await sansDebord(gerante, "le papier sans prix");
      await fiche("maison-selma", n1);
      await clic(gerante, gerante.locator("summary", { hasText: "ôter le cadeau" }));
      await envoie(gerante, gerante.getByRole("button", { name: "Ce n'est pas un cadeau" }));
      verifie(await gerante.locator(".bo-cadeau").count() === 0, "cochée par erreur : elle redevient ordinaire");

      await contact((f) => clic(gerante, f.getByLabel("Quelqu'un d'autre reçoit le colis")));
      await gerante.waitForURL(/fait=contact/, { timeout: 10000 });
      const [c] = await lis(`commandes?numero=eq.${n1}&boutique_id=eq.${SELMA}&select=livraison_nom,livraison_telephone,contact_nom`);
      verifie(c.livraison_nom === null && c.livraison_telephone === null && c.contact_nom === "Ines Trabelsi", "décoché : c'est de nouveau elle qui reçoit");
    });

    await etape("dès le premier jour, la cliente écrit à la boutique, qui le recopie pour le livreur", async () => {
      await mesCommandes(S);
      await clic(cliente, carte(n1).getByRole("button", { name: "Laisser un message à la boutique" }));
      const f = carte(n1).locator(".compte-dire-formulaire");
      await f.locator("textarea").fill("Appelez avant de venir, je descends.");
      await clic(cliente, f.getByRole("button", { name: "Envoyer" }));
      await carte(n1).getByText("vous avez écrit à la boutique").waitFor({ timeout: 10000 });
      await capture(cliente, `suites-${vue}-message`);
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      await clic(gerante, gerante.locator(".jd-carte-lien", { hasText: /Messages? (d'un client|de clients)/ }));
      await gerante.waitForURL(new RegExp(n1), { timeout: 10000 });
      await gerante.waitForLoadState("networkidle");
      const d = gerante.locator(".bo-demande", { hasText: "Le client vous écrit" });
      verifie(/je descends/.test(await plat(d)), "« Aujourd'hui » y mène : son message en tête de la fiche");
      await d.getByLabel(/Le dire aussi au livreur/).check();
      await envoie(gerante, d.getByRole("button", { name: /C'est vu/ }));
      verifie(/Appelez avant de venir/.test(await plat(gerante.locator(".bo-consigne"))), "lu, et recopié pour le livreur");
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n1}`, { waitUntil: "networkidle" });
      const lue = await plat(gerante.locator(".bdx-note"));
      verifie(/^Pour le livreur : Appelez avant 18h svp, .* · Appelez avant de venir, je descends\.$/.test(lue), `le bordereau n'imprime qu'elle, partie de la note de la cliente : « ${lue} »`);
      await capture(gerante, `suites-${vue}-consigne`);
    });

    await etape("« mon colis tarde » : la boutique le voit, répond, la cliente lit la réponse", async () => {
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: n1, p_canal: "appel", p_resultat: "confirmee" });
      await selma("gestion_expedier", { p_boutique_id: SELMA, p_numero: n1, p_statut_attendu: "confirmee", p_transporteur: "Rapide-Poste", p_numero_suivi: "RP123" });
      await mesCommandes(S);
      verifie(await carte(n1).getByRole("button", { name: /Mon colis tarde/ }).count() === 0, "partie à l'instant : on ne propose pas encore de la relancer");
      await change(`commandes?numero=eq.${n1}`, { expediee_at: new Date(Date.now() - 4 * 86_400_000).toISOString() });
      await mesCommandes(S);
      await clic(cliente, carte(n1).getByRole("button", { name: /Mon colis tarde/ }));
      const f = carte(n1).locator(".compte-dire-formulaire");
      await f.locator("textarea").fill("On m'avait dit mercredi. Je suis malvoyante, appelez avant de monter.");
      await capture(cliente, `suites-${vue}-tarde`);
      await clic(cliente, f.getByRole("button", { name: "Prévenir la boutique" }));
      await carte(n1).locator(".compte-suite", { hasText: "ce colis tarde" }).waitFor({ timeout: 10000 });
      verifie(/pas encore répondu/.test(await plat(carte(n1))), "dit, et sa page le garde");
      await gerante.goto(`${C}/gestion/maison-selma?etape=expediees`, { waitUntil: "networkidle" });
      verifie(/Le client attend son colis/.test(await plat(gerante.locator(".bo-ligne", { hasText: n1 }))), "la liste des commandes le signale");
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      await clic(gerante, gerante.locator(".jd-carte-lien", { hasText: /attend(ent)? (son|leur) colis/ }));
      await gerante.waitForURL(new RegExp(n1), { timeout: 10000 });
      await gerante.waitForLoadState("networkidle");
      const d = gerante.locator(".bo-demande").first();
      verifie(/trouve que ce colis tarde/.test(await plat(d)) && /Rapide-Poste/.test(await plat(d)), "« Aujourd'hui » y mène : la demande en tête de la fiche, avec le livreur à appeler");
      await d.getByLabel("Votre réponse").fill("Pardon pour l'attente : il passe demain matin.");
      // Le colis est parti : cela se dit encore au livreur, et l'écran rappelle de l'appeler (alpha, Nadia N078).
      await d.getByLabel(/Le dire aussi au livreur\. Le colis est parti : appelez-le aussi/).check();
      await capture(gerante, `suites-${vue}-demande`);
      await envoie(gerante, d.getByRole("button", { name: "Répondre" }));
      verifie(/Appelez avant de venir.*Je suis malvoyante/.test(await plat(gerante.locator(".bo-consigne"))), "ce qu'elle a dit rejoint la consigne, même en route");
      verifie(/Votre réponse Pardon pour l'attente/.test(await plat(gerante.locator(".bo-demande").first())), "répondue, une fois");
      verifie(/vous lui avez écrit/.test(await plat(gerante.locator(".bo-prevenir").filter({ hasText: "écrit" }))), "sans adresse e-mail : la fiche propose de le lui dire");
      await mesCommandes(S);
      verifie(/il passe demain matin/.test(await plat(carte(n1).locator(".compte-reponse"))), `la cliente lit : « ${await plat(carte(n1).locator(".compte-reponse"))} »`);
      await capture(cliente, `suites-${vue}-repondue`);
      await sansDebord(cliente, "« Mes commandes »");
      // Et la boutique peut écrire la première, sans attendre qu'elle demande (alpha, idée de Nadia).
      await fiche("maison-selma", n1);
      await clic(gerante, gerante.locator("#ecrire > summary"));
      await gerante.locator("#ecrire").getByLabel("Votre message").fill("Le livreur demande par quelle porte entrer : la bleue ?");
      await capture(gerante, `suites-${vue}-ecrire`);
      await sansDebord(gerante, "la fiche");
      await envoie(gerante, gerante.locator("#ecrire").getByRole("button", { name: "Envoyer" }));
      await mesCommandes(S);
      verifie(/la bleue \?/.test(await plat(carte(n1))), "et quand la boutique écrit la première, la cliente le lit sur sa commande");
      await capture(cliente, `suites-${vue}-ecrite`);
    });

    await etape("dite livrée, pas reçue : par le suivi, sans compte", async () => {
      await selma("gestion_livrer", { p_boutique_id: SELMA, p_numero: n1, p_statut_attendu: "expediee" });
      const q = await (await navigateur.newContext({ locale: "fr-FR", ...options })).newPage();
      t.espion(q, `suites-suivi-${vue}`);
      await q.goto(S + "/suivi", { waitUntil: "networkidle" });
      await q.locator("#suivi-numero").fill(n1);
      await q.locator("#suivi-telephone").fill(lisible);
      await q.keyboard.press("Enter");
      const r = q.locator(".suivi-resultat");
      await r.waitFor({ timeout: 8000 });
      await clic(q, r.getByRole("button", { name: "Je n'ai pas reçu ce colis" }));
      await r.locator("textarea").fill("Personne n'est passé.");
      await clic(q, r.getByRole("button", { name: "Prévenir la boutique" }));
      // Au suivi, on ne sait pas qui écrit : jamais « vous avez dit » (alpha, clients N079).
      await r.getByText("ce colis a été dit non reçu, au suivi, sans se connecter").waitFor({ timeout: 10000 });
      await capture(q, `suites-${vue}-suivi-non-recue`);
      await sansDebord(q, "le suivi");
      await q.context().close();
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      verifie(/Colis dits? non reçus?/.test(await plat(gerante.locator(".jd-grille").first().locator("li").first())), "« Aujourd'hui » : c'est la première carte");
      await capture(gerante, `suites-${vue}-aujourdhui`);
      await fiche("maison-selma", n1);
      verifie(/Notée « Livrée » trop tôt \?/.test(await plat(gerante.locator("main"))), "la fiche propose de revenir à « Expédiée » (bêta, Slim S021)");
      await mesCommandes(S);
      const dite = await plat(carte(n1));
      verifie(/au suivi, ce colis a été dit non reçu/.test(dite) && !/vous lui avez dit|vous avez dit ne pas/.test(dite) && !/Merci de votre confiance|changé d'avis|Donner mon avis/.test(dite), "son compte ne la remercie pas d'un colis qu'elle n'a pas (bêta, Hajer H023)");
      const d = gerante.locator(".bo-demande", { hasText: "Ce colis est dit non reçu" });
      await d.getByLabel("Votre réponse").fill("Le livreur l'a laissé chez votre voisine, au 2.");
      await envoie(gerante, d.getByRole("button", { name: "Répondre" }));
    });

    await etape("douze jours sans un appel : la cliente relance la boutique, puis annule elle-même", async () => {
      const n = await saisir(selma, SELMA, "SEL01-TER-M", domicile);
      await mesCommandes(S);
      verifie(!/tarde/.test(await plat(carte(n))) && await carte(n).getByRole("button", { name: /la relancer/ }).count() === 0, "passée à l'instant : rien à relancer");
      await change(`commandes?numero=eq.${n}`, { created_at: new Date(Date.now() - 12 * 86_400_000).toISOString() });
      await mesCommandes(S);
      verifie(/La boutique tarde à la confirmer/.test(await plat(carte(n))), "douze jours plus tard, sa page ne répète plus « la boutique vous appelle »");
      verifie(await carte(n).getByRole("button", { name: "Annuler ma commande" }).count() === 0, "l'annuler seule : pas encore, le réglage est éteint");
      await clic(cliente, carte(n).getByRole("button", { name: "La boutique tarde : la relancer" }));
      const f = carte(n).locator(".compte-dire-formulaire");
      verifie(/Sans réponse d'ici un jour, vous pourrez annuler vous-même/.test(await plat(f)), "elle sait ce qui suit avant d'envoyer");
      await f.locator("textarea").fill("Personne ne m'appelle, je réponds après 17 h.");
      await capture(cliente, `suites-${vue}-relance`);
      await clic(cliente, f.getByRole("button", { name: "Relancer la boutique" }));
      await carte(n).locator(".compte-suite", { hasText: "vous avez relancé la boutique" }).waitFor({ timeout: 10000 });
      verifie(/vous pourrez annuler vous-même à partir du/.test(await plat(carte(n))), `« ${(await plat(carte(n).locator(".compte-suite"))).slice(0, 170)} »`);
      await sansDebord(cliente, "« Mes commandes »");
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      await clic(gerante, gerante.locator(".jd-carte-lien", { hasText: /vous relance/ }));
      await gerante.waitForURL(new RegExp(n), { timeout: 10000 });
      await gerante.waitForLoadState("networkidle");
      const d = gerante.locator(".bo-demande").first();
      verifie(/Le client vous relance/.test(await plat(d)) && /je réponds après 17 h/.test(await plat(d)) && /annuler lui-même demain/.test(await plat(d)), "« Aujourd'hui » y mène : son mot, et ce qui arrive sans réponse");
      await capture(gerante, `suites-${vue}-relance-boutique`);
      await sansDebord(gerante, "la fiche");
      // Un jour plus tard, toujours rien : au suivi, on lui dit de se connecter ; dans son compte, elle annule.
      const [c] = await lis(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}&select=id`);
      await change(`commande_demandes?commande_id=eq.${c.id}`, { cree_le: new Date(Date.now() - 25 * 3_600_000).toISOString() });
      const q = await (await navigateur.newContext({ locale: "fr-FR", ...options })).newPage();
      t.espion(q, `suites-suivi-annule-${vue}`);
      await q.goto(S + "/suivi", { waitUntil: "networkidle" });
      await q.locator("#suivi-numero").fill(n);
      await q.locator("#suivi-telephone").fill(lisible);
      await q.keyboard.press("Enter");
      const r = q.locator(".suivi-resultat");
      await r.waitFor({ timeout: 8000 });
      verifie(await r.getByRole("button", { name: /annul/i }).count() === 0 && /l'annuler, connectez-vous/.test(await plat(r.locator(".suivi-connexion"))), "au suivi : « connectez-vous », jamais annulée par qui connaît son numéro");
      await sansDebord(q, "le suivi");
      await q.context().close();
      await mesCommandes(S);
      await clic(cliente, carte(n).getByRole("button", { name: "Annuler ma commande" }));
      await capture(cliente, `suites-${vue}-annuler`);
      await clic(cliente, carte(n).getByRole("button", { name: "Oui, l'annuler" }));
      await cliente.locator('.compte-carte[data-statut="annulee"]', { hasText: n }).waitFor({ timeout: 10000 });
      const [fin] = await lis(`commandes?id=eq.${c.id}&select=statut,motif_annulation`);
      verifie(fin.statut === "annulee" && fin.motif_annulation === "Annulée par le client, depuis son compte", `la boutique lit pourquoi : « ${fin.motif_annulation} »`);
    });

    await etape("le prix convenu tient ; ce que le client a demandé se lit avant que ça parte ; un colis parti s'annule sans être un refus (alpha, Nadia N103 et N108, clients N072)", async () => {
      const tel = `27${rang}${String(neuf).padStart(5, "0")}`;
      const n = await saisir(selma, SELMA, "SEL01-TER-S", domicile, 1, { nom: "Yosra Mejri", telephone: tel });
      const [v] = await lis(`variantes?boutique_id=eq.${SELMA}&sku=eq.SEL01-TER-S&select=id,prix_millimes,stock`);
      const dit = (m) => `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, "0")} TND`;
      try {
        // Le lendemain, le prix a monté : la commande garde le sien.
        await change(`variantes?id=eq.${v.id}`, { prix_millimes: v.prix_millimes + 10_000 });
        await fiche("maison-selma", n);
        await clic(gerante, gerante.getByRole("button", { name: "Modifier les articles ou le prix" }));
        const ligne = gerante.locator(".bo-modif-ligne").first();
        verifie((await plat(ligne)).includes(`${dit(v.prix_millimes)}, prix convenu`), `ce qui est commandé garde son prix, et l'écran le dit : « ${await plat(ligne.locator(".bo-modif-prix"))} »`);
        await gerante.locator(".bo-modif-qte input").first().fill("2");
        const auJour = ligne.getByLabel(/La pièce en plus au prix du jour/);
        verifie((await plat(ligne)).includes(`au prix du jour, ${dit(v.prix_millimes + 10_000)}`) && !(await auJour.isChecked()), `une de plus : au même prix, ou au prix du jour, au choix : « ${await plat(ligne.locator(".bo-modif-prix"))} »`);
        const chiffre = async () => {
          await clic(gerante, gerante.getByRole("button", { name: "Voir le nouveau total" }));
          await gerante.locator(".bo-modif-total").waitFor();
          return plat(gerante.locator(".bo-modif-total"));
        };
        const memePrix = await chiffre();
        await auJour.check();
        const prixDuJour = await chiffre();
        verifie(memePrix.includes(`Sous-total ${dit(2 * v.prix_millimes)}`) && prixDuJour.includes(`Sous-total ${dit(2 * v.prix_millimes + 10_000)}`), `et le total suit le choix : « ${prixDuJour} »`);
        await capture(gerante, `suites-${vue}-prix-convenu`);
        await sansDebord(gerante, "la fiche");
      } finally { await change(`variantes?id=eq.${v.id}`, { prix_millimes: v.prix_millimes }); }

      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: n, p_canal: "whatsapp", p_resultat: "confirmee" });
      await change(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}`, { note_client: "La sonnette ne marche pas, appelez en bas de l'immeuble." });
      // L'appel du livreur est déjà sur l'étiquette : rappelé sur la fiche, sans insister, et pas répété en lot.
      await fiche("maison-selma", n);
      verifie(/C'est dit au livreur/.test(await plat(gerante.locator(".bo-avant").first())) && !(await gerante.getByRole("button", { name: /quand même/ }).count()), "« appelez en bas » est l'appel du livreur : le bouton n'insiste pas");
      await gerante.goto(`${C}/gestion/maison-selma?etape=a_preparer`, { waitUntil: "networkidle" });
      await gerante.locator(`input[name=n][value="${n}"]`).first().check();
      verifie(await gerante.locator(".bo-lot-avant").count() === 0, "et la barre du lot ne le redit pas");

      await change(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}`, { note_client: "Appelez-moi le matin, je travaille la nuit." });
      await fiche("maison-selma", n);
      verifie(/Yosra a demandé qu'on l'appelle/.test(await plat(gerante.locator(".bo-avant").first())), `au-dessus du bouton qui expédie : « ${await plat(gerante.locator(".bo-avant").first())} »`);
      await capture(gerante, `suites-${vue}-avant-de-partir`);
      await gerante.goto(`${C}/gestion/maison-selma?etape=a_preparer`, { waitUntil: "networkidle" });
      await gerante.locator(`input[name=n][value="${n}"]`).first().check();
      verifie(/Yosra a demandé qu'on l'appelle/.test(await plat(gerante.locator(".bo-lot-avant"))), "et en lot, dans la barre qui remet les colis au livreur");
      verifie(await gerante.getByRole("button", { name: /Remettre au livreur quand même/ }).count() === 1, "personne ne l'a appelée : le bouton dit « quand même »");
      await capture(gerante, `suites-${vue}-lot-avant`);
      await sansDebord(gerante, "« À préparer »");

      await selma("gestion_expedier", { p_boutique_id: SELMA, p_numero: n, p_statut_attendu: "confirmee", p_transporteur: "Rapide-Poste" });
      await fiche("maison-selma", n);
      await clic(gerante, gerante.locator("#annuler-partie > summary"));
      const f = gerante.locator("#annuler-partie");
      await f.getByLabel("Le client n'en veut plus").check();
      await f.getByLabel(/Il est en chemin vers vous/).check();
      verifie(/Yosra lira/.test(await plat(f.locator(".bo-lira"))), `ce que la cliente lira, avant d'annuler : « ${await plat(f.locator(".bo-lira"))} »`);
      // Son jour, comme celui d'un refus : noté le lendemain, il tomberait dans le mauvais mois.
      const jour = f.locator("input[name=annulee_le]");
      verifie(await jour.isVisible() && await jour.inputValue() === await jour.getAttribute("max"), `le jour de l'annulation se dit, aujourd'hui proposé (${await jour.inputValue()})`);
      await capture(gerante, `suites-${vue}-annuler-partie`);
      await sansDebord(gerante, "la fiche");
      await envoie(gerante, f.getByRole("button", { name: "Annuler la commande" }));
      const [a] = await lis(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}&select=statut,refus_origine,client_id`);
      const [cl] = await lis(`clients?id=eq.${a.client_id}&select=nb_refus`);
      verifie(a.statut === "annulee" && a.refus_origine === null && Number(cl.nb_refus) === 0, "annulée, et pas un refus sur sa fiche");
      // La tournée gardée ouverte dans un onglet : relue, elle ne lui demande plus rien.
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n}&vue=tournee`, { waitUntil: "networkidle" });
      verifie(await gerante.locator(".bdx-message-texte").count() === 0 && /n'est plus à livrer .* Yosra Mejri : annulée/.test(await plat(gerante.locator(".bdx-attendent"))), `et sur la tournée, plus rien à lui demander : « ${await plat(gerante.locator(".bdx-attendent"))} »`);
      await fiche("maison-selma", n);
      const enRoute = await mene(SELMA, "SEL01-TER-S");
      await envoie(gerante, gerante.getByRole("button", { name: /Colis revenu : remettre en stock/ }));
      verifie(await mene(SELMA, "SEL01-TER-S") === enRoute + 1, "le colis revient : alors seulement, sa pièce est de nouveau en vente");
    });

    await etape("il paie avant que ça parte ; une remise, colis en route ; et le bordereau du livreur (alpha, Nadia N097 N099 N113 N115, Mourad N102)", async () => {
      const avant = await mene(SELMA, "SEL01-TER-S", 6);
      const cinq = String(neuf).padStart(5, "0");
      const karim = { nom: "Karim Ayadi", telephone: `24 ${rang}${cinq.slice(0, 2)} ${cinq.slice(2)}` };
      const n = await saisir(selma, SELMA, "SEL01-TER-S", domicile, 1, karim);
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: n, p_canal: "appel", p_resultat: "confirmee" });
      await entreBackoffice("gerant@selma.test");
      await fiche("maison-selma", n);
      const paye = gerante.locator("#deja-paye");
      await clic(gerante, paye.locator("summary").first());
      await clic(gerante, paye.locator("label", { hasText: "Par virement" }));
      await paye.locator("input[name=paye_reference]").fill("VIR 4471");
      await capture(gerante, `suites-${vue}-il-a-deja-paye`);
      await sansDebord(gerante, "« Il a déjà payé »");
      await envoie(gerante, paye.getByRole("button", { name: /^C'est payé/ }));
      verifie(/fait=deja-paye/.test(gerante.url()) && /par virement \(VIR 4471\)/.test(await plat(paye)) && /Le livreur ne demande rien/.test(await plat(paye)), "payée par virement avant de partir : le livreur ne demande rien");
      await capture(gerante, `suites-${vue}-deja-payee`);
      await sansDebord(gerante, "la fiche payée d'avance");
      await gerante.goto(`${C}/gestion/maison-selma/bordereaux?n=${n}`, { waitUntil: "networkidle" });
      verifie(/Rien à encaisser|Déjà payée?/i.test(await plat(gerante.locator("article.bdx").first())), "son bordereau aussi");
      await capture(gerante, `suites-${vue}-bordereau-deja-payee`);

      // Il en passe une autre, puis change de numéro sur la première : le dernier qu'il a donné suit partout.
      const m = await saisir(selma, SELMA, "SEL01-TER-S", domicile, 1, karim);
      const neufTel = karim.telephone.replace(/^24/, "55");
      await selma("gestion_modifier_contact", { p_boutique_id: SELMA, p_numero: n, p_contact: { nom: karim.nom, telephone: neufTel } });
      await gerante.goto(`${C}/gestion/maison-selma/clients/216${karim.telephone.replace(/\D/g, "")}`, { waitUntil: "networkidle" });
      const appel = await gerante.getByRole("link", { name: "Appeler", exact: true }).first().getAttribute("href");
      verifie(appel?.endsWith(neufTel.replace(/\D/g, "")) && /sur sa fiche/.test(await plat(gerante.locator("main").first())), `la fiche du client appelle le dernier numéro qu'il a donné (${appel}), et garde l'autre à côté`);
      await capture(gerante, `suites-${vue}-bon-numero`);
      await sansDebord(gerante, "la fiche du client");

      // L'autre colis est parti : une remise, et la livraison offerte.
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: m, p_canal: "appel", p_resultat: "confirmee" });
      await selma("gestion_expedier", { p_boutique_id: SELMA, p_numero: m, p_statut_attendu: "confirmee", p_transporteur: "Rapide-Poste" });
      await fiche("maison-selma", m);
      const geste = gerante.locator(".bo-geste-route");
      await clic(gerante, geste.locator("summary"));
      await geste.getByLabel(/^Remise accordée/).fill("5");
      await geste.getByLabel("Livraison offerte").check();
      await capture(gerante, `suites-${vue}-remise-en-route`);
      await envoie(gerante, geste.getByRole("button", { name: "Changer le prix" }));
      verifie(/Dites-le au livreur : \d+,\d{3} TND, et non plus \d+,\d{3} TND/.test(await plat(gerante.locator(".bo-geste-dire"))), `le prix change, et quoi dire au livreur : « ${await plat(gerante.locator(".bo-geste-dire"))} »`);
      await capture(gerante, `suites-${vue}-remise-au-livreur`);
      await sansDebord(gerante, "la fiche en route");
      await selma("gestion_livrer", { p_boutique_id: SELMA, p_numero: m, p_statut_attendu: "expediee" });
      await fiche("maison-selma", m);
      verifie(await gerante.locator("details.bo-geste-route").count() === 0 && /Livrée : son prix ne change plus\. Pour un geste, /.test(await plat(gerante.locator("p.bo-geste-route"))), "livrée : le prix ne change plus, et la fiche dit quoi faire à la place");

      // Son bordereau, avec des numéros courts : lus, ou dits.
      await gerante.goto(`${C}/gestion/maison-selma/encaissements`, { waitUntil: "networkidle" });
      const groupe = gerante.locator(".ec-groupe", { hasText: "Rapide-Poste" }).first();
      await clic(gerante, groupe.getByRole("button", { name: "Coller les numéros du bordereau" }));
      await groupe.locator(".ec-coller textarea").fill(`${Number(m.split("-")[2])}\nSEL-2026-99999\n3 cartons 85,000`);
      await clic(gerante, groupe.getByRole("button", { name: "Cocher ces colis" }));
      const lu = await plat(groupe.locator(".ec-collage"));
      verifie(new RegExp(`^1 colis coché\\. « ${Number(m.split("-")[2])} » est ${m}\\.`).test(lu) && /Pas dans la liste de ce livreur : SEL-2026-99999/.test(lu) && /Pas compris, à cocher vous-même : « 3 cartons 85,000 »/.test(lu), `le bordereau collé : « ${lu} »`);
      await capture(gerante, `suites-${vue}-bordereau-colle`);
      await sansDebord(gerante, "Encaissements");
      await mene(SELMA, "SEL01-TER-S", avant);
    });

    await etape("une commande sans compte : le suivi demande la correction, la boutique rappelle, puis l'applique (alpha, clients N062)", async () => {
      const sansCompte = `23${rang}${String(neuf).padStart(5, "0")}`;
      const dit = sansCompte.replace(/(\d{2})(\d{3})(\d{3})/, "$1 $2 $3");
      const n = await saisir(selma, SELMA, "SEL01-TER-S", domicile, 1, { nom: "Walid Hamdi", telephone: dit });
      const q = await (await navigateur.newContext({ locale: "fr-FR", ...options })).newPage();
      t.espion(q, `suites-suivi-demande-${vue}`);
      await q.goto(S + "/suivi", { waitUntil: "networkidle" });
      await q.locator("#suivi-numero").fill(n);
      await q.locator("#suivi-telephone").fill(dit);
      await q.keyboard.press("Enter");
      const r = q.locator(".suivi-resultat");
      await r.waitFor({ timeout: 8000 });
      await clic(q, r.getByRole("button", { name: "Faire corriger le nom ou l'adresse" }));
      await r.getByLabel("Nom et prénom").fill("Walid Ben Hamdi");
      await capture(q, `suites-${vue}-suivi-corriger`);
      await clic(q, r.getByRole("button", { name: "Demander la correction" }));
      await r.getByText("une correction a été demandée").waitFor({ timeout: 10000 });
      verifie(/La boutique vous appelle au numéro de la commande avant de changer/.test(await plat(r)), "demandé : la page dit que la boutique rappelle d'abord");
      await capture(q, `suites-${vue}-suivi-demandee`);
      await sansDebord(q, "le suivi");
      const [avant] = await lis(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}&select=contact_nom`);
      verifie(avant.contact_nom === "Walid Hamdi", "la commande n'a pas bougé");
      // Il change d'avis, puis non : l'écran ne garde pas « C'est demandé » au-dessus d'une demande retirée (clients N082).
      await clic(q, r.getByRole("button", { name: "Finalement, ne rien corriger" }));
      await clic(q, r.getByRole("button", { name: "Garder la commande comme elle est" }));
      await r.getByText("Cette demande a été retirée.").waitFor({ timeout: 10000 });
      verifie(!/C'est demandé/.test(await plat(r)), "retirée : plus de « C'est demandé : la boutique vous appelle »");
      await capture(q, `suites-${vue}-suivi-retiree`);
      await clic(q, r.getByRole("button", { name: "Faire corriger le nom ou l'adresse" }));
      await r.getByLabel("Nom et prénom").fill("Walid Ben Hamdi");
      await clic(q, r.getByRole("button", { name: "Demander la correction" }));
      await r.getByText("La boutique vous appelle au numéro de la commande avant de changer").waitFor({ timeout: 10000 });
      await q.context().close();
      await fiche("maison-selma", n);
      const d = gerante.locator(".bo-demande", { hasText: "Une correction est demandée au suivi" });
      verifie(/Walid Ben Hamdi/.test(await plat(d)) && new RegExp(`appelez le (\\+216 )?${dit}`).test(await plat(d)), `la fiche : ce qui changerait, et qui rappeler (« ${(await plat(d)).slice(0, 200)}… »)`);
      verifie(await gerante.getByText("Ne corrigez rien").count() === 0, "redemandée : la fiche ne dit plus « Ne corrigez rien » sous la correction à appliquer");
      await capture(gerante, `suites-${vue}-a-verifier`);
      await sansDebord(gerante, "la fiche");
      await envoie(gerante, d.getByRole("button", { name: "Vérifié : appliquer la correction" }));
      const [apres] = await lis(`commandes?numero=eq.${n}&boutique_id=eq.${SELMA}&select=contact_nom`);
      verifie(apres.contact_nom === "Walid Ben Hamdi", "rappelé, puis appliqué d'un geste");
    });

    await etape("la même, douze jours sans un appel : il relance, puis demande l'annulation ; partie entre-temps, elle ne s'annule plus", async () => {
      const sansCompte = `24${rang}${String(neuf).padStart(5, "0")}`;
      const dit = sansCompte.replace(/(\d{2})(\d{3})(\d{3})/, "$1 $2 $3");
      const m = await saisir(selma, SELMA, "SEL01-TER-S", domicile, 1, { nom: "Walid Hamdi", telephone: dit });
      await change(`commandes?numero=eq.${m}&boutique_id=eq.${SELMA}`, { created_at: new Date(Date.now() - 12 * 86_400_000).toISOString() });
      const w = await (await navigateur.newContext({ locale: "fr-FR", ...options })).newPage();
      t.espion(w, `suites-suivi-relance-${vue}`);
      const cherche = async () => {
        await w.goto(S + "/suivi", { waitUntil: "networkidle" });
        await w.locator("#suivi-numero").fill(m);
        await w.locator("#suivi-telephone").fill(dit);
        await w.keyboard.press("Enter");
        await w.locator(".suivi-resultat").waitFor({ timeout: 8000 });
        return w.locator(".suivi-resultat");
      };
      let s = await cherche();
      await clic(w, s.getByRole("button", { name: "La boutique tarde : la relancer" }));
      verifie(!/annuler vous-même/.test(await plat(s)), "sans compte : on ne lui promet pas de l'annuler lui-même");
      await clic(w, s.locator(".compte-dire-formulaire").getByRole("button", { name: "Relancer la boutique" }));
      await s.getByText("la boutique a été relancée au suivi, sans se connecter").waitFor({ timeout: 10000 });
      const [c] = await lis(`commandes?numero=eq.${m}&boutique_id=eq.${SELMA}&select=id`);
      await change(`commande_demandes?commande_id=eq.${c.id}&genre=eq.relance`, { cree_le: new Date(Date.now() - 25 * 3_600_000).toISOString() });
      s = await cherche();
      verifie(/ne vous a pas répondu : vous pouvez demander l'annulation\./.test(await plat(s)), "un jour plus tard : il peut la demander");
      await capture(w, `suites-${vue}-suivi-annulation`);
      await fiche("maison-selma", m);
      verifie(/Il peut maintenant demander l'annulation\./.test(await plat(gerante.locator(".bo-demande", { hasText: "On vous relance depuis le suivi" }))), "la fiche dit la même chose à l'équipe");
      await clic(w, s.getByRole("button", { name: "Demander l'annulation" }));
      await clic(w, s.getByRole("button", { name: /Oui/ }));
      await s.getByText("l'annulation a été demandée").waitFor({ timeout: 10000 });
      verifie(!/vous pouvez demander l'annulation/.test(await plat(s)), "demandée : on ne lui redit pas qu'il peut la demander");
      await sansDebord(w, "le suivi");
      await w.context().close();
      await fiche("maison-selma", m);
      const x = gerante.locator(".bo-demande", { hasText: "L'annulation est demandée au suivi" });
      verifie(await x.getByRole("button", { name: "Vérifié : annuler la commande" }).count() === 1, "à l'équipe : vérifier, puis annuler d'un geste");
      // Partie avant qu'on ait rappelé : le geste ne pourrait qu'échouer.
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: m, p_canal: "appel", p_resultat: "confirmee" });
      await selma("gestion_expedier", { p_boutique_id: SELMA, p_numero: m, p_statut_attendu: "confirmee", p_transporteur: "Rapide-Poste", p_numero_suivi: "RP125" });
      await fiche("maison-selma", m);
      verifie(await x.getByRole("button", { name: "Vérifié : annuler la commande" }).count() === 0 && /déjà partie/.test(await plat(x)), `partie : plus de bouton, et pourquoi (« ${(await plat(x)).slice(0, 190)}… »)`);
      await capture(gerante, `suites-${vue}-annulation-trop-tard`);
      await sansDebord(gerante, "la fiche");
    });

    await etape("à rappeler demain, puis perdue par le livreur : la cliente lit l'un et l'autre (alpha, clients N069 et N066)", async () => {
      const n = await saisir(selma, SELMA, "SEL01-TER-S", domicile);
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: n, p_canal: "appel", p_resultat: "rappeler" });
      await mesCommandes(S);
      verifie(/la boutique a noté de vous rappeler/.test(await plat(carte(n))), "notée « à rappeler » : sa commande le dit");
      await carte(n).getByText("la boutique a noté de vous rappeler").first().scrollIntoViewIfNeeded();
      await capture(cliente, `suites-${vue}-a-rappeler`);
      await selma("gestion_appel", { p_boutique_id: SELMA, p_numero: n, p_canal: "appel", p_resultat: "confirmee" });
      await selma("gestion_expedier", { p_boutique_id: SELMA, p_numero: n, p_statut_attendu: "confirmee", p_transporteur: "Rapide-Poste", p_numero_suivi: "RP124" });
      // Le colis encore dehors après le refus : c'est ce réglage, éteint d'office.
      await regle(SELMA, "stock.retour_au_colis_revenu", true);
      await selma("gestion_refuser", { p_boutique_id: SELMA, p_numero: n, p_statut_attendu: "expediee", p_origine: "livreur", p_commentaire: "Colis introuvable à l'agence" });
      await regle(SELMA, "stock.retour_au_colis_revenu", false);
      await fiche("maison-selma", n);
      await clic(gerante, gerante.getByRole("button", { name: "Il ne reviendra pas (perdu, détruit)" }));
      await envoie(gerante, gerante.getByRole("button", { name: "Colis perdu", exact: true }));
      await mesCommandes(S);
      verifie(/Le livreur a perdu votre colis : vous n'avez rien à payer/.test(await plat(carte(n))), "perdu : sa commande le dit, et qu'elle ne paie rien");
      await capture(cliente, `suites-${vue}-perdue`);
      await sansDebord(cliente, "« Mes commandes »");
    });

    await etape("l'échange demandé en ligne (réglé à sept jours), enregistré : la pièce réservée, rien de compté deux fois", async () => {
      const stockDe = async (sku) => (await lis(`variantes?boutique_id=eq.${SELMA}&sku=eq.${sku}&select=stock`))[0].stock;
      await mesCommandes(S);
      verifie(await carte(n1).getByRole("button", { name: /Échanger une pièce/ }).count() === 0, "réglage éteint : l'échange ne se propose pas");
      await regle(SELMA, "commande.echange_client_jours", 7);
      await mesCommandes(S);
      const avant = await stockDe("SEL01-TER-S");
      await clic(cliente, carte(n1).getByRole("button", { name: /Échanger une pièce/ }));
      const f = carte(n1).locator(".compte-dire-formulaire");
      const choix = await f.getByLabel("Contre").locator("option").allInnerTexts();
      await f.getByLabel("Contre").selectOption({ label: choix.find((x) => /(^|\W)S(\W|$)/.test(x)) });
      await f.locator("textarea").fill("Trop grande aux épaules.");
      await capture(cliente, `suites-${vue}-echange-demande`);
      await clic(cliente, f.getByRole("button", { name: "Demander l'échange" }));
      await carte(n1).locator(".compte-suite", { hasText: "vous avez demandé un échange" }).waitFor({ timeout: 10000 });
      verifie(await stockDe("SEL01-TER-S") === avant, "une demande ne réserve rien");
      await fiche("maison-selma", n1);
      const d = gerante.locator(".bo-demande", { hasText: "demande un échange" });
      verifie(/contre/.test(await plat(d)) && /en stock/.test(await plat(d)), `la fiche : « ${(await plat(d)).slice(0, 160)}… »`);
      await capture(gerante, `suites-${vue}-echange-fiche`);
      await clic(gerante, gerante.locator(".bo-echange-ouvrir"));
      const e = gerante.locator("#echange");
      await e.getByRole("button", { name: "Enregistrer l'échange" }).waitFor({ timeout: 10000 });
      await pause(900);
      await capture(gerante, `suites-${vue}-echange-formulaire`);
      await e.getByRole("button", { name: "Enregistrer l'échange" }).dblclick();
      await gerante.waitForURL(/fait=echange/, { timeout: 15000 });
      await gerante.waitForLoadState("networkidle");
      nEchange = new URL(gerante.url()).pathname.split("/").pop();
      const faits = await lis(`commandes?boutique_id=eq.${SELMA}&numero=eq.${nEchange}&select=total_millimes,echange_de`);
      verifie(await stockDe("SEL01-TER-S") === avant - 1 && faits.length === 1, `cliquée deux fois : un seul échange (${nEchange}), une seule pièce réservée`);
      verifie(/rien à encaisser/i.test(await plat(gerante.locator(".entete-page, header").last())) || faits[0].total_millimes === 0, "même prix : rien à encaisser");
      await capture(gerante, `suites-${vue}-echange`);
      await sansDebord(gerante, "la commande d'échange");
      await mesCommandes(S);
      verifie(new RegExp(`Échange de la commande ${n1}`).test(await plat(carte(nEchange))), "la cliente le suit sous son numéro");
      verifie(/À rendre au livreur/.test(await plat(carte(nEchange))), "avec la pièce à rendre au livreur");
      await capture(cliente, `suites-${vue}-echange-suivi`);
    });

    await etape("l'échange annulé remet tout ; la rétractation reçoit une réponse, avec des mots", async () => {
      await fiche("maison-selma", nEchange);
      await clic(gerante, gerante.locator("summary", { hasText: /Annuler (l'|cet )échange/ }));
      await envoie(gerante, gerante.locator(".bo-suite-echange button[type=submit]"));
      verifie(/tout est revenu comme avant/.test(await plat(gerante.locator(".message-succes"))), "l'échange annulé : tout est revenu comme avant");
      await regle(SELMA, "commande.echange_client_jours", 0);
      await mesCommandes(S);
      const c = carte(n1);
      await clic(cliente, c.locator(".compte-retractation .btn-lien").first());
      await c.locator(".compte-retractation textarea").fill("Très déçue, je veux être remboursée.");
      await clic(cliente, c.locator(".compte-retractation .btn-primaire"));
      await c.locator(".compte-retractation[data-demandee]").waitFor({ timeout: 10000 });
      await fiche("maison-selma", n1);
      const r = gerante.locator(".bo-retractation").first();
      verifie(/Il rend : 1 × /.test(await plat(r)), "la boutique lit quel article revient (bêta, Hajer H031)");
      await r.getByLabel(/Votre réponse/).fill("Toutes nos excuses. Rapportez-la quand vous voulez, je vous rembourse.");
      await capture(gerante, `suites-${vue}-retractation`);
      await envoie(gerante, r.getByRole("button", { name: "Répondre", exact: true }));
      verifie(/Sa demande reste à traiter/.test(await plat(gerante.locator(".message-succes"))) && /Toutes nos excuses/.test(await plat(r)), "répondre ne la clôt pas (bêta, Slim S031)");
      await r.getByLabel(/Votre réponse/).fill("Le livreur passe la reprendre vendredi matin.");
      await envoie(gerante, r.getByRole("button", { name: "Marquer traitée" }));
      await mesCommandes(S);
      const lue = await plat(carte(n1).locator(".compte-retractation"));
      verifie(/Toutes nos excuses/.test(lue) && /vendredi matin/.test(lue), "la cliente lit les deux réponses, pas seulement la dernière (bêta, Hajer H037)");
      await capture(cliente, `suites-${vue}-retractation-lue`);
    });

    await etape("le livreur va la reprendre, sans rien porter : bordereau, tournée, compte de la cliente, puis le retour", async () => {
      await fiche("maison-selma", n1);
      const pli = gerante.locator("#reprendre");
      await clic(gerante, pli.locator("summary"));
      await pli.getByLabel(/^Pièces à reprendre/).first().fill("1");
      await pli.locator("select[name=raison]").selectOption("avis");
      await pli.getByLabel(/Argent à lui remettre/).fill("9 999");
      await envoie(gerante, pli.getByRole("button", { name: "Envoyer le livreur" }));
      verifie(/On ne rend pas plus que la commande/.test(await plat(gerante.locator("#reprendre .champ-erreur"))), "trop d'argent confié : refusé, sous le montant");
      await pli.getByLabel(/^Pièces à reprendre/).first().fill("1");
      await pli.locator("select[name=raison]").selectOption("avis");
      await pli.getByLabel(/Argent à lui remettre/).fill("20");
      await pli.getByLabel(/Pour le livreur/).fill("Passer après 17 h");
      await envoie(gerante, pli.getByRole("button", { name: "Envoyer le livreur" }));
      const bloc = gerante.locator(".bo-reprise");
      verifie(/Le livreur doit reprendre 1 × .*20,000 TND en espèces/.test(await plat(bloc)) && (await gerante.locator("#reprendre").count()) === 0, `« ${(await plat(bloc)).slice(0, 150)}… »`);
      await capture(gerante, `suites-${vue}-reprise`);
      await clic(gerante, bloc.getByRole("link", { name: "Imprimer le bordereau" }));
      const papier = gerante.locator(".bdx");
      await papier.waitFor({ timeout: 10000 });
      verifie(/Reprise/i.test(await plat(papier)) && /20,000 TND/.test(await plat(papier)) && /Rien à livrer/.test(await plat(papier)) && /Passer après 17 h/.test(await plat(papier)), "le bordereau : quoi reprendre, combien rendre, rien à livrer");
      await capture(gerante, `suites-${vue}-reprise-bordereau`);
      await clic(gerante, gerante.getByRole("link", { name: "Pour le livreur" }));
      await gerante.locator(".bdx-message-texte").waitFor({ timeout: 10000 });
      verifie(/1 reprise, rien à encaisser, 20,000 TND à rendre/.test(await plat(gerante.locator(".bdx-message-texte"))), "le même, en message au livreur");
      await gerante.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
      verifie(await gerante.locator(".jd-carte", { hasText: "à reprendre chez" }).count() === 1, "« Aujourd'hui » : une pièce à reprendre");
      await mesCommandes(S);
      verifie(/Un livreur passe reprendre : 1 × .*Il vous remet 20,000 TND en espèces/.test(await plat(carte(n1))), "la cliente le lit sur sa commande (bêta, Hajer H032)");
      await capture(cliente, `suites-${vue}-reprise-cliente`);
      await fiche("maison-selma", n1);
      await clic(gerante, gerante.locator("#retour summary"));
      const retour = gerante.locator("#retour");
      verifie(await retour.getByLabel(/^Montant rendu/).inputValue() === "20,000" && await retour.locator("select[name=mode_remboursement]").inputValue() === "especes" && await retour.locator("select[name=raison]").inputValue() === "avis",
        "la pièce arrive : le retour est déjà rempli");
      await envoie(gerante, retour.getByRole("button", { name: "Enregistrer le retour" }));
      verifie(await gerante.locator(".bo-reprise").count() === 0 && /20,000 TND rendus/.test(await plat(gerante.locator(".bo-retours"))), "enregistré, la reprise est faite");
    });

    // La caisse du soir compte les cartes à part : l'écart d'un échange payé par carte n'est pas dans le tiroir (alpha, Mourad N086).
    await etape("au comptoir, tout par carte : l'écart d'un échange, puis la pièce rendue, remboursée sur la carte", async () => {
      const [polo] = await lis(`variantes?boutique_id=eq.${SELMA}&sku=eq.SEL14-BLE-M&select=id`);
      const qui = { nom: "Hichem Ayari", telephone: vue === "tel" ? "+21620700001" : "+21620700002" };
      const lignes = [{ variante_id: polo.id, quantite: 1 }]; const comptoir = { mode: "comptoir" }; const parCarte = { paye_par: "carte" };
      const c = await selma("gestion_chiffrer_saisie", { p_boutique_id: SELMA, p_telephone: qui.telephone, p_lignes: lignes, p_livraison: comptoir, p_ajustements: parCarte });
      const vente = await selma("gestion_saisir_commande", { p_boutique_id: SELMA, p_cle_idempotence: `carte-${vue}-${Date.now()}`, p_canal: "magasin", p_client: qui, p_lignes: lignes,
        p_livraison: comptoir, p_ajustements: parCarte, p_confirmee: true, p_note: null, p_total_attendu_millimes: c.total_millimes });
      await fiche("maison-selma", vente.numero);
      await clic(gerante, gerante.locator(".bo-echange-ouvrir"));
      const e = gerante.locator("#echange");
      await e.locator("select").first().selectOption({ index: 1 });
      await clic(gerante, e.getByRole("button", { name: "Un autre article" }));
      await e.locator("input[type=search]").fill("SEL12-BLA-M");
      await clic(gerante, e.locator(".bo-modif-trouves button").first());
      const ecart = e.locator(".bo-echange-ecart");
      await ecart.getByText("Il paie l'écart").waitFor({ timeout: 10000 });
      await ecart.getByLabel("Par carte").check({ force: true });
      await ecart.scrollIntoViewIfNeeded();
      await capture(gerante, `suites-${vue}-ecart-par-carte`);
      await clic(gerante, e.getByRole("button", { name: "Enregistrer l'échange" }));
      await gerante.waitForURL(/fait=echange/, { timeout: 15000 });
      await gerante.waitForLoadState("networkidle");
      verifie(/40,000 TND payés au comptoir, par carte/.test(await plat(gerante.locator("main"))), "l'écart, 40,000 TND, est noté payé par carte");
      await clic(gerante, gerante.locator("#retour summary"));
      const f = gerante.locator("#retour .bo-retour-form");
      verifie(await f.locator("select[name=mode_remboursement]").inputValue() === "carte", "elle a payé par carte : on propose d'abord de rendre dessus");
      await f.locator("select[name=raison]").selectOption("avis");
      await capture(gerante, `suites-${vue}-rendre-sur-la-carte`);
      await envoie(gerante, f.getByRole("button", { name: "Enregistrer le retour" }));
      verifie(/rendus sur sa carte/.test(await plat(gerante.locator(".bo-retours"))), "rendu sur sa carte, et la fiche le dit");
      await gerante.goto(`${C}/gestion/maison-selma/encaissements`, { waitUntil: "networkidle" });
      const caisse = await plat(gerante.locator(".ec-caisses"));
      verifie(/par carte, et \S+ rendus sur des cartes/.test(caisse), `la caisse du soir le dit à part : « ${caisse.slice(0, 160)}… »`);
    });

    await etape("recommandée dans la minute, deux au lieu d'une : la fiche demande laquelle garder", async () => {
      const [polo] = await lis(`variantes?boutique_id=eq.${SELMA}&sku=eq.SEL14-BLA-L&select=id`);
      const qui = { nom: "Yosra Mejri", telephone: vue === "tel" ? "+21620700003" : "+21620700004" };
      const numeros = [];
      for (const quantite of [1, 2]) {
        const lignes = [{ variante_id: polo.id, quantite }];
        const c = await selma("gestion_chiffrer_saisie", { p_boutique_id: SELMA, p_telephone: qui.telephone, p_lignes: lignes, p_livraison: domicile, p_ajustements: {} });
        numeros.push((await selma("gestion_saisir_commande", { p_boutique_id: SELMA, p_cle_idempotence: `deux-${vue}-${quantite}-${Date.now()}`, p_canal: "telephone", p_client: qui, p_lignes: lignes,
          p_livraison: domicile, p_ajustements: {}, p_confirmee: false, p_note: null, p_total_attendu_millimes: c.total_millimes })).numero);
      }
      await fiche("maison-selma", numeros[1]);
      const mot = await plat(gerante.locator(".message", { hasText: "Commandée deux fois" }));
      verifie(mot.includes(`${numeros[0]} a les mêmes articles, en autre quantité`) && /Demandez à Yosra laquelle garder/.test(mot), `« ${mot} »`);
      verifie(/Au nom de Yosra Mejri/.test(await plat(gerante.locator("main"))), "« de Yosra », pas « d'Yosra »");
      for (const n of numeros) await selma("gestion_annuler", { p_boutique_id: SELMA, p_numero: n, p_statut_attendu: "recue", p_motif: "Essai" }).catch(() => {});
    });

    await etape("au magasin : prête, qui la prévient ? et la facture de la société, à remettre", async () => {
      const [v] = await lis(`variantes?boutique_id=eq.${QUINC}&actif=eq.true&stock=gt.20&select=sku&order=sku&limit=1`);
      n2 = await saisir(quinc, QUINC, v.sku, { mode: "retrait" }, 5);
      await quinc("gestion_regler_facturation", { p_boutique_id: QUINC, p_numero: n2, p_facturation: { raison_sociale: "Bâtiplus SARL", matricule_fiscal: "7654321B/M/000" } });
      await quinc("gestion_appel", { p_boutique_id: QUINC, p_numero: n2, p_canal: "appel", p_resultat: "confirmee" });
      await entreBackoffice("gerant@quincaillerie.test");
      await gerante.goto(`${C}/gestion/quincaillerie-demo/commandes/${n2}`, { waitUntil: "networkidle" });
      await envoie(gerante, gerante.getByRole("button", { name: "Prête au retrait" }));
      const bloc = gerante.locator(".bo-action .bo-prevenir");
      verifie(/Prévenir Ines : sa commande est prête/.test(await plat(bloc)), `« ${(await plat(bloc)).slice(0, 140)}… »`);
      await capture(gerante, `suites-${vue}-prete`);
      await gerante.goto(gerante.url().replace(/\/commandes\/.*$/, "/aujourdhui"), { waitUntil: "networkidle" });
      verifie(await gerante.locator(".jd-carte", { hasText: "à prévenir : c'est prêt" }).count() === 1, "« Aujourd'hui » : un client à prévenir");
      await gerante.goBack({ waitUntil: "networkidle" });
      await envoie(gerante, gerante.locator(".bo-action .bo-prevenir").getByRole("button", { name: "prévenu sur WhatsApp" }));
      verifie(/client prévenu sur WhatsApp/.test(await plat(gerante.locator(".bo-action .bo-prevenir"))), "prévenu : c'est retenu, avec qui et quand");
      await connecte(Q);
      verifie(/Facture demandée au nom de Bâtiplus SARL : la boutique vous la remet/.test(await plat(carte(n2))), "le client lit où en est sa facture");
      await capture(cliente, `suites-${vue}-facture-client`);
      await envoie(gerante, gerante.getByRole("button", { name: /Retirée et payée/ }));
      const facture = gerante.locator("section", { has: gerante.locator("#facture-titre") });
      verifie(/À remettre au client/.test(await plat(facture)), "la boutique la voit à remettre");
      await capture(gerante, `suites-${vue}-facture`);
      await envoie(gerante, facture.getByRole("button", { name: "Je l'ai remise" }));
      await mesCommandes(Q);
      verifie(/Facture au nom de Bâtiplus SARL, remise le/.test(await plat(carte(n2))), "remise : le client le lit aussi");
      // Cinq pièces : il dit combien il en rend (bêta, Hajer H031). Rien n'est envoyé : la suite se joue au SAV.
      const rend = carte(n2).locator(".compte-retractation");
      await clic(cliente, rend.locator("button.btn-lien").first());
      await clic(cliente, rend.locator(".btn-primaire"));
      verifie(/Cochez ce que vous rendez/.test(await plat(rend.locator("[role=alert]"))), "sans rien cocher, la demande ne part pas");
      await rend.locator("input[type=checkbox]").first().check();
      await rend.locator("select").selectOption("2");
      verifie(/Vous les avez payés [\d ,]+ TND/.test(await plat(rend.locator("[role=status]"))), `deux pièces sur cinq : « ${(await plat(rend.locator("[role=status]"))).slice(0, 90)}… »`);
      await capture(cliente, `suites-${vue}-rendre-deux`);
      await clic(cliente, rend.locator(".compte-supprimer-actions .btn-second"));
    });

    await etape("deux pièces sur cinq sont mauvaises : le client le dit, avec une photo ; la boutique la voit", async () => {
      const c = carte(n2);
      await clic(cliente, c.getByRole("button", { name: "Un problème avec un article ?" }));
      const f = c.locator(".sav-formulaire");
      await f.getByLabel("Combien sont touchés ?").selectOption("2");
      await f.getByLabel("Ce qui ne va pas").fill("Deux forets sont tordus, sortis de l'emballage.");
      verifie(await f.getByLabel("Je ne sais pas encore").isChecked(), "rien n'est choisi à sa place : « Je ne sais pas encore »");
      await clic(cliente, f.getByText("Un échange", { exact: true }));
      const photo = await cliente.evaluate(async () => {
        const k = document.createElement("canvas"); k.width = 900; k.height = 700;
        const g = k.getContext("2d");
        for (let i = 0; i < 900; i += 3) { g.fillStyle = `hsl(${210 + (i % 23)}, 20%, ${40 + (i % 17)}%)`; g.fillRect(i, 0, 3, 700); }
        const b = await new Promise((r) => k.toBlob(r, "image/png"));
        return [...new Uint8Array(await b.arrayBuffer())];
      });
      await f.locator("input[type=file]").setInputFiles({ name: "IMG_3107.png", mimeType: "image/png", buffer: Buffer.from(photo) });
      await f.locator(".avis-depot-apercu").waitFor({ timeout: 4000 });
      await capture(cliente, `suites-${vue}-sav-formulaire`);
      await clic(cliente, f.getByRole("button", { name: "Envoyer la demande" }));
      await c.locator(".sav-envoyee").waitFor({ timeout: 12000 });
      verifie(/Votre photo est jointe/.test(await plat(c.locator(".sav-envoyee"))), `« ${await plat(c.locator(".sav-envoyee"))} »`);
      await sansDebord(cliente, "le signalement");
      const sav = (await plat(c.locator(".sav-envoyee"))).match(/SAV-\d+/)[0];
      await gerante.goto(`${C}/gestion/quincaillerie-demo/sav/${sav}`, { waitUntil: "networkidle" });
      verifie(/2 sur 5/.test(await plat(gerante.locator(".sav-faits"))), "la boutique lit « 2 sur 5 »");
      verifie(/Souhait du client Un échange/.test(await plat(gerante.locator(".sav-faits"))), "et ce que le client souhaite : un échange (alpha, clients N078)");
      verifie(await gerante.locator(".sav-photos img").evaluate((i) => i.complete && i.naturalWidth > 0), "et voit la photo");
      await capture(gerante, `suites-${vue}-sav-fiche`);
      await sansDebord(gerante, "la demande");
      // Restée sans réponse trois semaines : Aujourd'hui le dit, et elle passe devant ce qui n'attend personne (alpha, Mourad N101).
      await change(`sav_demandes?numero=eq.${sav}&boutique_id=eq.${QUINC}`, { created_at: new Date(Date.now() - 21 * 86_400_000).toISOString() });
      await gerante.goto(`${C}/gestion/quincaillerie-demo/aujourdhui`, { waitUntil: "networkidle" });
      const attend = gerante.locator(".jd-carte", { hasText: "SAV" }).first();
      verifie(/attend votre appel depuis 21 jours/i.test(await plat(attend)), `Aujourd'hui : « ${await plat(attend)} »`);
      await capture(gerante, `suites-${vue}-sav-attend`, true);
      await sansDebord(gerante, "Aujourd'hui");
      await gerante.goto(`${C}/gestion/quincaillerie-demo/sav`, { waitUntil: "networkidle" });
      verifie(await gerante.locator(".bo-age[data-longue]").count() >= 1, "et la liste du SAV montre celle qui attend trop");
      await capture(gerante, `suites-${vue}-sav-liste`);
      await gerante.goto(`${C}/gestion/quincaillerie-demo/sav/${sav}`, { waitUntil: "networkidle" });
      // Prise en charge, avec un mot : le client le relit sur sa commande (alpha, clients N050).
      await gerante.locator("#mot-prise").fill("Deux forets neufs arrivent demain au magasin.");
      await capture(gerante, `suites-${vue}-sav-mot`);
      await envoie(gerante, gerante.getByRole("button", { name: "Prendre en charge" }));
      await mesCommandes(Q);
      const mienne = cliente.locator(".sav-mes");
      verifie(/Deux forets neufs arrivent demain/.test(await plat(mienne)), "« Mes demandes » : le mot de la boutique, et quand");
      await mienne.scrollIntoViewIfNeeded();
      await capture(cliente, `suites-${vue}-sav-mot-client`);
      await sansDebord(cliente, "« Mes demandes »");
      await gerante.goto(`${C}/gestion/quincaillerie-demo/sav/${sav}`, { waitUntil: "networkidle" });
      // Deux forets neufs, sans reprendre les tordus (bêta, Slim S012) : l'échange se remplit seul, et clôt la demande.
      await clic(gerante, gerante.getByRole("link", { name: "Envoyer une pièce neuve" }));
      const e = gerante.locator("#echange");
      await e.getByRole("button", { name: "Enregistrer l'échange" }).waitFor({ timeout: 10000 });
      verifie(await e.getByLabel("Pourquoi").inputValue() === "defaut" && await e.getByLabel(/^Pièces rendues/).first().inputValue() === "2", "deux pièces, la même, pour un défaut : déjà rempli");
      await clic(gerante, e.getByText("À retirer au magasin"));
      await clic(gerante, e.getByText("la garde, ou la jette"));
      await pause(900);
      await capture(gerante, `suites-${vue}-sans-reprise`);
      await sansDebord(gerante, "l'échange sans reprise");
      await clic(gerante, e.getByRole("button", { name: "Enregistrer l'échange" }));
      await gerante.waitForURL(/fait=echange/, { timeout: 15000 });
      await gerante.waitForLoadState("networkidle");
      const neuve = new URL(gerante.url()).pathname.split("/").pop();
      verifie(/2 × .* : le client la garde, rien à reprendre/.test(await plat(gerante.locator("main").first())), `la commande ${neuve} dit que rien n'est à reprendre`);
      await gerante.goto(`${C}/gestion/quincaillerie-demo/sav/${sav}`, { waitUntil: "networkidle" });
      const close = await plat(gerante.locator("main").first());
      verifie(/Résolue : échangé/.test(close) && close.includes(neuve) && /le client garde l'ancienne/.test(close), "la demande s'est close seule : échangée, avec sa commande");
      await mesCommandes(Q);
      verifie(/Vous gardez l'ancienne pièce/.test(await plat(carte(neuve))), "et le client lit qu'il n'a rien à rapporter");
      await capture(cliente, `suites-${vue}-sans-reprise-client`);
    });

    await etape("Aramex ne livre pas à l'Aïd : la boutique coche la fête, ajoute son inventaire", async () => {
      const page = `${C}/gestion/quincaillerie-demo/reglages/livraison`;
      await gerante.goto(page, { waitUntil: "networkidle" });
      const f = gerante.locator("form", { has: gerante.locator(".rg-jours") });
      const an = new Date().getFullYear() + 1;
      verifie(await f.locator(".rg-fetes input").count() >= 3, `les prochaines fêtes de la lune sont proposées (${(await plat(f.locator(".rg-fetes label").first()))})`);
      await f.locator(".rg-fetes input").first().check();
      const vide = f.locator(".rg-jour").last();
      await vide.locator("input").nth(0).fill(`${an}-07-01`);
      await vide.locator("input").nth(2).fill("Inventaire");
      await vide.scrollIntoViewIfNeeded();
      await capture(gerante, `suites-${vue}-jours-fermes`);
      await sansDebord(gerante, "les réglages de livraison");
      await envoie(gerante, f.getByRole("button", { name: "Enregistrer" }));
      const [r] = await lis(`reglages?boutique_id=eq.${QUINC}&cle=eq.livraison.jours_fermes&select=valeur`);
      verifie(new RegExp(`${an}-07-01/${an}-07-01 Inventaire`).test(r.valeur) && /A[iï]d|Mouled|hégire/.test(r.valeur), `enregistrés : « ${r.valeur.replace(/\n/g, " ; ")} »`);
      await regle(QUINC, "livraison.jours_fermes", "");
    });

    // Rendre : ce que cette scène a vendu revient, comme avant.
    await mene(SELMA, "SEL01-TER-M", avantScene.M);
    await mene(SELMA, "SEL01-TER-S", avantScene.S);
    await cliente.context().close();
    await gerante.context().close();
  }
}

/* ----------------------------------------------------------------------------
   Un panier laissé quelques jours (alpha, clients N073 et N076) : le prix a changé
   entre-temps, dans un sens puis dans l'autre ; et « Commander à nouveau » quand le
   stock ne suit pas. Le prix et le stock sont rendus à la fin.
   -------------------------------------------------------------------------- */
if (joue("prix")) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const service = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" };
  const plat = async (loc) => (await loc.innerText()).replace(/\s+/g, " ");
  const lisVariante = async (sku) => (await (await fetch(`${RELAIS}/rest/v1/variantes?sku=eq.${sku}&select=id,boutique_id,prix_millimes,stock`, { headers: service })).json())[0];
  const coute = async (v, prix) => { const r = await fetch(`${RELAIS}/rest/v1/variantes?id=eq.${v.id}`, { method: "PATCH", headers: service, body: JSON.stringify({ prix_millimes: prix }) }); if (!r.ok) throw new Error(await r.text()); };
  const reste = async (sku, n) => {
    const v = await lisVariante(sku);
    if (v.stock !== n) await fetch(`${RELAIS}/rest/v1/rpc/mouvement_stock`, { method: "POST", headers: service,
      body: JSON.stringify({ p_boutique_id: v.boutique_id, p_variante_id: v.id, p_delta: n - v.stock, p_motif: "correction", p_commentaire: "parcours de commande" }) });
    return v.stock;
  };
  const robe = await lisVariante("SEL01-TER-S");
  for (const [vue, options] of [
    ["tel", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ["bureau", { viewport: { width: 1280, height: 900 } }],
  ]) {
    console.log(`\n== 6. Un panier retrouvé, ${vue === "tel" ? "au téléphone" : "au bureau"} (Maison Selma) ==`);
    const page = await (await navigateur.newContext({ locale: "fr-FR", ...options })).newPage();
    t.espion(page, `prix-${vue}`);
    const panneau = page.locator(".tiroir-panier .panier-ligne").first();
    const ouvre = async () => {
      await page.goto(`${S}/`, { waitUntil: "networkidle" });
      await clic(page, page.locator("header button[aria-label*='anier'], header .bouton-panier").first());
      await panneau.waitFor({ timeout: 8000 });
    };
    const change = page.locator(".panier-change").locator("visible=true").first();
    await etape("la robe était à 229, elle passe à 259,900 : le panneau dit les deux prix, et le total suit", async () => {
      await coute(robe, 229000);
      await page.goto(`${S}/produit/robe-bretelles-terracotta`, { waitUntil: "networkidle" });
      await clic(page, page.locator(".valeur", { hasText: /^S$/ }));
      await clic(page, page.locator(".achat .btn-ajout"));
      await page.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
      await ouvre();
      await pause(900);
      verifie(await change.count() === 0, "rien n'a changé : le panier n'en dit rien");
      await coute(robe, 259900);
      await ouvre();
      await change.waitFor({ timeout: 8000 });
      verifie(await plat(change) === "Cet article était à 229,000 TND, il est à 259,900 TND.", `« ${await plat(change)} »`);
      verifie(/259,900/.test(await plat(page.locator(".tiroir-panier .panier-total").first())), "et le total est au prix d'aujourd'hui");
      await capture(page, `prix-${vue}-monte`);
    });
    await etape("puis elle baisse à 145,500 : la page du panier le dit aussi, dans ce sens", async () => {
      await coute(robe, 145500);
      await page.goto(`${S}/panier`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => /145,500/.test(document.querySelector(".panier-change")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
      verifie(/^Cet article était à (229,000|259,900) TND, il est à 145,500 TND\.$/.test(await plat(change)), `« ${await plat(change)} »`);
      verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde");
      await capture(page, `prix-${vue}-baisse`);
      await clic(page, page.locator(".tiroir-panier").getByRole("link", { name: /^Commander/ })); // la page du panier ouvre son panneau
      await page.waitForURL(/\/commande$/);
      await page.locator(".tunnel-bouton, .tunnel-recap-bascule").filter({ hasText: "TND" }).first().waitFor({ timeout: 8000 });
      verifie(/145,500/.test(await page.locator(".tunnel-recap").evaluate((e) => e.textContent)), "la commande chiffre le même prix que le panier");
    });
    await coute(robe, robe.prix_millimes);
    await page.context().close();
  }

  await etape("« Commander à nouveau » trois sérums quand il en reste deux : le panier dit les deux nombres", async () => {
    const Y = t.adresse("beaute.localhost");
    const avant = await reste("YAS-SER-30", 2);
    try {
      const p = await (await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" })).newPage();
      await p.goto(`${Y}/compte#commandes`, { waitUntil: "networkidle" });
      await clic(p, p.getByLabel("Téléphone")); await tape(p, "20 444 412");
      await clic(p, p.getByRole("button", { name: "Recevoir le code" }));
      await p.getByLabel("Code reçu par SMS").waitFor(); await tape(p, await codeRecu("20444412"));
      const carte = p.locator(".compte-carte", { hasText: "YAS-2025-00112" });
      await carte.waitFor({ timeout: 10000 });
      await clic(p, carte.getByRole("button", { name: "Commander à nouveau" }));
      const ligne = p.locator(".tiroir-panier .panier-ligne").first();
      await ligne.waitFor({ timeout: 8000 });
      verifie((await plat(ligne)).includes("Vous en aviez pris 3, il en reste 2."), `« ${(await plat(ligne)).slice(0, 160)} »`);
      await capture(p, "prix-commander-a-nouveau");
      await p.context().close();
    } finally {
      await reste("YAS-SER-30", avant);
    }
  });
}

/* ----------------------------------------------------------------------------
   Ce que la vitrine dit d'aujourd'hui (alpha, nadia N104, mourad N095, clients N075
   et N077) : la gérante de Maison Selma répond « Oui, devant le livreur », pose les
   horaires d'une période, donne un dernier jour à l'ouverture ; la vitrine suit
   aussitôt. Puis elle défait tout. La recherche d'un prix et d'un cadeau, au passage.
   -------------------------------------------------------------------------- */
if (joue("jour")) {
  const C = t.adresse("gestion.localhost");
  const plat = async (loc) => (await loc.innerText()).replace(/\s+/g, " ");
  const jourDans = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Africa/Tunis" });
  for (const [vue, options] of [
    ["tel", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ["bureau", { viewport: { width: 1280, height: 900 } }],
  ]) {
    console.log(`\n== 7. La vitrine d'aujourd'hui, ${vue === "tel" ? "au téléphone" : "au bureau"} (Maison Selma, Dar Alia) ==`);
    const contexte = () => navigateur.newContext({ locale: "fr-FR", timezoneId: "Africa/Tunis", ...options });
    const g = await (await contexte()).newPage();
    const v = await (await contexte()).newPage();
    t.espion(g, `jour-gerante-${vue}`);
    t.espion(v, `jour-visiteur-${vue}`);
    let dAvant = "";
    const tient = async (p, ou) => verifie(await p.evaluate(() => document.documentElement.scrollWidth) <= options.viewport.width, `${ou} : rien ne déborde en largeur`);
    const enregistre = (champ) => t.envoie(g, g.locator("form", { has: g.locator(champ) }).getByRole("button", { name: "Enregistrer" }));

    await etape("la gérante répond à « Puis-je ouvrir le colis avant de payer ? »", async () => {
      await g.goto(C + "/connexion", { waitUntil: "networkidle" });
      await clic(g, g.locator("#email")); await tape(g, "gerant@selma.test");
      await clic(g, g.locator("#mot_de_passe")); await tape(g, "equipe-locale-skanecom");
      await g.keyboard.press("Enter");
      await g.waitForURL(/\/(gestion\/|double-authentification)/, { timeout: 15000 });
      if (/double-authentification/.test(g.url())) await clic(g, g.getByText("Plus tard").first());
      await g.waitForLoadState("networkidle");
      await v.goto(`${S}/produit/robe-bretelles-terracotta`, { waitUntil: "networkidle" });
      verifie(!/ouvr\w+ le colis/i.test(await plat(v.locator("main"))), "tant qu'elle n'a rien dit, la fiche n'en parle pas");
      await g.goto(`${C}/gestion/maison-selma/reglages/livraison`, { waitUntil: "networkidle" });
      // La question a sa carte, annoncée en haut de l'écran tant qu'elle attend une réponse (clients N077).
      const appel = g.locator(".rg-formule").getByRole("link", { name: "Y répondre" });
      const attend = await appel.count() > 0;
      verifie(attend === (await g.locator("[name='livraison.ouvrir_colis']:checked").count() === 0), attend ? "la question attend : l'écran l'annonce, rien n'est coché à sa place" : "déjà répondu (« Ne pas en parler ») : l'écran ne le redemande pas");
      if (attend) await clic(g, appel);
      await clic(g, g.getByText("Oui, devant le livreur", { exact: true }));
      await capture(g, `jour-${vue}-ouvrir-reglage`);
      await enregistre("[name='livraison.ouvrir_colis']");
      verifie(await g.locator(".rg-formule").getByRole("link", { name: "Y répondre" }).count() === 0, "une fois répondu, on ne le lui demande plus");
      await v.reload({ waitUntil: "networkidle" });
      verifie(/Ouvrez le colis avant de payer Devant le livreur\./.test(await plat(v.locator("main"))), "la fiche le dit aussitôt");
      await tient(v, "la fiche");
      await v.goto(`${S}/questions-frequentes`, { waitUntil: "networkidle" });
      verifie(/Puis-je ouvrir le colis avant de payer/.test(await plat(v.locator("main"))), "les questions fréquentes aussi, sans qu'elle réécrive sa page");
    });

    await etape("les horaires d'une période, une fois : la page Contact n'en montre qu'un", async () => {
      await g.goto(`${C}/gestion/maison-selma/reglages/contact`, { waitUntil: "networkidle" });
      const f = (n) => g.locator(`[name='${n}']`);
      dAvant = await f("contact.horaires").inputValue();
      await f("contact.horaires").fill("Du lundi au samedi, 9 h à 19 h");
      await f("contact.periode_du").fill(jourDans(-1)); await f("contact.periode_au").fill(jourDans(10));
      await f("contact.periode_horaires").fill("Ramadan : 10 h à 15 h");
      await f("contact.periode_du").scrollIntoViewIfNeeded();
      await capture(g, `jour-${vue}-periode-reglage`);
      await enregistre("[name='contact.periode_du']");
      await v.goto(`${S}/contact`, { waitUntil: "networkidle" });
      const contact = await plat(v.locator("main"));
      verifie(/Ramadan : 10 h à 15 h, jusqu'au/.test(contact) && !/9 h à 19 h/.test(contact), "pendant la période, ses horaires, et pas les autres à côté");
      await capture(v, `jour-${vue}-contact`);
      await tient(v, "la page Contact");
    });

    await etape("l'annonce dit « jusqu'au … » : l'écran propose de la retirer ce jour-là (alpha, clients N076)", async () => {
      await g.goto(`${C}/gestion/maison-selma/reglages/vitrine`, { waitUntil: "networkidle" });
      const annonce = g.locator("[name='vitrine.annonce']"); const jusquau = g.locator("[name='vitrine.annonce_jusquau']");
      const f = g.locator("form", { has: annonce });
      const avant = await annonce.inputValue();
      const fin = new Date(Date.now() + 10 * 864e5).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Africa/Tunis" }).replace(/^1 /, "1er ");
      await annonce.fill(`Livraison offerte jusqu'au ${fin}`);
      await clic(g, f.getByRole("button", { name: new RegExp(`Le retirer après le ${fin}`) }));
      verifie(await jusquau.inputValue() === jourDans(10), `« jusqu'au ${fin} » : le dernier jour s'écrit d'un geste`);
      verifie(await f.getByText("Pas encore enregistré").isVisible(), "et l'écran rappelle que ce n'est pas encore enregistré");
      await capture(g, `jour-${vue}-annonce-jusquau`);
      await tient(g, "les réglages de la vitrine");
      await enregistre("[name='vitrine.annonce']");
      await v.goto(`${S}/`, { waitUntil: "networkidle" });
      verifie((await plat(v.locator("body"))).includes(`Livraison offerte jusqu'au ${fin}`), "la vitrine l'affiche");
      await annonce.fill(avant); await jusquau.fill("");
      await enregistre("[name='vitrine.annonce']");
      verifie(await annonce.inputValue() === avant && await jusquau.inputValue() === "", "l'annonce d'avant est revenue");
    });

    await etape("l'ouverture a un dernier jour, passé : l'accueil dit la suite, sans trou", async () => {
      await v.goto(`${S}/`, { waitUntil: "networkidle" });
      const avant = await plat(v.locator("main h1").first());
      await g.goto(`${C}/gestion/maison-selma/apparence?panneau=accueil&bloc=s0`, { waitUntil: "networkidle" });
      const dernier = g.locator("input[type=date][id*='jusquau']").first();
      const publie = async () => { await pause(1500); await clic(g, g.getByRole("button", { name: "Publier" }).first()); await g.getByText("Vitrine publiée").first().waitFor({ timeout: 10000 }); };
      await dernier.fill(jourDans(-1));
      await publie();
      await dernier.scrollIntoViewIfNeeded();
      await capture(g, `jour-${vue}-editeur`);
      await v.reload({ waitUntil: "networkidle" });
      const apres = await plat(v.locator("main h1").first());
      verifie(apres === "Maison Selma" && apres !== avant, `« ${avant} » laisse la place à « ${apres} »`);
      verifie(await v.locator("main img").first().evaluate((i) => i.complete && i.naturalWidth > 0), "avec sa photo");
      await capture(v, `jour-${vue}-accueil`);
      await dernier.fill("");
      await publie();
      await v.reload({ waitUntil: "networkidle" });
      verifie(await plat(v.locator("main h1").first()) === avant, "sans date, l'ouverture d'avant revient");
    });

    await etape("chercher un prix, chercher un cadeau (Dar Alia)", async () => {
      const D = t.adresse("maison.localhost");
      const prix = () => v.locator("main .carte .prix, main [class*=carte] .prix").evaluateAll((l) => l.filter((e) => !e.closest(".prix-barre, s, .ajc-prix") /* ses autres tailles, repliées */).map((e) => Number((e.textContent.match(/\d[\d\s\u202f\u00a0]*,\d{3}/)?.[0] ?? "").replace(/[^\d]/g, ""))).filter(Boolean));
      await v.goto(`${D}/recherche?q=${encodeURIComponent("moins de 50")}`, { waitUntil: "networkidle" });
      const sous50 = await prix();
      verifie(sous50.length > 3 && sous50.every((n) => n <= 50000), `« moins de 50 » : ${sous50.length} prix, le plus haut à ${Math.max(...sous50) / 1000}`);
      verifie(/50 TND au plus/.test(await plat(v.locator("main"))), "la page dit ce qu'elle a compris");
      await v.goto(`${D}/recherche?q=cadeau`, { waitUntil: "networkidle" });
      const petits = await prix();
      verifie(/Rien ne porte le nom « cadeau »\. Nos petits prix/.test(await plat(v.locator("main"))) && petits.length > 3, "« cadeau », rien à ce nom : les petits prix, dits comme tels");
      await tient(v, "la recherche");
      await capture(v, `jour-${vue}-cadeau`);
    });

    // Rendre la boutique comme elle était.
    await g.goto(`${C}/gestion/maison-selma/reglages/contact`, { waitUntil: "networkidle" });
    for (const n of ["contact.horaires", "contact.periode_du", "contact.periode_au", "contact.periode_horaires"]) await g.locator(`[name='${n}']`).fill(n === "contact.horaires" ? dAvant : "");
    await enregistre("[name='contact.periode_du']");
    await g.goto(`${C}/gestion/maison-selma/reglages/livraison`, { waitUntil: "networkidle" });
    await clic(g, g.getByText("Ne pas en parler", { exact: true }));
    await enregistre("[name='livraison.ouvrir_colis']");
    await g.context().close();
    await v.context().close();
  }
}

/* ----------------------------------------------------------------------------
   Le texte agrandi à 200 % (alpha, clients N045) : le réglage du téléphone, pas un
   zoom. La racine passe de 16 à 32 px, l'écran reste à 390 px. « Recevoir le code »
   sortait de son cadre, « Livraison à domicile » se coupait, le panneau du panier
   perdait sa droite. Cinq structures : aucune page ne déborde, aucun mot ni bouton
   ne sort de son cadre.
   -------------------------------------------------------------------------- */
if (joue("texte")) {
  /** Ce qui déborde : la page, un bouton hors de l'écran, un mot hors du cadre qui le porte. */
  const mesure = () => {
    const large = document.documentElement.clientWidth;
    const dehors = [];
    // Le cadre : ce qui a un bord, un fond, ou qui coupe. Une bande qui défile au doigt n'en est pas un défaut.
    const defile = (e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1;
    const cadre = (e) => { const s = getComputedStyle(e); return s.overflowX !== "visible" || parseFloat(s.borderInlineEndWidth) > 0 || !/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(s.backgroundColor); };
    const juge = (droite, depart, quoi) => {
      for (let p = depart; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        // Dit aux lecteurs d'écran seulement (une boîte d'un pixel) : personne ne le voit.
        if (defile(p) || s.textOverflow === "ellipsis" || (p.clientWidth > 0 && p.clientWidth <= 2)) return;
        if (cadre(p) && s.display !== "inline") {
          const trop = droite - p.getBoundingClientRect().right;
          if (trop > 1.5) { dehors.push(`${quoi} sort de ${Math.round(trop)} px de .${String(p.className).split(" ")[0]}`); return; }
        }
        if (s.position === "absolute") return;
        if (s.position === "fixed") break;
      }
      if (droite > large + 1.5) dehors.push(`${quoi} sort de l'écran de ${Math.round(droite - large)} px`);
    };
    const vu = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !e.closest("[aria-hidden=true],[inert],svg,.sr-only,.btn-lien");
    const marche = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) {
      const e = n.parentElement;
      if (!n.textContent.trim() || !e || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(e.tagName) || !vu(e)) continue;
      const portee = document.createRange(); portee.selectNodeContents(n);
      const rects = [...portee.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
      if (rects.length) juge(Math.max(...rects.map((r) => r.right)), e, `« ${n.textContent.trim().slice(0, 40)} »`);
    }
    for (const e of document.body.querySelectorAll("button, input, select, textarea, .btn")) {
      const r = e.getBoundingClientRect();
      if (vu(e) && r.width > 4 && r.height > 4) juge(r.right, e.parentElement, `le contrôle « ${(e.innerText || e.getAttribute("aria-label") || e.name || "").trim().slice(0, 40)} »`);
    }
    return { racine: getComputedStyle(document.documentElement).fontSize, page: document.documentElement.scrollWidth - large, dehors: [...new Set(dehors)].slice(0, 6) };
  };
  const STRUCTURES = [["mode", "Immersif"], ["quincaillerie", "Commerce"], ["valises", "Éditorial"], ["maison", "Bento"], ["beaute", "Monoproduit"]];
  for (const [hote, structure] of STRUCTURES) {
    await etape(`Texte à 200 % sur un téléphone, structure ${structure} (${hote})`, async () => {
      const V = t.adresse(`${hote}.localhost`);
      const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
      const page = await contexte.newPage();
      const reglage = await contexte.newCDPSession(page);
      await reglage.send("Page.enable");
      await reglage.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      const tient = async (ou) => {
        // (redit à chaque page : une navigation qui change de processus rend au navigateur sa taille d'origine)
        await reglage.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
        await pause(350);
        const m = await page.evaluate(mesure);
        verifie(m.racine === "32px" && m.page <= 0 && !m.dehors.length, `${ou} : tout tient${m.racine === "32px" ? "" : `, texte resté à ${m.racine}`}${m.page > 0 ? `, page +${m.page} px` : ""}${m.dehors.length ? ` (${m.dehors.join(" ; ")})` : ""}`);
      };
      // Un article qui s'ajoute : le premier de la page Produits qui a un bouton d'ajout.
      await page.goto(`${V}/catalogue`, { waitUntil: "networkidle" });
      await tient("la liste des produits");
      const fiches = await page.locator("main a[href^='/produit/']").evaluateAll((l) => [...new Set(l.map((a) => new URL(a.href).pathname))]);
      const ajout = page.locator(".achat .btn-ajout").first();
      for (const f of fiches.slice(0, 5)) {
        await page.goto(V + f, { waitUntil: "networkidle" });
        // Chaque axe encore à choisir (la taille) : sa première valeur en stock.
        const aChoisir = page.locator("main .valeurs[data-a-choisir]");
        for (let i = 0; i < 4 && await aChoisir.count(); i++) await clic(page, aChoisir.first().locator(".valeur:enabled:not([data-epuise])").first());
        if (await ajout.isEnabled().catch(() => false)) break;
      }
      await tient("la fiche");
      await ajout.tap();
      await page.locator(".confirmation-ajout, .tiroir-panier").first().waitFor({ timeout: 8000 });
      await tient("la confirmation d'ajout");
      await page.keyboard.press("Escape");
      await page.goto(`${V}/`, { waitUntil: "networkidle" });
      await tient("l'accueil");
      await page.locator("header button[aria-label*='anier'], header .bouton-panier").first().tap();
      await page.locator(".tiroir-panier .panier-ligne").first().waitFor({ timeout: 8000 });
      await tient("le panneau du panier");
      await capture(page, `texte-${hote}-panneau`);
      await page.goto(`${V}/panier`, { waitUntil: "networkidle" });
      await tient("la page du panier");
      await page.goto(`${V}/commande`, { waitUntil: "networkidle" });
      await tient("la commande");
      const recap = page.locator(".tunnel-recap-bascule");
      if (await recap.isVisible()) { await recap.tap(); await tient("la commande, récapitulatif ouvert"); }
      await capture(page, `texte-${hote}-commande`, true);
      for (const [chemin, ou] of [["/compte", "le compte"], ["/suivi", "le suivi"], ["/contact", "la page Contact"], ["/recherche?q=moins de 500", "la recherche et ses tris"]]) {
        await page.goto(V + chemin, { waitUntil: "networkidle" });
        await tient(ou);
      }
      // Une fiche qui se termine par des conseils : leur carte sortait de l'écran.
      if (hote === "valises") for (const f of fiches) {
        await page.goto(V + f, { waitUntil: "networkidle" });
        if (await page.locator('.conseil-carte[data-forme="compacte"]').count()) { await tient("une fiche et ses conseils"); break; }
      }
      await contexte.close();
    });
  }
  await etape("Texte à 200 % sur un téléphone, structure Studio (studio) : la photo ne recouvre plus le nom", async () => {
    const V = t.adresse("studio.localhost");
    const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const page = await contexte.newPage();
    const reglage = await contexte.newCDPSession(page);
    await reglage.send("Page.enable");
    await reglage.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    for (const [chemin, ou] of [["/", "l'accueil"], ["/catalogue", "les réalisations"], ["/contact", "la page Contact"]]) {
      await page.goto(V + chemin, { waitUntil: "networkidle" });
      await reglage.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      await pause(350);
      const m = await page.evaluate(mesure);
      verifie(m.racine === "32px" && m.page <= 0 && !m.dehors.length, `${ou} : tout tient${m.racine === "32px" ? "" : `, texte resté à ${m.racine}`}${m.page > 0 ? `, page +${m.page} px` : ""}${m.dehors.length ? ` (${m.dehors.join(" ; ")})` : ""}`);
      if (chemin !== "/") continue;
      const caches = await page.locator(".st-domaine").evaluateAll((l) => l.filter((e) => {
        const photo = e.querySelector(".st-domaine-photo")?.getBoundingClientRect(); const portee = document.createRange(); portee.selectNodeContents(e.querySelector(".st-domaine-nom"));
        return photo && [...portee.getClientRects()].some((r) => r.right > photo.left + 1 && r.left < photo.right && r.bottom > photo.top + 1 && r.top < photo.bottom - 1);
      }).length);
      verifie(caches === 0, `aucune photo sur le nom d'un domaine (${caches})`);
      await capture(page, "texte-studio-accueil", true);
    }
    await contexte.close();
  });
}

await borneParVisiteur(true);
await navigateur.close();
process.exit(t.bilan());
