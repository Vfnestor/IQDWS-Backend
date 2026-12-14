'use strict';

const express = require('express');
const controller = require('../controllers/user.controller');
const { authenticate, authorize, requirePasswordChange } = require('../middlewares/authorize');
const organizationService = require('../modules/organization/organization.service');

const router = express.Router();
router.use(authenticate, requirePasswordChange);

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
  try {
    // Pass the authenticated principal into the domain service; authorization is
    // repeated there against the destination organization (not body.siteId).
    const site = await organizationService.createSite(request.body || {}, request.auth.user);
    return response.status(201).json({ site });
  } catch (error) { return next(error); }
});
router.get('/organizations/:organizationId/sites', authorize('sites', 'read'), async (request, response, next) => {
  try { return response.json({ sites: await organizationService.listSites(request.params.organizationId) }); }
  catch (error) { return next(error); }
});

module.exports = router;
