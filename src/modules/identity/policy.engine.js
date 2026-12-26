'use strict';
const Role = require('./role.model');
const RESOURCE_MODULE = Object.freeze({
  defects: 'quality_line', ncr: 'ncr',
  quality_alerts: 'quality_alerts', goods_receiving: 'goods_receiving',
  users: 'user_management', organizations: 'user_management', sites: 'user_management',
  suppliers: 'suppliers', supplier_audits: 'supplier_audits',
  fmea: 'fmea', apqp: 'apqp', ppap: 'apqp', ecr: 'apqp',
  warranty: 'warranty', workforce: 'workforce',
  continuous_improvement: 'continuous_improvement',
  dashboard: 'dashboard', kpi: 'dashboard'
});
function sameId(left, right) { return left != null && right != null && String(left) === String(right); }
function scopeMatches(assignment, context = {}) {
  if (!assignment || assignment.status === 'revoked') return false;
  if (assignment.scopeType === 'global') return true;
  if (assignment.scopeType === 'organization') return sameId(assignment.organizationId, context.organizationId);
  if (assignment.scopeType === 'site') return sameId(assignment.siteId, context.siteId) &&
    (context.organizationId == null || sameId(assignment.organizationId, context.organizationId));
  return false;
}
function hasPermission(permissionCodes, resource, action) {
  return permissionCodes.includes(`${String(resource).toLowerCase()}:${String(action).toLowerCase()}`);
}
function moduleAllowed(principal, resource) {
  if (principal.moduleAccess == null) return true; // legacy role-derived access only
  if (!Array.isArray(principal.moduleAccess)) return false;
  const moduleCode = RESOURCE_MODULE[String(resource).toLowerCase()];
  return Boolean(moduleCode && principal.moduleAccess.includes(moduleCode));
}
async function evaluatePrincipal(principal, resource, action, context = {}) {
  if (!principal || principal.status !== 'active') return false;
  if (principal.role === 'system_admin') return true;
  if (!moduleAllowed(principal, resource)) return false;
  const assignments = (principal.roleAssignments || []).filter(item => scopeMatches(item, context));
  if (!assignments.length) return false;
  const roleIds = assignments.map(item => item.roleId).filter(Boolean);
  if (!roleIds.length) return false;
  const roles = await Role.find({ _id: { $in: roleIds }, status: 'active' }).populate('permissions').lean();
  const roleById = new Map(roles.map(role => [String(role._id), role]));
  for (const assignment of assignments) {
    const role = roleById.get(String(assignment.roleId));
    if (!role) continue;
    const codes = (role.permissions || []).map(permission => `${permission.resource}:${permission.action}`);
    if (hasPermission(codes, resource, action)) return true;
  }
  return false;
}
module.exports = { RESOURCE_MODULE, scopeMatches, hasPermission, moduleAllowed, evaluatePrincipal };
