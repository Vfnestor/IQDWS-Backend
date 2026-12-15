'use strict';
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const Defect = require('./defect.model');
const Ncr = require('./ncr.model');
const NcrAuditEvent = require('./ncr-audit-event.model');
const User = require('../identity/user.model');
const Role = require('../identity/role.model');
const Site = require('../organization/site.model');
const ds = require('./defect.service');
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function same(a,b) { return a != null && b != null && String(a) === String(b); }
async function audit(session, n, actor, eventType, fromStatus, toStatus, version, changes = {}) {
  await NcrAuditEvent.create([{ aggregateType:'ncr', aggregateId:n._id, organizationId:n.organizationId,
    siteId:n.siteId, eventType, actorId:actor._id, fromStatus, toStatus, version, changes, occurredAt:new Date() }], { session });
}
async function openFromDefect(id, input, actor) {
  if (!mongoose.isValidObjectId(id) || typeof input?.problemStatement !== 'string' || !input.problemStatement.trim() || input.problemStatement.length > 3000) throw fail('NCR_INPUT_INVALID');
  const d = await ds.load(id);
  await ds.requirePermit(actor,'ncr','create',d.organizationId,d.siteId);
  if (['closed','ncr_open'].includes(d.status)) throw fail('DEFECT_STATUS_CONFLICT',409);
  const session = await mongoose.startSession(); let result;
  try {
    await session.withTransaction(async () => {
      const current = await Defect.findOne({_id:d._id,organizationId:d.organizationId,siteId:d.siteId,status:d.status,version:d.version}).session(session);
      if (!current) throw fail('DEFECT_STATUS_CONFLICT',409);
      const [n] = await Ncr.create([{number:`NCR-${new Date().getUTCFullYear()}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
        defectId:d._id,organizationId:d.organizationId,siteId:d.siteId,problemStatement:input.problemStatement.trim(),createdBy:actor._id}],{session});
      const changed = await Defect.updateOne({_id:d._id,status:d.status,version:d.version},{$set:{status:'ncr_open'},$inc:{version:1}},{session});
      if (changed.modifiedCount !== 1) throw fail('DEFECT_STATUS_CONFLICT',409);
      await audit(session,n,actor,'ncr.created',null,'open',1,{defectId:String(d._id)}); result=n;
    });
    return result;
  } catch(e) { if(e.code===11000) throw fail('NCR_ALREADY_EXISTS',409); throw e; }
  finally { await session.endSession(); }
}
async function validateTeam(ids, org, site, session) {
  if (!Array.isArray(ids) || ids.length<1 || ids.length>20 || ids.some(x=>!mongoose.isValidObjectId(x))) throw fail('NCR_TEAM_INVALID');
  const unique=[...new Set(ids.map(String))]; if(unique.length!==ids.length) throw fail('NCR_TEAM_DUPLICATE');
  const siteDoc=await Site.findOne({_id:site,organizationId:org,status:'active'}).session(session).lean();
  if(!siteDoc) throw fail('NCR_SCOPE_INVALID',409);
  const users=await User.find({_id:{$in:unique},organizationId:org,status:'active'}).select('_id roleAssignments').session(session).lean();
  if(users.length!==unique.length) throw fail('NCR_TEAM_MEMBER_INVALID',422);
  const roleIds=[...new Set(users.flatMap(u=>(u.roleAssignments||[]).filter(a=>a.status==='active').map(a=>String(a.roleId))))];
  const roles=await Role.find({_id:{$in:roleIds},status:'active'}).select('_id scopeTypes').session(session).lean();
  const activeRoles=new Map(roles.map(r=>[String(r._id),r]));
  for(const u of users) {
    const ok=(u.roleAssignments||[]).some(a=>{
      if(a.status!=='active') return false;
      const role=activeRoles.get(String(a.roleId)); if(!role) return false;
      if(a.scopeType==='organization') return same(a.organizationId,org)&&role.scopeTypes.includes('organization');
      if(a.scopeType==='site') return same(a.organizationId,org)&&same(a.siteId,site)&&role.scopeTypes.includes('site');
      return false;
    });
    if(!ok) throw fail('NCR_TEAM_SCOPE_INVALID',422);
  }
  return unique;
}
async function update8D(id,input,actor) {
  if(!mongoose.isValidObjectId(id)||!Number.isInteger(input?.expectedVersion)||input.expectedVersion<1) throw fail('NCR_INPUT_INVALID');
  const initial=await Ncr.findById(id).lean(); if(!initial) throw fail('NCR_NOT_FOUND',404);
  await ds.requirePermit(actor,'ncr','manage',initial.organizationId,initial.siteId);
  if(initial.status==='closed') throw fail('NCR_ALREADY_CLOSED',409);
  const session=await mongoose.startSession(); let result;
  try {
    await session.withTransaction(async()=>{
      const n=await Ncr.findOne({_id:id,organizationId:initial.organizationId,siteId:initial.siteId,version:input.expectedVersion,status:{$ne:'closed'}}).session(session);
      if(!n) throw fail('NCR_VERSION_CONFLICT',409);
      const update={};
      for(const f of ['d1Team','d2ProblemDescription','d3Containment','d4RootCause','d5CorrectiveAction','d6ImplementationEvidence','d7Prevention']) {
        if(input[f]===undefined) continue;
        if(f==='d1Team') update[f]=await validateTeam(input[f],n.organizationId,n.siteId,session);
        else { const max=['d3Containment','d6ImplementationEvidence'].includes(f)?3000:5000;
          if(typeof input[f]!=='string'||input[f].length>max) throw fail('NCR_FIELD_INVALID'); update[f]=input[f].trim(); }
      }
      const from=n.status, order=['open','investigating','corrective_action','verification','closed'];
      if(input.status!==undefined) {
        if(order.indexOf(input.status)!==order.indexOf(n.status)+1) throw fail('NCR_STATUS_TRANSITION_INVALID',409);
        const merged={...n.toObject(),...update};
        if(input.status==='investigating'&&!merged.d1Team?.length) throw fail('NCR_TEAM_REQUIRED',409);
        if(input.status==='corrective_action'&&!merged.d4RootCause?.trim()) throw fail('NCR_ROOT_CAUSE_REQUIRED',409);
        if(input.status==='verification'&&!merged.d5CorrectiveAction?.trim()) throw fail('NCR_CORRECTIVE_ACTION_REQUIRED',409);
        if(input.status==='closed') {
          const required=['d2ProblemDescription','d3Containment','d4RootCause','d5CorrectiveAction','d6ImplementationEvidence','d7Prevention'];
          if(!merged.d1Team?.length||!required.every(k=>String(merged[k]||'').trim())) throw fail('NCR_8D_INCOMPLETE',409);
          await ds.requirePermit(actor,'ncr','approve',n.organizationId,n.siteId);
          if(same(actor._id,n.createdBy)) throw fail('NCR_SEPARATION_OF_DUTIES',403);
          if(input.approvalComment!==undefined&&(typeof input.approvalComment!=='string'||input.approvalComment.length>2000)) throw fail('NCR_APPROVAL_COMMENT_INVALID');
          update.closureApproval={approvedBy:actor._id,approvedAt:new Date(),comment:(input.approvalComment||'').trim()};
        }
        update.status=input.status;
      }
      if(!Object.keys(update).length) throw fail('NCR_UPDATE_EMPTY');
      for(const [k,v] of Object.entries(update)) n.set(k,v);
      n.version+=1; await n.save({session});
      const changes=Object.fromEntries(Object.keys(update).filter(k=>k!=='closureApproval').map(k=>[k,k==='d1Team'?update[k].map(String):true]));
      await audit(session,n,actor,input.status==='closed'?'ncr.approved_and_closed':'ncr.updated',from,n.status,n.version,changes);
      result=n;
    });
    return result;
  } finally { await session.endSession(); }
}
async function list({actor,siteId,limit=50}={}) {
  if(!mongoose.isValidObjectId(siteId)) throw fail('DEFECT_SITE_REQUIRED');
  const s=await Site.findOne({_id:siteId,status:'active'}).select('_id organizationId').lean();
  if(!s) throw fail('DEFECT_SCOPE_FORBIDDEN',403);
  await ds.requirePermit(actor,'ncr','read',s.organizationId,s._id);
  return Ncr.find({organizationId:s.organizationId,siteId:s._id}).sort({createdAt:-1,_id:-1})
    .limit(Math.min(Math.max(parseInt(limit,10)||50,1),100)).populate('createdBy','email').populate('d1Team','email')
    .populate('closureApproval.approvedBy','email').lean();
}
async function auditHistory(id,{actor,limit=100}={}) {
  if(!mongoose.isValidObjectId(id)) throw fail('NCR_ID_INVALID');
  const n=await Ncr.findById(id).select('_id organizationId siteId').lean();
  if(!n) throw fail('NCR_NOT_FOUND',404);
  await ds.requirePermit(actor,'ncr','read',n.organizationId,n.siteId);
  const events=await NcrAuditEvent.find({aggregateType:'ncr',aggregateId:n._id,organizationId:n.organizationId,siteId:n.siteId})
    .sort({version:1,occurredAt:1}).limit(Math.min(Math.max(parseInt(limit,10)||100,1),200))
    .populate('actorId','email').lean();
  return events;
}
module.exports={openFromDefect,update8D,list,validateTeam,auditHistory};
