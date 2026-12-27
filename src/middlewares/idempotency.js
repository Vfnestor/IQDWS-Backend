'use strict';
const crypto = require('node:crypto');

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STALE_MS = 5 * 60 * 1000;

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter(k => value[k] !== undefined).sort()
      .map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

// Persist only identifiers and state, never the business payload.
function summarize(body) {
  const result = {};
  for (const [name, value] of Object.entries(body && typeof body === 'object' ? body : {})) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const item = {};
    for (const field of ['_id', 'number', 'claimNo', 'status', 'version']) {
      if (value[field] !== undefined) item[field] = field === '_id' ? String(value[field]) : value[field];
    }
    result[name] = item;
  }
  return result;
}

function send(response, status, code) {
  return response.status(status).json({ error: { code, message: code } });
}

function createIdempotency({ Model, now = () => new Date(), logger = console } = {}) {
  const model = () => Model || require('../modules/sync/sync-operation.model');

  return async function idempotency(request, response, next) {
    const key = request.get('idempotency-key');
    if (key === undefined) return next(); // Backward compatible with older clients.
    if (!KEY_PATTERN.test(key)) return send(response, 400, 'IDEMPOTENCY_KEY_INVALID');

    const userId = request.auth.user._id;
    const route = request.originalUrl.split('?')[0].slice(0, 300);
    const requestHash = crypto.createHash('sha256')
      .update(`${request.method}\n${route}\n${stableStringify(request.body || {})}`).digest('hex');
    const identity = { userId, idempotencyKey: key.toLowerCase() };
    let record;
    try {
      try {
        record = await model().create({
          ...identity, method: request.method, route, requestHash, status: 'processing', startedAt: now(),
          organizationId: request.auth.user.organizationId || null,
          siteId: /^[a-f\d]{24}$/i.test(request.body?.siteId) ? request.body.siteId : null
        });
      } catch (error) {
        if (error.code !== 11000) throw error;
        const existing = await model().findOne(identity).lean();
        if (!existing) return send(response, 503, 'IDEMPOTENCY_STORE_UNAVAILABLE');
        if (existing.requestHash !== requestHash) return send(response, 422, 'IDEMPOTENCY_KEY_REUSED');
        if (existing.status === 'succeeded') {
          response.set('Idempotent-Replayed', 'true');
          return response.status(existing.responseStatus || 200).json(existing.responseBody || {});
        }
        if (existing.status === 'unknown') return send(response, 409, 'IDEMPOTENCY_OUTCOME_UNKNOWN');
        if (existing.status === 'processing') {
          if (now() - new Date(existing.startedAt) < STALE_MS) return send(response, 409, 'IDEMPOTENCY_IN_PROGRESS');
          await model().updateOne({ _id: existing._id, status: 'processing' }, { $set: { status: 'unknown' } });
          return send(response, 409, 'IDEMPOTENCY_OUTCOME_UNKNOWN');
        }
        // A deterministic failure wrote nothing, so exactly one retry may claim it.
        record = await model().findOneAndUpdate(
          { _id: existing._id, status: 'failed' },
          { $set: { status: 'processing', startedAt: now(), completedAt: null, errorCode: null } },
          { new: true }
        );
        if (!record) return send(response, 409, 'IDEMPOTENCY_IN_PROGRESS');
      }
    } catch (error) {
      logger.error('Idempotency store error:', error.name);
      return send(response, 503, 'IDEMPOTENCY_STORE_UNAVAILABLE');
    }

    const original = response.json.bind(response);
    response.json = body => {
      response.json = original;
      const status = response.statusCode;
      const state = status < 300 ? 'succeeded' : status < 500 ? 'failed' : 'unknown';
      Promise.resolve()
        .then(() => model().updateOne({ _id: record._id, status: 'processing' }, { $set: {
          status: state, responseStatus: status, completedAt: now(),
          responseBody: state === 'succeeded' ? summarize(body) : null,
          errorCode: state === 'succeeded' ? null : String(body?.error?.code || 'REQUEST_ERROR').slice(0, 100)
        } }))
        // If this write fails the record stays "processing" and later becomes "unknown".
        .catch(error => logger.error('Idempotency completion error:', error.name))
        .finally(() => original(body));
      return response;
    };
    return next();
  };
}

module.exports = { idempotency: createIdempotency(), createIdempotency, stableStringify, summarize, STALE_MS };
