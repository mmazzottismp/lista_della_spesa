// Funzione "notifica-lista" — da creare in Supabase: Edge Functions → Deploy
// a new function → Via Editor, nome "notifica-lista", e incollare qui dentro.
//
// La chiama un webhook del database ogni volta che qualcuno aggiunge una riga
// alla lista della spesa. Lei spedisce la notifica a tutti i telefoni di
// famiglia registrati, TRANNE quello di chi ha appena scritto: avvisare
// qualcuno di una cosa che ha appena fatto lui è solo fastidio.
//
// Due segreti da impostare in Edge Functions → Secrets:
//   VAPID_KEYS     il JSON con le due chiavi (una riga sola)
//   VAPID_SUBJECT  un indirizzo di contatto, es. mailto:tuo@indirizzo.it

import * as webpush from 'jsr:@negrel/webpush@^0.5.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const VAPID_KEYS = Deno.env.get('VAPID_KEYS');
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:famiglia@example.com';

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
    const scaduti: number[] = [];

    await Promise.all(telefoni.map(async (t) => {
      try {
        const sub = appServer.subscribe({
          endpoint: t.endpoint,
          keys: { p256dh: t.p256dh, auth: t.auth },
        });
        await sub.pushTextMessage(messaggio, {});
        inviate++;
      } catch (e) {
        // 404 e 410 vogliono dire che quel telefono non esiste più:
        // l'app è stata disinstallata o le notifiche revocate.
        const stato = (e as { response?: { status?: number } })?.response?.status;
        if (stato === 404 || stato === 410) scaduti.push(t.id);
        else console.error('invio fallito', t.id, e);
      }
    }));

    // Si fa pulizia, altrimenti la tabella si riempie di indirizzi morti
    if (scaduti.length) {
      await db.from('push_subscriptions').delete().in('id', scaduti);
    }

    return new Response(JSON.stringify({ inviate, rimossi: scaduti.length }), {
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
