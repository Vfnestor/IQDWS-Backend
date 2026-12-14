'use strict';
const mongoose = require('mongoose');
const { User, Session } = require('../../models/identity.models');
const Organization = require('../organization/organization.model');
const Site = require('../organization/site.model');
const Role = require('../identity/role.model');
const Permission = require('../identity/permission.model');
const KpiDefinition = require('./kpi-definition.model');
const KpiObservation = require('./observation.model');
const AdminAudit = require('../administration/admin-audit.model');
const calculationService = require('./calculation.service');
const MAX_RANGE_MS = 366 * 86400000;
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function validateDateRange(from, to, now = new Date()) {
  const end = to ? new Date(to) : new Date(now);
  const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86400000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end || end.getTime() - start.getTime() > MAX_RANGE_MS) throw fail('DASHBOARD_DATE_RANGE_INVALID');
  return { start, end };
}
async function ensureDashboardReadPermission() {
  const permission = await Permission.findOneAndUpdate({ resource: 'dashboard', action: 'read' },
    { $setOnInsert: { resource: 'dashboard', action: 'read', description: 'read dashboard metrics within assigned scope' } },
    { upsert: true, new: true, setDefaultsOnInsert: true });
  await Role.updateMany({ code: { $in: ['org_admin', 'quality_manager', 'auditor', 'standard_user'] } },
    { $addToSet: { permissions: permission._id } });
}
function permittedAssignments(actor, roles) {
  const allowedRoleIds = new Set(roles.filter(role => role.status === 'active' && (role.permissions || []).some(permission => permission.resource === 'dashboard' && permission.action === 'read')).map(role => String(role._id)));
  return (actor.roleAssignments || []).filter(assignment => assignment.status === 'active' && allowedRoleIds.has(String(assignment.roleId?._id || assignment.roleId)));
}
async function resolveScope(actor, filters) {
  if (!actor?._id) throw fail('UNAUTHENTICATED', 401);
  if (actor.role === 'system_admin') {
    const scope = { global: true, organizationWideIds: null, siteIds: null, allOrganizationIds: null };
    if (filters.organizationId) {
      if (!mongoose.isValidObjectId(filters.organizationId)) throw fail('DASHBOARD_SCOPE_INVALID');
      const org = await Organization.findById(filters.organizationId).select('_id').lean();
      if (!org) throw fail('DASHBOARD_SCOPE_NOT_FOUND', 404);
      scope.organizationWideIds = [org._id]; scope.allOrganizationIds = [org._id]; scope.global = false;
    }
    if (filters.siteId) {
      if (!mongoose.isValidObjectId(filters.siteId)) throw fail('DASHBOARD_SCOPE_INVALID');
      const site = await Site.findById(filters.siteId).select('_id organizationId').lean();
      if (!site || (scope.allOrganizationIds && String(scope.allOrganizationIds[0]) !== String(site.organizationId))) throw fail('DASHBOARD_SCOPE_INVALID');
      scope.siteIds = [site._id]; scope.organizationWideIds = null; scope.allOrganizationIds = [site.organizationId]; scope.global = false;
    }
    return scope;
  }
  const assignments = actor._dashboardAssignments || [];
  if (!assignments.length) throw fail('DASHBOARD_PERMISSION_FORBIDDEN', 403);
  const organizationWideIds = new Set(); const siteIds = new Set(); const allOrganizationIds = new Set();
  for (const assignment of assignments) {
    if (assignment.scopeType === 'organization' && assignment.organizationId) {
      organizationWideIds.add(String(assignment.organizationId)); allOrganizationIds.add(String(assignment.organizationId));
    } else if (assignment.scopeType === 'site' && assignment.organizationId && assignment.siteId) {
      siteIds.add(String(assignment.siteId)); allOrganizationIds.add(String(assignment.organizationId));
    }
  }
  if (!allOrganizationIds.size) throw fail('DASHBOARD_SCOPE_FORBIDDEN', 403);
  if (filters.organizationId && (!mongoose.isValidObjectId(filters.organizationId) || !organizationWideIds.has(String(filters.organizationId)))) throw fail('DASHBOARD_SCOPE_FORBIDDEN', 403);
  if (filters.siteId) {
    if (!mongoose.isValidObjectId(filters.siteId)) throw fail('DASHBOARD_SCOPE_FORBIDDEN', 403);
    if (!siteIds.has(String(filters.siteId))) {
      const site = await Site.findById(filters.siteId).select('organizationId').lean();
      if (!site || !organizationWideIds.has(String(site.organizationId))) throw fail('DASHBOARD_SCOPE_FORBIDDEN', 403);
    }
  }
  const selectedOrgWide = filters.siteId ? [] : (filters.organizationId ? [filters.organizationId] : [...organizationWideIds]);
  let selectedSites = filters.siteId ? [filters.siteId] : [...siteIds];
  let selectedAllOrgs = filters.organizationId ? [filters.organizationId] : [...allOrganizationIds];
  if (filters.organizationId && !filters.siteId && selectedSites.length) selectedSites = await Site.find({ organizationId: filters.organizationId, _id: { $in: selectedSites } }).distinct('_id');
  if (filters.siteId) {
    const site = await Site.findById(filters.siteId).select('organizationId').lean();
    if (!site) throw fail('DASHBOARD_SCOPE_INVALID', 404);
    selectedAllOrgs = [site.organizationId];
  }
  return { global: false, organizationWideIds: selectedOrgWide, siteIds: selectedSites, allOrganizationIds: selectedAllOrgs };
}
async function getOverview({ actor, from, to, organizationId, siteId } = {}) {
  const { start, end } = validateDateRange(from, to);
  if (actor?.role !== 'system_admin') {
    await ensureDashboardReadPermission();
    const activeAssignments = (actor?.roleAssignments || []).filter(a => a.status === 'active');
    const roleIds = [...new Set(activeAssignments.map(a => String(a.roleId?._id || a.roleId)).filter(Boolean))];
    const rolesForActor = roleIds.length ? await Role.find({ _id: { $in: roleIds }, status: 'active' }).populate('permissions', 'resource action').lean() : [];
    actor._dashboardAssignments = permittedAssignments(actor, rolesForActor);
  }
  const scope = await resolveScope(actor, { organizationId, siteId });
  const userQuery = {}; const orgQuery = {}; const siteQuery = {};
  if (!scope.global) {
    const userOr = [];
    if (scope.organizationWideIds?.length) userOr.push({ organizationId: { $in: scope.organizationWideIds } });
    if (scope.siteIds?.length) userOr.push({ siteIds: { $in: scope.siteIds } });
    if (userOr.length) userQuery.$or = userOr;
    if (scope.allOrganizationIds?.length) orgQuery._id = { $in: scope.allOrganizationIds };
    const siteOr = [];
    if (scope.organizationWideIds?.length) siteOr.push({ organizationId: { $in: scope.organizationWideIds } });
    if (scope.siteIds?.length) siteOr.push({ _id: { $in: scope.siteIds } });
    if (siteOr.length) siteQuery.$or = siteOr;
  } else if (organizationId) { userQuery.organizationId = organizationId; orgQuery._id = organizationId; siteQuery.organizationId = organizationId; }
  if (siteId) { userQuery.siteIds = siteId; siteQuery._id = siteId; }
  const roleFilterIds = scope.global ? null : [...new Set((actor._dashboardAssignments || []).map(a => String(a.roleId?._id || a.roleId)))];
  const [users, organizations, sites, roles, activeSessions, definitions, observations] = await Promise.all([
    Promise.all([User.countDocuments(userQuery), User.countDocuments({ ...userQuery, status: 'active' }), User.countDocuments({ ...userQuery, status: 'disabled' }), User.countDocuments({ ...userQuery, createdAt: { $gte: start, $lte: end } })]),
    Promise.all([Organization.countDocuments(orgQuery), Organization.countDocuments({ ...orgQuery, status: 'active' })]),
    Promise.all([Site.countDocuments(siteQuery), Site.countDocuments({ ...siteQuery, status: 'active' })]),
    scope.global ? Promise.all([Role.countDocuments({}), Role.countDocuments({ status: 'active' })]) : Promise.all([Role.countDocuments({ _id: { $in: roleFilterIds }, status: 'active' }), Role.countDocuments({ _id: { $in: roleFilterIds }, status: 'active' })]),
    scope.global ? Session.countDocuments({ revokedAt: null, expiresAt: { $gt: new Date() } }) : Session.countDocuments({ userId: actor._id, revokedAt: null, expiresAt: { $gt: new Date() } }),
    scope.global ? KpiDefinition.find({ status: 'active' }).sort({ code: 1 }).lean() : [],
    KpiObservation.find(scope.global ? { periodEnd: { $gte: start, $lte: end } } : { periodEnd: { $gte: start, $lte: end }, $or: [...(scope.organizationWideIds || []).map(id => ({ scopeType: 'organization', organizationId: id })), ...(scope.siteIds || []).map(id => ({ scopeType: 'site', siteId: id }))] }).sort({ periodEnd: -1 }).limit(50).populate('definitionId', 'code name unit direction version').lean()
  ]);
  const cards = [
    { code: 'users.total', label: 'کل کاربران در محدوده', value: users[0], unit: 'نفر' }, { code: 'users.active', label: 'کاربران فعال', value: users[1], unit: 'نفر' },
    { code: 'organizations.active', label: 'سازمان‌های فعال', value: organizations[1], unit: 'سازمان' }, { code: 'sites.active', label: 'سایت‌های فعال', value: sites[1], unit: 'سایت' },
    { code: 'roles.active', label: 'نقش‌های فعال', value: roles[1], unit: 'نقش' }, { code: 'sessions.active', label: 'نشست‌های معتبر', value: activeSessions, unit: 'نشست' },
    { code: 'users.disabled', label: 'کاربران غیرفعال', value: users[2], unit: 'نفر' }, { code: 'users.created.period', label: 'کاربران ایجادشده در بازه', value: users[3], unit: 'نفر' }
  ];
  const configuredKpis = scope.global ? await Promise.all(definitions.map(async d => { try { return await calculationService.calculate(d.code); } catch (e) { return { code: d.code, name: d.name, unavailable: true, reason: e.code || 'KPI_UNAVAILABLE', definitionVersion: d.version }; } })) : [];
  const recentAudit = scope.global ? await AdminAudit.find({ createdAt: { $gte: start, $lte: end } }).sort({ createdAt: -1, _id: -1 }).limit(8).populate('actorId', 'email').lean() : [];
  return { generatedAt: new Date().toISOString(), period: { from: start.toISOString(), to: end.toISOString() }, freshness: { generatedAt: new Date().toISOString(), source: 'MongoDB primary reads' },
    scope: { type: scope.global ? 'global' : (siteId || !scope.organizationWideIds?.length) ? 'site' : 'organization', organizationIds: scope.allOrganizationIds?.map(String) || [], siteIds: scope.siteIds?.map(String) || [] },
    summary: { users: { total: users[0], active: users[1], disabled: users[2], createdInPeriod: users[3] }, organizations: { total: organizations[0], active: organizations[1] }, sites: { total: sites[0], active: sites[1] }, roles: { total: roles[0], active: roles[1] }, activeSessions }, cards, kpis: configuredKpis,
    observations: observations.map(o => ({ id: String(o._id), code: o.definitionId?.code || 'unknown', name: o.definitionId?.name || 'KPI', value: o.value, unit: o.definitionId?.unit || '', baseline: o.baseline, target: o.target, periodStart: o.periodStart, periodEnd: o.periodEnd, scopeType: o.scopeType, organizationId: o.organizationId ? String(o.organizationId) : null, siteId: o.siteId ? String(o.siteId) : null, sourceRef: o.sourceRef, calculationVersion: o.calculationVersion })),
    recentAudit: recentAudit.map(a => ({ id: String(a._id), actor: a.actorId?.email || 'unknown', action: a.action, resource: a.resource, resourceId: a.resourceId, createdAt: a.createdAt })) };
}
module.exports = { getOverview, resolveScope, validateDateRange, permittedAssignments, ensureDashboardReadPermission, MAX_RANGE_MS };
