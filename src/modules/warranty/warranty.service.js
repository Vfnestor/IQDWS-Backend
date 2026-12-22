'use strict';
const mongoose = require('mongoose');
const Claim = require('./warranty-claim.model');
const Event = require('./warranty-event.model');
const { evaluatePrincipal } = require('../identity/policy.engine');
const Site = require('../organization/site.model');
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function cleanVin(value) {
  const vin = String(value || '').trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/.test(vin)) throw fail('WARRANTY_VIN_INVALID');
  return vin;
}
async function permitted(user, action, context) {
  if (!await evaluatePrincipal(user, 'warranty', action, context)) throw fail('FORBIDDEN', 403);
}
function eligibility(input, now = new Date()) {
  const end = new Date(input.warrantyEndAt);
  if (Number.isNaN(end.getTime())) throw fail('WARRANTY_DATES_INVALID');
  if (end < now) return 'expired';
  if (input.warrantyStartAt && new Date(input.warrantyStartAt) > now) return 'manual_review';
  if (input.mileageLimit != null && Number(input.mileageAtClaim) > Number(input.mileageLimit)) return 'mileage_exceeded';
  return 'eligible';
}
async function create(input, user, request) {
  const siteId = input.siteId;
  if (!mongoose.isValidObjectId(input.organizationId) || !mongoose.isValidObjectId(siteId)) throw fail('WARRANTY_SCOPE_INVALID');
  const site = await Site.findOne({ _id: siteId, organizationId: input.organizationId, status: 'active' }).select('_id organizationId');
  if (!site) throw fail('WARRANTY_SCOPE_INVALID');
  const context = { organizationId: site.organizationId, siteId: site._id };
  await permitted(user, 'create', context);
  const purchaseDate = new Date(input.purchaseDate), warrantyStartAt = new Date(input.warrantyStartAt), warrantyEndAt = new Date(input.warrantyEndAt);
  const mileage = Number(input.mileageAtClaim);
  if ([purchaseDate, warrantyStartAt, warrantyEndAt].some(d => Number.isNaN(d.getTime())) ||
      purchaseDate > new Date() || warrantyStartAt > warrantyEndAt || purchaseDate > warrantyEndAt ||
      !Number.isFinite(mileage) || mileage < 0 ||
      (input.mileageLimit != null && (!Number.isFinite(Number(input.mileageLimit)) || Number(input.mileageLimit) < 0)) ||
      typeof input.customerName !== 'string' || !input.customerName.trim() ||
      typeof input.symptom !== 'string' || !input.symptom.trim()) throw fail('WARRANTY_INPUT_INVALID');
  const session = await mongoose.startSession(); let claim;
  try {
    await session.withTransaction(async () => {
      [claim] = await Claim.create([{
        claimNo: `WC-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${new mongoose.Types.ObjectId().toString().slice(-6).toUpperCase()}`,
        organizationId: site.organizationId, siteId: site._id, vin: cleanVin(input.vin),
        productCode: String(input.productCode || '').trim(), customerName: input.customerName.trim(),
        purchaseDate, warrantyStartAt, warrantyEndAt, mileageAtClaim: mileage,
        mileageLimit: input.mileageLimit == null ? null : Number(input.mileageLimit),
        symptom: input.symptom.trim(), defectCode: String(input.defectCode || '').trim(),
        eligibility: eligibility({ warrantyStartAt, warrantyEndAt, mileageAtClaim: mileage, mileageLimit: input.mileageLimit }),
        createdBy: user._id
      }], { session });
      await Event.create([{ claimId: claim._id, actorId: user._id, action: 'claim.created', after: claim.toObject(),
        requestId: request.id || null, ipAddress: request.ip || '' }], { session });
    });
  } finally { await session.endSession(); }
  return claim;
}
async function list(user, filters = {}) {
  const query = {};
  if (user.role !== 'system_admin') {
    if (!user.organizationId) throw fail('WARRANTY_SCOPE_REQUIRED', 403);
    query.organizationId = user.organizationId;
  }
  if (filters.siteId) {
    if (!mongoose.isValidObjectId(filters.siteId)) throw fail('WARRANTY_SCOPE_INVALID');
    if (query.siteId && !query.siteId.$in.some(x => String(x) === String(filters.siteId))) throw fail('WARRANTY_SCOPE_FORBIDDEN',403);
    query.siteId = filters.siteId;
  }
  if (filters.status) query.status = filters.status;
  const rows = await Claim.find(query).sort({ createdAt: -1 }).limit(Math.min(Math.max(Number(filters.limit) || 50,1),100)).lean();
  const allowed = [];
  for (const row of rows) if (await evaluatePrincipal(user, 'warranty', 'read', { organizationId: row.organizationId, siteId: row.siteId })) allowed.push(row);
  return allowed;
}
async function transition({ id, input, user, request, action }) {
  if (!mongoose.isValidObjectId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('WARRANTY_VERSION_REQUIRED');
  const claim = await Claim.findById(id);
  if (!claim) throw fail('WARRANTY_CLAIM_NOT_FOUND', 404);
  await permitted(user, action, { organizationId: claim.organizationId, siteId: claim.siteId });
  const before = { status: claim.status, eligibility: claim.eligibility, triageNote: claim.triageNote,
    rejectionReason: claim.rejectionReason, repairAuthorization: claim.repairAuthorization, version: claim.version };
  const update = {};
  if (action === 'triage') {
    if (!['accepted','rejected','under_review'].includes(input.decision)) throw fail('WARRANTY_TRIAGE_INVALID');
    if (input.decision === 'rejected' && !String(input.rejectionReason || '').trim()) throw fail('WARRANTY_REJECTION_REASON_REQUIRED');
    if (input.decision === 'accepted' && claim.eligibility !== 'eligible') {
      throw fail('WARRANTY_NOT_ELIGIBLE_FOR_ACCEPTANCE', 409);
    }
    update.status = input.decision;
    update.triageNote = String(input.note || '').trim().slice(0,2000);
    update.rejectionReason = input.decision === 'rejected' ? String(input.rejectionReason).trim().slice(0,1000) : '';
    update.eligibility = claim.eligibility;
  } else if (action === 'authorize_repair') {
    if (claim.status !== 'accepted') throw fail('WARRANTY_REPAIR_REQUIRES_ACCEPTED_CLAIM', 409);
    const parts = Number(input.partsCost || 0), labor = Number(input.laborCost || 0);
    if (![parts,labor].every(v => Number.isFinite(v) && v >= 0)) throw fail('WARRANTY_COST_INVALID');
    update.status = 'repair_authorized'; update.partsCost = parts; update.laborCost = labor;
    update.repairCost = parts + labor;
    update.repairAuthorization = { authorizedBy: user._id, authorizedAt: new Date(), note: String(input.note || '').slice(0,1000) };
  } else throw fail('WARRANTY_ACTION_INVALID');
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      saved = await Claim.findOneAndUpdate({ _id: claim._id, version: input.expectedVersion },
        { $set: update, $inc: { version: 1 } }, { new: true, runValidators: true, session });
      if (!saved) throw fail('WARRANTY_VERSION_CONFLICT', 409);
      await Event.create([{ claimId: claim._id, actorId: user._id, action: action === 'triage' ? 'claim.triaged' : 'repair.authorized',
        before, after: { status: saved.status, eligibility: saved.eligibility, triageNote: saved.triageNote,
          rejectionReason: saved.rejectionReason, repairAuthorization: saved.repairAuthorization, version: saved.version },
        requestId: request.id || null, ipAddress: request.ip || '' }], { session });
    });
  } finally { await session.endSession(); }
  return saved;
}
async function history(id, user) {
  if (!mongoose.isValidObjectId(id)) throw fail('WARRANTY_CLAIM_NOT_FOUND',404);
  const claim = await Claim.findById(id).select('organizationId siteId');
  if (!claim) throw fail('WARRANTY_CLAIM_NOT_FOUND',404);
  await permitted(user,'read',{organizationId:claim.organizationId,siteId:claim.siteId});
  return Event.find({claimId:id}).sort({createdAt:1}).populate('actorId','email').lean();
}

async function completeRepair({ id, input, user, request }) {
  if (!mongoose.isValidObjectId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('WARRANTY_VERSION_REQUIRED');
  if (typeof input.description !== 'string' || !input.description.trim() || input.description.length > 3000) throw fail('WARRANTY_REPAIR_DESCRIPTION_REQUIRED');
  const claim = await Claim.findById(id);
  if (!claim) throw fail('WARRANTY_CLAIM_NOT_FOUND',404);
  await permitted(user,'complete_repair',{organizationId:claim.organizationId,siteId:claim.siteId});
  if (claim.status !== 'repair_authorized') throw fail('WARRANTY_REPAIR_NOT_AUTHORIZED',409);
  const parts = Number(input.partsCost ?? claim.partsCost), labor = Number(input.laborCost ?? claim.laborCost);
  if (![parts,labor].every(v => Number.isFinite(v) && v >= 0)) throw fail('WARRANTY_COST_INVALID');
  const links = {};
  for (const [field, Model] of [['linkedNcrId',require('../defects/ncr.model')],['linkedEcrId',require('../apqp/ecr.model')],['linkedDefectId',require('../defects/defect.model')]]) {
    const value = input[field];
    if (value == null || value === '') continue;
    if (!mongoose.isValidObjectId(value)) throw fail('WARRANTY_LINK_INVALID');
    const related = await Model.findOne({_id:value,organizationId:claim.organizationId,siteId:claim.siteId}).select('_id');
    if (!related) throw fail('WARRANTY_LINK_SCOPE_INVALID',403);
    links[field] = related._id;
  }
  const session = await mongoose.startSession(); let saved;
  try {
    await session.withTransaction(async()=>{
      saved = await Claim.findOneAndUpdate({_id:claim._id,version:input.expectedVersion,status:'repair_authorized'},
        {$set:{status:'repaired',partsCost:parts,laborCost:labor,repairCost:parts+labor,...links},
         $push:{repairHistory:{at:new Date(),description:input.description.trim(),cost:parts+labor,actorId:user._id}},
         $inc:{version:1}}, {new:true,runValidators:true,session});
      if(!saved) throw fail('WARRANTY_VERSION_CONFLICT',409);
      await Event.create([{claimId:claim._id,actorId:user._id,action:'repair.completed',
        before:{status:claim.status,version:claim.version,repairCost:claim.repairCost},
        after:{status:saved.status,version:saved.version,repairCost:saved.repairCost,links},
        requestId:request.id||null,ipAddress:request.ip||''}],{session});
    });
  } finally { await session.endSession(); }
  return saved;
}
async function report(user, filters = {}) {
  const match = {};
  if (user.role !== 'system_admin') {
    if (!user.organizationId) throw fail('WARRANTY_SCOPE_REQUIRED',403);
    match.organizationId = user.organizationId;
    if (Array.isArray(user.siteIds) && user.siteIds.length) match.siteId = {$in:user.siteIds};
  } else if (filters.organizationId && mongoose.isValidObjectId(filters.organizationId)) match.organizationId = filters.organizationId;
  if (filters.siteId) {
    if (!mongoose.isValidObjectId(filters.siteId)) throw fail('WARRANTY_SCOPE_INVALID');
    if (match.siteId?.$in && !match.siteId.$in.some(x=>String(x)===String(filters.siteId))) throw fail('WARRANTY_SCOPE_FORBIDDEN',403);
    match.siteId = filters.siteId;
  }
  const rows = await Claim.find(match).select('organizationId siteId vin status eligibility repairCost createdAt').lean();
  let total=0,accepted=0,rejected=0,cost=0; const byVin=new Map();
  for(const row of rows) {
    if(!await evaluatePrincipal(user,'warranty','report',{organizationId:row.organizationId,siteId:row.siteId})) continue;
    total++; if(row.status==='accepted'||row.status==='repair_authorized'||row.status==='repaired') accepted++;
    if(row.status==='rejected') rejected++; cost += Number(row.repairCost||0);
    byVin.set(row.vin,(byVin.get(row.vin)||0)+1);
  }
  return {total,accepted,rejected,totalRepairCost:cost,repeatFailureVins:[...byVin.entries()].filter(([,count])=>count>1).map(([vin,count])=>({vin,claims:count}))};
}
module.exports = { create, list, transition, completeRepair, report, history };

