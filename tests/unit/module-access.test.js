'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
// Policy helpers are pure; stub the database-backed Role model so this suite
// does not require MongoDB/Mongoose just to test authorization predicates.
const roleModelPath = require.resolve('../../src/modules/identity/role.model');
require.cache[roleModelPath] = { id: roleModelPath, filename: roleModelPath, loaded: true, exports: {} };
const { moduleAllowed, scopeMatches, hasPermission } = require('../../src/modules/identity/policy.engine');

test('explicit module grants fail closed for absent modules', () => {
  const principal = { moduleAccess: ['quality_line'] };
  assert.equal(moduleAllowed(principal, 'defects'), true);
  assert.equal(moduleAllowed(principal, 'quality_alerts'), false);
  assert.equal(moduleAllowed(principal, 'goods_receiving'), false);
  assert.equal(moduleAllowed(principal, 'warranty'), false);
});

test('empty explicit module grants deny every mapped and unknown module', () => {
  const principal = { moduleAccess: [] };
  assert.equal(moduleAllowed(principal, 'dashboard'), false);
  assert.equal(moduleAllowed(principal, 'not_registered'), false);
});

test('legacy null module grants retain role-based compatibility', () => {
  assert.equal(moduleAllowed({ moduleAccess: null }, 'quality_alerts'), true);
  assert.equal(moduleAllowed({ moduleAccess: undefined }, 'goods_receiving'), true);
});

test('site role assignments do not cross site boundaries', () => {
  const assignment = { status: 'active', scopeType: 'site', organizationId: 'org-1', siteId: 'site-1' };
  assert.equal(scopeMatches(assignment, { organizationId: 'org-1', siteId: 'site-1' }), true);
  assert.equal(scopeMatches(assignment, { organizationId: 'org-1', siteId: 'site-2' }), false);
  assert.equal(scopeMatches({ ...assignment, status: 'revoked' }, { organizationId: 'org-1', siteId: 'site-1' }), false);
});

test('permission matching is exact by resource and action', () => {
  assert.equal(hasPermission(['warranty:read'], 'warranty', 'read'), true);
  assert.equal(hasPermission(['warranty:read'], 'warranty', 'complete_repair'), false);
});

test('the combined APQP, PPAP and ECR Desktop area is gated by the apqp module grant', () => {
  assert.equal(moduleAllowed({ moduleAccess: ['apqp'] }, 'apqp'), true);
  assert.equal(moduleAllowed({ moduleAccess: ['ppap'] }, 'apqp'), false);
  assert.equal(moduleAllowed({ moduleAccess: ['ecr'] }, 'apqp'), false);
});
