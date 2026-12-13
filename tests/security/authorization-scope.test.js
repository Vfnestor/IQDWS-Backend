'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scopeMatches, hasPermission } = require('../../src/modules/identity/policy.engine');

test('global assignment matches any organization and site context', () => {
  assert.equal(scopeMatches({ scopeType: 'global', status: 'active' }, {
    organizationId: 'org-a', siteId: 'site-a'
  }), true);
});

test('organization assignment cannot cross tenant boundary', () => {
  const assignment = { scopeType: 'organization', organizationId: 'org-a', status: 'active' };
  assert.equal(scopeMatches(assignment, { organizationId: 'org-a' }), true);
  assert.equal(scopeMatches(assignment, { organizationId: 'org-b' }), false);
});

test('site assignment is restricted to its site and organization', () => {
  const assignment = { scopeType: 'site', organizationId: 'org-a', siteId: 'site-a', status: 'active' };
  assert.equal(scopeMatches(assignment, { organizationId: 'org-a', siteId: 'site-a' }), true);
  assert.equal(scopeMatches(assignment, { organizationId: 'org-a', siteId: 'site-b' }), false);
  assert.equal(scopeMatches(assignment, { organizationId: 'org-b', siteId: 'site-a' }), false);
});

test('revoked or unknown scope assignments are denied', () => {
  assert.equal(scopeMatches({ scopeType: 'global', status: 'revoked' }, {}), false);
  assert.equal(scopeMatches({ scopeType: 'unknown', status: 'active' }, {}), false);
});

test('permission matching requires exact resource and action', () => {
  assert.equal(hasPermission(['users:read', 'users:create'], 'users', 'read'), true);
  assert.equal(hasPermission(['users:read'], 'users', 'delete'), false);
  assert.equal(hasPermission(['users:read'], 'organizations', 'read'), false);
});
