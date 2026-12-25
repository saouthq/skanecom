import { cookies } from "next/headers";
import { boutiqueNonServie, joindreNonServie, refusFermee, type NonServie } from "@/lib/boutique-non-servie";
import { COOKIE_COMMANDE, NUMERO_COMMANDE } from "@/lib/commande";
import { cookieDeCommande, origineDeLEnvoi, renvoiFerme } from "@/lib/commande-envoyee";
import { echappe, htmlSobre } from "@/lib/page-sobre";
import { memeOrigine } from "@/lib/origine";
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
   il n'est pas passé, et qui joindre (alpha, console N126). Le renvoi d'une
   commande déjà passée, dont la réponse s'était perdue, apprend qu'elle l'est.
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

/** `?merci` : la page de fin d'une commande passée juste avant (dit par la façade). Son numéro, puis la boutique fermée. */
export async function GET(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const b = await boutiqueNonServie((await params).boutique);
  if (!b) return introuvable();
  const passee = new URL(req.url).searchParams.has("merci") ? (await cookies()).get(COOKIE_COMMANDE)?.value.split(".")[0] ?? "" : "";
  const numero = NUMERO_COMMANDE.test(passee) ? passee : null;
  const titre = typographie(numero ? x.passee(numero) : x.titre[b.statut](b.nom));
  // Le numéro ne se coupe pas en fin de ligne.
  const grand = numero ? echappe(titre).replace(numero, `<span style="white-space:nowrap">${numero}</span>`) : echappe(titre);
  const html = htmlSobre(titre, `<h1>${grand}</h1><p>${echappe(numero ? typographie(x.passeeTexte[b.statut](b.nom)) : `${x.achat[b.statut]} ${x.reste}`)}</p>`
    + (b.fraude ? `<p>${echappe(x.fraude)}</p>` : "")
    + `<nav class="contacts" aria-label="${echappe(x.navigation)}"><a class="plein" href="/suivi">${echappe(x.suivre)}</a>`
    + (b.comptes ? `<a href="/compte#commandes">${echappe(x.compte)}</a>` : "") + `</nav>`
    + await contacts(b), b.nom);
  return new Response(html, {
    status: numero ? 200 : b.statut === "suspendue" ? 503 : 404,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow",
      ...(b.statut === "suspendue" && !numero ? { "retry-after": "3600" } : {}),
    },
  });
}

/** `?commande` : elle passait commande (dit par la façade). 503 : rien n'est perdu, la page garde ce qu'elle envoyait. */
export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const commande = new URL(req.url).searchParams.has("commande");
  const entetes = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
  const corps = (await req.json().catch(() => null)) as unknown;
  // Déjà passée, sa réponse s'était perdue : la même clé revient. Jamais « Rien n'a été commandé ».
  const passee = memeOrigine(req) ? await renvoiFerme(boutique, corps) : null;
  if (passee && passee !== "panne") {
    (await cookies()).set(cookieDeCommande(req, passee, origineDeLEnvoi(corps, commande)));
    return Response.json({ ok: true, numero: passee.numero }, { headers: entetes });
  }
  return Response.json(await refusFermee(boutique, commande), { status: 503, headers: entetes });
}
