'use strict';
const express = require('express');
const c = require('../controllers/defect.controller');
const { authenticate, requirePasswordChange } = require('../middlewares/authorize');
const r = express.Router();
r.use(authenticate, requirePasswordChange);
// Domain services authorize against persisted Defect/NCR organization and site IDs.
r.post('/', c.create);
r.get('/', c.list);
r.get('/ncr', c.listNcr);
r.get('/ncr/:ncrId/audit', c.listNcrAudit);
r.patch('/ncr/:ncrId/8d', c.update8D);
r.post('/:defectId/containment', c.containment);
r.post('/:defectId/close', c.close);
r.post('/:defectId/ncr', c.openNcr);
module.exports = r;
