'use strict';
const service = require('../modules/fmea/fmea.service');

async function create(req, res, next) {
  try { return res.status(201).json({ fmea: await service.create(req.body || {}, req.auth.user) }); }
  catch (error) { return next(error); }
}
async function list(req, res, next) {
  try {
    return res.json({ items: await service.list({
      actor: req.auth.user, siteId: req.query.siteId, status: req.query.status, limit: req.query.limit
    }) });
  } catch (error) { return next(error); }
}
async function update(req, res, next) {
  try { return res.json({ fmea: await service.update(req.params.fmeaId, req.body || {}, req.auth.user) }); }
  catch (error) { return next(error); }
}
async function approve(req, res, next) {
  try { return res.json({ fmea: await service.approve(req.params.fmeaId, req.body || {}, req.auth.user) }); }
  catch (error) { return next(error); }
}
async function history(req, res, next) {
  try { return res.json({ items: await service.history(req.params.fmeaId, { actor: req.auth.user }) }); }
  catch (error) { return next(error); }
}
module.exports = { create, list, update, approve, history };
