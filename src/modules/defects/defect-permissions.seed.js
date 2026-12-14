'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');
const GRANTS = Object.freeze({
  standard_user: ['defects:create', 'defects:read_own'],
  quality_manager: ['defects:read_own', 'defects:read_site', 'defects:manage', 'ncr:create', 'ncr:read', 'ncr:manage']
});
async function ensureDefectPermissions() {
  const ids = new Map();
  for (const code of [...new Set(Object.values(GRANTS).flat())]) {
    const [resource, action] = code.split(':');
    const row = await Permission.findOneAndUpdate({ resource, action }, { $setOnInsert: { resource, action, description: `${action} ${resource}` } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    ids.set(code, row._id);
  }
  for (const [roleCode, codes] of Object.entries(GRANTS)) {
    await Role.updateOne({ code: roleCode, isSystem: true }, { $addToSet: { permissions: { $each: codes.map(code => ids.get(code)) } } });
  }
}
module.exports = { ensureDefectPermissions };
