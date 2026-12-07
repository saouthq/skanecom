| | Point | État |
|---|---|---|
| ✗ | Branche par défaut | « {
  "message": "Bad credentials",
  "documentation_url": "https://docs.github.com/rest",
  "status": "401"
} » : GitHub → Settings → General → Default branch → main (le passage du soir prend ses vérifications de la branche par défaut) |
| ✗ | Branche main | absente : promouvoir dev vers main (docs/DEPLOIEMENT.md) |
| ✗ | Secret ADMIN_EMAIL | absent (l'adresse de l'administrateur) : GitHub → Settings → Secrets and variables → Actions |
| ✗ | Secret PROD_SUPABASE_DB_PASSWORD | absent (la sauvegarde de nuit) : GitHub → Settings → Secrets and variables → Actions |
| ✗ | Secret PROD_SAUVEGARDE_CLE | absent (chiffrer les sauvegardes (la garder aussi dans un gestionnaire de mots de passe)) : GitHub → Settings → Secrets and variables → Actions |
| ✗ | Cloudflare | CLOUDFLARE_API_TOKEN ou CLOUDFLARE_ACCOUNT_ID absent |
| · | Lecture du trafic (CLOUDFLARE_LECTURE) | absente : la console ne montrera pas le trafic |
| ✗ | Supabase | SUPABASE_ACCESS_TOKEN absent |
| ✗ | E-mails (PROD_COURRIELS_ENVOI) | absent : « brevo:<clé>:<adresse> » ou « resend:<clé>:<adresse> » |
| · | Domaine maymar.tn | ne résout pas encore (enregistrement chez le registrar, puis rattaché depuis la fiche de la boutique) |
| · | Domaine www.maymar.tn | ne résout pas encore (enregistrement chez le registrar, puis rattaché depuis la fiche de la boutique) |
