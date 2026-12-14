'use strict';
const adminService = require('../modules/administration/admin.service');
async function configuration(_req, res, next) { try { return res.json(await adminService.getConfiguration()); } catch (e) { return next(e); } }
async function updateSetting(req, res, next) { try { return res.json({ setting: await adminService.updateSetting({ key: req.params.key, value: req.body?.value, expectedVersion: req.body?.expectedVersion, actor: req.auth.user, request: req }) }); } catch (e) { return next(e); } }
async function updateSettingsBatch(req, res, next) { try { return res.json({ settings: await adminService.updateSettingsBatch({ updates: req.body?.updates, actor: req.auth.user, request: req }) }); } catch (e) { return next(e); } }
async function updateTheme(req, res, next) { try { return res.json({ theme: await adminService.updateTheme({ input: req.body || {}, actor: req.auth.user, request: req }) }); } catch (e) { return next(e); } }
async function audit(req, res, next) { try { return res.json({ entries: await adminService.listAudit({ limit: req.query.limit, before: req.query.before }) }); } catch (e) { return next(e); } }
async function menu(_req, res, next) { try { return res.json({ items: await adminService.getMenu() }); } catch (e) { return next(e); } }
module.exports = { configuration, updateSetting, updateSettingsBatch, updateTheme, audit, menu };
