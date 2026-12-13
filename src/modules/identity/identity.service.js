'use strict';

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('./user.model');
const Role = require('./role.model');
const Permission = require('./permission.model');
const Organization = require('../organization/organization.model');
const Site = require('../organization/site.model');
const { Session } = require('../../models/identity.models');
const { hasActiveEquivalentAssignment } = require('./role-assignment');

const BUILTIN = {
  org_admin: {
    name: 'Organization Administrator', scopeTypes: ['organization', 'site'],
    permissions: ['users:read', 'users:create', 'users:update', 'users:disable', 'users:enable', 'users:assign_role', 'organizations:read', 'sites:read', 'sites:create']
  },
  quality_manager: { name: 'Quality Manager', scopeTypes: ['organization', 'site'], permissions: ['users:read', 'organizations:read', 'sites:read'] },
  auditor: { name: 'Auditor', scopeTypes: ['organization', 'site'], permissions: ['users:read', 'organizations:read', 'sites:read'] },
  standard_user: { name: 'Standard User', scopeTypes: ['site'], permissions: ['organizations:read', 'sites:read'] }
};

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

function assertActorCanManageOrganization(actor, organizationId) {
  if (actor.role === 'system_admin') return;
  const allowed = (actor.roleAssignments || []).some(a =>
    a.status === 'active' && (a.scopeType === 'global' ||
      (a.scopeType === 'organization' && String(a.organizationId) === String(organizationId)))
  );
  if (!allowed) throw Object.assign(new Error('SCOPE_FORBIDDEN'), { status: 403, code: 'SCOPE_FORBIDDEN' });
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

  assertActorCanManageOrganization(actor, input.organizationId);
  const organization = await Organization.findOne({ _id: input.organizationId, status: 'active' });
  if (!organization) throw Object.assign(new Error('ORGANIZATION_NOT_FOUND'), { status: 404, code: 'ORGANIZATION_NOT_FOUND' });

  const requestedSites = Array.isArray(input.siteIds) ? [...new Set(input.siteIds.map(String))] : [];
  if (!requestedSites.length) throw Object.assign(new Error('AT_LEAST_ONE_SITE_REQUIRED'), { status: 400, code: 'AT_LEAST_ONE_SITE_REQUIRED' });
  if (requestedSites.some(id => !mongoose.isValidObjectId(id)))
    throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });
  const sites = await Site.find({ _id: { $in: requestedSites }, organizationId: organization._id, status: 'active' }).select('_id');
  if (sites.length !== requestedSites.length)
    throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });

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
      const allowed = (actor.roleAssignments || []).some(a => a.status === 'active' &&
        ((a.scopeType === 'organization' && String(a.organizationId) === String(orgId)) ||
         (a.scopeType === 'site' && String(a.organizationId) === String(orgId) && String(a.siteId) === String(filters.siteId))));
      if (!allowed) throw Object.assign(new Error('SCOPE_FORBIDDEN'), { status: 403, code: 'SCOPE_FORBIDDEN' });
      query.organizationId = orgId;
      query.siteIds = filters.siteId;
    } else {
      assertActorCanManageOrganization(actor, orgId);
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
  if (actor.role !== 'system_admin') assertActorCanManageOrganization(actor, target.organizationId);
  if (String(actor._id) === String(target._id) && status === 'disabled')
    throw Object.assign(new Error('SELF_DISABLE_FORBIDDEN'), { status: 409, code: 'SELF_DISABLE_FORBIDDEN' });

  if (target.status !== status) {
    target.status = status;
    await target.save();
    if (status === 'disabled') {
      await Session.updateMany({ userId: target._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    }
  }
  return target;
}

async function assignRole(userId, input, actor) {
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(input.roleId))
    throw Object.assign(new Error('INVALID_ROLE_ASSIGNMENT'), { status: 400, code: 'INVALID_ROLE_ASSIGNMENT' });
  const target = await User.findById(userId);
  const role = await Role.findOne({ _id: input.roleId, status: 'active' });
  if (!target || !role) throw Object.assign(new Error('USER_OR_ROLE_NOT_FOUND'), { status: 404, code: 'USER_OR_ROLE_NOT_FOUND' });
  if (actor.role !== 'system_admin' && (String(actor._id) === String(target._id) || role.code === 'org_admin'))
    throw Object.assign(new Error('ROLE_ESCALATION_FORBIDDEN'), { status: 403, code: 'ROLE_ESCALATION_FORBIDDEN' });
  if (role.code === 'system_admin' || input.scopeType === 'global') {
    if (actor.role !== 'system_admin') throw Object.assign(new Error('GLOBAL_ROLE_FORBIDDEN'), { status: 403, code: 'GLOBAL_ROLE_FORBIDDEN' });
  } else if (actor.role !== 'system_admin') {
    assertActorCanManageOrganization(actor, target.organizationId);
    if (String(target.organizationId) !== String(input.organizationId))
      throw Object.assign(new Error('ROLE_SCOPE_MISMATCH'), { status: 403, code: 'ROLE_SCOPE_MISMATCH' });
  }
  if (!role.scopeTypes.includes(input.scopeType))
    throw Object.assign(new Error('ROLE_SCOPE_UNSUPPORTED'), { status: 400, code: 'ROLE_SCOPE_UNSUPPORTED' });

  const candidate = {
    roleId: role._id, scopeType: input.scopeType,
    organizationId: input.scopeType === 'global' ? null : target.organizationId,
    siteId: input.scopeType === 'site' ? input.siteId : null
  };
  if (input.scopeType === 'site') {
    const site = await Site.findOne({ _id: input.siteId, organizationId: target.organizationId, status: 'active' });
    if (!site || !target.siteIds.some(id => String(id) === String(site._id)))
      throw Object.assign(new Error('SITE_SCOPE_INVALID'), { status: 400, code: 'SITE_SCOPE_INVALID' });
  }
  // Atomic predicate prevents two concurrent requests from granting the same role/scope.
  const assignment = { ...candidate, grantedBy: actor._id, grantedAt: new Date(), status: 'active' };
  const duplicatePredicate = {
    roleId: candidate.roleId,
    scopeType: candidate.scopeType,
    organizationId: candidate.organizationId,
    siteId: candidate.siteId,
    status: 'active'
  };
  const result = await User.updateOne(
    { _id: target._id, roleAssignments: { $not: { $elemMatch: duplicatePredicate } } },
    { $push: { roleAssignments: assignment } }
  );
  if (result.modifiedCount !== 1) {
    throw Object.assign(new Error('ROLE_ASSIGNMENT_ALREADY_EXISTS'), { status: 409, code: 'ROLE_ASSIGNMENT_ALREADY_EXISTS' });
  }
  return User.findById(target._id);
}

module.exports = { ensureBuiltInAccessControl, createUser, listUsers, setUserStatus, assignRole };
