# Code-barres produit (KLI-10)

Champ obligatoire à l’ajout d’un produit. S’il est vide à l’enregistrement, le serveur génère un code interne unique `KLM` + 10 caractères hexadécimaux (Code128). Les produits déjà en ligne restent sans code jusqu’à ce que le vendeur clique sur **Générer** ou saisisse le sien. Les 12 produits seed (`seller_id` IS NULL) ne sont pas renseignés, ni indexés, ni publiés.

## Formats

- EAN-13, EAN-8, UPC-A : chiffre de contrôle GS1 vérifié
- Code128 libre : `A–Z`, chiffres, `.` et `_` (64 caractères max)
- Unicité : un même EAN peut appartenir à deux vendeurs ; un code interne `KLM…` est unique sur tout le catalogue

## Où ça se voit

- Formulaire vendeur (saisie, caméra, génération, aperçu, étiquette imprimable : nom, prix, code)
- Fiche produit du tableau de bord vendeur
- Onglet Admin **Produits** : recherche par code, nom ou identifiant

Le code n’est pas affiché sur la fiche publique du catalogue.

## Technique

- Migration : `supabase/migrations/20261205040000_product_barcodes.sql`
- Rollback : `supabase/rollbacks/20261205040000_product_barcodes.rollback.sql`
- Tests SQL (dans une transaction annulée) : `supabase/tests/20261205040000_product_barcodes.test.sql`

**Préparé, pas appliqué en production.** Tant que la migration n’est pas passée, enregistrer un code depuis une preview échouera (colonne absente).
