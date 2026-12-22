'use strict';
const express=require('express');const c=require('../controllers/apqp.controller');const {authenticate,requirePasswordChange}=require('../middlewares/authorize');const r=express.Router();
r.use(authenticate,requirePasswordChange);
r.post('/projects',c.createProject);r.get('/projects',c.listProjects);r.patch('/projects/:id',c.updateProject);r.get('/projects/:id/history',c.history);
r.post('/ppap',c.createPpap);r.get('/ppap',c.listPpap);r.post('/ppap/:id/review',c.reviewPpap);
r.post('/ecr',c.createEcr);r.get('/ecr',c.listEcr);r.post('/ecr/:id/decision',c.decideEcr);r.get('/ecr/:id/history',c.history);
module.exports=r;
