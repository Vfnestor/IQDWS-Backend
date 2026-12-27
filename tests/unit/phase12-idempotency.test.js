'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createIdempotency, summarize, STALE_MS } = require('../../src/middlewares/idempotency');
const { createSyncService } = require('../../src/modules/sync/sync.service');

const KEY = '11111111-1111-4111-8111-111111111111';
function fakeModel() {
  const rows = [];
  const match = (row, q) => Object.entries(q).every(([k, v]) => String(row[k]) === String(v));
  return {
    rows,
    async create(data) {
      if (rows.some(r => match(r, { userId: data.userId, idempotencyKey: data.idempotencyKey }))) throw Object.assign(Error('dup'), { code: 11000 });
      const row = { _id: String(rows.length + 1), ...data }; rows.push(row); return row;
    },
    findOne(q) { return { lean: async () => rows.find(r => match(r, q)) || null }; },
    async updateOne(q, u) { const r = rows.find(x => match(x, q)); if (r) Object.assign(r, u.$set); },
    async findOneAndUpdate(q, u) { const r = rows.find(x => match(x, q)); if (r) Object.assign(r, u.$set); return r || null; }
  };
}
function call(middleware, { key = KEY, body = { title: 'a' }, user = 'u1', handler = null } = {}) {
  return new Promise(done => {
    const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; }, status(s) { this.statusCode = s; return this; },
      json(b) { done({ status: this.statusCode, body: b, ran, res }); return this; } };
    let ran = false;
    const req = { get: () => key, body, method: 'POST', originalUrl: '/api/v1/defects', auth: { user: { _id: user } } };
    middleware(req, res, () => { ran = true; if (handler) handler(res); });
  });
}
const created = res => res.status(201).json({ defect: { _id: 'd1', number: 'DEF-1', description: 'secret' } });

test('duplicate key replays the stored result without running again', async () => {
  const mw = createIdempotency({ Model: fakeModel() });
  assert.equal((await call(mw, { handler: created })).ran, true);
  const again = await call(mw, { handler: created });
  assert.equal(again.ran, false);
  assert.equal(again.status, 201);
  assert.equal(again.body.defect.number, 'DEF-1');
  assert.equal(again.body.defect.description, undefined);
});
test('same key with a different payload is rejected; users are isolated', async () => {
  const mw = createIdempotency({ Model: fakeModel() });
  await call(mw, { handler: created });
  assert.equal((await call(mw, { body: { title: 'b' }, handler: created })).status, 422);
  assert.equal((await call(mw, { user: 'u2', handler: created })).ran, true);
});
test('concurrent duplicate is reported in progress; stale becomes unknown', async () => {
  const Model = fakeModel(); let time = new Date('2027-01-01T00:00:00Z');
  const mw = createIdempotency({ Model, now: () => time });
  call(mw); await new Promise(r => setImmediate(r));
  assert.equal((await call(mw)).body.error.code, 'IDEMPOTENCY_IN_PROGRESS');
  time = new Date(time.getTime() + STALE_MS + 1);
  assert.equal((await call(mw)).body.error.code, 'IDEMPOTENCY_OUTCOME_UNKNOWN');
  assert.equal(Model.rows[0].status, 'unknown');
});
test('a 4xx failure may be retried, a 5xx outcome is never re-executed', async () => {
  const mw = createIdempotency({ Model: fakeModel() });
  await call(mw, { handler: r => r.status(409).json({ error: { code: 'X' } }) });
  assert.equal((await call(mw, { handler: r => r.status(500).json({ error: { code: 'INTERNAL_ERROR' } }) })).ran, true);
  const third = await call(mw, { handler: created });
  assert.equal(third.ran, false);
  assert.equal(third.body.error.code, 'IDEMPOTENCY_OUTCOME_UNKNOWN');
});
test('store failure does not run the operation; invalid key rejected', async () => {
  const mw = createIdempotency({ Model: { create: async () => { throw Error('down'); } }, logger: { error() {} } });
  const result = await call(mw, { handler: created });
  assert.equal(result.status, 503); assert.equal(result.ran, false);
  assert.equal((await call(mw, { key: 'bad' })).status, 400);
});
test('status lookup is per user and resolution validates input', async () => {
  const Model = fakeModel();
  await call(createIdempotency({ Model }), { handler: created });
  const service = createSyncService({ Model, Audit: { create: async () => {} } });
  assert.equal((await service.status('u1', KEY)).status, 'succeeded');
  assert.equal((await service.status('u2', KEY)).status, 'not_found');
  await assert.rejects(service.resolve('a'.repeat(24), { decision: 'maybe', note: 'checked' }, { _id: 'x' }), /SYNC_RESOLUTION_INVALID/);
  assert.deepEqual(summarize(null), {});
});
