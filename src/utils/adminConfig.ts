/**
 * Les secrets d’administration et la clé privée de signature des licences
 * sont exclusivement configurés dans les variables d’environnement serveur.
 * Aucune valeur secrète ne doit être ajoutée à ce module client.
 *
 * La seule clé liée aux licences envoyée au navigateur est la clé publique
 * Ed25519 `VITE_MSP_LICENSE_PUBLIC_KEY`, utilisée pour vérifier les codes
 * signés hors ligne.
 */
export {};
