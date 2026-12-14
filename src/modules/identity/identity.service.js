'use strict';

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('./user.model');
const Role = require('./role.model');
const Permission = require('./permission.model');
const Organization = require('../organization/organization.model');
const Site = require('../organization/site.model');
const { Session } = require('../../models/identity.models');
const {
  assertCanManageOrganization,
  assertCanManageSite,
  assertCanGrantRole,
  assertCanDisableLastSystemAdmin
} = require('./scope-guard');

const BUILTIN = {
  org_admin: {
    name: 'Organization Administrator', scopeTypes: ['organization', 'site'],
    permissions: ['users:read', 'users:create', 'users:update', 'users:disable', 'users:enable', 'users:assign_role', 'organizations:read', 'sites:read', 'sites:create']
  },
  quality_manager: { name: 'Quality Manager', scopeTypes: ['organization', 'site'], permissions: ['users:read', 'organizations:read', 'sites:read'] },
  auditor: { name: 'Auditor', scopeTypes: ['organization', 'site'], permissions: ['users:read', 'organizations:read', 'sites:read'] },
  standard_user: { name: 'Standard User', scopeTypes: ['site'], permissions: ['organizations:read', 'sites:read'] }
};

const adminLifecycleLockSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  sequence: { type: Number, default: 0 }
}, { versionKey: false, collection: 'system_invariant_locks' });
const AdminLifecycleLock = mongoose.models.AdminLifecycleLock || mongoose.model('AdminLifecycleLock', adminLifecycleLockSchema);

async function ensureBuiltInAccessControl() {
  const allCodes = [...new Set(Object.values(BUILTIN).flatMap(item => item.permissions))];
  const permissionIds = new Map();
  for (const code of allCodes) {
    const [resource, action] = code.split(':');
    const permission = await Permission.findOneAndUpdate(
      { resource, action },
      { $setOnInsert: { resource, action, description: `${action} ${resource}` } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    permissionIds.set(code, permission._id);
  }
  for (const [code, definition] of Object.entries(BUILTIN)) {
    await Role.findOneAndUpdate(
      { code },
      { $setOnInsert: {
        code, name: definition.name, scopeTypes: definition.scopeTypes,
        permissions: definition.permissions.map(item => permissionIds.get(item)),
        isSystem: true, version: 1, status: 'active'
      } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
}

async function createUser(input, actor) {
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw Object.assign(new Error('INVALID_EMAIL'), { status: 400, code: 'INVALID_EMAIL' });
  if (password.length < 12 || password.length > 128)
    throw Object.assign(new Error('PASSWORD_POLICY'), { status: 400, code: 'PASSWORD_POLICY' });
  if (!input.organizationId || !mongoose.isValidObjectId(input.organizationId))
    throw Object.assign(new Error('ORGANIZATION_REQUIRED'), { status: 400, code: 'ORGANIZATION_REQUIRED' });

  const organization = await Organization.findOne({ _id: input.organizationId, status: 'active' });
  if (!organization) throw Object.assign(new Error('ORGANIZATION_NOT_FOUND'), { status: 404, code: 'ORGANIZATION_NOT_FOUND' });

  const requestedSites = Array.isArray(input.siteIds) ? [...new Set(input.siteIds.map(String))] : [];
  if (!requestedSites.length) throw Object.assign(new Error('AT_LEAST_ONE_SITE_REQUIRED'), { status: 400, code: 'AT_LEAST_ONE_SITE_REQUIRED' });
  if (requestedSites.some(id => !mongoose.isValidObjectId(id)))
    throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });
  const sites = await Site.find({ _id: { $in: requestedSites }, organizationId: organization._id, status: 'active' }).select('_id');
  if (sites.length !== requestedSites.length)
    throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });

  // A site-scoped manager may create users only inside every site explicitly granted to them.
  for (const site of sites) assertCanManageSite(actor, organization._id, site._id);

  const defaultRole = await Role.findOne({ code: 'standard_user', status: 'active' });
  if (!defaultRole) throw Object.assign(new Error('DEFAULT_ROLE_NOT_INITIALIZED'), { status: 503, code: 'DEFAULT_ROLE_NOT_INITIALIZED' });
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    return await User.create({
      email, passwordHash, role: 'user', status: 'active',
      organizationId: organization._id, siteIds: requestedSites,
      roleAssignments: requestedSites.map(siteId => ({
        roleId: defaultRole._id, scopeType: 'site', organizationId: organization._id,
        siteId, status: 'active', grantedBy: actor._id, grantedAt: new Date()
      })),
      passwordChangeRequired: input.passwordChangeRequired !== false
    });
  } catch (error) {
    if (error?.code === 11000 && (error.keyPattern?.email || error.keyValue?.email || !error.keyPattern))
      throw Object.assign(new Error('EMAIL_ALREADY_EXISTS'), { status: 409, code: 'EMAIL_ALREADY_EXISTS' });
    throw error;
  }
}

async function listUsers(actor, filters = {}) {
  const query = { status: { $ne: 'deleted' } };
  if (actor.role !== 'system_admin') {
    const orgId = filters.organizationId || actor.organizationId;
    if (!orgId) throw Object.assign(new Error('SCOPE_REQUIRED'), { status: 403, code: 'SCOPE_REQUIRED' });
    if (filters.siteId) {
      const permitted = (actor.roleAssignments || []).some(a => a.status === 'active' &&
        ((a.scopeType === 'organization' && String(a.organizationId) === String(orgId)) ||
         (a.scopeType === 'site' && String(a.organizationId) === String(orgId) && String(a.siteId) === String(filters.siteId)) ||
         a.scopeType === 'global'));
      if (!permitted) throw Object.assign(new Error('SCOPE_FORBIDDEN'), { status: 403, code: 'SCOPE_FORBIDDEN' });
      query.organizationId = orgId;
      query.siteIds = filters.siteId;
    } else {
      assertCanManageOrganization(actor, orgId);
      query.organizationId = orgId;
    }
  } else {
    if (filters.organizationId) query.organizationId = filters.organizationId;
    if (filters.siteId) query.siteIds = filters.siteId;
  }
  return User.find(query).select('email role status organizationId siteIds roleAssignments createdAt updatedAt')
    .populate('roleAssignments.roleId', 'code name version').limit(200).sort({ createdAt: -1 }).lean();
}

async function setUserStatus(userId, status, actor) {
  if (!mongoose.isValidObjectId(userId) || !['active', 'disabled'].includes(status))
    throw Object.assign(new Error('INVALID_USER_UPDATE'), { status: 400, code: 'INVALID_USER_UPDATE' });
  const target = await User.findById(userId);
  if (!target) throw Object.assign(new Error('USER_NOT_FOUND'), { status: 404, code: 'USER_NOT_FOUND' });
  if (actor.role !== 'system_admin') {
    assertCanManageOrganization(actor, target.organizationId);
    if (target.role === 'system_admin')
      throw Object.assign(new Error('SYSTEM_ADMIN_MANAGEMENT_FORBIDDEN'), { status: 403, code: 'SYSTEM_ADMIN_MANAGEMENT_FORBIDDEN' });
  }
  if (String(actor._id) === String(target._id) && status === 'disabled')
    throw Object.assign(new Error('SELF_DISABLE_FORBIDDEN'), { status: 409, code: 'SELF_DISABLE_FORBIDDEN' });
  if (target.status === status) return target;

  if (target.role === 'system_admin' && target.status === 'active' && status === 'disabled') {
    // Create and seed the serialization document before opening the transaction.
    await AdminLifecycleLock.createCollection().catch(error => {
      if (error?.code !== 48 && error?.codeName !== 'NamespaceExists') throw error;
    });
    await AdminLifecycleLock.updateOne(
      { _id: 'system-admin-lifecycle' },
      { $setOnInsert: { sequence: 0 } },
      { upsert: true }
    ).catch(error => {
      // A concurrent first-time upsert may win the unique _id race; the lock row then exists.
      if (error?.code !== 11000) throw error;
    });
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        // Serialize all system-admin lifecycle changes to prevent concurrent last-admin lockout.
        await AdminLifecycleLock.findOneAndUpdate(
          { _id: 'system-admin-lifecycle' },
          { $inc: { sequence: 1 } },
          { upsert: true, new: true, session, setDefaultsOnInsert: true }
        );
        const activeAdminCount = await User.countDocuments({ role: 'system_admin', status: 'active' }).session(session);
        assertCanDisableLastSystemAdmin(target, activeAdminCount);
        const update = await User.updateOne(
          { _id: target._id, role: 'system_admin', status: 'active' },
          { $set: { status: 'disabled' } },
          { session }
        );
        if (update.modifiedCount !== 1)
          throw Object.assign(new Error('USER_STATUS_CONFLICT'), { status: 409, code: 'USER_STATUS_CONFLICT' });
        await Session.updateMany({ userId: target._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
      });
    } finally {
      await session.endSession();
    }
    return User.findById(target._id);
  }

  // Persist the account state and revoke its sessions atomically.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const update = await User.updateOne(
        { _id: target._id, status: target.status },
        { $set: { status } },
        { session }
      );
      if (update.modifiedCount !== 1) {
        throw Object.assign(new Error('USER_STATUS_CONFLICT'), {
          status: 409,
          code: 'USER_STATUS_CONFLICT'
        });
      }

      if (status === 'disabled') {
        await Session.updateMany(
          { userId: target._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  return User.findById(target._id);
}

async function assignRole(userId, input, actor) {
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(input.roleId))
    throw Object.assign(new Error('INVALID_ROLE_ASSIGNMENT'), { status: 400, code: 'INVALID_ROLE_ASSIGNMENT' });
  const target = await User.findById(userId);
  const role = await Role.findOne({ _id: input.roleId, status: 'active' });
  if (!target || !role) throw Object.assign(new Error('USER_OR_ROLE_NOT_FOUND'), { status: 404, code: 'USER_OR_ROLE_NOT_FOUND' });

  const scopeType = input.scopeType;
  if (!['global', 'organization', 'site'].includes(scopeType) || !role.scopeTypes.includes(scopeType))
    throw Object.assign(new Error('ROLE_SCOPE_UNSUPPORTED'), { status: 400, code: 'ROLE_SCOPE_UNSUPPORTED' });
  assertCanGrantRole(actor, target, role, scopeType, input.organizationId);

  const candidate = {
    roleId: role._id,
    scopeType,
    organizationId: scopeType === 'global' ? null : target.organizationId,
    siteId: scopeType === 'site' ? input.siteId : null
  };
  if (scopeType === 'global') {
    if (actor.role !== 'system_admin') throw Object.assign(new Error('GLOBAL_ROLE_FORBIDDEN'), { status: 403, code: 'GLOBAL_ROLE_FORBIDDEN' });
  } else if (scopeType === 'organization') {
    // Organization-scope permission is enforced by assertCanGrantRole above.
  } else {
    if (!mongoose.isValidObjectId(input.siteId))
      throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });
    const site = await Site.findOne({ _id: input.siteId, organizationId: target.organizationId, status: 'active' });
    if (!site || !target.siteIds.some(id => String(id) === String(site._id)))
      throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });
    if (actor.role !== 'system_admin') assertCanManageSite(actor, target.organizationId, site._id);
  }

  const assignment = { ...candidate, grantedBy: actor._id, grantedAt: new Date(), status: 'active' };
  const duplicatePredicate = { ...candidate, status: 'active' };
  const result = await User.updateOne(
    { _id: target._id, roleAssignments: { $not: { $elemMatch: duplicatePredicate } } },
    { $push: { roleAssignments: assignment } }
  );
  if (result.modifiedCount !== 1)
    throw Object.assign(new Error('ROLE_ASSIGNMENT_ALREADY_EXISTS'), { status: 409, code: 'ROLE_ASSIGNMENT_ALREADY_EXISTS' });
  return User.findById(target._id);
}

module.exports = { ensureBuiltInAccessControl, createUser, listUsers, setUserStatus, assignRole };
