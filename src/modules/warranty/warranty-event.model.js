'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  claimId: { type: mongoose.Schema.Types.ObjectId, ref: 'WarrantyClaim', required: true, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true, maxlength: 80 },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  requestId: { type: String, default: null },
  ipAddress: { type: String, default: '' }
}, { timestamps: true, versionKey: false, strict: true });
module.exports = mongoose.models.WarrantyEvent || mongoose.model('WarrantyEvent', schema);
