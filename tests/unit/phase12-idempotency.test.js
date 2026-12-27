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

// Unit simulation of session semantics: writes are staged and applied only on commit.
// Real MongoDB rollback is covered by tests/integration/phase12-sync-resolve.test.js.
function transactionFixture({ auditError = null, startError = null, transactionError = null } = {}) {
  const state = { row: { _id: 'a'.repeat(24), status: 'unknown' }, audits: [], sessions: [], used: [], ended: 0 };
  const db = { async startSession() {
    if (startError) throw startError;
    const session = { staged: [], async withTransaction(work) {
      if (transactionError) throw transactionError;
      this.staged = [];
      await work();
      this.staged.forEach(commit => commit());
    }, async endSession() { state.ended += 1; } };
    state.sessions.push(session);
    return session;
  } };
  const Model = { db, async findOneAndUpdate(_query, update, options) {
    state.used.push(options.session);
    if (state.row.status !== 'unknown') return null;
    options.session.staged.push(() => Object.assign(state.row, update.$set));
    return { ...state.row, ...update.$set };
  } };
  const Audit = { async create(documents, options) {
    assert.ok(Array.isArray(documents));
    state.used.push(options.session);
    if (auditError) throw auditError;
    options.session.staged.push(() => state.audits.push(...documents));
  } };
  return { state, service: createSyncService({ Model, Audit }) };
}
const resolveInput = { decision: 'applied', note: 'checked record' };
const resolveNow = service => service.resolve('a'.repeat(24), resolveInput, { _id: 'b'.repeat(24) });

test('resolve commits state and audit together in one shared session', async () => {
  const { state, service } = transactionFixture();
  assert.deepEqual(await resolveNow(service), { id: 'a'.repeat(24), status: 'succeeded' });
  assert.equal(state.row.status, 'succeeded');
  assert.equal(state.audits.length, 1);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.used.length, 2);
  assert.ok(state.used.every(session => session === state.sessions[0]));
  assert.equal(state.ended, 1);
});
test('audit failure aborts the transaction and leaves the operation unresolved', async () => {
  const { state, service } = transactionFixture({ auditError: Error('audit failed') });
  await assert.rejects(resolveNow(service), /audit failed/);
  assert.equal(state.row.status, 'unknown');
  assert.equal(state.audits.length, 0);
  assert.equal(state.ended, 1);
});
test('an already resolved operation is rejected with 409 and not audited again', async () => {
  const { state, service } = transactionFixture();
  await resolveNow(service);
  await assert.rejects(resolveNow(service), { code: 'SYNC_NOT_RESOLVABLE', status: 409 });
  assert.equal(state.audits.length, 1);
  assert.equal(state.ended, 2);
});
test('missing transaction support returns 503 without any write', async () => {
  const unsupported = Error('Transaction numbers are only allowed on a replica set member or mongos');
  const first = transactionFixture({ transactionError: unsupported });
  await assert.rejects(resolveNow(first.service), { code: 'SYNC_TRANSACTIONS_UNAVAILABLE', status: 503 });
  assert.equal(first.state.used.length, 0);
  assert.equal(first.state.ended, 1);
  const second = transactionFixture({ startError: Error('Current topology does not support sessions') });
  await assert.rejects(resolveNow(second.service), { code: 'SYNC_TRANSACTIONS_UNAVAILABLE', status: 503 });
  assert.equal(second.state.used.length, 0);
});

test('every known unsupported-transaction shape maps to 503, including nested ones', async () => {
  const shapes = [
    { code: 20 }, { code: 303 }, { codeName: 'IllegalOperation' }, { codeName: 'CommandNotSupported' },
    { message: 'Transaction numbers are only allowed on a replica set member or mongos' },
    { message: 'Transactions are not supported' },
    { message: 'Current topology does not support sessions' },
    { cause: { code: 20 } }, { originalError: { codeName: 'CommandNotSupported' } },
    { errorResponse: { code: 303 } }, { cause: { originalError: { message: 'Transactions are not supported' } } }
  ];
  for (const shape of shapes) {
    const { state, service } = transactionFixture({ transactionError: Object.assign(new Error('wrapper'), shape) });
    await assert.rejects(resolveNow(service), { code: 'SYNC_TRANSACTIONS_UNAVAILABLE', status: 503 }, JSON.stringify(shape));
    assert.equal(state.used.length, 0);
    assert.equal(state.ended, 1);
  }
});
test('audit validation and unknown errors are never reported as 503', async () => {
  const cyclic = Object.assign(new Error('cyclic'), { code: 11000 });
  cyclic.cause = cyclic;
  const errors = [
    Object.assign(new Error('AdminAudit validation failed'), { name: 'ValidationError' }),
    Object.assign(new Error('write conflict'), { code: 112, codeName: 'WriteConflict' }),
    new Error('connection reset'),
    cyclic
  ];
  for (const original of errors) {
    const { state, service } = transactionFixture({ auditError: original });
    await assert.rejects(resolveNow(service), error => error === original);
    assert.equal(state.row.status, 'unknown');
    assert.equal(state.audits.length, 0);
    assert.equal(state.ended, 1);
  }
});
