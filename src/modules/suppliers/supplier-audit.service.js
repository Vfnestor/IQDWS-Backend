'use strict';
const mongoose=require('mongoose');
const Supplier=require('./supplier.model');
const SupplierAudit=require('./supplier-audit.model');
const Event=require('./supplier-audit-event.model');
const Site=require('../organization/site.model');
const User=require('../identity/user.model');
const {evaluatePrincipal}=require('../identity/policy.engine');

function fail(code,status=400){return Object.assign(new Error(code),{code,status});}
function same(a,b){return a!=null&&b!=null&&String(a)===String(b);}
function isAdmin(actor){return actor?.role==='system_admin'&&actor.status==='active';}
async function requirePermit(actor,action,org,site){
  if(isAdmin(actor))return;
  if(!await evaluatePrincipal(actor,'supplier_audits',action,{organizationId:org,siteId:site}))throw fail('FORBIDDEN',403);
}

/*
 * Validate team membership against real, active role assignments.
 * Do not synthesize a system_admin principal here: doing so would make
 * this check unconditionally true and bypass organization/site boundaries.
 */
async function assertActiveUsers(ids,organizationId,siteId){
  const normalized=[...new Set((ids||[]).map(String))];
  if(normalized.length>20||normalized.some(id=>!mongoose.isValidObjectId(id)))throw fail('SUPPLIER_AUDIT_TEAM_INVALID',422);
  if(!normalized.length)return;
  const users=await User.find({_id:{$in:normalized},organizationId,status:'active'}).select('_id roleAssignments').lean();
  if(users.length!==normalized.length)throw fail('SUPPLIER_AUDIT_TEAM_INVALID',422);
  for(const user of users){
    const eligible=(user.roleAssignments||[]).some(a=>
      a.status==='active'&&(
        a.scopeType==='global'||
        (a.scopeType==='organization'&&same(a.organizationId,organizationId))||
        (a.scopeType==='site'&&same(a.organizationId,organizationId)&&same(a.siteId,siteId))
      )
    );
    if(!eligible)throw fail('SUPPLIER_AUDIT_TEAM_SCOPE_INVALID',403);
  }
}
async function append(session,a,actor,eventType,from,to,changes){
  await Event.create([{aggregateId:a._id,organizationId:a.organizationId,siteId:a.siteId,eventType,actorId:actor._id,fromStatus:from,toStatus:to,version:a.version,changes,occurredAt:new Date()}],{session});
}
async function resolveSupplier(supplierId,actor){
  if(!mongoose.isValidObjectId(supplierId))throw fail('SUPPLIER_AUDIT_INPUT_INVALID');
  const supplier=await Supplier.findById(supplierId).lean();
  if(!supplier||supplier.status==='inactive'||supplier.status==='suspended')throw fail('SUPPLIER_NOT_AVAILABLE',404);
  if(!isAdmin(actor)&&!same(supplier.organizationId,actor.organizationId))throw fail('SUPPLIER_SCOPE_FORBIDDEN',403);
  return supplier;
}
async function create(x,actor){
  if(!mongoose.isValidObjectId(x?.siteId)||!['process','system','product','special_process','remote'].includes(x?.type)||typeof x.scope!=='string'||!x.scope.trim()||x.scope.length>2000)throw fail('SUPPLIER_AUDIT_INPUT_INVALID');
  const supplier=await resolveSupplier(x.supplierId,actor);
  const site=await Site.findOne({_id:x.siteId,organizationId:supplier.organizationId,status:'active'}).lean();
  if(!site)throw fail('SUPPLIER_AUDIT_SITE_INVALID',403);
  await requirePermit(actor,'create',supplier.organizationId,site._id);
  const plannedAt=new Date(x.plannedAt);
  if(!x.plannedAt||Number.isNaN(plannedAt.getTime()))throw fail('SUPPLIER_AUDIT_DATE_INVALID');
  const lead=x.leadAuditorId||actor._id;
  const ids=[lead,...(Array.isArray(x.teamIds)?x.teamIds:[])];
  await assertActiveUsers(ids,supplier.organizationId,site._id);
  const session=await mongoose.startSession();let result;
  try{await session.withTransaction(async()=>{
    const number=`SA-${plannedAt.getUTCFullYear()}-${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`;
    const [a]=await SupplierAudit.create([{organizationId:supplier.organizationId,siteId:site._id,supplierId:supplier._id,number,type:x.type,scope:x.scope.trim(),criteria:String(x.criteria||'').trim().slice(0,1000),plannedAt,leadAuditorId:lead,teamIds:[...new Set(ids.map(String))].filter(v=>v!==String(lead)),createdBy:actor._id}],{session});
    await append(session,a,actor,'supplier_audit.created',null,'planned',{supplierId:String(supplier._id)});result=a;
  });return result;}finally{await session.endSession();}
}
async function update(id,x,actor){
  if(!mongoose.isValidObjectId(id)||!Number.isInteger(x?.expectedVersion)||x.expectedVersion<1)throw fail('SUPPLIER_AUDIT_INPUT_INVALID');
  const initial=await SupplierAudit.findById(id).lean();if(!initial)throw fail('SUPPLIER_AUDIT_NOT_FOUND',404);
  await requirePermit(actor,'update',initial.organizationId,initial.siteId);
  const session=await mongoose.startSession();let result;
  try{await session.withTransaction(async()=>{
    const a=await SupplierAudit.findOne({_id:id,version:x.expectedVersion,organizationId:initial.organizationId,siteId:initial.siteId}).session(session);
    if(!a)throw fail('SUPPLIER_AUDIT_VERSION_CONFLICT',409);
    if(['approved','cancelled'].includes(a.status))throw fail('SUPPLIER_AUDIT_LOCKED',409);
    const from=a.status,allowed=['scope','criteria','plannedAt','teamIds','summary','findings'];
    for(const k of Object.keys(x))if(!['expectedVersion','status',...allowed].includes(k))throw fail('SUPPLIER_AUDIT_FIELD_NOT_ALLOWED');
    if(x.teamIds!==undefined){
      if(!Array.isArray(x.teamIds))throw fail('SUPPLIER_AUDIT_TEAM_INVALID');
      await assertActiveUsers(x.teamIds,a.organizationId,a.siteId);
      if(x.teamIds.some(v=>same(v,a.leadAuditorId)))throw fail('SUPPLIER_AUDIT_TEAM_INVALID');
      a.teamIds=[...new Set(x.teamIds.map(String))];
    }
    for(const k of allowed)if(x[k]!==undefined&&k!=='teamIds'){
      if(k==='plannedAt'){const d=new Date(x[k]);if(Number.isNaN(d.getTime()))throw fail('SUPPLIER_AUDIT_DATE_INVALID');a.plannedAt=d;}
      else if(k==='findings'){
        if(!Array.isArray(x[k])||x[k].length>100)throw fail('SUPPLIER_AUDIT_FINDINGS_INVALID');
        const ownerIds=x[k].map(f=>f.ownerId).filter(Boolean);if(ownerIds.length)await assertActiveUsers(ownerIds,a.organizationId,a.siteId);
        a.findings=x[k].map(f=>{
          if(!f||typeof f.title!=='string'||!f.title.trim()||f.title.length>180||typeof f.description!=='string'||!f.description.trim()||f.description.length>3000||!['observation','minor','major','critical'].includes(f.severity))throw fail('SUPPLIER_AUDIT_FINDING_INVALID');
          const dueDate=f.dueDate?new Date(f.dueDate):null;if(dueDate&&Number.isNaN(dueDate.getTime()))throw fail('SUPPLIER_AUDIT_FINDING_DATE_INVALID');
          return{_id:f._id,code:String(f.code||'').slice(0,32),title:f.title.trim(),description:f.description.trim(),severity:f.severity,clause:String(f.clause||'').slice(0,80),dueDate,ownerId:f.ownerId||null,status:['open','corrective_action_submitted','verified','accepted'].includes(f.status)?f.status:'open'};
        });
      }else{if(typeof x[k]!=='string'||x[k].length>(k==='scope'?2000:1000))throw fail('SUPPLIER_AUDIT_FIELD_INVALID');a[k]=x[k].trim();}
    }
    if(x.status!==undefined){
      const next={planned:'in_progress',in_progress:'submitted'}[a.status];
      if(x.status!==next)throw fail('SUPPLIER_AUDIT_TRANSITION_INVALID',409);
      if(x.status==='submitted'&&(!a.summary.trim()||a.findings.some(f=>!f.title.trim())))throw fail('SUPPLIER_AUDIT_INCOMPLETE',409);
      a.status=x.status;if(x.status==='submitted')a.submittedAt=new Date();
    }
    a.version+=1;await a.save({session});await append(session,a,actor,'supplier_audit.updated',from,a.status,Object.fromEntries([...allowed,'status'].filter(k=>x[k]!==undefined).map(k=>[k,true])));result=a;
  });return result;}finally{await session.endSession();}
}
async function approve(id,x,actor){
  if(!mongoose.isValidObjectId(id)||!Number.isInteger(x?.expectedVersion)||x.expectedVersion<1)throw fail('SUPPLIER_AUDIT_INPUT_INVALID');
  const initial=await SupplierAudit.findById(id).lean();if(!initial)throw fail('SUPPLIER_AUDIT_NOT_FOUND',404);
  await requirePermit(actor,'approve',initial.organizationId,initial.siteId);
  if(same(actor._id,initial.createdBy)||same(actor._id,initial.leadAuditorId))throw fail('SUPPLIER_AUDIT_SEPARATION_OF_DUTIES',403);
  const session=await mongoose.startSession();let result;
  try{await session.withTransaction(async()=>{const a=await SupplierAudit.findOne({_id:id,version:x.expectedVersion,status:'submitted'}).session(session);if(!a)throw fail('SUPPLIER_AUDIT_VERSION_CONFLICT',409);const from=a.status;a.status='approved';a.approvedBy=actor._id;a.approvedAt=new Date();a.version+=1;await a.save({session});await append(session,a,actor,'supplier_audit.approved',from,a.status,{});result=a;});return result;}finally{await session.endSession();}
}
async function list({actor,siteId,supplierId,organizationId,limit=50}={}){
  const org=organizationId||(isAdmin(actor)?null:actor.organizationId);
  if(!isAdmin(actor)&&!mongoose.isValidObjectId(siteId))throw fail('SUPPLIER_AUDIT_SITE_REQUIRED');
  if(isAdmin(actor)&&!org&&!siteId)throw fail('SUPPLIER_AUDIT_SCOPE_REQUIRED');
  const q={};
  if(org){if(!mongoose.isValidObjectId(org))throw fail('SUPPLIER_AUDIT_SCOPE_INVALID');q.organizationId=org;}
  if(siteId){if(!mongoose.isValidObjectId(siteId))throw fail('SUPPLIER_AUDIT_SITE_INVALID');q.siteId=siteId;}
  if(!isAdmin(actor)){const site=await Site.findOne({_id:siteId,status:'active',organizationId:actor.organizationId}).lean();if(!site)throw fail('SUPPLIER_AUDIT_SCOPE_FORBIDDEN',403);}
  await requirePermit(actor,'read',q.organizationId||actor.organizationId,q.siteId);
  if(supplierId){if(!mongoose.isValidObjectId(supplierId))throw fail('SUPPLIER_ID_INVALID');q.supplierId=supplierId;}
  return SupplierAudit.find(q).sort({plannedAt:-1,_id:-1}).limit(Math.min(Math.max(parseInt(limit,10)||50,1),100)).populate('supplierId','code name').populate('leadAuditorId','email').populate('approvedBy','email').lean();
}
async function history(id,{actor,limit=100}={}){
  if(!mongoose.isValidObjectId(id))throw fail('SUPPLIER_AUDIT_ID_INVALID');
  const a=await SupplierAudit.findById(id).select('_id organizationId siteId').lean();if(!a)throw fail('SUPPLIER_AUDIT_NOT_FOUND',404);
  await requirePermit(actor,'read',a.organizationId,a.siteId);
  return Event.find({aggregateId:a._id,organizationId:a.organizationId,siteId:a.siteId}).sort({version:1}).limit(Math.min(Math.max(parseInt(limit,10)||100,1),200)).populate('actorId','email').lean();
}
module.exports={create,update,approve,list,history};
