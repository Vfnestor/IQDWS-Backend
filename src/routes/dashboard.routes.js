'use strict';
const express = require('express');
const controller = require('../controllers/dashboard.controller');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');
const router = express.Router();
router.get('/', authenticate, requirePasswordChange, controller.overview);
module.exports = router;
