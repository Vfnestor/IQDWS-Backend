'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  claimNo: { type: String, required: true, unique: true, trim: true, uppercase: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  vin: { type: String, required: true, trim: true, uppercase: true, minlength: 11, maxlength: 17 },
  productCode: { type: String, trim: true, maxlength: 80, default: '' },
  customerName: { type: String, required: true, trim: true, maxlength: 160 },
  purchaseDate: { type: Date, required: true },
  warrantyStartAt: { type: Date, required: true },
  warrantyEndAt: { type: Date, required: true },
  mileageAtClaim: { type: Number, required: true, min: 0 },
  mileageLimit: { type: Number, min: 0, default: null },
  symptom: { type: String, required: true, trim: true, maxlength: 4000 },
  defectCode: { type: String, trim: true, maxlength: 80, default: '' },
  status: { type: String, enum: ['submitted', 'under_review', 'accepted', 'rejected', 'repair_authorized', 'repaired', 'closed'], default: 'submitted', index: true },
  eligibility: { type: String, enum: ['pending', 'eligible', 'expired', 'mileage_exceeded', 'manual_review'], default: 'pending' },
  triageNote: { type: String, default: '', maxlength: 2000 },
  rejectionReason: { type: String, default: '', maxlength: 1000 },
  repairAuthorization: { type: mongoose.Schema.Types.Mixed, default: null },
  repairCost: { type: Number, min: 0, default: 0 },
  partsCost: { type: Number, min: 0, default: 0 },
  laborCost: { type: Number, min: 0, default: 0 },
  repairHistory: [{ at: Date, description: String, cost: Number, actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
  linkedNcrId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ncr', default: null },
  linkedEcrId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ecr', default: null },
  linkedDefectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Defect', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, siteId: 1, createdAt: -1 });
schema.index({ vin: 1, createdAt: -1 });
module.exports = mongoose.models.WarrantyClaim || mongoose.model('WarrantyClaim', schema);
