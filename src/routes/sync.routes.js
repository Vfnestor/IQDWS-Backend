'use strict';
const express = require('express');
const service = require('../modules/sync/sync.service');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');

const router = express.Router();
router.use(authenticate, requirePasswordChange);
// A user can only ever query operations recorded under their own user id.
router.get('/operations/:key', async (request, response, next) => {
  try { return response.json(await service.status(request.auth.user._id, request.params.key)); }
  catch (error) { return next(error); }
});
module.exports = router;
