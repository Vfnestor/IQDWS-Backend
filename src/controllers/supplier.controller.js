'use strict';
const suppliers=require('../modules/suppliers/supplier.service');const audits=require('../modules/suppliers/supplier-audit.service');
async function create(req,res,next){try{return res.status(201).json({supplier:await suppliers.create(req.body||{},req.auth.user)});}catch(e){return next(e);}}
async function list(req,res,next){try{return res.json({items:await suppliers.list({actor:req.auth.user,organizationId:req.query.organizationId,status:req.query.status,limit:req.query.limit})});}catch(e){return next(e);}}
async function update(req,res,next){try{return res.json({supplier:await suppliers.update(req.params.supplierId,req.body||{},req.auth.user)});}catch(e){return next(e);}}
async function createAudit(req,res,next){try{return res.status(201).json({audit:await audits.create(req.body||{},req.auth.user)});}catch(e){return next(e);}}
async function listAudits(req,res,next){try{return res.json({items:await audits.list({actor:req.auth.user,organizationId:req.query.organizationId,siteId:req.query.siteId,supplierId:req.query.supplierId,limit:req.query.limit})});}catch(e){return next(e);}}
async function updateAudit(req,res,next){try{return res.json({audit:await audits.update(req.params.auditId,req.body||{},req.auth.user)});}catch(e){return next(e);}}
async function approveAudit(req,res,next){try{return res.json({audit:await audits.approve(req.params.auditId,req.body||{},req.auth.user)});}catch(e){return next(e);}}
async function auditHistory(req,res,next){try{return res.json({items:await audits.history(req.params.auditId,{actor:req.auth.user,limit:req.query.limit})});}catch(e){return next(e);}}
module.exports={create,list,update,createAudit,listAudits,updateAudit,approveAudit,auditHistory};
