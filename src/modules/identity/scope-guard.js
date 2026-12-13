'use strict';

function sameId(left, right) {
  return left != null && right != null && String(left) === String(right);
}

function activeAssignments(actor) {
  return (actor?.roleAssignments || []).filter(item => item && item.status === 'active');
}

function canManageOrganization(actor, organizationId) {
  if (!actor || !organizationId) return false;
  if (actor.role === 'system_admin') return true;
  return activeAssignments(actor).some(item =>
    item.scopeType === 'global' ||
    (item.scopeType === 'organization' && sameId(item.organizationId, organizationId))
  );
}

function canManageSite(actor, organizationId, siteId) {
  if (!actor || !organizationId || !siteId) return false;
  if (actor.role === 'system_admin') return true;
  return activeAssignments(actor).some(item =>
    item.scopeType === 'global' ||
    (item.scopeType === 'organization' && sameId(item.organizationId, organizationId)) ||
    (item.scopeType === 'site' && sameId(item.organizationId, organizationId) && sameId(item.siteId, siteId))
  );
}

function assertCanManageOrganization(actor, organizationId) {
  if (!canManageOrganization(actor, organizationId)) {
    throw Object.assign(new Error('SCOPE_FORBIDDEN'), { status: 403, code: 'SCOPE_FORBIDDEN' });
  }
}

function assertCanManageSite(actor, organizationId, siteId) {
  if (!canManageSite(actor, organizationId, siteId)) {
    throw Object.assign(new Error('SCOPE_FORBIDDEN'), { status: 403, code: 'SCOPE_FORBIDDEN' });
  }
}

function assertCanGrantRole(actor, target, role, scopeType, inputOrganizationId) {
  if (actor?.role === 'system_admin') return;
  if (!actor || !target || String(actor._id) === String(target._id) || role?.code === 'org_admin' || role?.code === 'system_admin') {
    throw Object.assign(new Error('ROLE_ESCALATION_FORBIDDEN'), { status: 403, code: 'ROLE_ESCALATION_FORBIDDEN' });
  }
  if (scopeType === 'global') {
    throw Object.assign(new Error('GLOBAL_ROLE_FORBIDDEN'), { status: 403, code: 'GLOBAL_ROLE_FORBIDDEN' });
  }
  if (!sameId(target.organizationId, inputOrganizationId)) {
    throw Object.assign(new Error('ROLE_SCOPE_MISMATCH'), { status: 403, code: 'ROLE_SCOPE_MISMATCH' });
  }
  if (scopeType === 'organization') assertCanManageOrganization(actor, target.organizationId);
}

function assertCanDisableLastSystemAdmin(target, activeAdminCount) {
  if (target?.role === 'system_admin' && target.status === 'active' && activeAdminCount <= 1) {
    throw Object.assign(new Error('LAST_SYSTEM_ADMIN_PROTECTED'), { status: 409, code: 'LAST_SYSTEM_ADMIN_PROTECTED' });
  }
}

module.exports = {
  sameId,
  canManageOrganization,
  canManageSite,
  assertCanManageOrganization,
  assertCanManageSite,
  assertCanGrantRole,
  assertCanDisableLastSystemAdmin
};
