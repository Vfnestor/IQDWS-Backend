'use strict';
const express = require('express');
const controller = require('../controllers/admin.controller');
const dashboardController = require('../controllers/dashboard.controller');
const usersController = require('../controllers/admin-users.controller');
const syncService = require('../modules/sync/sync.service');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');
const router = express.Router();
router.use(authenticate, requirePasswordChange, (req, res, next) => {
  if (req.auth?.user?.role !== 'system_admin') return res.status(403).json({ error: { code: 'SYSTEM_ADMIN_REQUIRED', message: 'System administrator access required' } });
  return next();
});
router.get('/configuration', controller.configuration);
router.get('/menu', controller.menu);
router.put('/settings', controller.updateSettingsBatch);
router.put('/settings/:key', controller.updateSetting);
router.put('/theme', controller.updateTheme);
router.get('/audit', controller.audit);
router.get('/dashboard', dashboardController.overview);
router.get('/users', usersController.users);
router.get('/roles', usersController.roles);
router.get('/module-catalog', usersController.modules);
router.put('/users/:userId/modules', usersController.updateModules);
router.put('/users/:userId/role', usersController.replaceRole);
router.post('/kpis', dashboardController.createDefinition);
router.post('/kpis/observations', dashboardController.recordObservation);
router.get('/sync-operations', async (req, res, next) => {
  try { return res.json({ items: await syncService.list(req.query) }); } catch (error) { return next(error); }
});
router.post('/sync-operations/:operationId/resolve', async (req, res, next) => {
  try { return res.json(await syncService.resolve(req.params.operationId, req.body || {}, req.auth.user, req)); }
  catch (error) {
    // The global handler reports every 5xx as INTERNAL_ERROR, so this code is returned here.
    if (error.code === 'SYNC_TRANSACTIONS_UNAVAILABLE') {
      return res.status(503).json({ error: { code: error.code, message: 'MongoDB transactions are unavailable; a replica set is required' } });
    }
    return next(error);
  }
});
module.exports = router;
