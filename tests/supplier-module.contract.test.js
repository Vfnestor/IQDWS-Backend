'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

// Load the real, pure policy helpers while stubbing only the unused Role model.
function loadPolicyHelpers() {
  const target = path.join(root, 'src/modules/identity/policy.engine.js');
  delete require.cache[require.resolve(target)];
  const originalLoad = Module._load;
  Module._load = function(request, parent, isMain) {
    if (parent?.filename === target && request === './role.model') return {};
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require(target); }
  finally { Module._load = originalLoad; }
}

test('supplier routes expose CRUD and supplier audit lifecycle endpoints', () => {
  const s = read('src/routes/supplier.routes.js');
  for (const route of [
    "r.post('/',c.create)", "r.get('/',c.list)", "r.patch('/:supplierId',c.update)",
    "r.post('/audits',c.createAudit)", "r.get('/audits',c.listAudits)",
    "r.patch('/audits/:auditId',c.updateAudit)", "r.post('/audits/:auditId/approve',c.approveAudit)",
    "r.get('/audits/:auditId/history',c.auditHistory)"
  ]) assert.ok(s.includes(route), `missing ${route}`);
});

test('standard_user has no supplier or supplier-audit permission by default', () => {
  const s = read('src/modules/suppliers/supplier-permissions.seed.js');
  assert.match(s, /standard_user:\s*\[\]/);
});

test('scope policy allows only matching global, organization and site assignments', () => {
  const { scopeMatches } = loadPolicyHelpers();
  assert.equal(scopeMatches({ scopeType: 'global', status: 'active' }, {}), true);
  assert.equal(scopeMatches({ scopeType: 'organization', organizationId: 'org-A', status: 'active' }, { organizationId: 'org-A' }), true);
  assert.equal(scopeMatches({ scopeType: 'organization', organizationId: 'org-A', status: 'active' }, { organizationId: 'org-B' }), false);
  assert.equal(scopeMatches({ scopeType: 'site', organizationId: 'org-A', siteId: 'site-1', status: 'active' }, { organizationId: 'org-A', siteId: 'site-1' }), true);
  assert.equal(scopeMatches({ scopeType: 'site', organizationId: 'org-A', siteId: 'site-1', status: 'active' }, { organizationId: 'org-A', siteId: 'site-2' }), false);
  assert.equal(scopeMatches({ scopeType: 'global', status: 'revoked' }, {}), false);
});

test('permission matching is exact and case-normalized', () => {
  const { hasPermission } = loadPolicyHelpers();
  assert.equal(hasPermission(['supplier_audits:read'], 'SUPPLIER_AUDITS', 'READ'), true);
  assert.equal(hasPermission(['supplier_audits:update'], 'supplier_audits', 'read'), false);
  assert.equal(hasPermission(['suppliers:read'], 'supplier_audits', 'read'), false);
});

test('audit service enforces positive optimistic versions and separation of duties', () => {
  const s = read('src/modules/suppliers/supplier-audit.service.js');
  assert.match(s, /Number\.isInteger\(x\?\.expectedVersion\)\s*\|\|\s*x\.expectedVersion<1/);
  assert.match(s, /SUPPLIER_AUDIT_SEPARATION_OF_DUTIES/);
  assert.match(s, /version:x\.expectedVersion/);
});

test('audit event model is immutable and unique per aggregate version', () => {
  const s = read('src/modules/suppliers/supplier-audit-event.model.js');
  assert.match(s, /unique\s*:\s*true/);
  assert.match(s, /SUPPLIER_AUDIT_EVENT_IMMUTABLE/);
});
