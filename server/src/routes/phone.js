import { cancelPairing, phoneEnabled, phoneState, removePhone, startPairing } from '../phone/link.js';

// Settings → Phone: phones that use this computer's Daydeck through the relay.
// Without DAYDECK_PHONE=1 only `{ enabled: false }`.
export default async function (app) {
  app.get('/api/phone', (req, reply) => {
    reply.header('Cache-Control', 'no-store'); // the pairing code
    return phoneState();
  });
  if (!phoneEnabled()) return;

  app.post('/api/phone/pairing', (req, reply) => {
    const r = startPairing();
    return r.error ? reply.code(400).send(r) : phoneState();
  });
  app.delete('/api/phone/pairing', () => {
    cancelPairing();
    return phoneState();
  });
  app.delete('/api/phone/phones/:id', (req, reply) => (removePhone(req.params.id) ? phoneState() : reply.code(404).send({ error: 'not found' })));
}
