'use strict';
const service = require('../modules/continuous-improvement/ci.service');
async function create(req, res, next) { try { return res.status(201).json({ initiative: await service.create(req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function list(req, res, next) { try { return res.json({ items: await service.list({ actor: req.auth.user, siteId: req.query.siteId, status: req.query.status, limit: req.query.limit }) }); } catch (e) { return next(e); } }
async function review(req, res, next) { try { return res.json({ initiative: await service.review(req.params.id, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function start(req, res, next) { try { return res.json({ initiative: await service.start(req.params.id, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function complete(req, res, next) { try { return res.json({ initiative: await service.complete(req.params.id, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function verify(req, res, next) { try { return res.json({ initiative: await service.verify(req.params.id, req.body || {}, req.auth.user) }); } catch (e) { return next(e); } }
async function history(req, res, next) { try { return res.json({ items: await service.history(req.params.id, req.auth.user) }); } catch (e) { return next(e); } }
module.exports = { create, list, review, start, complete, verify, history };
