'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hasActiveEquivalentAssignment } = require('../../src/modules/identity/role-assignment');

test('duplicate active role assignment in the same scope is detected', () => {
  const existing = [{ roleId: 'role-1', scopeType: 'site', organizationId: 'org-1', siteId: 'site-1', status: 'active' }];
  assert.equal(hasActiveEquivalentAssignment(existing, {
    roleId: 'role-1', scopeType: 'site', organizationId: 'org-1', siteId: 'site-1'
  }), true);
});

test('same role at another site is not a duplicate', () => {
  const existing = [{ roleId: 'role-1', scopeType: 'site', organizationId: 'org-1', siteId: 'site-1', status: 'active' }];
  assert.equal(hasActiveEquivalentAssignment(existing, {
    roleId: 'role-1', scopeType: 'site', organizationId: 'org-1', siteId: 'site-2'
  }), false);
});

test('revoked assignment does not block a new grant', () => {
  const existing = [{ roleId: 'role-1', scopeType: 'organization', organizationId: 'org-1', siteId: null, status: 'revoked' }];
  assert.equal(hasActiveEquivalentAssignment(existing, {
    roleId: 'role-1', scopeType: 'organization', organizationId: 'org-1', siteId: null
  }), false);
});
