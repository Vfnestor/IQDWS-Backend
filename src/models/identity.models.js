'use strict';

const mongoose = require('mongoose');
const User = require('../modules/identity/user.model');

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  familyId: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, select: false },
  usedTokenHashes: { type: [String], default: [], select: false },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null, index: true },
  userAgent: { type: String, maxlength: 512, default: '' },
  ipAddress: { type: String, maxlength: 64, default: '' }
}, { timestamps: true, versionKey: false });

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

const Session = mongoose.models.Session || mongoose.model('Session', sessionSchema);
module.exports = { User, Session };
