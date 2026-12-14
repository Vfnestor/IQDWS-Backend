'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({ _id: { type: String, required: true }, sequence: { type: Number, default: 0 } }, { versionKey: false, collection: 'number_counters' });
module.exports = mongoose.models.DefectCounter || mongoose.model('DefectCounter', schema);
