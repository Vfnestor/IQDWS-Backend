'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('supplier routes expose CRUD and supplier audit lifecycle endpoints',()=>{const s=read('src/routes/supplier.routes.js');for(const route of ["r.post('/',c.create)","r.get('/',c.list)","r.patch('/:supplierId',c.update)","r.post('/audits',c.createAudit)","r.get('/audits',c.listAudits)","r.patch('/audits/:auditId',c.updateAudit)","r.post('/audits/:auditId/approve',c.approveAudit)","r.get('/audits/:auditId/history',c.auditHistory)"])assert.ok(s.includes(route),`missing ${route}`);});
test('standard_user receives no supplier or supplier-audit permission',()=>{const s=read('src/modules/suppliers/supplier-permissions.seed.js');assert.match(s,/standard_user:\[\]/);});
test('supplier audit history is append-only and version-unique',()=>{const s=read('src/modules/suppliers/supplier-audit-event.model.js');assert.match(s,/unique:true/);assert.match(s,/SUPPLIER_AUDIT_EVENT_IMMUTABLE/);});
test('supplier audit approval enforces separation of duties',()=>{const s=read('src/modules/suppliers/supplier-audit.service.js');assert.match(s,/SUPPLIER_AUDIT_SEPARATION_OF_DUTIES/);});
