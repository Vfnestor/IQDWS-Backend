'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  initiativeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImprovementInitiative', required: true, index: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  eventType: { type: String, required: true, maxlength: 80 },
  fromStatus: { type: String, default: null },
  toStatus: { type: String, default: null },
  version: { type: Number, required: true, min: 1 },
  changes: { type: mongoose.Schema.Types.Mixed, default: {} },
  occurredAt: { type: Date, required: true, default: Date.now }
}, { timestamps: false, versionKey: false });
schema.index({ initiativeId: 1, version: 1 }, { unique: true });
module.exports = mongoose.models.ImprovementInitiativeEvent || mongoose.model('ImprovementInitiativeEvent', schema);
