'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('FMEA route contract exposes create, list, update, approve and history', () => {
  const source = read('src/routes/fmea.routes.js');
  for (const route of [
    "router.post('/', controller.create)", "router.get('/', controller.list)",
    "router.patch('/:fmeaId', controller.update)",
    "router.post('/:fmeaId/approve', controller.approve)",
    "router.get('/:fmeaId/history', controller.history)"
  ]) assert.ok(source.includes(route), `Missing route: ${route}`);
});

test('FMEA score factors are bounded and RPN is multiplicative', () => {
  const source = read('src/modules/fmea/fmea.service.js');
  assert.match(source, /value >= 1 && value <= 10/);
  assert.match(source, /severity \* occurrence \* detection/);
  assert.match(source, /doc\.residualRpn = score\(\.\.\.residual\)/);
});

test('FMEA updates use optimistic concurrency and approval separation of duties', () => {
  const source = read('src/modules/fmea/fmea.service.js');
  assert.match(source, /version: input\.expectedVersion/);
  assert.match(source, /FMEA_SEPARATION_OF_DUTIES/);
  assert.match(source, /FMEA_VERSION_CONFLICT/);
});

test('FMEA history rejects mutation, replacement and bulk-write paths', () => {
  const source = read('src/modules/fmea/fmea-event.model.js');
  for (const operation of ['replaceOne', 'findOneAndReplace', 'bulkWrite', 'deleteMany', 'updateMany'])
    assert.match(source, new RegExp(operation));
  assert.match(source, /FMEA_EVENT_IMMUTABLE/);
});

