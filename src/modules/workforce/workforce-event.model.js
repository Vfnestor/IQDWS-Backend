'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkforceRecord', required: true, index: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  eventType: { type: String, required: true, maxlength: 80 },
  version: { type: Number, required: true, min: 1 },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  occurredAt: { type: Date, required: true, default: Date.now }
}, { timestamps: false, versionKey: false });
schema.index({ employeeId: 1, version: 1, eventType: 1 }, { unique: true });
module.exports = mongoose.models.WorkforceEvent || mongoose.model('WorkforceEvent', schema);
