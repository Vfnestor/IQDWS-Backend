'use strict';
const mongoose = require('mongoose');
const Apqp = require('./apqp.model');
const Ppap = require('./ppap.model');
const Ecr = require('./ecr.model');
const Event = require('./apqp-event.model');
const Site = require('../organization/site.model');
const { evaluatePrincipal } = require('../identity/policy.engine');
const fail = (code, status=400) => Object.assign(new Error(code), { code, status });
const validId = v => mongoose.isValidObjectId(v);
const admin = a => a?.role === 'system_admin' && a?.status === 'active';
async function scope(siteId, actor) {
  if (!validId(siteId)) throw fail('APQP_SITE_INVALID');
  const q = { _id: siteId, status: 'active' };
  if (!admin(actor)) q.organizationId = actor.organizationId;
  const s = await Site.findOne(q).select('_id organizationId').lean();
  if (!s) throw fail('APQP_SCOPE_FORBIDDEN',403);
  return s;
}
async function permit(actor, action, org, site) {
  if (!actor || actor.status !== 'active') throw fail('AUTH_REQUIRED',401);
  if (!admin(actor) && !(await evaluatePrincipal(actor,'apqp',action,{organizationId:org,siteId:site}))) throw fail('FORBIDDEN',403);
}
async function event(session, type, doc, actor, action, fromStatus, details={}) {
  await Event.create([{ aggregateType:type, aggregateId:doc._id, organizationId:doc.organizationId, siteId:doc.siteId, actorId:actor._id, action, fromStatus, toStatus:doc.status, version:doc.version, details }], {session});
}
const text = (v,max,required=true) => typeof v==='string' && v.length<=max && (!required || !!v.trim());
async function createProject(x,a) {
  if (!text(x?.title,180)||!text(x?.productCode,80)||!text(x?.customer||'',180,false)) throw fail('APQP_INPUT_INVALID');
  const s=await scope(x.siteId,a); await permit(a,'create',s.organizationId,s._id);
  const session=await mongoose.startSession(); let out;
  try { await session.withTransaction(async()=>{ const [d]=await Apqp.create([{number:`APQP-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`,organizationId:s.organizationId,siteId:s._id,title:x.title.trim(),productCode:x.productCode.trim(),customer:(x.customer||'').trim(),targetLaunchDate:x.targetLaunchDate?new Date(x.targetLaunchDate):null,createdBy:a._id}],{session}); await event(session,'apqp',d,a,'created',null); out=d; }); return out; } finally { await session.endSession(); }
}
async function listProjects({actor,siteId,limit=50}={}) { const s=await scope(siteId,actor); await permit(actor,'read',s.organizationId,s._id); return Apqp.find({organizationId:s.organizationId,siteId:s._id}).sort({updatedAt:-1}).limit(Math.min(Math.max(parseInt(limit,10)||50,1),100)).populate('createdBy','email').lean(); }
async function updateProject(id,x,a) {
  if(!validId(id)||!Number.isInteger(x?.expectedVersion)||x.expectedVersion<1)throw fail('APQP_INPUT_INVALID');
  const old=await Apqp.findById(id).lean(); if(!old)throw fail('APQP_NOT_FOUND',404); await permit(a,'update',old.organizationId,old.siteId);
  const session=await mongoose.startSession();let out;
  try { await session.withTransaction(async()=>{const d=await Apqp.findOne({_id:id,version:x.expectedVersion}).session(session);if(!d)throw fail('APQP_VERSION_CONFLICT',409);if(['completed','cancelled'].includes(d.status))throw fail('APQP_LOCKED',409);const from=d.status;
    if(x.title!==undefined){if(!text(x.title,180))throw fail('APQP_TITLE_INVALID');d.title=x.title.trim();}
    if(x.customer!==undefined){if(!text(x.customer,180,false))throw fail('APQP_CUSTOMER_INVALID');d.customer=x.customer.trim();}
    if(x.status!==undefined&&!['draft','active','on_hold','completed','cancelled'].includes(x.status))throw fail('APQP_STATUS_INVALID');
    if(x.status!==undefined)d.status=x.status;
    if(x.gate!==undefined){const g=x.gate;if(!g||!['planning','product_design','process_design','validation','launch'].includes(g.code)||!['not_started','in_progress','passed','blocked'].includes(g.status))throw fail('APQP_GATE_INVALID');const target=d.gates.find(v=>v.code===g.code);if(!target)throw fail('APQP_GATE_NOT_FOUND');if(g.evidence!==undefined){if(!text(g.evidence,3000,false))throw fail('APQP_EVIDENCE_INVALID');target.evidence=g.evidence;}target.status=g.status;target.ownerId=g.ownerId||target.ownerId;target.dueDate=g.dueDate?new Date(g.dueDate):target.dueDate;if(g.status==='passed'){target.reviewedBy=a._id;target.reviewedAt=new Date();}}
    d.version+=1;await d.save({session});await event(session,'apqp',d,a,'updated',from,{fields:Object.keys(x).filter(k=>k!=='expectedVersion')});out=d;});return out; } finally { await session.endSession(); }
}
async function createPpap(x,a) {
  if(!validId(x?.apqpProjectId)||!text(x.productCode,80)||!Number.isInteger(x.level)||x.level<1||x.level>5||!text(x.reason,1000)||!Array.isArray(x.documents)||x.documents.length>30)throw fail('PPAP_INPUT_INVALID');
  const p=await Apqp.findById(x.apqpProjectId).lean();if(!p)throw fail('APQP_NOT_FOUND',404);await permit(a,'create',p.organizationId,p.siteId);
  const docs=x.documents.map(d=>{if(!text(d?.code,40)||!text(d?.reference,500))throw fail('PPAP_DOCUMENT_INVALID');return{code:d.code.trim(),reference:d.reference.trim(),verified:false};});
  const session=await mongoose.startSession();let out;try{await session.withTransaction(async()=>{const [d]=await Ppap.create([{number:`PPAP-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`,organizationId:p.organizationId,siteId:p.siteId,apqpProjectId:p._id,productCode:x.productCode.trim(),level:x.level,reason:x.reason.trim(),documents:docs,submittedBy:a._id}],{session});await event(session,'ppap',d,a,'created',null);out=d;});return out;}finally{await session.endSession();}
}
async function listPpap({actor,siteId,limit=50}={}){const s=await scope(siteId,actor);await permit(actor,'read',s.organizationId,s._id);return Ppap.find({organizationId:s.organizationId,siteId:s._id}).sort({updatedAt:-1}).limit(Math.min(Math.max(parseInt(limit,10)||50,1),100)).populate('apqpProjectId','number title').lean();}
async function reviewPpap(id,x,a){if(!validId(id)||!Number.isInteger(x?.expectedVersion)||!['approved','rejected','interim'].includes(x.decision)||!text(x.comment||'',3000,false))throw fail('PPAP_REVIEW_INVALID');const old=await Ppap.findById(id).lean();if(!old)throw fail('PPAP_NOT_FOUND',404);await permit(a,'approve',old.organizationId,old.siteId);if(String(old.submittedBy)===String(a._id))throw fail('PPAP_SEPARATION_OF_DUTIES',403);const s=await mongoose.startSession();let out;try{await s.withTransaction(async()=>{const d=await Ppap.findOne({_id:id,version:x.expectedVersion,status:{$in:['draft','submitted','under_review']}}).session(s);if(!d)throw fail('PPAP_VERSION_CONFLICT',409);const from=d.status;d.status=x.decision;d.reviewComment=x.comment||'';d.reviewedBy=a._id;d.reviewedAt=new Date();d.version++;await d.save({session:s});await event(s,'ppap',d,a,'reviewed',from,{decision:x.decision});out=d;});return out;}finally{await s.endSession();}}
async function createEcr(x,a){if(!text(x?.title,180)||!text(x.description,5000)||!text(x.reason,2000)||!text(x.impact,3000)||!['product','process','material','software','document'].includes(x.changeType))throw fail('ECR_INPUT_INVALID');const s=await scope(x.siteId,a);await permit(a,'create',s.organizationId,s._id);const session=await mongoose.startSession();let out;try{await session.withTransaction(async()=>{const [d]=await Ecr.create([{number:`ECR-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`,organizationId:s.organizationId,siteId:s._id,title:x.title.trim(),description:x.description.trim(),reason:x.reason.trim(),impact:x.impact.trim(),affectedItems:Array.isArray(x.affectedItems)?x.affectedItems.slice(0,100):[],changeType:x.changeType,createdBy:a._id}],{session});await event(session,'ecr',d,a,'created',null);out=d;});return out;}finally{await session.endSession();}}
async function listEcr({actor,siteId,limit=50}={}){const s=await scope(siteId,actor);await permit(actor,'read',s.organizationId,s._id);return Ecr.find({organizationId:s.organizationId,siteId:s._id}).sort({updatedAt:-1}).limit(Math.min(Math.max(parseInt(limit,10)||50,1),100)).populate('createdBy','email').populate('reviewerId','email').lean();}
async function decideEcr(id,x,a){if(!validId(id)||!Number.isInteger(x?.expectedVersion)||!['approved','rejected'].includes(x.decision)||!text(x.comment||'',3000,false))throw fail('ECR_DECISION_INVALID');const old=await Ecr.findById(id).lean();if(!old)throw fail('ECR_NOT_FOUND',404);await permit(a,'approve',old.organizationId,old.siteId);if(String(old.createdBy)===String(a._id))throw fail('ECR_SEPARATION_OF_DUTIES',403);const s=await mongoose.startSession();let out;try{await s.withTransaction(async()=>{const d=await Ecr.findOne({_id:id,version:x.expectedVersion,status:{$in:['draft','submitted','in_review']}}).session(s);if(!d)throw fail('ECR_VERSION_CONFLICT',409);const from=d.status;d.status=x.decision;d.reviewerId=a._id;d.decisionComment=x.comment||'';d.version++;await d.save({session:s});await event(s,'ecr',d,a,'decided',from,{decision:x.decision});out=d;});return out;}finally{await s.endSession();}}
async function history(id,{actor}={}){if(!validId(id))throw fail('APQP_ID_INVALID');const d=await Event.findOne({aggregateId:id}).select('organizationId siteId').lean();if(!d)throw fail('APQP_HISTORY_NOT_FOUND',404);await permit(actor,'read',d.organizationId,d.siteId);return Event.find({aggregateId:id}).sort({version:1}).populate('actorId','email').lean();}
module.exports={createProject,listProjects,updateProject,createPpap,listPpap,reviewPpap,createEcr,listEcr,decideEcr,history};
