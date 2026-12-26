'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');
const GRANTS = {
  quality_manager: [
    'continuous_improvement:create',
    'continuous_improvement:read',
    'continuous_improvement:update',
    'continuous_improvement:review',
    'continuous_improvement:complete',
    'continuous_improvement:verify'
  ],
  auditor: ['continuous_improvement:read'],
  standard_user: ['continuous_improvement:create', 'continuous_improvement:read']
};
async function ensureContinuousImprovementPermissions() {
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
  const managed = await Permission.find({ resource: 'continuous_improvement' }).distinct('_id');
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
module.exports = { ensureContinuousImprovementPermissions };
