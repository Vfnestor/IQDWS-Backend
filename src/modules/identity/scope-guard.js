'use strict';

function sameId(left, right) {
  return left != null && right != null && String(left) === String(right);
}

function forbidden() {
  return Object.assign(new Error('SCOPE_FORBIDDEN'), {
    status: 403,
    code: 'SCOPE_FORBIDDEN'
  });
}

function canManageOrganization(actor, organizationId) {
  if (!actor || !organizationId) return false;
  if (actor.role === 'system_admin') return true;
  return (actor.roleAssignments || []).some(assignment =>
    assignment.status === 'active' &&
    (assignment.scopeType === 'global' ||
      (assignment.scopeType === 'organization' && sameId(assignment.organizationId, organizationId)))
  );
}

function canManageSite(actor, organizationId, siteId) {
  if (!actor || !organizationId || !siteId) return false;
  if (actor.role === 'system_admin') return true;
  return (actor.roleAssignments || []).some(assignment => {
    if (assignment.status !== 'active') return false;
    if (assignment.scopeType === 'global') return true;
    if (!sameId(assignment.organizationId, organizationId)) return false;
    return assignment.scopeType === 'organization' ||
      (assignment.scopeType === 'site' && sameId(assignment.siteId, siteId));
  });
}

function assertCanManageOrganization(actor, organizationId) {
  if (!canManageOrganization(actor, organizationId)) throw forbidden();
}

function assertCanManageSite(actor, organizationId, siteId) {
  if (!canManageSite(actor, organizationId, siteId)) throw forbidden();
}

module.exports = {
  canManageOrganization,
  canManageSite,
  assertCanManageOrganization,
  assertCanManageSite
};
