'use strict';
const mongoose=require('mongoose');
const schema=new mongoose.Schema({aggregateId:{type:mongoose.Schema.Types.ObjectId,required:true,immutable:true,index:true},organizationId:{type:mongoose.Schema.Types.ObjectId,ref:'Organization',required:true,immutable:true,index:true},siteId:{type:mongoose.Schema.Types.ObjectId,ref:'Site',required:true,immutable:true,index:true},eventType:{type:String,required:true,immutable:true,maxlength:80},actorId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,immutable:true},fromStatus:{type:String,default:null,immutable:true},toStatus:{type:String,default:null,immutable:true},version:{type:Number,required:true,immutable:true},changes:{type:mongoose.Schema.Types.Mixed,default:{},immutable:true},occurredAt:{type:Date,required:true,immutable:true}},{timestamps:false,versionKey:false,strict:'throw'});
schema.index({aggregateId:1,version:1},{unique:true});
for(const op of ['updateOne','updateMany','findOneAndUpdate','deleteOne','deleteMany','findOneAndDelete','replaceOne'])schema.pre(op,function(next){next(new Error('SUPPLIER_AUDIT_EVENT_IMMUTABLE'));});
schema.pre('save',function(next){if(!this.isNew)return next(new Error('SUPPLIER_AUDIT_EVENT_IMMUTABLE'));next();});
module.exports=mongoose.models.SupplierAuditEvent||mongoose.model('SupplierAuditEvent',schema);
