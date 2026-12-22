'use strict';
const mongoose = require('mongoose');
const User = require('../identity/user.model');
const Role = require('../identity/role.model');
const Site = require('../organization/site.model');
const AdminAudit = require('./admin-audit.model');

const MODULES = Object.freeze([
  { code: 'dashboard', label: 'داشبورد' },
  { code: 'user_management', label: 'مدیریت کاربران در نسخه دسکتاپ' },
  { code: 'quality_line', label: 'خط کیفیت / ثبت عیب' },
  { code: 'quality_alerts', label: 'هشدارهای کیفیت' },
  { code: 'goods_receiving', label: 'دریافت کالا' },
  { code: 'ncr', label: 'عدم انطباق (NCR)' },
  { code: 'suppliers', label: 'تأمین‌کنندگان' },
  { code: 'supplier_audits', label: 'ممیزی تأمین‌کنندگان' },
  { code: 'fmea', label: 'FMEA' },
  { code: 'apqp', label: 'APQP' },
  { code: 'ppap', label: 'PPAP' },
  { code: 'ecr', label: 'مدیریت تغییر (ECR)' },
  { code: 'warranty', label: 'گارانتی و خدمات پس از فروش' }
]);
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function safeUser(user) {
  return { id: String(user._id), email: user.email, role: user.role, status: user.status,
    organizationId: user.organizationId ? String(user.organizationId) : null,
    siteIds: (user.siteIds || []).map(String),
    moduleAccess: Array.isArray(user.moduleAccess) ? [...user.moduleAccess] : null,
    roleAssignments: (user.roleAssignments || []).map(a => ({
      id: String(a._id), roleId: String(a.roleId?._id || a.roleId),
      roleCode: a.roleId?.code || null, roleName: a.roleId?.name || null,
      scopeType: a.scopeType, organizationId: a.organizationId ? String(a.organizationId) : null,
      siteId: a.siteId ? String(a.siteId) : null, status: a.status
    })) };
}
async function listUsers() {
  const rows = await User.find({ role: { $ne: 'system_admin' } })
    .select('email role status organizationId siteIds moduleAccess roleAssignments createdAt updatedAt')
    .populate('roleAssignments.roleId', 'code name').sort({ createdAt: -1 }).limit(500).lean();
  return rows.map(safeUser);
}
async function listRoles() {
  const roles = await Role.find({ status: 'active' }).select('code name description scopeTypes isSystem')
    .sort({ name: 1 }).lean();
  return roles.map(r => ({ id: String(r._id), code: r.code, name: r.name,
    description: r.description, scopeTypes: r.scopeTypes, isSystem: r.isSystem }));
}
async function updateModules({ userId, moduleAccess, actor, request }) {
  if (!mongoose.isValidObjectId(userId) || !Array.isArray(moduleAccess) ||
      moduleAccess.length > MODULES.length || moduleAccess.some(x => typeof x !== 'string') ||
      new Set(moduleAccess).size !== moduleAccess.length ||
      moduleAccess.some(x => !MODULES.some(m => m.code === x))) throw fail('MODULE_ACCESS_INVALID');
  const target = await User.findById(userId);
  if (!target || target.role === 'system_admin') throw fail('USER_NOT_FOUND', 404);
  const before = target.moduleAccess == null ? null : [...target.moduleAccess];
  const after = [...moduleAccess].sort();
  const session = await mongoose.startSession(); let updated;
  try {
    await session.withTransaction(async () => {
      updated = await User.findOneAndUpdate(
        { _id: target._id, updatedAt: target.updatedAt, role: 'user' },
        { $set: { moduleAccess: after } }, { new: true, runValidators: true, session }
      );
      if (!updated) throw fail('USER_UPDATE_CONFLICT', 409);
      await AdminAudit.create([{ actorId: actor._id, action: 'user.module_access.updated',
        resource: 'user', resourceId: String(target._id), before: { moduleAccess: before },
        after: { moduleAccess: after }, requestId: request.id || null, ipAddress: request.ip || '' }], { session });
    });
  } finally { await session.endSession(); }
  return safeUser(updated);
}
async function replaceRole({ userId, roleId, scopeType, siteId, actor, request }) {
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(roleId)) throw fail('ROLE_ASSIGNMENT_INVALID');
  const target = await User.findById(userId);
  const role = await Role.findOne({ _id: roleId, status: 'active' });
  if (!target || target.role === 'system_admin' || !role) throw fail('USER_OR_ROLE_NOT_FOUND', 404);
  if (!['global', 'organization', 'site'].includes(scopeType) || !role.scopeTypes.includes(scopeType))
    throw fail('ROLE_SCOPE_UNSUPPORTED');
  if (scopeType === 'global') throw fail('GLOBAL_ROLE_FORBIDDEN', 403);
  let scopedSite = null;
  if (scopeType === 'site') {
    if (!mongoose.isValidObjectId(siteId)) throw fail('SITE_SCOPE_INVALID');
    scopedSite = await Site.findOne({ _id: siteId, organizationId: target.organizationId, status: 'active' }).select('_id');
    if (!scopedSite || !(target.siteIds || []).some(x => String(x) === String(siteId))) throw fail('SITE_SCOPE_INVALID');
  }
  const before = (target.roleAssignments || []).map(a => ({
    roleId: String(a.roleId), scopeType: a.scopeType, organizationId: a.organizationId ? String(a.organizationId) : null,
    siteId: a.siteId ? String(a.siteId) : null, status: a.status
  }));
  const assignment = { roleId: role._id, scopeType, organizationId: target.organizationId,
    siteId: scopedSite?._id || null, status: 'active', grantedBy: actor._id, grantedAt: new Date() };
  // Revoke only the active assignment at the exact same scope; preserve assignments
  // for other sites and organization scopes so a local role change cannot erase them.
  const nextAssignments = (target.roleAssignments || []).map(existing => {
    const sameScope = existing.status === 'active' && existing.scopeType === scopeType &&
      String(existing.organizationId || '') === String(target.organizationId || '') &&
      (scopeType !== 'site' || String(existing.siteId || '') === String(scopedSite?._id || ''));
    return sameScope ? { ...existing.toObject?.() || existing, status: 'revoked' } : existing;
  });
  nextAssignments.push(assignment);
  const session = await mongoose.startSession(); let updated;
  try {
    await session.withTransaction(async () => {
      updated = await User.findOneAndUpdate(
        { _id: target._id, updatedAt: target.updatedAt, role: 'user' },
        { $set: { roleAssignments: nextAssignments } }, { new: true, runValidators: true, session }
      ).populate('roleAssignments.roleId', 'code name');
      if (!updated) throw fail('USER_UPDATE_CONFLICT', 409);
      await AdminAudit.create([{ actorId: actor._id, action: 'user.role.updated', resource: 'user',
        resourceId: String(target._id), before: { roleAssignments: before },
        after: { roleAssignments: [{ roleId: String(role._id), roleCode: role.code, scopeType,
          organizationId: String(target.organizationId), siteId: scopedSite ? String(scopedSite._id) : null }] },
        requestId: request.id || null, ipAddress: request.ip || '' }], { session });
    });
  } finally { await session.endSession(); }
  return safeUser(updated);
}
module.exports = { MODULES, listUsers, listRoles, updateModules, replaceRole };
