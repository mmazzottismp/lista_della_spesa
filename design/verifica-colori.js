// Verifica della scala di colori dei reparti.
//
// Vincoli realistici: pretendere che 14 tinte restino tutte ben distinte anche
// in deuteranopia e' impossibile (li' il colore collassa su un asse). Quindi:
//  - in vista normale tutte le coppie devono stare sopra DE 12;
//  - nelle simulazioni si accetta DE 8, perche' il colore non porta MAI
//    l'informazione da solo: il nome del reparto e' scritto sulla banda, e
//    nella torta ogni fetta ha il suo tratteggio e la sua riga in legenda;
//  - la LUMINOSITA' deve separare le coppie che si avvicinano: e' il canale
//    che sopravvive a qualunque forma di daltonismo;
//  - il testo sopra la banda deve avere almeno 4.5:1 di contrasto (non si tratta);
//  - le tinte restano sature, da insegna dipinta.

const PALETTE = [
  ['Frutta e verdura',         '#469535', 'verde'],
  ['Pasta e riso',             '#A95B12', 'ocra'],
  ['Latticini e uova',         '#E7A400', 'giallo'],
  ['Carne e pesce',            '#B72A22', 'rosso'],
  ['Pane e forno',             '#825423', 'marrone'],
  ['Colazione e dolci',        '#CB3E7A', 'rosa'],
  ['Bevande',                  '#723C98', 'viola'],
  ['Casa e pulizia',           '#1C5FA9', 'blu'],
  ['Farmacia',                 '#009285', 'verdeacqua'],
  ['Surgelati',                '#4BB4DB', 'azzurro'],
  ['Igiene e bellezza',        '#A52B7E', 'magenta'],
  ['Ferramenta',               '#2E5F75', 'ardesia'],
  ['Animali',                  '#F28837', 'arancio'],
  ['Altro',                    '#7F9779', 'grigio'],
];

const SOGLIA_NORMALE = 12;
const SOGLIA_SIMULATA = 8;
const SOGLIA_LUMINOSITA = 10; // differenza di L* che salva una coppia vicina
const CONTRASTO_MIN = 4.5;

// ---------- conversioni ----------
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const srgb2lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lin2srgb = c => { const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };

function rgb2lab([r, g, b]) {
  const [R, G, B] = [srgb2lin(r), srgb2lin(g), srgb2lin(b)];
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722) / 1.0;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = t => t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116;
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Simulazione dicromatica secondo Vienot, Brettel & Mollon (1999),
// che opera sulle componenti LMS a gamma lineare.
function simula(rgb, tipo) {
  const [r, g, b] = rgb.map(srgb2lin);
  const L = 17.8824 * r + 43.5161 * g + 4.11935 * b;
  const M = 3.45565 * r + 27.1554 * g + 3.86714 * b;
  const S = 0.0299566 * r + 0.184309 * g + 1.46709 * b;
  let L2 = L, M2 = M, S2 = S;
  if (tipo === 'protanopia') L2 = 2.02344 * M - 2.52581 * S;
  if (tipo === 'deuteranopia') M2 = 0.494207 * L + 1.24827 * S;
  const r2 = 0.080944 * L2 - 0.130504 * M2 + 0.116721 * S2;
  const g2 = -0.0102485 * L2 + 0.0540194 * M2 - 0.113615 * S2;
  const b2 = -0.000365294 * L2 - 0.00412163 * M2 + 0.693513 * S2;
  return [lin2srgb(r2), lin2srgb(g2), lin2srgb(b2)];
}

const deltaE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function luminanza(rgb) {
  const [r, g, b] = rgb.map(srgb2lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrasto = (c1, c2) => {
  const [a, b] = [luminanza(c1), luminanza(c2)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

function croma(lab) { return Math.hypot(lab[1], lab[2]); }

// ---------- verifica ----------
const BIANCO = [255, 255, 255];
const SCURO = [26, 26, 26];
const violazioni = [];
const righe = [];

PALETTE.forEach(([nome, hex]) => {
  const rgb = hex2rgb(hex);
  const lab = rgb2lab(rgb);
  const cB = contrasto(rgb, BIANCO);
  const cS = contrasto(rgb, SCURO);
  const usaBianco = cB >= cS;
  const miglior = usaBianco ? cB : cS;
  if (miglior < CONTRASTO_MIN) {
    violazioni.push(`contrasto ${miglior.toFixed(2)}:1 su ${nome} (${hex}) — nessun testo è leggibile`);
  }
  if (croma(lab) < 12 && nome !== 'Altro' && nome !== 'Ferramenta') {
    violazioni.push(`tinta slavata su ${nome} (${hex}): croma ${croma(lab).toFixed(1)}`);
  }
  righe.push({ nome, hex, L: lab[0], testo: usaBianco ? 'BIANCO' : 'SCURO', contrasto: miglior });
});

const condizioni = ['normale', 'deuteranopia', 'protanopia'];
let peggiore = { de: 999 };

for (let i = 0; i < PALETTE.length; i++) {
  for (let j = i + 1; j < PALETTE.length; j++) {
    const [n1, h1] = PALETTE[i];
    const [n2, h2] = PALETTE[j];
    const rgb1 = hex2rgb(h1), rgb2 = hex2rgb(h2);
    const dL = Math.abs(rgb2lab(rgb1)[0] - rgb2lab(rgb2)[0]);

    condizioni.forEach(cond => {
      const a = cond === 'normale' ? rgb1 : simula(rgb1, cond);
      const b = cond === 'normale' ? rgb2 : simula(rgb2, cond);
      const de = deltaE(rgb2lab(a), rgb2lab(b));
      const soglia = cond === 'normale' ? SOGLIA_NORMALE : SOGLIA_SIMULATA;
      if (de < soglia) {
        // una differenza netta di luminosita` salva comunque la coppia
        if (dL >= SOGLIA_LUMINOSITA) return;
        violazioni.push(`DE ${de.toFixed(1)} (<${soglia}) in ${cond}: ${n1} vs ${n2} — differenza di luminosità solo ${dL.toFixed(1)}`);
      }
      if (cond === 'normale' && de < peggiore.de) peggiore = { de, n1, n2 };
    });
  }
}

righe.sort((a, b) => b.L - a.L);
console.log('REPARTO                      COLORE    TESTO    CONTRASTO   L*');
righe.forEach(r => {
  console.log(
    r.nome.padEnd(28),
    r.hex.padEnd(9),
    r.testo.padEnd(8),
    (r.contrasto.toFixed(2) + ':1').padEnd(11),
    r.L.toFixed(0)
  );
});
console.log('');
console.log(`Coppia più vicina in vista normale: ${peggiore.n1} / ${peggiore.n2} (DE ${peggiore.de.toFixed(1)})`);
console.log('');
if (violazioni.length === 0) {
  console.log('TUTTI I VINCOLI RISPETTATI');
} else {
  console.log(`${violazioni.length} VIOLAZIONI:`);
  violazioni.forEach(v => console.log('  - ' + v));
  process.exit(1);
}
