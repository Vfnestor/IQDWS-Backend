'use strict';

const identity = require('../modules/identity/identity.service');

async function list(request, response, next) {
  try {
    const users = await identity.listUsers(request.auth.user, {
      organizationId: request.query.organizationId,
      siteId: request.query.siteId
    });
    return response.json({ users });
  } catch (error) { return next(error); }
}

async function create(request, response, next) {
  try {
    const user = await identity.createUser(request.body || {}, request.auth.user);
    return response.status(201).json({
      user: {
        id: String(user._id), email: user.email, role: user.role,
        status: user.status, organizationId: String(user.organizationId),
        siteIds: user.siteIds.map(String), passwordChangeRequired: user.passwordChangeRequired
      }
    });
  } catch (error) { return next(error); }
}

async function updateStatus(request, response, next) {
  try {
    const user = await identity.setUserStatus(request.params.userId, request.body?.status, request.auth.user);
    return response.json({ user: { id: String(user._id), status: user.status } });
  } catch (error) { return next(error); }
}

async function assignRole(request, response, next) {
  try {
    const user = await identity.assignRole(request.params.userId, request.body || {}, request.auth.user);
    return response.json({
      user: {
        id: String(user._id),
        roleAssignments: user.roleAssignments.map(item => ({
          roleId: String(item.roleId), scopeType: item.scopeType,
          organizationId: item.organizationId ? String(item.organizationId) : null,
          siteId: item.siteId ? String(item.siteId) : null,
          status: item.status
        }))
      }
    });
  } catch (error) { return next(error); }
}

module.exports = { list, create, updateStatus, assignRole };
