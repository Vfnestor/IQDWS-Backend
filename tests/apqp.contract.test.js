'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const service = read('src/modules/apqp/apqp.service.js');
const routes = read('src/routes/apqp.routes.js');
const ppapModel = read('src/modules/apqp/ppap.model.js');
const ecrModel = read('src/modules/apqp/ecr.model.js');

test('APQP status cannot be changed through generic project update', () => {
  assert.match(service, /onlyKeys\(input, \['expectedVersion', 'title', 'customer', 'targetLaunchDate'\]\)/);
  assert.doesNotMatch(service, /doc\.status = input\.status/);
});
test('APQP Gate pass requires evidence and sequential review', () => {
  assert.match(service, /text\(input\.evidence, 3000\)/);
  assert.match(service, /APQP_PREVIOUS_GATE_NOT_PASSED/);
  assert.match(service, /APQP_SEPARATION_OF_DUTIES/);
});
test('PPAP creation and submission require completed prerequisite gates and verified documents', () => {
  assert.match(service, /PPAP_APQP_GATES_INCOMPLETE/);
  assert.match(service, /PPAP_DOCUMENTS_UNVERIFIED/);
  assert.match(service, /verifyPpapDocument/);
  assert.match(routes, /ppap\/:id\/documents\/verify/);
  assert.match(ppapModel, /verifiedBy/);
  assert.match(ppapModel, /verifiedAt/);
});
test('ECR has explicit implementation and independent effectiveness verification', () => {
  assert.match(service, /implementEcr/);
  assert.match(service, /verifyEcr/);
  assert.match(service, /ECR_VERIFICATION_SEPARATION_OF_DUTIES/);
  assert.match(routes, /ecr\/:id\/implement/);
  assert.match(routes, /ecr\/:id\/verify/);
  assert.match(ecrModel, /implementationEvidence/);
  assert.match(ecrModel, /verificationEvidence/);
});
test('typed aggregate history route remains available', () => {
  assert.match(routes, /:type\/:id\/history/);
});

test('all PPAP and ECR state transitions require a positive expectedVersion', () => {
  for (const fn of ['submitPpap', 'reviewPpap', 'submitEcr', 'decideEcr']) {
    const start = service.indexOf(`async function ${fn}(`);
    assert.notEqual(start, -1, `${fn} exists`);
    const next = service.indexOf('\nasync function ', start + 1);
    const body = service.slice(start, next === -1 ? service.length : next);
    assert.ok(body.includes('Number.isInteger(input.expectedVersion)'), `${fn} validates expectedVersion`);
    assert.ok(body.includes('input.expectedVersion < 1'), `${fn} rejects non-positive versions`);
  }
});
test('PPAP product must match its APQP project', () => {
  assert.match(service, /PPAP_PRODUCT_MISMATCH/);
});
