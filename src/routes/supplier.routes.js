'use strict';
const express=require('express');const c=require('../controllers/supplier.controller');const {authenticate,requirePasswordChange}=require('../middlewares/authorize');const r=express.Router();
r.use(authenticate,requirePasswordChange);
r.post('/',c.create);r.get('/',c.list);r.patch('/:supplierId',c.update);
r.post('/audits',c.createAudit);r.get('/audits',c.listAudits);r.get('/audits/:auditId/history',c.auditHistory);r.patch('/audits/:auditId',c.updateAudit);r.post('/audits/:auditId/approve',c.approveAudit);
module.exports=r;
