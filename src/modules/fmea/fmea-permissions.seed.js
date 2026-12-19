'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');

const GRANTS = {
  quality_manager: ['fmea:create', 'fmea:read', 'fmea:update', 'fmea:approve'],
  auditor: ['fmea:read'],
  standard_user: []
};

async function ensureFmeaPermissions() {
  const ids = new Map();
  const codes = [...new Set(Object.values(GRANTS).flat())];
  for (const code of codes) {
    const [resource, action] = code.split(':');
    const permission = await Permission.findOneAndUpdate(
      { resource, action },
      { $setOnInsert: { resource, action, description: `${action} ${resource}` } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    ids.set(code, permission._id);
  }

  const managed = await Permission.find({ resource: 'fmea' }).distinct('_id');
  for (const [roleCode, roleCodes] of Object.entries(GRANTS)) {
    const role = await Role.findOne({ code: roleCode, isSystem: true });
    if (!role) continue;
    await Role.updateOne({ _id: role._id }, { $pull: { permissions: { $in: managed } } });
    if (roleCodes.length) {
      await Role.updateOne(
        { _id: role._id },
        { $addToSet: { permissions: { $each: roleCodes.map(code => ids.get(code)) } } }
      );
    }
  }
}
module.exports = { ensureFmeaPermissions };
