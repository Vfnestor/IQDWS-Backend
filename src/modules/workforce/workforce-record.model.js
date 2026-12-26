'use strict';
const mongoose = require('mongoose');

const competencySchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  level: { type: Number, required: true, min: 0, max: 5 },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null }
}, { timestamps: true });

const trainingSchema = new mongoose.Schema({
  courseCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
  title: { type: String, required: true, trim: true, maxlength: 180 },
  provider: { type: String, trim: true, maxlength: 160, default: '' },
  completedAt: { type: Date, required: true },
  expiresAt: { type: Date, default: null },
  effectiveness: { type: String, enum: ['pending', 'effective', 'ineffective'], default: 'pending' },
  assessmentNote: { type: String, trim: true, maxlength: 1200, default: '' },
  assessedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assessedAt: { type: Date, default: null }
}, { timestamps: true });

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  employeeCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  fullName: { type: String, required: true, trim: true, maxlength: 160 },
  department: { type: String, required: true, trim: true, maxlength: 120 },
  position: { type: String, required: true, trim: true, maxlength: 120 },
  employmentStatus: { type: String, enum: ['active', 'inactive', 'on_leave'], default: 'active' },
  competencies: { type: [competencySchema], default: [] },
  trainingRecords: { type: [trainingSchema], default: [] },
  version: { type: Number, default: 1, min: 1 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, siteId: 1, employeeCode: 1 }, { unique: true });
schema.index({ organizationId: 1, siteId: 1, employmentStatus: 1 });
module.exports = mongoose.models.WorkforceRecord || mongoose.model('WorkforceRecord', schema);
