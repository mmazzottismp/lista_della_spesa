// Funzione "notifica-lista" — da creare in Supabase: Edge Functions → Deploy
// a new function → Via Editor, nome "notifica-lista", e incollare qui dentro.
//
// La chiama un webhook del database ogni volta che qualcuno aggiunge una riga
// alla lista della spesa. Lei spedisce la notifica a tutti i telefoni di
// famiglia registrati, TRANNE quello di chi ha appena scritto: avvisare
// qualcuno di una cosa che ha appena fatto lui è solo fastidio.
//
// Tre segreti da impostare in Edge Functions → Secrets:
//   VAPID_KEYS      il JSON con le due chiavi (una riga sola)
//   VAPID_SUBJECT   un indirizzo di contatto, es. mailto:tuo@indirizzo.it
//   WEBHOOK_SECRET  una parola d'ordine inventata, che il webhook deve
//                   presentare: senza, chiunque conosca l'indirizzo della
//                   funzione potrebbe far partire notifiche a tutta la famiglia

import * as webpush from 'jsr:@negrel/webpush@^0.5.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';

// Il recapito finisce nel claim "sub" del token di autenticazione, dove ci
// vuole un URI valido. Uno spazio di troppo incollando il segreto nel
// pannello — "mailto: tizio@..." — lo rende malformato, e Apple risponde
// 403 BadJwtToken senza mai nominare lo spazio: ci è costato una mattina
// il 02/12/2026. Qui lo spazio si toglie, invece di farlo pagare.
function recapitoContatto(grezzo: string | undefined): string {
  const pulito = (grezzo ?? '').trim().replace(/^(mailto:|https?:\/\/)\s+/i, '$1');
  return pulito || 'mailto:famiglia@example.com';
}

// Quello che Apple e Google accettano: un mailto con una casella dentro,
// oppure un indirizzo https. Tutto il resto fa rifiutare il token.
function recapitoValido(sub: string): boolean {
  return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(sub) || /^https:\/\/\S+$/i.test(sub);
}

const VAPID_KEYS = Deno.env.get('VAPID_KEYS');
const VAPID_SUBJECT = recapitoContatto(Deno.env.get('VAPID_SUBJECT'));
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET');

// I soli recapiti a cui questa funzione accetta di scrivere. Gli indirizzi
// arrivano dal database, e per quanto ci scriva solo la famiglia non si manda
// una richiesta a un indirizzo qualunque solo perché qualcuno l'ha salvato.
const SERVIZI_AMMESSI = [
  'fcm.googleapis.com',               // Android, Chrome
  'web.push.apple.com',               // iPhone, Safari
  'updates.push.services.mozilla.com', // Firefox
  'notify.windows.com',               // Edge
];

function recapitoAmmesso(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    return SERVIZI_AMMESSI.some((host) => u.hostname === host || u.hostname.endsWith('.' + host));
  } catch {
    return false;
  }
}

// Confronto che impiega lo stesso tempo comunque vada: su uno che si ferma
// al primo carattere diverso si può indovinare la parola d'ordine a tentativi.
function stessaParola(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Quando un servizio di notifiche rifiuta, il motivo lo scrive nel CORPO
// della risposta: Apple risponde {"reason":"BadJwtToken"}, Google un testo
// simile. Senza leggerlo resta soltanto "invio fallito", che non dice niente
// e rende il guasto invisibile — è costato un giro di diagnosi il 01/12/2026.
async function motivoLeggibile(e: unknown, risposta?: Response): Promise<string> {
  if (!risposta) return String(e).slice(0, 150);
  let dettaglio = '';
  try {
    const corpo = (await risposta.text()).slice(0, 300);
    try {
      // Apple e Google mettono il motivo in un campo preciso: si prende
      // quello, non tutto il corpo, per non riversare nella risposta roba
      // che non abbiamo previsto.
      const j = JSON.parse(corpo);
      dettaglio = String(j.reason ?? j.error?.message ?? j.error ?? '');
    } catch {
      dettaglio = corpo;        // non era JSON: vale il testo, troncato
    }
  } catch {
    // corpo già consumato: resta comunque lo stato, che è il grosso
  }
  dettaglio = dettaglio.slice(0, 120);
  return risposta.status + ' ' + risposta.statusText + (dettaglio ? ' — ' + dettaglio : '');
}

// La chiave pubblica che questa funzione sta usando, scritta nella stessa
// forma in cui sta in js/config.js, così le due si confrontano a occhio.
// È pubblica per sua natura; la privata non esce di qui.
function chiavePubblicaInUso(): string {
  try {
    const jwk = JSON.parse(VAPID_KEYS ?? '{}').publicKey;
    if (!jwk?.x || !jwk?.y) return '(VAPID_KEYS non ha publicKey con x e y)';
    const byte = (b64url: string) => {
      const p = b64url.replace(/-/g, '+').replace(/_/g, '/');
      const pieno = p + '='.repeat((4 - (p.length % 4)) % 4);
      return Uint8Array.from(atob(pieno), (c) => c.charCodeAt(0));
    };
    const punto = new Uint8Array(65);
    punto[0] = 4;                       // punto in forma non compressa
    punto.set(byte(jwk.x), 1);
    punto.set(byte(jwk.y), 33);
    return btoa(String.fromCharCode(...punto))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    // Senza il testo dell'eccezione, apposta: JSON.parse ricopia nel proprio
    // messaggio un pezzo di quello che stava leggendo, e quello che sta
    // leggendo qui è il segreto con dentro la chiave privata.
    return '(VAPID_KEYS illeggibile: non è un JSON valido)';
  }
}

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  // la chiave di servizio: serve a leggere i telefoni di tutti, non solo i propri
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

let server: webpush.ApplicationServer | null = null;
async function applicationServer() {
  if (server) return server;
  if (!VAPID_KEYS) throw new Error('Manca il segreto VAPID_KEYS');
  server = await webpush.ApplicationServer.new({
    contactInformation: VAPID_SUBJECT,
    vapidKeys: await webpush.importVapidKeys(JSON.parse(VAPID_KEYS)),
  });
  return server;
}

Deno.serve(async (req) => {
  try {
    // Chi bussa deve conoscere la parola d'ordine: questa funzione sta su un
    // indirizzo pubblico, e senza controllo chiunque potrebbe far squillare
    // i telefoni di casa.
    if (!WEBHOOK_SECRET) {
      console.error('Manca il segreto WEBHOOK_SECRET: la funzione rifiuta tutto');
      return new Response(JSON.stringify({ errore: 'non configurata' }), { status: 500 });
    }
    if (!stessaParola(req.headers.get('x-webhook-secret') ?? '', WEBHOOK_SECRET)) {
      return new Response(JSON.stringify({ errore: 'non autorizzato' }), { status: 403 });
    }

    const evento = await req.json();
    const riga = evento?.record;
    if (!riga?.id) {
      return new Response(JSON.stringify({ saltato: 'evento senza riga' }), { status: 200 });
    }

    // Cosa scrivere nella notifica
    const { data: dettagli, error: errDett } = await db
      .rpc('dettaglio_richiesta', { p_item_id: riga.id });
    if (errDett) throw errDett;
    const d = dettagli?.[0];
    if (!d) {
      return new Response(JSON.stringify({ saltato: 'riga non trovata' }), { status: 200 });
    }

    // Tutti i telefoni tranne quelli di chi ha scritto
    let query = db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
    if (d.chi_id) query = query.neq('user_id', d.chi_id);
    const { data: telefoni, error: errTel } = await query;
    if (errTel) throw errTel;
    if (!telefoni?.length) {
      return new Response(JSON.stringify({ inviate: 0, motivo: 'nessun telefono registrato' }), { status: 200 });
    }

    const appServer = await applicationServer();
    const messaggio = JSON.stringify({
      titolo: d.chi + ' ha aggiunto un prodotto',
      testo: d.commento ? d.prodotto + ' — ' + d.commento : d.prodotto,
      quante: Number(d.quante ?? 0),
    });

    let inviate = 0;
    let scartati = 0;
    const scaduti: number[] = [];
    const errori: string[] = [];

    await Promise.all(telefoni.map(async (t) => {
      if (!recapitoAmmesso(t.endpoint)) {
        console.error('recapito non ammesso, saltato:', t.id);
        scartati++;
        return;
      }
      try {
        const sub = appServer.subscribe({
          endpoint: t.endpoint,
          keys: { p256dh: t.p256dh, auth: t.auth },
        });
        await sub.pushTextMessage(messaggio, {});
        inviate++;
        // Si segna l'ultima consegna riuscita: a colpo d'occhio dice se quel
        // telefono ha mai ricevuto qualcosa, o se non ha mai funzionato.
        await db.from('push_subscriptions')
          .update({ last_ok_at: new Date().toISOString() })
          .eq('id', t.id);
      } catch (e) {
        // 404 e 410 vogliono dire che quel telefono non esiste più:
        // l'app è stata disinstallata o le notifiche revocate.
        const risposta = (e as { response?: Response })?.response;
        if (risposta?.status === 404 || risposta?.status === 410) {
          scaduti.push(t.id);
          return;
        }
        const motivo = await motivoLeggibile(e, risposta);
        errori.push(motivo);
        console.error('invio fallito', t.id, motivo);
      }
    }));

    // Si fa pulizia, altrimenti la tabella si riempie di indirizzi morti
    if (scaduti.length) {
      await db.from('push_subscriptions').delete().in('id', scaduti);
    }

    const esito: Record<string, unknown> = { inviate, rimossi: scaduti.length, scartati };
    if (errori.length) {
      esito.errori = errori.slice(0, 3);
      // Un rifiuto del servizio di notifiche è quasi sempre una di due cose:
      // la chiave pubblica con cui il telefono si è iscritto non è la coppia
      // della privata che sta qui, oppure il recapito di contatto non va bene.
      // Riportarle permette il confronto con js/config.js senza andare a
      // frugare nei segreti.
      esito.chiave_pubblica_in_uso = chiavePubblicaInUso();
      esito.contatto_in_uso = VAPID_SUBJECT;
      if (!recapitoValido(VAPID_SUBJECT)) {
        esito.attenzione = 'VAPID_SUBJECT non è un recapito valido: ci vuole ' +
          'mailto:casella@dominio.it oppure un indirizzo https, senza spazi.';
      }
    }

    return new Response(JSON.stringify(esito), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ errore: String(e) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
