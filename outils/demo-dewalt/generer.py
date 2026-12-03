#!/usr/bin/env python3
# =====================================================================
# SkanEcom · boutique de démonstration DEWALT Tunisie : le générateur
# =====================================================================
# Reprend, à la demande de la marque, le catalogue DEWALT et STANLEY que
# son distributeur publie sur emg.com.tn (l'API publique de WooCommerce :
# /wp-json/wc/store/v1/products), et en fait :
#   - supabase/seed-dewalt.sql : la boutique, ses rayons, ses produits
#     (noms réécrits en clair, descriptions nettoyées, caractéristiques
#     extraites : référence, alimentation, puissance, poids), leurs prix ;
#   - supabase/fichiers-demo/dewalt-tunisie/produits/*.webp : les photos,
#     recadrées au carré sur fond blanc, en deux largeurs (la règle du
#     srcset : <chemin>-<largeur>.webp et sa moitié).
#
# Seuls les produits qui ont une photo et un prix sont repris. Boutique
# TEMPORAIRE de présentation : données et photos restent celles de la
# marque et de son distributeur, à remplacer par les leurs avant toute
# mise en ligne publique (l'aperçu n'est pas indexé).
#
# Usage : python3 -I outils/demo-dewalt/generer.py <dossier-cache>
#   Le dossier de cache garde le catalogue (catalogue.json) et les photos
#   d'origine : une deuxième passe ne retélécharge rien.
# =====================================================================

import difflib
import hashlib
import html
import json
import os
import re
import subprocess
import sys
import unicodedata

RACINE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SLUG_BOUTIQUE = "dewalt-tunisie"
B = "00000000-0000-4000-8000-000000000007"
SOURCE = "https://emg.com.tn/wp-json/wc/store/v1/products?per_page=100&page={}"
MARQUES = ("DEWALT", "STANLEY")
# Les logos des marques, sur la page « partenaires » du distributeur.
LOGOS = {"logo-dewalt11.jpg": "2025/03/logo-dewalt11.jpg", "logo-stanley1.png": "2025/03/logo-stanley1.png",
         "logo-bostitsh.png": "2025/03/logo-bostitsh.png"}
NBSP = " "


def curl(url, cible):
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-o", cible, url], check=True)


def catalogue(cache):
    chemin = os.path.join(cache, "catalogue.json")
    if os.path.exists(chemin):
        return json.load(open(chemin))
    tout, page = [], 1
    while True:
        cible = os.path.join(cache, f"page-{page}.json")
        curl(SOURCE.format(page), cible)
        lot = json.load(open(cible))
        if not lot:
            break
        tout += lot
        page += 1
    json.dump(tout, open(chemin, "w"), ensure_ascii=False)
    return tout


# ---------------------------------------------------------------------
# Les rayons : deux niveaux, choisis d'après les catégories d'EMG (la
# plus précise l'emporte, dans l'ordre de cette liste).
# ---------------------------------------------------------------------
RAYONS = [
    # slug, nom, parent, description
    ("electroportatif", "Électroportatif", None, "Perceuses, perforateurs, scies, meuleuses : sur batterie ou sur secteur."),
    ("perceuses-visseuses", "Perceuses et visseuses", "electroportatif", "Perceuses-visseuses, visseuses à choc, boulonneuses, perceuses à percussion."),
    ("perforateurs", "Perforateurs et burineurs", "electroportatif", "SDS-Plus et SDS-Max : perforateurs, marteaux piqueurs, carotteuses."),
    ("scies", "Scies", "electroportatif", "Circulaires, plongeantes, sauteuses, sabres, à table, à onglet, tronçonneuses."),
    ("meuleuses", "Meuleuses", "electroportatif", "Meuleuses d'angle de 115 à 230 mm, meuleuses droites, rainureuses."),
    ("poncage-rabotage", "Ponçage, rabotage, défonçage", "electroportatif", "Ponceuses, rabots électriques, défonceuses et affleureuses."),
    ("machines-chantier", "Machines de chantier", "electroportatif", "Aspirateurs, décapeurs, malaxeurs, cloueurs, perceuses magnétiques."),
    ("mesure-laser", "Mesure et laser", None, "Niveaux laser, télémètres, détecteurs, équerres et mètres."),
    ("outillage-a-main", "Outillage à main", None, "Tournevis, douilles, cutters, pinces, caisses à outils : l'outil de tous les jours."),
    ("accessoires", "Accessoires et consommables", None, "Lames, disques, forets, embouts, abrasifs : le bon consommable pour chaque machine."),
    ("jardin", "Jardin", None, "Taille-haies, débroussailleuses, tondeuses, tronçonneuses à chaîne, souffleurs."),
]
REGLES = [
    ("outillage-a-main", ["Rangement d'outils", "Caisse, boite et sac à outils"]),
    ("jardin", ["Outillage de jardins", "Taille haie, coupe bordure et débroussailleuse", "Tondeuse, motoculteur et tarière",
                "Tronçonneuse, élagueuse et scie à bois."]),
    ("mesure-laser", ["Laser, Laser mètre", "Télémètre, mètre, mesure, niveau, détecteur", "Équerres et pied à coulisse"]),
    ("accessoires", ["Lame de scie, circulaire, sauteuse et sabre", "Disque à tronçonner, multiusage, à ébarber, diamant...",
                     "Foret métaux, béton et mèche bois", "Embouts", "Accessoires", "Accessoires et consommables électroportatifs"]),
    ("perceuses-visseuses", ["Perceuse-Visseuse", "Visseuses"]),
    ("perforateurs", ["Marteau piqueur, perforateur, burineur et brise béton.", "Carotteuse diamant"]),
    ("scies", ["Scie circulaire-électrique-sauteuse-sabre et plongeante", "Scie sur table, à onglet et à ruban", "Tronçonneuse",
               "Rabot dégauchisseuse et tronçonneuse à matériaux", "Découpeuse et jointeuse"]),
    ("meuleuses", ["Meuleuse, disqueuse et rainureuse."]),
    ("poncage-rabotage", ["Ponceuse, lime électrique et rabot", "Défonceuse , affleureuse"]),
    ("machines-chantier", ["Machine d'atelier", "Aspirateur et accessoires", "Décapeur thermique", "Mélangeur et malaxeur",
                           "Agrafeuse et cloueuse", "Outillage Électroportatif"]),
    ("outillage-a-main", None),  # le reste
]
# Quelques produits que les catégories d'EMG rangent mal (le nom tranche).
RAYON_PAR_NOM = [
    (r"manuelle", "outillage-a-main"),
    (r"^Fil de débroussailleuse", "jardin"),
    (r"^(Burin|Mèche|Foret|Jeu|Lame|Disque|Bande|Coffret de \d+ embouts|Coffret d'accessoires|Embout|Porte[- ]embout|Adaptateur|Renvoi|Feuilles|Couteau à herbe)", "accessoires"),
    (r"^(Trépied|Mire|Niveau|Laser|Télémètre|Détecteur|Odomètre|Multimètre|Testeur|Équerre|Fausse équerre|Pied à coulisse|Kit cordeau|Mètre)", "mesure-laser"),
    (r"^(Souffleur|Aspirateur souffleur|Taille-haie|Débroussailleuse|Tondeuse|Tronçonneuse à chaîne)", "jardin"),
    (r"^(Perceuse|Visseuse|Boulonneuse)", "perceuses-visseuses"),
    (r"^(Marteau|Carotteuse)", "perforateurs"),
    (r"^(Scie|Tronçonneuse|Découpeuse|Déjointeuse)", "scies"),
    (r"^Meuleuse", "meuleuses"),
    (r"^(Ponceuse|Rabot|Défonceuse|Affleureuse)", "poncage-rabotage"),
    (r"^(Caisse|Coffret à outils)", "outillage-a-main"),
]


def rayon_de(produit, nom):
    for motif, slug in RAYON_PAR_NOM:
        if re.search(motif, nom):
            return slug
    noms = {c["name"] for c in produit["categories"]}
    for slug, cats in REGLES:
        if cats is None or noms & set(cats):
            return slug
    return "outillage-a-main"


# ---------------------------------------------------------------------
# Les noms : EMG écrit en abrégé de caisse (« Perceuse viss per D996/18V
# sans charb DEWALT »). On réécrit en clair, la marque à part (elle est
# dans le champ « marque »), les unités à la française.
# ---------------------------------------------------------------------
NOMS_FORCES = {
    # Quand les règles ne suffisent pas : id EMG → nom.
    11975: "Feuilles abrasives perforées 115 × 115\u00a0mm, grain 120, paquet de 10",
    11840: "Adaptateur cisaille à tôle pour visseuse à choc",
    12046: "Burin spatule SDS-Max 80 × 300\u00a0mm",
    12042: "Mèche SDS-Plus 14 × 260\u00a0mm, 4 taillants",
    10591: "Agrafeuse pneumatique DPSSX38, agrafes de 12 à 40\u00a0mm",
    7088: "Aspirateur eau et poussière DCV584, batterie ou secteur",
    3057: "Tronçonneuse à chaîne DCM565, guide de 30\u00a0cm, 18\u00a0V, 5\u00a0Ah",
    2984: "Marteau piqueur SDS-Max D25981, 31\u00a0kg, 2\u202f100\u00a0W",
}
# Les tournures du catalogue de caisse, réécrites AVANT tout le reste
# (sur le nom d'origine, marque comprise).
TOURNURES = [
    (r"Niveau laser rotatif rouge RL600 FATMAX LI-ION", "Niveau laser rotatif FatMax RL600, lithium-ion, faisceau rouge"),
    (r"Détecteur Laser VERT (DE0892G)", r"Détecteur laser \1, faisceau vert"),
    (r"Détecteur laser ROUGE (DE0892)", r"Détecteur laser \1, faisceau rouge"),
    (r"Meuleuse (FMEG222K) (.*) ST FATMAX/VALISE", r"Meuleuse FatMax \1 \2, en coffret"),
    (r"Malaxeur (FME190) (\S+) STANLEY FATMAX", r"Malaxeur FatMax \1 \2"),
    (r"Cloueuse DPN90C DW 50-90", "Cloueuse DPN90C, clous de 50 à 90 mm"),
    (r"Cloueuse DPN1850 DW BRAD 15-55", "Cloueuse de finition DPN1850, pointes de 15 à 55 mm"),
    (r"Cloueur/agrafeuse DPSB2IN1 DW 15-40", "Cloueur-agrafeur DPSB2IN1, de 15 à 40 mm"),
    (r"Télémètre optique AL32 32X", "Télémètre optique AL32, grossissement × 32"),
    (r"3 lames / dents 250 ?mm pour", "3 dents, 250 mm, pour"),
    (r"Perceuse-Visseuse Compacte", "Perceuse-visseuse compacte"),
    (r"\bCoffret clé a douille", "Coffret de clés à douilles"),
    (r"\b\d-\d{2}-\d{3}\b", ""),
    (r"Perceuse viss per D996/18V sans charb", "Perceuse-visseuse à percussion DCD996 18V sans charbon"),
    (r"Lame de scie C (\d{3}) Z(\d+)-(\d+)(?: ATB)?(?: DW/B)?", r"Lame de scie circulaire Ø \1 mm, \2 dents, alésage \3 mm"),
    (r"Jeu 5 lame scie sabr D(\d+) (BI-M|bois|metal)", r"Jeu de 5 lames de scie sabre \2, \1 mm"),
    (r"Jeu de lame scie sauteuse", "Jeu de lames de scie sauteuse"),
    (r"Lame scie sauteuse", "Lame de scie sauteuse"),
    (r"Disque NORGRIP (\d)T D(\d+) P ?(\d+)", r"Disque abrasif Norgrip Ø \2 mm, \1 trous, grain \3"),
    (r"Pack gar perfor 115/ ?(\d+)", r"Feuilles abrasives perforées 115 × 115 mm, grain \1"),
    (r"Bande 75- 533 P ?(\d+)", r"Bande abrasive 75 × 533 mm, grain \1"),
    (r"Meche SDS\+\s+(\d+)-(\d+) DW (\d)C", r"Mèche SDS-Plus \1 × \2 mm, \3 taillants"),
    (r"M[eè]che pour charniere 35X65 CAR", "Mèche pour charnière Ø 35 mm, carbure"),
    (r"Burin plat SDS MAX L:(\d+)", r"Burin plat SDS-Max, largeur \1 mm"),
    (r"(Burin \w+) HEX D?(25961)", r"\1 HEX pour D25961"),
    (r"Cable débrousailleuse", "Fil de débroussailleuse"),
    (r"Couteau a herbe 4 LAME", "Couteau à herbe 4 lames"),
    (r"Ponceuse DWP 849X V VARIABLE", "Polisseuse DWP849X à vitesse variable"),
    (r"multiligne 4V360H Vert", "multiligne, 4 verticales et 1 horizontale à 360°, faisceau vert"),
    (r"Tournevis F ([\d.]+)-(\d+)", lambda m: f"Tournevis plat {m[1].replace('.', ',')} × {m[2]} mm"),
    (r"Tournevis A PH ?(\d)-(\d+)", r"Tournevis cruciforme PH\1 × \2 mm"),
    (r"Embout PH ?(\d) (\d+)MM", r"Embout PH\1, \2 mm"),
    (r"Coffret DT71569 100 PC", "Coffret d'accessoires DT71569, 100 pièces"),
    (r"Coffret 25 embouts DT70708-QZ", "Coffret de 25 embouts DT70708"),
    (r"Porte clé\s+1M", "Mètre porte-clés 1 m"),
    (r"Caisse à outil", "Caisse à outils"),
    (r"\bDW ?(\d+)-(\d+)$", r"\1 à \2 mm"),
    (r"\bDW ?(\d+)-(\d+) ", r"\1 à \2 mm "),
    (r"BRAD (\d+)-(\d+)", r"de finition, pointes de \1 à \2 mm"),
    (r"Cloueur/agrafeuse", "Cloueur-agrafeur"),
    (r"Agrafeuse/Cloueuse\s+6EN1 Manuelle", "Agrafeuse-cloueuse manuelle 6 en 1"),
    (r"Meuleuse rech (\d{3})/(\d+)V-(\d)AH", r"Meuleuse sans fil Ø \1 mm, \2V, \3AH"),
    (r"/(\d+)V MAX", ""),
    (r"\bD(\d{3})/(\d{3,4})\s?W", r"Ø \1 mm, \2W"),
    (r"\b(\d{3})\s?MM/(\d{3,4})\s?W", r"Ø \1 mm, \2W"),
    (r"(?i)\b(\d+)\s?MM/(\d{3,4})\s?W?", r"\1 mm, \2W"),
    (r"croix rouge", "en croix, faisceau rouge"),
    (r"Détecteur Laser", "Détecteur laser"),
    (r"Laser mètre", "Télémètre laser"),
    (r"Multimètre digital", "Multimètre numérique"),
    (r"(\d+(?:[.,]\d+)?)M-(\d+)M", r"\1 m à \2 m"),
    (r"Scie circulaire table", "Scie circulaire à table"),
    (r"circulaire radial\b", "circulaire radiale"),
    (r"Perceuse[- ]visseuse", "Perceuse-visseuse"),
    (r"Perceuse viss\b", "Perceuse-visseuse"),
]
ABREVIATIONS = [
    (r"\bviss\b", "visseuse"), (r"\bsans charb\b", "sans charbon"), (r"\bcir\b", "circulaire"),
    (r"\bspa\b", "spatule"), (r"\brech\b", "sans fil"), (r"\bMeulsuse\b", "Meuleuse"),
    (r"\bbrushless\b", "sans charbon"), (r"\bbrush\b", "sans charbon"), (r"\bbru\b", "sans charbon"),
    (r"\borbit\b", "orbitale"), (r"\bAfflreuse\b", "Affleureuse"), (r"\bDèjointeuse\b", "Déjointeuse"),
    (r"\bdébrousailleuse\b", "débroussailleuse"), (r"\bEquerre\b", "Équerre"), (r"\belectrique\b", "électrique"),
    (r"\bMeche\b", "Mèche"), (r"\bmetal\b", "métal"), (r"\bbeton\b", "béton"), (r"\ba\b", "à"),
    (r"\bcam/bluetooth\b", "caméra et Bluetooth"), (r"\bpytag\b", "fonction Pythagore"),
    (r"\bTaille haie\b", "Taille-haie"), (r"\bchaine\b", "chaîne"), (r"\bdigitale\b", "numérique"),
    (r"\bbois/met/plas\b", "bois, métal et plastique"), (r"\beau/poussière\b", "eau et poussière"),
    (r"\bavec pietement\b", "avec piètement"), (r"\bcharniere\b", "charnière"),
    (r"\bvisse/boulon\b", "vissage et boulonnage"), (r"\bbéton/métal\b", "béton et métal"), (r"\bcisaille a toile\b", "cisaille à tôle"),
    (r"\bclé a douille\b", "clés à douilles"), (r"\bclé à douille\b", "clés à douilles"), (r"\bCoffret à douille\b", "Coffret de clés à douilles"),
    (r"\bpcs\b", "pièces"), (r"\bplastique 16″", "plastique"),
]
SIGLES = {"SDS", "MAX", "XR", "XLR", "HEX", "PH", "ATB", "BI-M", "MPO", "LED", "XRP", "HSS", "TCT", "SDS+"}
MARQUES_INTERNES = {"FATMAX": "FatMax", "POWERSTACK": "PowerStack", "CUBIX": "Cubix", "NORGRIP": "Norgrip",
                    "FLEXVOLT": "FlexVolt", "QUICK": "Quick", "SNAP": "Snap"}
UNITE = r"(?:mm|cm|m|kg|Ah|V|W|Nm)"


def unites(t):
    t = re.sub(r"(\d)\s?[xX×]\s?(\d)", r"\1 × \2", t)
    t = re.sub(r"(\d+)[.,](\d+)\s?(mm|cm|m|kg|v|ah|l)\b", lambda m: f"{m[1]},{m[2]}{NBSP}{m[3].lower() if m[3].lower() in ('mm', 'cm', 'm', 'kg') else m[3].upper() if m[3].lower() == 'v' else 'Ah'}", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+)\s?(mm|cm|kg)\b", lambda m: f"{m[1]}{NBSP}{m[2].lower()}", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+)\s?m\b", lambda m: f"{m[1]}{NBSP}m", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+)\s?ah\b", lambda m: f"{m[1]}{NBSP}Ah", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+(?:,\d+)?)\s?v\b", lambda m: f"{m[1]}{NBSP}V", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+)\s?nm\b", lambda m: f"{m[1]}{NBSP}Nm", t, flags=re.I)
    t = re.sub(r"(?<![\w,])(\d+)\s?(w|watts)\b", lambda m: f"{milliers(m[1])}{NBSP}W", t, flags=re.I)
    t = re.sub(r"Ø\s", f"Ø{NBSP}", t)
    t = re.sub(rf"({UNITE}) (sans charbon|avec|en coffret)", r"\1, \2", t)
    t = re.sub(r"(sans charbon) (\d)", r"\1, \2", t)
    # Deux mesures qui se suivent : une virgule entre elles.
    for _ in range(3):
        t = re.sub(rf"({UNITE}) (\d[\d,\u202f]*{NBSP}{UNITE}\b|Ø)", r"\1, \2", t)
    return t


def milliers(n):
    return f"{int(n):,}".replace(",", "\u202f") if len(n) >= 4 else n


def casse(mot):
    nu = mot.strip(".,;:()")
    if nu.upper() in MARQUES_INTERNES:
        return mot.replace(nu, MARQUES_INTERNES[nu.upper()])
    if any(ch.isdigit() for ch in nu) or nu in SIGLES or nu.upper() in SIGLES:
        return mot
    if len(nu) >= 3 and nu.isupper():
        return mot.lower()
    return mot


def ref_du_nom(p):
    m = re.search(r"r[ée]f\s*:\s*(\S+)", html.unescape(p["name"]), flags=re.I)
    return m[1] if m else None


def nom_propre(p):
    if p["id"] in NOMS_FORCES:
        return NOMS_FORCES[p["id"]]
    t = html.unescape(p["name"]).replace("\u2033", "″")
    t = re.sub(r"\s*r[ée]f\s*:\s*\S+", "", t, flags=re.I)
    t = re.sub(r"\s{2,}", " ", t)
    for motif, rempl in TOURNURES:
        t = re.sub(motif, rempl, t)
    t = re.sub(r"\bDW (\d)", r"DW\1", t)
    t = re.sub(r"\bDT (\d)", r"DT\1", t)
    t = re.sub(r"\b(DEWALT|Dewalt|STANLEY|Stanley|STAN|DW|ST)\b", " ", t)
    t = re.sub(r"\bSDS ?\+", "SDS-Plus", t)
    t = re.sub(r"\bSDS MAX\b", "SDS-Max", t, flags=re.I)
    # « P/13/750W » : à percussion, mandrin de 13 mm.
    t = re.sub(r"\bPC?/(\d+)/(\d+)\s?W", lambda m: f"mandrin {m[1]} mm, {m[2]}W", t)
    t = re.sub(r"\bPER\b", "à percussion", t, flags=re.I)
    # « 125/1700W » (meuleuses, tronçonneuses) : disque et puissance.
    t = re.sub(r"\b(\d{3})/(\d{3,4})\s?W?\b", lambda m: f"Ø {m[1]} mm, {m[2]}W", t)
    t = re.sub(r"\bD(\d{2,3})(?=\s|$)", lambda m: f"Ø {m[1]} mm", t)
    t = re.sub(r"(\d+)\s?KG/(\d+)\s?W?", r"\1 kg, \2W", t, flags=re.I)
    t = re.sub(r"(\d+(?:\.\d)?)V[-/](\d+)\s?AH", r"\1 V, \2 Ah", t, flags=re.I)
    t = re.sub(r"/(\d+)\s?V\b", r", \1 V", t)
    t = re.sub(r"\b2X18V\b", "2 × 18 V", t, flags=re.I)
    t = re.sub(r"\s*[–-]\s*12V Li-Ion", ", 12 V lithium-ion", t)
    t = re.sub(r"\bLI-ION\b", "lithium-ion", t, flags=re.I)
    t = re.sub(r"\bV VARIABLE\b", "à vitesse variable", t)
    for motif, rempl in ABREVIATIONS:
        t = re.sub(motif, rempl, t, flags=re.I)
    t = " ".join(casse(m) for m in t.split())
    t = unites(t)
    t = re.sub(r"\s+,", ",", t)
    t = re.sub(r"\s{2,}", " ", t).strip(" -/,")
    t = re.sub(r",\s*,", ",", t)
    t = re.sub(r"(Niveau laser.*?)(?<!faisceau) (rouge|vert)$", r"\1, faisceau \2", t)
    t = re.sub(r"\bCoffret clés", "Coffret de clés", t)
    return t[0].upper() + t[1:]


# ---------------------------------------------------------------------
# Les descriptions : du HTML collé de partout → le texte que lit la fiche
# (des paragraphes, des listes en « - », jamais de HTML).
# ---------------------------------------------------------------------
def texte_brut(h):
    h = html.unescape(h or "")
    h = re.sub(r"<li[^>]*>", "\n- ", h, flags=re.I)
    h = re.sub(r"<br\s*/?>|</p>|</div>|</li>|</h\d>", "\n", h, flags=re.I)
    h = re.sub(r"<[^>]+>", " ", h)
    h = h.replace(" ", " ").replace("’", "'").replace("‘", "'")
    return [re.sub(r"\s+", " ", l).strip() for l in h.split("\n")]


def semblable(a, b):
    nettoie = lambda s: re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", s.lower()))
    a, b = nettoie(a), nettoie(b)
    return a and b and (a in b or b in a or difflib.SequenceMatcher(None, a, b).ratio() > 0.75)


def description(p, nom):
    ref = None
    lignes, vues = [], set()
    attente_ref = False
    for l in texte_brut(p["description"]) or texte_brut(p["short_description"]):
        if not l or l in ("-",):
            continue
        m = re.match(r"^r[ée]f(?:érence)?\s*:?\s*(\S*)$", l, flags=re.I)
        if m:
            ref = m[1] or None
            attente_ref = not m[1]
            continue
        if attente_ref and re.fullmatch(r"[A-Z0-9][A-Z0-9.\-/]+", l):
            ref, attente_ref = l, False
            continue
        attente_ref = False
        if re.fullmatch(r"marque\s+(dewalt|stanley)", l, flags=re.I) or l.lower() == "caractéristiques principales":
            continue
        if not lignes and (semblable(l, p["name"]) or semblable(l, nom)):
            continue
        # Les émojis du site source (✅…) n'ont rien à faire dans une fiche (revue de Luna, doc. 6).
        l = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]", "", l)
        l = l.lstrip("•·*").strip()
        puce = l.startswith("- ")
        l = l[2:].strip() if puce else l
        if not l or l.lower() in vues:
            continue
        vues.add(l.lower())
        lettres = [c for c in l if c.isalpha()]
        if lettres and sum(c.isupper() for c in lettres) / len(lettres) > 0.7:
            l = l.lower()
        l = l[0].upper() + l[1:]
        cle_valeur = re.match(r"^([^:]{2,40}?)\s*:\s*(.+)$", l)
        if cle_valeur:
            l = f"{cle_valeur[1].strip()} : {cle_valeur[2].strip()}"
        lignes.append(("- " if (puce or cle_valeur or p["description"].count("•")) else "") + l.rstrip(" ."))
    # Une fiche technique plutôt qu'un texte publicitaire : les « clé : valeur »
    # (valeurs aux unités françaises) et les points courts ; la prose longue
    # et les arguments de vente (« vous… ») sont laissés au distributeur.
    garde = []
    for l in lignes:
        brute = l[2:] if l.startswith("- ") else l
        cv = re.match(r"^([^:]{2,40}?) : (.+)$", brute)
        if cv:
            cle, val = cv[1].strip(), cv[2].strip()
            if sum(c.isupper() for c in cle) > len(cle) / 2:
                cle = cle.capitalize()
            val = re.sub(r"(\d{1,2})[,.](\d{3})(?=\s?(?:tr|min|cps|coups))", "\\1\u202f\\2", val)
            if not cle[0].isalpha() or re.search(r"\bvous\b|\bvotre\b", val, flags=re.I) or len(val) > 90:
                continue
            garde.append(f"- {cle} : {unites(val)}")
        elif l.startswith("- ") and len(brute) <= 110 and not re.search(r"\bvous\b|\bvotre\b", brute, flags=re.I):
            garde.append(f"- {unites(brute)}")
        elif not l.startswith("- ") and len(brute) <= 140 and not garde \
                and not re.search(r"\b(avec|de|à|a|pour|et|du|des)\.?$", brute, flags=re.I) and not re.search(r"\bvous\b|\bvotre\b", brute, flags=re.I) \
                and len(brute.split()) >= 5:
            garde.append(unites(brute) + ".")
    phrases = [l for l in garde if not l.startswith("- ")]
    liste = [l for l in garde if l.startswith("- ")][:12]
    blocs = ([" ".join(phrases)] if phrases else []) + (["\n".join(liste)] if liste else [])
    return ("\n\n".join(blocs) or None), ref


def caracteristiques(nom, desc, ref, rayon):
    c = {}
    if ref:
        c["reference"] = ref
    tout = f"{nom}\n{desc or ''}"
    electrique = rayon in {"perceuses-visseuses", "perforateurs", "scies", "meuleuses", "poncage-rabotage", "machines-chantier", "jardin"} \
        or re.search(r"\b(laser|télémètre)\b", nom, flags=re.I) and rayon == "mesure-laser"
    if electrique:
        v = re.search(r"\b(10,8|12|18|20|54)\s?V\b", nom)
        w = re.search(r"(\d[\d ]{2,5})\s?W\b", tout)
        if v:
            c["alimentation"] = f"Batterie {v[1]} V" if v[1] != "54" else "Batterie 54 V FlexVolt"
        elif w:
            c["alimentation"] = "Secteur 230 V"
        if w:
            c["puissance"] = f"{milliers(re.sub(r'[^0-9]', '', w[1]))}{NBSP}W"
    kg = re.search(r"poids[^:\n]*:\s*([\d,\.]+)\s?kg", desc or "", flags=re.I) or re.search(r"\b(\d+(?:,\d+)?)\s?kg\b", nom)
    if kg and rayon in {"perforateurs", "scies", "meuleuses"}:
        c["poids"] = f"{kg[1].replace('.', ',')}{NBSP}kg"
    return c


def modele(nom):
    """Le modèle écrit dans le nom d'origine (« DCG405P2 », « STHT77032 »), à défaut de référence."""
    for m in re.finditer(r"\b([A-Z]{2,6}[0-9][A-Z0-9]{2,}(?:-[A-Z0-9]+)?)\b", html.unescape(nom)):
        jeton = m[1]
        if sum(c.isalpha() for c in jeton) >= 2 and not re.fullmatch(r"\d+(V|AH|W|MM|KG|M)", jeton):
            return jeton
    return None


def slugifie(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:70].strip("-")


def sql(s):
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"


# ---------------------------------------------------------------------
# Les photos : au carré, sur blanc, le produit à 86 % du cadre.
# ---------------------------------------------------------------------
def photo(cache, url, cible_sans_ext):
    nom = hashlib.sha1(url.encode()).hexdigest()[:16] + os.path.splitext(url.split("?")[0])[1].lower()
    original = os.path.join(cache, "photos", nom)
    os.makedirs(os.path.dirname(original), exist_ok=True)
    if not os.path.exists(original):
        curl(url, original)
    l, h = map(int, subprocess.run(["identify", "-format", "%w %h", original + "[0]"], capture_output=True, text=True, check=True).stdout.split())
    cote = min(1000, int(max(l, h) / 0.86)) // 4 * 4
    for largeur in (cote, cote // 2):
        cible = f"{cible_sans_ext}-{largeur}.webp"
        if os.path.exists(cible):
            continue
        interieur = int(largeur * 0.86)
        subprocess.run(["convert", original + "[0]", "-auto-orient", "-colorspace", "sRGB", "-background", "white", "-alpha", "remove",
                        "-alpha", "off", "-fuzz", "6%", "-trim", "+repage", "-resize", f"{interieur}x{interieur}>",
                        "-gravity", "center", "-extent", f"{largeur}x{largeur}", "-strip", "-quality", "80",
                        "-define", "webp:method=6", cible], check=True)
    return f"{SLUG_BOUTIQUE}/produits/{os.path.basename(cible_sans_ext)}-{cote}.webp"


# ---------------------------------------------------------------------
# Les produits phares (mis en avant à l'accueil) : les machines XR que la
# marque met en avant, par leur modèle.
# ---------------------------------------------------------------------
PHARES = ["DCD796P2", "DCH253M2", "DCS565P2", "DCF887", "DCG405P2", "DCMST561N1", "DCLE34031D1", "DCD805", "DCF900", "DCS575T2",
          "DCH481", "DCS690", "FMHT1-77357", "FME190", "DCM563P1", "DW03201"]


def main():
    cache = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "/tmp/demo-dewalt")
    os.makedirs(cache, exist_ok=True)
    tous = catalogue(cache)
    retenus = [p for p in tous
               if any(m["name"].upper() in MARQUES for m in p.get("brands", []))
               and p.get("images") and int(p["prices"]["price"] or 0) > 0]

    produits, vus = [], {}
    for p in retenus:
        nom = nom_propre(p)
        desc, ref = description(p, nom)
        ref = ref_du_nom(p) or ref
        if ref and len(ref) < 4:
            ref = None
        rayon = rayon_de(p, nom)
        marque = next(m["name"].upper() for m in p["brands"] if m["name"].upper() in MARQUES)
        cle = slugifie(nom)
        fiche = {"p": p, "nom": nom, "desc": desc, "ref": ref, "rayon": rayon, "marque": marque,
                 "car": caracteristiques(nom, desc, ref, rayon)}
        # Deux fiches pour le même produit chez EMG : on garde la plus complète.
        if cle in vus:
            autre = vus[cle]
            if len(desc or "") + 100 * len(p["images"]) <= len(autre["desc"] or "") + 100 * len(autre["p"]["images"]):
                continue
            produits.remove(autre)
        vus[cle] = fiche
        produits.append(fiche)

    ordre = {r[0]: i for i, r in enumerate(RAYONS)}
    phare = lambda f: next((i for i, m in enumerate(PHARES) if m in f["p"]["name"]), None)
    produits.sort(key=lambda f: (phare(f) is None, phare(f) or 0, ordre[f["rayon"]], -int(f["p"]["prices"]["price"])))

    slugs = set()
    dossier = os.path.join(RACINE, "supabase", "fichiers-demo", SLUG_BOUTIQUE, "produits")
    os.makedirs(dossier, exist_ok=True)
    for i, f in enumerate(produits, 1):
        s = slugifie(f["nom"])
        while s in slugs:
            s += "-" + str(f["p"]["id"])
        slugs.add(s)
        f["slug"], f["position"] = s, i
        f["id"] = f"00000000-0000-4000-8003-0000000007{i:02d}" if i < 100 else f"00000000-0000-4000-8003-000000007{i:03d}"
        f["photos"] = [photo(cache, im["src"], os.path.join(dossier, s + ("" if n == 0 else f"-{n + 1}")))
                       for n, im in enumerate(f["p"]["images"][:3])]
        f["sku"] = f["ref"] or modele(f["p"]["name"]) or f"DWT-{f['p']['id']}"
        if not f["ref"] and modele(f["p"]["name"]):
            f["car"]["reference"] = modele(f["p"]["name"])

    # Les identifiants de rayons, et leur photo : celle du produit phare (ou le plus cher) du rayon.
    ids_rayon = {slug: f"00000000-0000-4000-8002-0000000007{i:02d}" for i, (slug, *_r) in enumerate(RAYONS, 1)}
    photo_rayon = {}
    for f in produits:
        photo_rayon.setdefault(f["rayon"], f["photos"][0])
    for slug, _n, parent, _d in RAYONS:
        if parent:
            photo_rayon.setdefault(parent, photo_rayon.get(slug))

    # Les logos : celui de l'en-tête (DEWALT) et ceux des marques du groupe.
    marque = os.path.join(RACINE, "supabase", "fichiers-demo", SLUG_BOUTIQUE, "marque")
    os.makedirs(marque, exist_ok=True)
    for nom, fichier in (("dewalt", "logo-dewalt11.jpg"), ("stanley", "logo-stanley1.png"), ("bostitch", "logo-bostitsh.png")):
        original = os.path.join(cache, "logos", fichier)
        if not os.path.exists(original):
            os.makedirs(os.path.dirname(original), exist_ok=True)
            curl(f"https://emg.com.tn/wp-content/uploads/{LOGOS[fichier]}", original)
        for cible in ([f"partenaire-{nom}.webp"] + (["logo-dewalt.webp"] if nom == "dewalt" else [])):
            subprocess.run(["convert", original, "-strip", "-quality", "92", "-define", "webp:method=6", os.path.join(marque, cible)], check=True)
    subprocess.run([os.path.join(os.path.dirname(os.path.abspath(__file__)), "ouverture.sh")], check=True)

    # Les photos d'une passe précédente qu'aucun produit ne montre plus.
    gardees = {os.path.basename(ch) for f in produits for ch in f["photos"]}
    gardees |= {re.sub(r"-(\d+)\.webp$", lambda m: f"-{int(m[1]) // 2}.webp", n) for n in gardees}
    for n in os.listdir(dossier):
        if n not in gardees:
            os.remove(os.path.join(dossier, n))

    skus = set()
    for f in produits:
        while f["sku"] in skus:
            f["sku"] += "-B"
        skus.add(f["sku"])

    o = []
    w = o.append
    w("-- =====================================================================")
    w("-- SkanEcom · jeu de démonstration : DEWALT TUNISIE (outillage, marque)")
    w("-- =====================================================================")
    w("-- FICHIER GÉNÉRÉ par outils/demo-dewalt/generer.py — ne pas modifier à")
    w("-- la main : relancer le générateur.")
    w("--")
    w("-- La boutique de présentation demandée par la marque : son catalogue")
    w("-- DEWALT et STANLEY tel que son distributeur le publie (emg.com.tn),")
    w(f"-- {len(produits)} produits avec photo et prix, les noms réécrits en clair, les")
    w("-- descriptions nettoyées, les caractéristiques extraites. Structure")
    w("-- Commerce, aux couleurs de la marque (jaune et noir). TEMPORAIRE :")
    w("-- données et photos restent celles de la marque et de son distributeur.")
    w("-- Rejouable sans dommage.")
    w("-- =====================================================================")
    w("")
    w("do $$")
    w("declare")
    w(f"  b constant uuid := '{B}';")
    w("begin")
    w("  if exists (select 1 from plateforme.boutiques where id = b) then")
    w("    return;")
    w("  end if;")
    w("")
    w(f"  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values")
    w(f"    (b, '{SLUG_BOUTIQUE}', 'DEWALT Tunisie', 'active', '{{fr}}', true);")
    w("  insert into plateforme.domaines (hote, boutique_id, type, principal) values")
    w("    ('dewalt.localhost', b, 'sous_domaine', true);")
    w("")
    w("  insert into public.reglages (boutique_id, cle, valeur) values")
    w("    (b, 'commande.prefixe_numero',           '\"DWT\"'),")
    w("    (b, 'livraison.frais_fixes_millimes',    '8000'),")
    w("    (b, 'livraison.seuil_gratuite_millimes', '500000'),")
    w("    (b, 'catalogue.favoris',                 'true'),")
    w("    (b, 'compte.mot_de_passe',               'true'),")
    w("    (b, 'stock.retour_au_colis_revenu',      'true'),")
    w("    (b, 'achats.suivi',                      'true'),")
    w("    (b, 'catalogue.prevenir_retour',         'true'),")
    w("    (b, 'catalogue.ajout_carte',             'true'),")
    w("    (b, 'vitrine.partage',                   'true'),")
    w("    (b, 'vitrine.whatsapp_flottant',         'true'),")
    w("    (b, 'contact.telephone',                 '\"+216 70 000 007\"'),")
    w("    (b, 'contact.whatsapp',                  '\"21670000007\"'),")
    w("    (b, 'contact.horaires',                  '\"Du lundi au samedi, de 8 h à 18 h\"'),")
    w("    (b, 'legal.email',                       '\"contact@dewalt-tunisie.exemple.tn\"'),")
    w("    (b, 'vitrine.annonce',                   '\"Boutique de démonstration · Livraison offerte dès 500 dinars, partout en Tunisie\"');")
    w("")
    w("  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values")
    w("    ('00000000-0000-4000-8001-000000000071', b, 'Grand Tunis',         8000, 1, 2, 1),")
    w("    ('00000000-0000-4000-8001-000000000072', b, 'Reste de la Tunisie', 8000, 2, 4, 2);")
    w("  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)")
    w("  select b, g.code,")
    w("         case when g.code in ('tunis', 'ariana', 'ben-arous', 'manouba') then '00000000-0000-4000-8001-000000000071'::uuid")
    w("              else '00000000-0000-4000-8001-000000000072'::uuid end")
    w("  from public.gouvernorats g;")
    w("")
    w("  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, image_chemin, position) values")
    lignes = []
    for i, (slug, nom, parent, d) in enumerate(RAYONS, 1):
        lignes.append(f"    ('{ids_rayon[slug]}', b, {sql(ids_rayon[parent]) + '::uuid' if parent else 'null'}, {sql(slug)}, {sql(nom)}, {sql(d)}, {sql(photo_rayon.get(slug))}, {i})")
    w(",\n".join(lignes) + ";")
    w("")
    w("  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values")
    w("    ('00000000-0000-4000-8006-000000000701', b, 'alimentation', 'Alimentation', null, 'texte', true,  true,  0),")
    w("    ('00000000-0000-4000-8006-000000000702', b, 'puissance',    'Puissance',    null, 'texte', false, false, 1),")
    w("    ('00000000-0000-4000-8006-000000000703', b, 'poids',        'Poids',        null, 'texte', false, false, 2),")
    w("    ('00000000-0000-4000-8006-000000000704', b, 'reference',    'Référence',    null, 'texte', false, false, 3);")
    w("  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)")
    w("  select b, c.id, a.id")
    w("    from public.categories c cross join public.attributs a")
    w("   where c.boutique_id = b and a.boutique_id = b;")
    w("")
    w("  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position, caracteristiques) values")
    lignes = []
    for f in produits:
        lignes.append(f"    ('{f['id']}', b, '{ids_rayon[f['rayon']]}', {sql(f['slug'])}, {sql(f['nom'])},\n     {sql(f['desc'])}, "
                      f"'{f['marque']}', null, true, {'true' if phare(f) is not None else 'false'}, {f['position']}, {sql(json.dumps(f['car'], ensure_ascii=False))}::jsonb)")
    w(",\n".join(lignes) + ";")
    w("")
    w("  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock, position) values")
    lignes = []
    for f in produits:
        # Au dinar près à 100 millimes : un prix au millime (1 962,251) ne se rend pas en espèces au
        # livreur (revue de Luna, doc. 6).
        prix = int(round(int(f["p"]["prices"]["price"]) / 100) * 100)
        normal = int(round(int(f["p"]["prices"]["regular_price"] or prix) / 100) * 100)
        stock = (6 + int(hashlib.sha1(f["slug"].encode()).hexdigest(), 16) % 19) if f["p"]["is_in_stock"] else 0
        lignes.append(f"    (b, '{f['id']}', {sql(f['sku'])}, '{{}}', {prix}, {normal if normal > prix else 'null'}, {stock}, 1)")
    w(",\n".join(lignes) + ";")
    w("")
    w("  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position) values")
    lignes = []
    for f in produits:
        for n, ch in enumerate(f["photos"], 1):
            lignes.append(f"    (b, '{f['id']}', {sql(ch)}, {sql(f['marque'] + ' ' + f['nom'] + ('' if n == 1 else f', vue {n}'))}, {n})")
    w(",\n".join(lignes) + ";")
    w("")
    w("  -- La marque : structure Commerce (l'en-tête noir, la recherche d'abord), le")
    w("  -- jaune de la marque en accent, les coins nets, les titres en capitales.")
    w("  insert into public.themes (boutique_id, code, couleurs, polices, style, logo_chemin, logo_mode, logo_ratio, textes, sections) values")
    w("    (b, 'commerce', '{\"accent\": \"#FEBD17\", \"accent_clair\": \"#FFD866\", \"encre\": \"#111111\", \"fond\": \"#F2F2F0\"}',")
    w("     '{\"titres\": \"archivo\", \"texte\": \"archivo\"}',")
    w("     '{\"coins\": \"droits\", \"boutons\": \"pleins\", \"teinte\": \"accent\", \"cartes\": \"cadre\", \"photos\": \"1-1\", \"titres\": \"ample\", \"casse\": \"majuscules\", \"densite\": \"serree\"}',")
    w(f"     '{SLUG_BOUTIQUE}/marque/logo-dewalt.webp', 'image', 1.8,")
    w("     $t${\"resume_fr\": \"Les outils DEWALT et STANLEY en Tunisie : électroportatif sans fil et filaire, mesure et laser, outillage à main, accessoires. Paiement à la livraison, partout en Tunisie.\",")
    w("       \"seo_titre_fr\": \"DEWALT Tunisie — outillage DEWALT et STANLEY, paiement à la livraison\",")
    w("       \"origine_fr\": \"Tunis\",")
    w("       \"politique_retour_fr\": \"Retour possible sous 7 jours, outil non utilisé, dans son emballage d'origine.\"}$t$,")
    w("     $s$[")
    w("       {\"type\": \"hero\", \"lien\": \"/categorie/electroportatif\",")
    w("        \"textes\": {\"etiquette_fr\": \"DEWALT · STANLEY\",")
    w("                   \"titre_fr\": \"Les outils\\ndes pros,\\nlivrés en Tunisie.\",")
    w(f"                   \"chapo_fr\": \"Sans fil 18 V et 54 V FlexVolt, filaire, mesure et laser, outillage à main : {len(produits)} références, payées à la livraison.\",")
    w("                   \"image_alt_fr\": \"Un perforateur et une perceuse-visseuse DEWALT sans fil sur une bande jaune\"},")
    w(f"        \"image\": {{\"chemin\": \"{SLUG_BOUTIQUE}/accueil/ouverture-2000.webp\", \"chemin_portrait\": \"{SLUG_BOUTIQUE}/accueil/ouverture-portrait-1200.webp\"}}}},")
    w("       {\"type\": \"engagements\"},")
    w("       {\"type\": \"rayons\"},")
    w("       {\"type\": \"selection\", \"nombre\": 9, \"textes\": {\"titre_fr\": \"Les machines phares\"}},")
    w("       {\"type\": \"selection\", \"nombre\": 8, \"rayon\": \"perforateurs\", \"textes\": {\"titre_fr\": \"Perforateurs et burineurs\"}},")
    w("       {\"type\": \"selection\", \"nombre\": 8, \"rayon\": \"mesure-laser\", \"textes\": {\"titre_fr\": \"Mesure et laser\"}},")
    w("       {\"type\": \"partenaires\", \"textes\": {\"titre_fr\": \"Nos marques\", \"chapo_fr\": \"Trois marques du même groupe, un seul interlocuteur en Tunisie.\"}, \"diapos\": [")
    w(f"         {{\"image\": {{\"chemin\": \"{SLUG_BOUTIQUE}/marque/partenaire-dewalt.webp\"}}, \"textes\": {{\"nom_fr\": \"DEWALT\"}}}},")
    w(f"         {{\"image\": {{\"chemin\": \"{SLUG_BOUTIQUE}/marque/partenaire-stanley.webp\"}}, \"textes\": {{\"nom_fr\": \"STANLEY\"}}}},")
    w(f"         {{\"image\": {{\"chemin\": \"{SLUG_BOUTIQUE}/marque/partenaire-bostitch.webp\"}}, \"textes\": {{\"nom_fr\": \"BOSTITCH\"}}}}")
    w("       ]},")
    w("       {\"type\": \"selection\", \"nombre\": 8, \"rayon\": \"outillage-a-main\", \"textes\": {\"titre_fr\": \"Outillage à main\"}}")
    w("     ]$s$);")
    w("")
    w("  insert into plateforme.modules_actifs (boutique_id, module) values (b, 'avis');")
    w("")
    w("  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes")
    w("  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).")
    w("  perform private.simuler_activite(b, 75);")
    w("  -- Les livreurs ont reversé chaque semaine ; le stock est daté comme les commandes (migration simuler_suites).")
    w("  perform private.simuler_suites(b);")
    w("  perform private.nommer_paniers_demo(b);")
    w("  -- Les prix d'achat, le fournisseur : la démo montre ses marges (réglage achats.suivi).")
    w("  perform private.demo_achats(b);")
    w("  -- Les vieux refus sont revenus depuis longtemps (réglage stock.retour_au_colis_revenu) :")
    w("  -- seuls ceux des deux derniers jours sont encore « en retour ».")
    w("  perform private.rendre_stock_commande(b, c.id) from public.commandes c")
    w("   where c.boutique_id = b and c.statut = 'refusee' and not c.stock_reintegre and c.cloturee_at < now() - interval '2 days';")
    w("end")
    w("$$;")
    w('')
    w('-- Les caractéristiques chiffrées de la démo en nombres (puissance en W, poids en kg), filtrables :')
    w('-- la vitrine filtre « de 1 000 à 2 000 W » (lot 89 ; même geste que « Passer en nombre »).')
    w('do $$')
    w('declare')
    w("  b uuid := (select id from plateforme.boutiques where slug = 'dewalt-tunisie');")
    w('  x record;')
    w('begin')
    w("  for x in select * from (values ('puissance', 'W'), ('poids', 'kg')) v(cle, unite) loop")
    w("    if exists (select 1 from public.attributs a where a.boutique_id = b and a.cle = x.cle and a.type = 'texte')")
    w('       and not exists (select 1 from public.produits p where p.boutique_id = b and p.caracteristiques ? x.cle')
    w('                        and private.nombre_lu(p.caracteristiques ->> x.cle) is null) then')
    w('      update public.produits p set caracteristiques = p.caracteristiques || jsonb_build_object(x.cle, private.nombre_lu(p.caracteristiques ->> x.cle)::text)')
    w('       where p.boutique_id = b and p.caracteristiques ? x.cle;')
    w("      update public.attributs set type = 'nombre', unite = x.unite, filtrable = true where boutique_id = b and cle = x.cle;")
    w('    end if;')
    w('  end loop;')
    w('end')
    w('$$;')
    chemin = os.path.join(RACINE, "supabase", "seed-dewalt.sql")
    open(chemin, "w").write("\n".join(o) + "\n")
    json.dump([{k: f[k] for k in ("nom", "rayon", "marque", "sku", "car", "desc", "slug")} | {"emg": f["p"]["name"]} for f in produits],
              open(os.path.join(cache, "revue.json"), "w"), ensure_ascii=False, indent=1)
    print(f"{len(produits)} produits, {sum(len(f['photos']) for f in produits)} photos → {chemin}")


if __name__ == "__main__":
    main()
