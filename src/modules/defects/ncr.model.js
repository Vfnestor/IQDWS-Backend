'use strict';
const mongoose = require('mongoose');
const ncrSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  defectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Defect', required: true, unique: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  problemStatement: { type: String, required: true, trim: true, maxlength: 3000 },
  status: { type: String, enum: ['open', 'investigating', 'corrective_action', 'verification', 'closed'], default: 'open', index: true },
  d1Team: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  d2ProblemDescription: { type: String, default: '', maxlength: 5000 },
  d3Containment: { type: String, default: '', maxlength: 3000 },
  d4RootCause: { type: String, default: '', maxlength: 5000 },
  d5CorrectiveAction: { type: String, default: '', maxlength: 5000 },
  d6ImplementationEvidence: { type: String, default: '', maxlength: 3000 },
  d7Prevention: { type: String, default: '', maxlength: 5000 },
  d8ClosureApproval: { type: String, default: '', maxlength: 2000 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
ncrSchema.index({ siteId: 1, status: 1, createdAt: -1 });
module.exports = mongoose.models.Ncr || mongoose.model('Ncr', ncrSchema);
