'use strict';
const s=require('../modules/apqp/apqp.service');
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
module.exports={
 createProject:wrap(async(q,r)=>r.status(201).json({project:await s.createProject(q.body||{},q.auth.user)})),
 listProjects:wrap(async(q,r)=>r.json({items:await s.listProjects({actor:q.auth.user,siteId:q.query.siteId,limit:q.query.limit})})),
 updateProject:wrap(async(q,r)=>r.json({project:await s.updateProject(q.params.id,q.body||{},q.auth.user)})),
 createPpap:wrap(async(q,r)=>r.status(201).json({submission:await s.createPpap(q.body||{},q.auth.user)})),
 listPpap:wrap(async(q,r)=>r.json({items:await s.listPpap({actor:q.auth.user,siteId:q.query.siteId,limit:q.query.limit})})),
 reviewPpap:wrap(async(q,r)=>r.json({submission:await s.reviewPpap(q.params.id,q.body||{},q.auth.user)})),
 createEcr:wrap(async(q,r)=>r.status(201).json({change:await s.createEcr(q.body||{},q.auth.user)})),
 listEcr:wrap(async(q,r)=>r.json({items:await s.listEcr({actor:q.auth.user,siteId:q.query.siteId,limit:q.query.limit})})),
 decideEcr:wrap(async(q,r)=>r.json({change:await s.decideEcr(q.params.id,q.body||{},q.auth.user)})),
 history:wrap(async(q,r)=>r.json({items:await s.history(q.params.id,{actor:q.auth.user})}))
};
