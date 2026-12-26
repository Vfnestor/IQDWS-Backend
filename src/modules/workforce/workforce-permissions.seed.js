'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');
const GRANTS = {
  quality_manager: ['workforce:create', 'workforce:read', 'workforce:update', 'workforce:assess'],
  auditor: ['workforce:read'],
  standard_user: []
};
async function ensureWorkforcePermissions() {
  const ids = new Map();
  for (const code of [...new Set(Object.values(GRANTS).flat())]) {
    const [resource, action] = code.split(':');
    const row = await Permission.findOneAndUpdate(
      { resource, action },
      { $setOnInsert: { resource, action, description: `${action} ${resource}` } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    ids.set(code, row._id);
  }
  const managed = await Permission.find({ resource: 'workforce' }).distinct('_id');
  for (const [roleCode, codes] of Object.entries(GRANTS)) {
    const role = await Role.findOne({ code: roleCode, isSystem: true });
    if (!role) continue;
    await Role.updateOne({ _id: role._id }, { $pull: { permissions: { $in: managed } } });
    if (codes.length) await Role.updateOne(
      { _id: role._id },
      { $addToSet: { permissions: { $each: codes.map(code => ids.get(code)) } } }
    );
  }
}
module.exports = { ensureWorkforcePermissions };
