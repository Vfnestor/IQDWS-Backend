'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
function policy() {
  const target = path.join(root, 'src/modules/identity/policy.engine.js');
  delete require.cache[require.resolve(target)];
  const original = Module._load;
  Module._load = function(request, parent, isMain) {
    if (parent?.filename === target && request === './role.model') return {};
    return original.call(this, request, parent, isMain);
  };
  try { return require(target); } finally { Module._load = original; }
}
test('new Phase 11 modules require explicit module grants', () => {
  const { moduleAllowed } = policy();
  assert.equal(moduleAllowed({ moduleAccess: ['workforce'] }, 'workforce'), true);
  assert.equal(moduleAllowed({ moduleAccess: ['continuous_improvement'] }, 'continuous_improvement'), true);
  assert.equal(moduleAllowed({ moduleAccess: [] }, 'workforce'), false);
  assert.equal(moduleAllowed({ moduleAccess: ['dashboard'] }, 'continuous_improvement'), false);
});
test('PPAP and ECR stay within the combined APQP module boundary', () => {
  const { moduleAllowed } = policy();
  for (const resource of ['apqp', 'ppap', 'ecr']) {
    assert.equal(moduleAllowed({ moduleAccess: ['apqp'] }, resource), true);
    assert.equal(moduleAllowed({ moduleAccess: ['ppap'] }, resource), false);
  }
});
test('malformed explicit module access fails closed while legacy null remains compatible', () => {
  const { moduleAllowed } = policy();
  assert.equal(moduleAllowed({ moduleAccess: null }, 'workforce'), true);
  assert.equal(moduleAllowed({ moduleAccess: 'workforce' }, 'workforce'), false);
  assert.equal(moduleAllowed({ moduleAccess: {} }, 'workforce'), false);
});
test('CI workflow service contains optimistic concurrency and separation of duties guards', () => {
  const source = require('node:fs').readFileSync(path.join(root, 'src/modules/continuous-improvement/ci.service.js'), 'utf8');
  assert.match(source, /version: input\.expectedVersion/);
  assert.match(source, /CI_SEPARATION_OF_DUTIES/);
  assert.match(source, /CI_START_REQUIRES_APPROVAL/);
});
test('workforce service records competency, training and effectiveness events', () => {
  const source = require('node:fs').readFileSync(path.join(root, 'src/modules/workforce/workforce.service.js'), 'utf8');
  for (const token of ['competency.added', 'training.recorded', 'training.assessed', 'WORKFORCE_VERSION_CONFLICT']) {
    assert.ok(source.includes(token), `missing ${token}`);
  }
});
