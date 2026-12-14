'use strict';

const mongoose = require('mongoose');

const systemSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, immutable: true, match: /^[a-z][a-zA-Z0-9]{1,63}$/ },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  version: { type: Number, required: true, default: 1, min: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.SystemSetting || mongoose.model('SystemSetting', systemSettingSchema);
