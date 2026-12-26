'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

test('Admin module catalog exposes Phase 11 modules exactly once', () => {
  const source = fs.readFileSync(path.join(root, 'src/modules/administration/admin-users.service.js'), 'utf8');
  for (const code of ['workforce', 'continuous_improvement']) {
    assert.match(source, new RegExp(`code: '${code}'`));
    assert.equal((source.match(new RegExp(`code: '${code}'`, 'g')) || []).length, 1);
  }
});
