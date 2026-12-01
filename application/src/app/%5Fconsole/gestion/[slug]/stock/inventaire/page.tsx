import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { SaisieInventaire } from "@/components/console/SaisieInventaire";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { urlFichier } from "@/lib/photos";
import type { LigneInventaire } from "@/lib/gestion/stock";

export const metadata: Metadata = { title: "Inventaire" };

/* ============================================================================
   FAIRE UN INVENTAIRE — rayon par rayon (on compte une étagère à la fois),
   comme un tableur : le stock en base, ce qu'on a compté, l'écart. Un rayon
   choisi d'abord ; « Tout » pour un petit catalogue. Propriétaire,
   administrateur, préparation ; la base revérifie (gestion_inventaire).
   ========================================================================== */
export default async function Inventaire({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ rayon?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const stock = `/gestion/${slug}/stock`;
  if (!PEUT_STOCKER.includes(boutique.role)) redirect(stock);
  const sb = await clientSession();
  const { data: categories } = await sb.from("categories").select("id, nom_fr, nom_ar, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position");
  const rayons = ((categories ?? []) as { id: string; nom_fr: string | null; nom_ar: string | null; parent_id: string | null }[]);
  const racines = rayons.filter((r) => !r.parent_id);
  const choisi = messages.rayon === "tout" ? "tout" : rayons.find((r) => r.id === messages.rayon) ?? null;
  let lignes: LigneInventaire[] = [];
  if (choisi) {
    const { data, error } = await sb.rpc("gestion_inventaire_liste", { p_boutique_id: boutique.boutique_id, p_rayon: choisi === "tout" ? null : choisi.id });
    if (error) throw new Error(`Inventaire illisible : ${error.message}`);
    lignes = (data ?? []) as LigneInventaire[];
  }
  const { data: lusCodes } = choisi ? await sb.rpc("gestion_codes_barres", { p_boutique_id: boutique.boutique_id }) : { data: null };
  const nomRayon = choisi === "tout" ? "tout le catalogue" : choisi ? (choisi.nom_fr ?? choisi.nom_ar ?? "ce rayon") : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={stock}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre="Faire un inventaire"
        description="Comptez rayon par rayon : tapez ce qu'il y a vraiment sur l'étagère. Les écarts passent au journal du stock, le reste est confirmé."
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        <nav className="inv-rayons" aria-label="Le rayon à compter">
          {racines.map((r) => {
            const sous = rayons.filter((s) => s.parent_id === r.id);
            return (
              <div key={r.id} className="inv-rayon">
                <Link href={`?rayon=${r.id}`} aria-current={choisi !== "tout" && choisi?.id === r.id ? "page" : undefined}>{r.nom_fr ?? r.nom_ar}</Link>
                {sous.map((s) => (
                  <Link key={s.id} className="inv-sous" href={`?rayon=${s.id}`} aria-current={choisi !== "tout" && choisi?.id === s.id ? "page" : undefined}>{s.nom_fr ?? s.nom_ar}</Link>
                ))}
              </div>
            );
          })}
          <Link className="inv-tout" href="?rayon=tout" aria-current={choisi === "tout" ? "page" : undefined}>Tout le catalogue</Link>
        </nav>
        {!choisi ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="coche" taille={20} /></span>
            <strong>Choisissez le rayon à compter</strong>
            <p>Une étagère à la fois : la liste se limite à ses produits, dans l&apos;ordre alphabétique.</p>
          </div>
        ) : lignes.length === 0 ? (
          <p className="discret">Aucun produit dans {nomRayon}.</p>
        ) : (
          <>
            <p className="discret">{lignes.length} déclinaison{lignes.length > 1 ? "s" : ""} dans {nomRayon}.</p>
            <SaisieInventaire
              key={typeof choisi === "string" ? choisi : choisi.id}
              codes={(lusCodes ?? {}) as Record<string, string>}
              action={`${stock}/action?rayon=${typeof choisi === "string" ? choisi : choisi.id}`}
              lignes={lignes.map((l) => ({
                ...l,
                vignette: l.photo ? <Image src={urlFichier(l.photo)} alt="" width={44} height={44} /> : null,
                lien: `/gestion/${slug}/produits/${l.produit_id}`,
              }))}
            />
          </>
        )}
      </div>
    </>
  );
}
