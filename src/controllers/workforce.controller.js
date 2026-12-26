'use strict';
const service = require('../modules/workforce/workforce.service');
async function create(req, res, next) { try { return res.status(201).json({ employee: await service.create(req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function list(req, res, next) { try { return res.json({ items: await service.list({ actor: req.auth.user, siteId: req.query.siteId, status: req.query.status, limit: req.query.limit }) }); } catch (e) { return next(e); } }
async function update(req, res, next) { try { return res.json({ employee: await service.update(req.params.employeeId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function competency(req, res, next) { try { return res.json({ employee: await service.addCompetency(req.params.employeeId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function training(req, res, next) { try { return res.json({ employee: await service.recordTraining(req.params.employeeId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function assess(req, res, next) { try { return res.json({ employee: await service.assessTraining(req.params.employeeId, req.params.trainingId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function history(req, res, next) { try { return res.json({ items: await service.history(req.params.employeeId, req.auth.user) }); } catch (e) { return next(e); } }
module.exports = { create, list, update, competency, training, assess, history };
