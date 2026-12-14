'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateDateRange, permittedAssignments, MAX_RANGE_MS } = require('../../src/modules/kpi/dashboard.service');
test('dashboard rejects ranges longer than 366 days', () => {
  assert.throws(() => validateDateRange('2024-01-01', '2025-01-02'), { code: 'DASHBOARD_DATE_RANGE_INVALID' });
});
test('dashboard rejects reversed dates', () => {
  assert.throws(() => validateDateRange('2025-02-02', '2025-02-01'), { code: 'DASHBOARD_DATE_RANGE_INVALID' });
});
test('dashboard permits a valid range within the cap', () => {
  const range = validateDateRange('2025-01-01', '2025-02-01');
  assert.ok(range.end >= range.start);
  assert.ok(range.end - range.start <= MAX_RANGE_MS);
});
test('only active assignments with dashboard:read role permission survive', () => {
  const actor = { roleAssignments: [
    { roleId: 'r1', status: 'active' }, { roleId: 'r2', status: 'active' }, { roleId: 'r1', status: 'revoked' }
  ] };
  const roles = [
    { _id: 'r1', status: 'active', permissions: [{ resource: 'dashboard', action: 'read' }] },
    { _id: 'r2', status: 'active', permissions: [{ resource: 'users', action: 'read' }] }
  ];
  assert.deepEqual(permittedAssignments(actor, roles).map(x => x.roleId), ['r1']);
});
