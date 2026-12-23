import { chargeCadre } from "@/lib/boutique";
import { champ, t } from "@/lib/i18n";
import { assistantsAutorises, descriptionBoutique, fluxOuvert } from "@/lib/seo";
import { avecCachePublic } from "@/lib/cache-public";
import { listeConseils } from "@/lib/conseils";
import { magasinEnLigne, magasinsDe, villesApresA } from "@/lib/magasins";

/* ============================================================================
   llms.txt — la boutique, résumée pour les assistants (ChatGPT, Gemini,
   Claude, Perplexity) : qui elle est, ce qu'elle vend, comment elle livre,
   où lire le détail. Du texte simple, tiré des réglages : rien d'écrit à la
   main, rien d'inventé. Absent si la boutique refuse ces robots.
   ========================================================================== */
export const revalidate = 3600;

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre?.boutique.hote_principal || !assistantsAutorises(cadre)) return new Response("", { status: 404 });

  const racine = `https://${cadre.boutique.hote_principal}`;
  const nom = cadre.boutique.nom;
  const description = descriptionBoutique(cadre);
  const faits = [
    t.seo.llms.pays,
    cadre.siteVitrine ? null : cadre.livraison.cod ? t.seo.llms.cod : null,
    cadre.siteVitrine ? null : cadre.livraison.frais,
    cadre.siteVitrine ? null : cadre.livraison.delai,
    cadre.retrait ? t.seo.llms.retrait(villesApresA(magasinsDe(cadre))) : null,
    // Plusieurs magasins : chacun son adresse et ses horaires.
    ...cadre.magasins.map((m) => [magasinEnLigne(m), m.horaires].filter(Boolean).join(" · ")),
    cadre.revendeurOfficiel,
  ].filter(Boolean);
  const contact = cadre.telephone || cadre.whatsapp || cadre.email || cadre.formulaire;
  // Les conseils de la boutique (migration …_conseils) : ce qu'un assistant peut citer en réponse à « comment choisir… ».
  const conseils = cadre.conseils > 0 ? await listeConseils(cadre.boutique.id) : [];
  const lignes = [
    `# ${nom}`,
    "",
    `> ${description.replace(/\s+/g, " ")}`,
    "",
    ...faits.map((f) => `- ${f}`),
    "",
    `## ${t.seo.llms.catalogue}`,
    "",
    `- [${t.commun.toutLeCatalogue}](${racine}/catalogue)${cadre.boutique.nb_produits ? ` : ${t.seo.llms.nbProduits(cadre.boutique.nb_produits)}` : ""}`,
    ...cadre.racines.map((c) => `- [${champ(c, "nom")}](${racine}/categorie/${c.slug})`),
    "",
    ...(conseils.length ? [
      `## ${t.seo.llms.conseils}`,
      "",
      ...conseils.map((c) => `- [${champ(c, "titre")}](${racine}/conseils/${c.slug})${champ(c, "chapo") ? ` : ${champ(c, "chapo").replace(/\s+/g, " ")}` : ""}`),
      "",
    ] : []),
    `## ${t.seo.llms.informations}`,
    "",
    ...cadre.pages.map((p) => `- [${champ(p, "titre")}](${racine}/${p.slug})`),
    ...(contact ? [`- [${t.seo.llms.contact}](${racine}/contact)`] : []),
    `- [${t.seo.llms.plan}](${racine}/sitemap.xml)`,
    ...(fluxOuvert(cadre) ? [`- [${t.seo.llms.flux}](${racine}/flux/google.xml)`] : []),
    "",
  ];
  return new Response(lignes.join("\n"), { headers: avecCachePublic("public, max-age=3600", { "content-type": "text/plain; charset=utf-8" }) });
}
