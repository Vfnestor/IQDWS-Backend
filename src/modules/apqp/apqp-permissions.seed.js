'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');
// Only roles created by identity.service.js are referenced here.
const GRANTS = {
  quality_manager: ['apqp:create', 'apqp:read', 'apqp:update', 'apqp:submit', 'apqp:approve'],
  auditor: ['apqp:read'],
  standard_user: []
};
async function ensureApqpPermissions() {
  const ids = new Map();
  for (const code of [...new Set(Object.values(GRANTS).flat())]) {
    const [resource, action] = code.split(':');
    const permission = await Permission.findOneAndUpdate({ resource, action }, { $setOnInsert: { resource, action, description: `${action} ${resource}` } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    ids.set(code, permission._id);
  }
  const managed = await Permission.find({ resource: 'apqp' }).distinct('_id');
  for (const [code, grants] of Object.entries(GRANTS)) {
    const role = await Role.findOne({ code, isSystem: true });
    if (!role) continue;
    await Role.updateOne({ _id: role._id }, { $pull: { permissions: { $in: managed } } });
    if (grants.length) await Role.updateOne({ _id: role._id }, { $addToSet: { permissions: { $each: grants.map(grant => ids.get(grant)) } } });
  }
}
module.exports = { ensureApqpPermissions };
