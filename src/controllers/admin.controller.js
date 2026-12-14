'use strict';

const adminService = require('../modules/administration/admin.service');

async function configuration(_request, response, next) {
  try { return response.json(await adminService.getConfiguration()); }
  catch (error) { return next(error); }
}

async function updateSetting(request, response, next) {
  try {
    const setting = await adminService.updateSetting({
      key: request.params.key, value: request.body?.value,
      expectedVersion: request.body?.expectedVersion, actor: request.auth.user, request
    });
    return response.json({ setting });
  } catch (error) { return next(error); }
}

async function updateTheme(request, response, next) {
  try {
    const theme = await adminService.updateTheme({ input: request.body || {}, actor: request.auth.user, request });
    return response.json({ theme });
  } catch (error) { return next(error); }
}

async function audit(request, response, next) {
  try {
    return response.json({ entries: await adminService.listAudit({
      limit: request.query.limit, before: request.query.before
    }) });
  } catch (error) { return next(error); }
}

async function menu(_request, response, next) {
  try { return response.json({ items: await adminService.getMenu() }); }
  catch (error) { return next(error); }
}

module.exports = { configuration, updateSetting, updateTheme, audit, menu };
