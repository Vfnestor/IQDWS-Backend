'use strict';
const service = require('../modules/defects/defect.service');
const ncrService = require('../modules/defects/ncr.service');
async function create(req, res, next) { try { return res.status(201).json({ defect: await service.create(req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function list(req, res, next) { try { return res.json({ items: await service.list({ actor: req.auth.user, siteId: req.query.siteId, status: req.query.status, limit: req.query.limit, before: req.query.before }) }); } catch (e) { return next(e); } }
async function containment(req, res, next) { try { return res.json({ defect: await service.addContainment(req.params.defectId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function close(req, res, next) { try { return res.json({ defect: await service.close(req.params.defectId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function openNcr(req, res, next) { try { return res.status(201).json({ ncr: await ncrService.openFromDefect(req.params.defectId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function listNcr(req, res, next) { try { return res.json({ items: await ncrService.list({ actor: req.auth.user, siteId: req.query.siteId, limit: req.query.limit }) }); } catch (e) { return next(e); } }
async function update8D(req, res, next) { try { return res.json({ ncr: await ncrService.update8D(req.params.ncrId, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function listNcrAudit(req, res, next) { try { return res.json({ items: await ncrService.auditHistory(req.params.ncrId, { actor: req.auth.user, limit: req.query.limit }) }); } catch (e) { return next(e); } }
module.exports = { create, list, containment, close, openNcr, listNcr, update8D, listNcrAudit };
