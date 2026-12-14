'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertCanManageOrganization } = require('../../src/modules/identity/scope-guard');

const siteOnlyActor = {
  role: 'user',
  roleAssignments: [{ scopeType: 'site', organizationId: 'org-a', siteId: 'site-a', status: 'active' }]
};

const organizationActor = {
  role: 'user',
  roleAssignments: [{ scopeType: 'organization', organizationId: 'org-a', status: 'active' }]
};

test('site-scoped actor cannot create a Site in the same organization', () => {
  assert.throws(
    () => assertCanManageOrganization(siteOnlyActor, 'org-a'),
    error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403
  );
});

test('site-scoped actor cannot create a Site in another organization', () => {
  assert.throws(
    () => assertCanManageOrganization(siteOnlyActor, 'org-b'),
    error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403
  );
});

test('organization-scoped actor can create a Site only in its organization', () => {
  assert.doesNotThrow(() => assertCanManageOrganization(organizationActor, 'org-a'));
  assert.throws(
    () => assertCanManageOrganization(organizationActor, 'org-b'),
    error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403
  );
});

test('system administrator can create a Site in an active organization', () => {
  assert.doesNotThrow(() => assertCanManageOrganization({ role: 'system_admin' }, 'org-a'));
});

test('missing actor fails closed', () => {
  assert.throws(
    () => assertCanManageOrganization(undefined, 'org-a'),
    error => error.code === 'SCOPE_FORBIDDEN' && error.status === 403
  );
});
