'use strict';

const express = require('express');
const controller = require('../controllers/admin.controller');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');

const router = express.Router();

router.use(authenticate, requirePasswordChange, (request, response, next) => {
  if (request.auth?.user?.role !== 'system_admin') {
    return response.status(403).json({ error: { code: 'SYSTEM_ADMIN_REQUIRED', message: 'System administrator access required' } });
  }
  return next();
});

router.get('/configuration', controller.configuration);
router.get('/menu', controller.menu);
router.put('/settings/:key', controller.updateSetting);
router.put('/theme', controller.updateTheme);
router.get('/audit', controller.audit);

module.exports = router;
