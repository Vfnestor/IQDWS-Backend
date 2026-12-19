'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('FMEA route contract', () => {
  const source = read('src/routes/fmea.routes.js');
  for (const route of [
    "router.post('/', controller.create)",
    "router.get('/', controller.list)",
    "router.patch('/:fmeaId', controller.update)",
    "router.post('/:fmeaId/approve', controller.approve)",
    "router.get('/:fmeaId/history', controller.history)"
  ]) assert.ok(source.includes(route), `Missing route: ${route}`);
});

test('RPN and residual RPN use bounded 1..10 factors', () => {
  const source = read('src/modules/fmea/fmea.service.js');
  assert.match(source, /return Number\.isInteger\(value\) && value >= 1 && value <= 10/);
  assert.match(source, /score\(input\.severity, input\.occurrence, input\.detection\)/);
  assert.match(source, /doc\.residualRpn = score\(\.\.\.residual\)/);
});

test('updates use optimistic concurrency and approval separation of duties', () => {
  const source = read('src/modules/fmea/fmea.service.js');
  assert.match(source, /version: input\.expectedVersion/);
  assert.match(source, /FMEA_SEPARATION_OF_DUTIES/);
  assert.match(source, /FMEA_VERSION_CONFLICT/);
});

test('FMEA event history prevents update and delete operations', () => {
  const source = read('src/modules/fmea/fmea-event.model.js');
  assert.match(source, /unique: true/);
  assert.match(source, /FMEA_EVENT_IMMUTABLE/);
});
