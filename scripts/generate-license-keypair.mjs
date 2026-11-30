import { generateKeyPairSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'der' },
});

console.log('GARDER LA CLÉ PRIVÉE HORS DU DÉPÔT ET DE TOUT CODE CLIENT.\n');
console.log('MSP_LICENSE_PRIVATE_KEY (serveur uniquement) :');
console.log(privateKey);
console.log('\nMSP_LICENSE_PUBLIC_KEY (base64 DER SPKI) :');
console.log(publicKey.toString('base64'));
console.log('\nUtiliser la même valeur publique pour VITE_MSP_LICENSE_PUBLIC_KEY au moment du build.');
