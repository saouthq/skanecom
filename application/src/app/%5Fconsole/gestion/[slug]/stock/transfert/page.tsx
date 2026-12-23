import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Image from "@/components/ImageFichier";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { SaisieTransfert } from "@/components/console/SaisieTransfert";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { urlFichier } from "@/lib/photos";
import { lieuxDe, type LigneInventaire } from "@/lib/gestion/stock";
import { lieuxDuMembre } from "@/lib/gestion/roles";

export const metadata: Metadata = { title: "Transférer des pièces" };

/* ============================================================================
   TRANSFÉRER DES PIÈCES D'UN LIEU À L'AUTRE, EN SÉRIE (réglage stock.lieux,
   deux lieux au moins) — le réassort du magasin depuis le dépôt : on choisit
   le lieu de départ, la liste montre ce qu'il contient, on tape ce qui part.
   Propriétaire, administrateur, préparation ; la base revérifie
   (gestion_transferer_lot) et refuse le lot entier s'il manque une pièce.
   ========================================================================== */
export default async function Transfert({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ de?: string; vers?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const stock = `/gestion/${slug}/stock`;
  const sb = await clientSession();
  const lieux = await lieuxDe(sb, boutique.boutique_id);
  // Un seul lieu : rien à transférer — l'écran le dit, et où allumer plusieurs lieux (revue de Luna n° 2, G3).
  // Avant le rôle : pour chacun, le même « introuvable », pas un avis « réservé » d'un écran qui n'existe pas.
  if (lieux.length < 2) notFound();
  if (!PEUT_STOCKER.includes(boutique.role)) redirect(`${stock}?reserve=transfert`);

  // Quelqu'un qui ne travaille qu'à un lieu envoie depuis chez lui.
  const departs = lieuxDuMembre(boutique, lieux);
  // Le départ : celui de l'adresse ; sinon le lieu plein qui ne sert pas les commandes (le dépôt), sinon le plus plein.
  const de = departs.find((l) => l.id === messages.de)
    ?? departs.filter((l) => !l.sert_les_commandes && l.pieces > 0).sort((a, b) => b.pieces - a.pieces)[0]
    ?? [...departs].sort((a, b) => b.pieces - a.pieces)[0];
  const autres = lieux.filter((l) => l.id !== de.id);
  const vers = autres.find((l) => l.id === messages.vers) ?? autres.find((l) => l.sert_les_commandes) ?? autres[0];

  const [{ data, error }, { data: lusCodes }] = await Promise.all([
    sb.rpc("gestion_inventaire_liste_lieu", { p_boutique_id: boutique.boutique_id, p_lieu_id: de.id, p_rayon: null }),
    sb.rpc("gestion_codes_barres", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`Transfert illisible : ${error.message}`);
  // Seul ce que le lieu contient, à vendre, peut partir.
  const lignes = ((data ?? []) as LigneInventaire[]).filter((l) => l.stock > 0);

  return (
    <>
      <EnTetePage
        avant={<Link href={`${stock}/lieux`}><Icone nom="retour" taille={14} /> Lieux de stock</Link>}
        titre="Transférer des pièces"
        description="D'un lieu à l'autre, en un envoi : le réassort du magasin depuis le dépôt, un retour en réserve. Le stock à vendre ne change pas ; le journal garde chaque pièce déplacée."
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        <nav className="es-etats tr-de" aria-label="Le lieu d'où partent les pièces">
          <span className="discret">Depuis</span>
          {departs.map((l) => (
            <Link key={l.id} className="es-etat" aria-current={l.id === de.id ? "true" : undefined} href={`?${new URLSearchParams({ de: l.id })}`}>
              {l.nom} <span className="tabular-nums tr-compte">{l.pieces.toLocaleString("fr-FR")}</span>
            </Link>
          ))}
        </nav>
        {lignes.length === 0 ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="lieu" taille={20} /></span>
            <strong>« {de.nom} » est vide</strong>
            <p>Aucune pièce à vendre ne s&apos;y trouve : {departs.length > 1 ? "choisissez un autre lieu de départ, ou " : ""}recevez-y un arrivage.</p>
          </div>
        ) : (
          <SaisieTransfert
            key={de.id}
            action={`${stock}/transfert/action`}
            de={{ id: de.id, nom: de.nom }}
            vers={vers.id}
            autres={autres.map((l) => ({ id: l.id, nom: l.nom }))}
            codes={(lusCodes ?? {}) as Record<string, string>}
            lignes={lignes.map((l) => ({
              variante_id: l.variante_id, nom: l.nom, libelle: l.libelle, sku: l.sku, stock: l.stock,
              vignette: l.photo ? <Image src={urlFichier(l.photo)} alt="" width={44} height={44} /> : null,
              lien: `/gestion/${slug}/produits/${l.produit_id}`,
            }))}
          />
        )}
      </div>
    </>
  );
}
