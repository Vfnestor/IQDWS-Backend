'use strict';
const dashboardService = require('../modules/kpi/dashboard.service');
const calculationService = require('../modules/kpi/calculation.service');
async function overview(req, res, next) { try { return res.json(await dashboardService.getOverview({ actor: req.auth.user, from: req.query.from, to: req.query.to, organizationId: req.query.organizationId, siteId: req.query.siteId })); } catch (error) { return next(error); } }
async function createDefinition(req, res, next) { try { const definition = await calculationService.createDefinition(req.body || {}); return res.status(201).json({ definition }); } catch (error) { return next(error); } }
async function recordObservation(req, res, next) { try { const observation = await calculationService.recordObservation(req.body || {}, req.auth.user); return res.status(201).json({ observation }); } catch (error) { return next(error); } }
module.exports = { overview, createDefinition, recordObservation };
