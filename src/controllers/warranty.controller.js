'use strict';
const service = require('../modules/warranty/warranty.service');
async function create(req,res,next){try{return res.status(201).json({claim:await service.create(req.body||{},req.auth.user,req)});}catch(e){return next(e);}}
async function list(req,res,next){try{return res.json({claims:await service.list(req.auth.user,req.query)});}catch(e){return next(e);}}
async function triage(req,res,next){try{return res.json({claim:await service.transition({id:req.params.claimId,input:req.body||{},user:req.auth.user,request:req,action:'triage'})});}catch(e){return next(e);}}
async function authorizeRepair(req,res,next){try{return res.json({claim:await service.transition({id:req.params.claimId,input:req.body||{},user:req.auth.user,request:req,action:'authorize_repair'})});}catch(e){return next(e);}}
async function completeRepair(req,res,next){try{return res.json({claim:await service.completeRepair({id:req.params.claimId,input:req.body||{},user:req.auth.user,request:req})});}catch(e){return next(e);}}
async function report(req,res,next){try{return res.json({report:await service.report(req.auth.user,req.query)});}catch(e){return next(e);}}
async function history(req,res,next){try{return res.json({events:await service.history(req.params.claimId,req.auth.user)});}catch(e){return next(e);}}
module.exports={create,list,triage,authorizeRepair,completeRepair,report,history};
