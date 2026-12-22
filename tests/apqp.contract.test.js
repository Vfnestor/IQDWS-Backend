'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const service = read('src/modules/apqp/apqp.service.js');
const routes = read('src/routes/apqp.routes.js');
const seed = read('src/modules/apqp/apqp-permissions.seed.js');

test('APQP workflow exposes controlled Gate review and typed history', () => {
  assert.match(routes, /projects\/:[^']+\/gates\/review/);
  assert.match(routes, /projects\/:[^']+\/history/);
  assert.match(service, /APQP_PREVIOUS_GATE_NOT_PASSED/);
  assert.match(service, /APQP_SEPARATION_OF_DUTIES/);
  assert.match(service, /\['passed', 'blocked'\]/);
  assert.match(service, /aggregateId: id, aggregateType: type/);
});
test('APQP project update rejects direct terminal-state changes and unknown fields', () => {
  assert.match(service, /APQP_STATUS_TRANSITION_REQUIRES_WORKFLOW/);
  assert.match(service, /onlyKeys\(input, \['expectedVersion', 'title', 'customer', 'targetLaunchDate', 'status'\]\)/);
  assert.match(service, /dateValue\(input.targetLaunchDate\)/);
});
test('PPAP requires explicit submission before review', () => {
  assert.match(routes, /ppap\/:[^']+\/submit/);
  assert.match(service, /status: 'draft'\s*\}\)\.session\(session\)/);
  assert.match(service, /PPAP_DOCUMENTS_REQUIRED/);
  assert.match(service, /status: \{ \$in: \['submitted', 'under_review'\] \}/);
  assert.match(service, /PPAP_SEPARATION_OF_DUTIES/);
});
test('ECR requires explicit submission before decision', () => {
  assert.match(routes, /ecr\/:[^']+\/submit/);
  assert.match(service, /ECR_SUBMIT_OWNER_ONLY/);
  assert.match(service, /ECR_NOT_READY_FOR_DECISION/);
  assert.match(service, /ECR_SEPARATION_OF_DUTIES/);
});
test('permission seed only references built-in roles and includes submit permission', () => {
  assert.doesNotMatch(seed, /quality_engineer/);
  assert.match(seed, /quality_manager:[^\n]*apqp:submit/);
  assert.match(seed, /auditor:/);
  assert.match(seed, /standard_user:/);
});
test('APQP event log remains immutable', () => {
  const model = read('src/modules/apqp/apqp-event.model.js');
  for (const operation of ['updateMany', 'deleteMany', 'replaceOne', 'bulkWrite', 'APQP_EVENT_IMMUTABLE']) assert.ok(model.includes(operation), operation);
});
