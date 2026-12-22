'use strict';
const Permission = require('../identity/permission.model');
const Role = require('../identity/role.model');
const GRANTS = { quality_manager: ['warranty:create','warranty:read','warranty:triage','warranty:authorize_repair','warranty:complete_repair','warranty:report'], auditor: ['warranty:read','warranty:report'] };
async function ensureWarrantyPermissions() {
  const ids = new Map();
  for (const code of [...new Set(Object.values(GRANTS).flat())]) {
    const [resource, action] = code.split(':');
    const p = await Permission.findOneAndUpdate({resource,action},{$setOnInsert:{description:`${action} ${resource}`}},{upsert:true,new:true,setDefaultsOnInsert:true});
    ids.set(code,p._id);
  }
  const managed = await Permission.find({resource:'warranty'}).distinct('_id');
  for (const [roleCode, grants] of Object.entries(GRANTS)) {
    const role = await Role.findOne({code:roleCode,isSystem:true});
    if (!role) continue;
    await Role.updateOne({_id:role._id},{$pull:{permissions:{$in:managed}}});
    if (grants.length) await Role.updateOne({_id:role._id},{$addToSet:{permissions:{$each:grants.map(x=>ids.get(x))}}});
  }
}
module.exports={ensureWarrantyPermissions};
