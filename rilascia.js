// Prepara un rilascio: alza il numero di versione dell'app e lo scrive
// ovunque serva, in un colpo solo.
//
//   node rilascia.js          alza di uno la versione
//   node rilascia.js 12       porta la versione a 12
//
// Cosa fa, e perché ognuna delle tre cose serve:
//  1. CACHE_NAME in sw.js  -> il telefono butta il magazzino vecchio;
//  2. ?v=N sui riferimenti a css e js nelle pagine -> la memoria del browser
//     non può più servire un file vecchio con uno nuovo, che è il guasto
//     peggiore: stile nuovo e programma vecchio insieme, pagina scomposta;
//  3. la stessa lista di file dentro sw.js -> il precaricamento salva
//     esattamente gli indirizzi che le pagine chiederanno.

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SW = path.join(ROOT, 'sw.js');

let sw = fs.readFileSync(SW, 'utf8');
const attuale = Number((sw.match(/lista-spesa-v(\d+)/) || [])[1] || 0);
const nuova = process.argv[2] ? Number(process.argv[2]) : attuale + 1;

if (!Number.isInteger(nuova) || nuova < 1) {
  console.error('Versione non valida:', process.argv[2]);
  process.exit(1);
}

// 1. la versione del magazzino
sw = sw.replace(/lista-spesa-v\d+/g, 'lista-spesa-v' + nuova);

// 2. i riferimenti nelle pagine
const pagine = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const toccati = [];
for (const file of pagine) {
  const p = path.join(ROOT, file);
  let html = fs.readFileSync(p, 'utf8');
  const prima = html;
  // ./css/style.css  ->  ./css/style.css?v=N   (anche se c'era già un ?v=)
  html = html.replace(/(\.\/(?:css|js)\/[A-Za-z0-9._-]+\.(?:css|js))(\?v=\d+)?/g, `$1?v=${nuova}`);
  if (html !== prima) {
    fs.writeFileSync(p, html);
    toccati.push(file);
  }
}

// 3. la stessa lista dentro il service worker
sw = sw.replace(/'\.\/(css|js)\/([A-Za-z0-9._-]+\.(?:css|js))(\?v=\d+)?'/g, `'./$1/$2?v=${nuova}'`);
fs.writeFileSync(SW, sw);

console.log(`Versione ${attuale} -> ${nuova}`);
console.log(`Pagine aggiornate: ${toccati.length}`);
console.log('');
console.log('Ora: git add -A && git commit && git push');
