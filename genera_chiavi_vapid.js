// Genera la coppia di chiavi VAPID per le notifiche.
//
//   node genera_chiavi_vapid.js
//
// Stampa due cose da copiare in due posti diversi:
//   - VAPID_KEYS        -> Supabase, Edge Functions → Secrets (contiene la
//                          chiave privata: non finisce MAI nella repo)
//   - VAPID_PUBLIC_KEY  -> js/config.js (è pubblica per necessità, la legge
//                          ogni telefono che accende gli avvisi)
//
// Le due parti vanno aggiornate INSIEME: se si cambia una sola delle due, il
// telefono firma con una chiave e il server con un altra, e Apple risponde
// 403 BadJwtToken senza dire altro.
//
// E dopo averle cambiate, ogni telefono deve SPEGNERE E RIACCENDERE gli
// avvisi dal profilo: l iscrizione salvata è legata alla chiave pubblica di
// quando è stata creata, quindi resta sbagliata anche a server corretto.

const crypto = require('crypto');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',          // la P-256 richiesta da VAPID
});

const jwkPubblica = publicKey.export({ format: 'jwk' });
const jwkPrivata = privateKey.export({ format: 'jwk' });

// Formato atteso da importVapidKeys della libreria @negrel/webpush
const segreto = JSON.stringify({
  publicKey: { ...jwkPubblica, ext: true },
  privateKey: { ...jwkPrivata, ext: true },
});

// La pubblica nella forma che vuole il browser: punto non compresso, 65 byte
const puntoNonCompresso = publicKey
  .export({ format: 'der', type: 'spki' })
  .subarray(-65)
  .toString('base64url');

// --- prima di stampare, si verifica che la coppia funzioni davvero ---
const messaggio = Buffer.from('prova di firma');
const firma = crypto.sign(null, messaggio, privateKey);
const firmaValida = crypto.verify(null, messaggio, publicKey, firma);

const rifatta = Buffer.concat([
  Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex'),
  Buffer.from(puntoNonCompresso, 'base64url'),
]);
const combaciano = crypto.createPublicKey({ key: rifatta, format: 'der', type: 'spki' })
  .export({ format: 'jwk' }).x === jwkPubblica.x;

if (!firmaValida || !combaciano || Buffer.from(puntoNonCompresso, 'base64url').length !== 65) {
  console.error('Qualcosa non torna nella coppia generata: NON usarla.');
  console.error('  firma verificata:', firmaValida);
  console.error('  pubblica ricostruita uguale:', combaciano);
  process.exit(1);
}

console.log('Coppia generata e verificata (firma valida, 65 byte, curva P-256).');
console.log();
console.log('='.repeat(70));
console.log('1) SUPABASE — Edge Functions → Secrets → VAPID_KEYS');
console.log('   (tutto su una riga sola, comprese le graffe)');
console.log('='.repeat(70));
console.log(segreto);
console.log();
console.log('='.repeat(70));
console.log('2) js/config.js — VAPID_PUBLIC_KEY');
console.log('='.repeat(70));
console.log(puntoNonCompresso);
console.log();
console.log('='.repeat(70));
console.log('3) Controlla che ci sia anche VAPID_SUBJECT fra i segreti:');
console.log('   un recapito vero, es. mailto:nome@dominio.it');
console.log('   Apple rifiuta i recapiti di esempio.');
console.log();
console.log('4) Poi su OGNI telefono: profilo → spegni gli avvisi → riaccendili.');
console.log('='.repeat(70));
console.log();
console.log('La riga del punto 1 contiene la chiave privata: va solo nei');
console.log('segreti di Supabase. Non salvarla in un file del progetto e non');
console.log('mandarla per messaggio.');
