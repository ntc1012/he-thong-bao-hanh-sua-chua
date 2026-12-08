import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createGateway } from './server.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('gateway forwards readiness and handles an offline customer service', async t => {
  const customer = http.createServer((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404);
    res.end(JSON.stringify({ service: 'customer', status: 'ready' }));
  });
  const gateway = createGateway(await listen(customer));
  t.after(() => { gateway.close(); customer.close(); });
  const base = await listen(gateway);
  const ready = await fetch(base + '/api/customers/health');
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { service: 'customer', status: 'ready' });
  assert.equal((await fetch(base + '/api/unknown')).status, 404);
  customer.close();
  customer.closeAllConnections();
  assert.equal((await fetch(base + '/api/customers/health')).status, 503);
});

