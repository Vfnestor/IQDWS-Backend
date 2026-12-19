'use strict';
const mongoose=require('mongoose');
const schema=new mongoose.Schema({
 organizationId:{type:mongoose.Schema.Types.ObjectId,ref:'Organization',required:true,immutable:true,index:true},
 code:{type:String,required:true,trim:true,uppercase:true,maxlength:40},
 name:{type:String,required:true,trim:true,maxlength:180},
 category:{type:String,enum:['raw_material','component','service','logistics','equipment','other'],required:true},
 country:{type:String,trim:true,uppercase:true,maxlength:2,default:''},
 contactName:{type:String,trim:true,maxlength:120,default:''},email:{type:String,trim:true,lowercase:true,maxlength:254,default:''},phone:{type:String,trim:true,maxlength:40,default:''},
 riskLevel:{type:String,enum:['low','medium','high','critical'],default:'medium',index:true},
 status:{type:String,enum:['active','under_review','suspended','inactive'],default:'active',index:true},
 notes:{type:String,trim:true,maxlength:3000,default:''},createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,immutable:true},updatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true}
},{timestamps:true,versionKey:false});
schema.index({organizationId:1,code:1},{unique:true});schema.index({organizationId:1,status:1,name:1});
module.exports=mongoose.models.Supplier||mongoose.model('Supplier',schema);
