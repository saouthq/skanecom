import { boutiqueNonServie, joindreNonServie, refusFermee, type NonServie } from "@/lib/boutique-non-servie";
import { echappe, htmlSobre } from "@/lib/page-sobre";
import { t } from "@/lib/i18n";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   UNE BOUTIQUE SUSPENDUE OU FERMÉE (revue de Luna, doc. 6, S3 ; alpha, clients
   N070, console N106).

   La façade (src/proxy.ts) mène ici ce qui, dans une boutique qu'elle ne sert
   plus, n'est pas une page de ses clients : l'accueil, un rayon, un produit.
   La page dit ce qui se passe, mène au suivi et au compte, qui restent servis
   (lib/boutique-fermee.ts), et donne de quoi joindre la boutique ; suspendue
   pour fraude, c'est SkanEcom qu'on joint.
   Suspendue : 503, elle rouvre (les moteurs attendent) ; fermée : 404.
   Jamais en cache, jamais indexée.
   Un geste (POST) d'une page restée ouverte y arrive aussi : il lit pourquoi
   il n'est pas passé, et qui joindre (alpha, console N126).
   ========================================================================== */

export const dynamic = "force-dynamic";

const x = t.fermee;

function bloc(titre: string, liens: { href: string; texte: string }[], sinon: string): string {
  return `<section class="bloc" aria-labelledby="joindre"><h2 id="joindre">${echappe(titre)}</h2>`
    + (liens.length ? `<div class="contacts">${liens.map((l) => `<a href="${echappe(l.href)}" rel="noopener">${echappe(l.texte)}</a>`).join("")}</div>` : `<p>${echappe(sinon)}</p>`)
    + `</section>`;
}

async function contacts(b: NonServie): Promise<string> {
  const liens = await joindreNonServie(b);
  return b.fraude ? bloc(x.joindreSkanecom, liens, x.sansContactFraude) : bloc(x.joindre(b.nom), liens, x.sansContact);
}

const introuvable = () => new Response(htmlSobre("Boutique fermée", "<h1>Boutique fermée</h1><p>Cette boutique n'est pas ouverte en ce moment.</p>"), {
  status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
});

export async function GET(_req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const b = await boutiqueNonServie((await params).boutique);
  if (!b) return introuvable();
  const titre = typographie(x.titre[b.statut](b.nom));
  const html = htmlSobre(titre, `<h1>${echappe(titre)}</h1><p>${echappe(x.achat[b.statut])} ${echappe(x.reste)}</p>`
    + (b.fraude ? `<p>${echappe(x.fraude)}</p>` : "")
    + `<nav class="contacts" aria-label="${echappe(x.navigation)}"><a class="plein" href="/suivi">${echappe(x.suivre)}</a>`
    + (b.comptes ? `<a href="/compte#commandes">${echappe(x.compte)}</a>` : "") + `</nav>`
    + await contacts(b), b.nom);
  return new Response(html, {
    status: b.statut === "suspendue" ? 503 : 404,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow",
      ...(b.statut === "suspendue" ? { "retry-after": "3600" } : {}),
    },
  });
}

/** `?commande` : elle passait commande (dit par la façade). 503 : rien n'est perdu, la page garde ce qu'elle envoyait. */
export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const refus = await refusFermee((await params).boutique, new URL(req.url).searchParams.has("commande"));
  return Response.json(refus, { status: 503, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}
