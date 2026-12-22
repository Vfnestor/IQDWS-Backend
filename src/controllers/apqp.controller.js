'use strict';
const service = require('../modules/apqp/apqp.service');
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
module.exports = {
  createProject: wrap(async (req, res) => res.status(201).json({ project: await service.createProject(req.body || {}, req.auth.user) })),
  listProjects: wrap(async (req, res) => res.json({ items: await service.listProjects({ actor: req.auth.user, siteId: req.query.siteId, limit: req.query.limit }) })),
  updateProject: wrap(async (req, res) => res.json({ project: await service.updateProject(req.params.id, req.body || {}, req.auth.user) })),
  reviewGate: wrap(async (req, res) => res.json({ project: await service.reviewGate(req.params.id, req.body || {}, req.auth.user) })),
  createPpap: wrap(async (req, res) => res.status(201).json({ submission: await service.createPpap(req.body || {}, req.auth.user) })),
  listPpap: wrap(async (req, res) => res.json({ items: await service.listPpap({ actor: req.auth.user, siteId: req.query.siteId, limit: req.query.limit }) })),
  verifyPpapDocument: wrap(async (req, res) => res.json({ submission: await service.verifyPpapDocument(req.params.id, req.body || {}, req.auth.user) })),
  submitPpap: wrap(async (req, res) => res.json({ submission: await service.submitPpap(req.params.id, req.body || {}, req.auth.user) })),
  reviewPpap: wrap(async (req, res) => res.json({ submission: await service.reviewPpap(req.params.id, req.body || {}, req.auth.user) })),
  createEcr: wrap(async (req, res) => res.status(201).json({ change: await service.createEcr(req.body || {}, req.auth.user) })),
  listEcr: wrap(async (req, res) => res.json({ items: await service.listEcr({ actor: req.auth.user, siteId: req.query.siteId, limit: req.query.limit }) })),
  submitEcr: wrap(async (req, res) => res.json({ change: await service.submitEcr(req.params.id, req.body || {}, req.auth.user) })),
  decideEcr: wrap(async (req, res) => res.json({ change: await service.decideEcr(req.params.id, req.body || {}, req.auth.user) })),
  implementEcr: wrap(async (req, res) => res.json({ change: await service.implementEcr(req.params.id, req.body || {}, req.auth.user) })),
  verifyEcr: wrap(async (req, res) => res.json({ change: await service.verifyEcr(req.params.id, req.body || {}, req.auth.user) })),
  history: wrap(async (req, res) => res.json({ items: await service.history(req.params.id, req.params.type || 'apqp', { actor: req.auth.user }) }))
};
