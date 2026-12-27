'use strict';
const express = require('express');
const { idempotency } = require('../middlewares/idempotency');
const c = require('../controllers/defect.controller');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');
const r = express.Router();
r.use(authenticate, requirePasswordChange);
// Domain services authorize against persisted Defect/NCR organization and site IDs.
r.post('/', idempotency, c.create);
r.get('/', c.list);
r.get('/ncr', c.listNcr);
r.get('/ncr/:ncrId/audit', c.listNcrAudit);
r.patch('/ncr/:ncrId/8d', c.update8D);
r.post('/:defectId/containment', idempotency, c.containment);
r.post('/:defectId/close', c.close);
r.post('/:defectId/ncr', c.openNcr);
module.exports = r;
