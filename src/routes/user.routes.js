'use strict';

const express = require('express');
const controller = require('../controllers/user.controller');
const { authenticate, authorize } = require('../middlewares/authorize');
const organizationService = require('../modules/organization/organization.service');

const router = express.Router();
router.use(authenticate);

// The router is mounted at /api/v1 so user and organization resources share one auth boundary.
router.get('/users', authorize('users', 'read'), controller.list);
router.post('/users', authorize('users', 'create'), controller.create);
router.patch('/users/:userId/status', authorize('users', request =>
  request.body?.status === 'disabled' ? 'disable' : request.body?.status === 'active' ? 'enable' : null
), controller.updateStatus);
router.post('/users/:userId/roles', authorize('users', 'assign_role'), controller.assignRole);

router.post('/organizations', authorize('organizations', 'create'), async (request, response, next) => {
  try { return response.status(201).json({ organization: await organizationService.createOrganization(request.body || {}) }); }
  catch (error) { return next(error); }
});
router.post('/sites', authorize('sites', 'create'), async (request, response, next) => {
  try { return response.status(201).json({ site: await organizationService.createSite(request.body || {}) }); }
  catch (error) { return next(error); }
});
router.get('/organizations/:organizationId/sites', authorize('sites', 'read'), async (request, response, next) => {
  try { return response.json({ sites: await organizationService.listSites(request.params.organizationId) }); }
  catch (error) { return next(error); }
});

module.exports = router;
