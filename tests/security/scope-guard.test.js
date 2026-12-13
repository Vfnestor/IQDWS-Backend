'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  canManageOrganization,
  canManageSite,
  assertCanManageSite,
  assertCanGrantRole,
  assertCanDisableLastSystemAdmin
} = require('../../src/modules/identity/scope-guard');

const siteActor = {
  role: 'user',
  roleAssignments: [{ scopeType: 'site', organizationId: 'org-a', siteId: 'site-a', status: 'active' }]
};

test('site manager can manage only the explicitly assigned site', () => {
  assert.equal(canManageSite(siteActor, 'org-a', 'site-a'), true);
  assert.equal(canManageSite(siteActor, 'org-a', 'site-b'), false);
  assert.equal(canManageSite(siteActor, 'org-b', 'site-a'), false);
});

test('site manager cannot obtain organization-wide management scope', () => {
  assert.equal(canManageOrganization(siteActor, 'org-a'), false);
});

test('organization manager can manage all sites in its own organization', () => {
  const actor = { role: 'user', roleAssignments: [{ scopeType: 'organization', organizationId: 'org-a', status: 'active' }] };
  assert.equal(canManageOrganization(actor, 'org-a'), true);
  assert.equal(canManageSite(actor, 'org-a', 'site-z'), true);
  assert.equal(canManageSite(actor, 'org-b', 'site-z'), false);
});

test('global/system administrator scope is accepted; revoked grants are ignored', () => {
  assert.equal(canManageSite({ role: 'system_admin' }, 'org-x', 'site-x'), true);
  assert.equal(canManageSite({ role: 'user', roleAssignments: [{ scopeType: 'global', status: 'active' }] }, 'org-x', 'site-x'), true);
  assert.equal(canManageSite({ role: 'user', roleAssignments: [{ scopeType: 'site', organizationId: 'org-a', siteId: 'site-a', status: 'revoked' }] }, 'org-a', 'site-a'), false);
});

test('assertion rejects cross-site access with a 403 scope error', () => {
  assert.throws(() => assertCanManageSite(siteActor, 'org-a', 'site-b'), error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403);
});

test('last active system administrator cannot be disabled', () => {
  assert.throws(() => assertCanDisableLastSystemAdmin({ role: 'system_admin', status: 'active' }, 1), error => error.code === 'LAST_SYSTEM_ADMIN_PROTECTED' && error.status === 409);
});

test('one of multiple active system administrators may be disabled', () => {
  assert.doesNotThrow(() => assertCanDisableLastSystemAdmin({ role: 'system_admin', status: 'active' }, 2));
});

test('non-admin targets are not subject to the system-admin invariant', () => {
  assert.doesNotThrow(() => assertCanDisableLastSystemAdmin({ role: 'user', status: 'active' }, 0));
});


test('site manager cannot grant an organization-wide role', () => {
  const target = { _id: 'user-b', organizationId: 'org-a' };
  const role = { code: 'quality_manager' };
  assert.throws(() => assertCanGrantRole(siteActor, target, role, 'organization', 'org-a'), error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403);
});

test('site manager cannot grant a role to a target in another organization', () => {
  const target = { _id: 'user-b', organizationId: 'org-b' };
  assert.throws(() => assertCanGrantRole(siteActor, target, { code: 'auditor' }, 'site', 'org-a'), error => error.code === 'ROLE_SCOPE_MISMATCH' && error.status === 403);
});

test('site manager cannot grant elevated organization-admin or global roles', () => {
  const target = { _id: 'user-b', organizationId: 'org-a' };
  assert.throws(() => assertCanGrantRole(siteActor, target, { code: 'org_admin' }, 'organization', 'org-a'), error => error.code === 'ROLE_ESCALATION_FORBIDDEN');
  assert.throws(() => assertCanGrantRole(siteActor, target, { code: 'auditor' }, 'global', 'org-a'), error => error.code === 'GLOBAL_ROLE_FORBIDDEN');
});
