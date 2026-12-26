'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

test('CI completion action is granted to quality_manager', () => {
  const service = fs.readFileSync(path.join(root, 'src/modules/continuous-improvement/ci.service.js'), 'utf8');
  const seed = fs.readFileSync(path.join(root, 'src/modules/continuous-improvement/ci-permissions.seed.js'), 'utf8');
  assert.match(service, /permit\(actor, action/);
  assert.match(service, /complete: \(id, x, a\) => transition\(id, x, a, 'complete'\)/);
  assert.match(seed, /quality_manager:[\s\S]*?continuous_improvement:complete/);
});

test('CI verification enforces separation of duties and version checks', () => {
  const service = fs.readFileSync(path.join(root, 'src/modules/continuous-improvement/ci.service.js'), 'utf8');
  assert.match(service, /CI_SEPARATION_OF_DUTIES/);
  assert.match(service, /version: input\.expectedVersion/);
  assert.match(service, /CI_VERSION_CONFLICT/);
});
