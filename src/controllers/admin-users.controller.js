'use strict';
const service = require('../modules/administration/admin-users.service');
async function users(_req, res, next) { try { return res.json({ users: await service.listUsers() }); } catch (e) { return next(e); } }
async function roles(_req, res, next) { try { return res.json({ roles: await service.listRoles() }); } catch (e) { return next(e); } }
async function modules(_req, res) { return res.json({ modules: service.MODULES }); }
async function updateModules(req, res, next) { try { return res.json({ user: await service.updateModules({ userId: req.params.userId, moduleAccess: req.body?.moduleAccess, actor: req.auth.user, request: req }) }); } catch (e) { return next(e); } }
async function replaceRole(req, res, next) { try { return res.json({ user: await service.replaceRole({ userId: req.params.userId, roleId: req.body?.roleId, scopeType: req.body?.scopeType, siteId: req.body?.siteId, actor: req.auth.user, request: req }) }); } catch (e) { return next(e); } }
module.exports = { users, roles, modules, updateModules, replaceRole };
