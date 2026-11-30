// Synthetic staging-only end-to-end check. Never run against production.
const assert=require('node:assert/strict');
const pool=require('../config/db');
const sheets=require('../config/google');
const {readArchivedImage}=require('../services/driveArchive');
const fs=require('node:fs');
const path=require('node:path');
const fixture=Buffer.from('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','base64');
const report='18wbFWXWSQKZZH4jJpgWcdlfZic8uRmbkWA1qVh8NRu4';
const ledger='1nuS2Ty9EmdcF0vsyN25dMYh7ICKR40lENhzQ0q-vb5E';
async function run(port){
  assert.equal(process.env.JEIL_ENV,'staging');
  assert.equal(process.env.RENDER_SERVICE_NAME,'jeil-receipt-test');
  assert.equal(process.env.SHEET_ID_PURCHASE,ledger);
  assert.equal(process.env.SHEET_ID_PURCHASE_REPORT,report);
  assert.equal(process.env.PURCHASE_REPORT_ENABLED,'1');
  const log=s=>console.log('[staging-smoke] '+s);
  const h={'x-api-key':process.env.API_KEY,'x-owner-token':process.env.OWNER_ACCESS_TOKEN};
  const base='http://127.0.0.1:'+port;
  async function api(url,opts={},expected=200){
    const r=await fetch(base+url,{...opts,headers:{...h,...opts.headers},signal:AbortSignal.timeout(90000)});
    const j=await r.json();
    if(r.status!==expected)throw Error('HTTP '+r.status+' '+(j.code||'unknown')+' at '+url);
    return j;
  }
  const unauthorized=await fetch(base+'/receipts',{headers:{'x-api-key':h['x-api-key']}});
  assert.equal(unauthorized.status,401);log('PASS owner authentication');
  if(process.env.OWNER_PIN){
    const unlock=(pin)=>fetch(base+'/auth/unlock',{method:'POST',headers:{'x-api-key':h['x-api-key'],'Content-Type':'application/json'},body:JSON.stringify({pin})});
    const bad=await unlock('invalid-test-pin');assert.equal(bad.status,401);
    const ok=await unlock(process.env.OWNER_PIN);assert.equal(ok.status,200);
    const token=(await ok.json()).data.token;assert.equal(token,process.env.OWNER_ACCESS_TOKEN);
    assert.equal((await fetch(base+'/receipts',{headers:{'x-api-key':h['x-api-key'],'x-owner-token':token}})).status,200);
    for(let i=0;i<5;i++)assert.equal((await unlock('invalid-test-pin')).status,401);
    assert.equal((await unlock(process.env.OWNER_PIN)).status,429);
    log('PASS one-time PIN exchange, persistent token access and five-attempt limit');
  }
  const {purchaseFlags}=require('../utils/purchaseValidation');
  const rawOptional={trade_date:'2026-11-30',weight_kg:'2.5',meat_type:'돼지',origin:'국내산',cut_name:'등갈비',trace_number:'001234567890',supplier:'제일테스트'};
  for(const value of ['',null,'판독불가?','정상도축장']){
    assert.ok(!purchaseFlags({...rawOptional,slaughterhouse:value},{tradeDate:'2026-11-30',weight:2.5,uncertainFields:[]},'2026-11-30').includes('slaughterhouse'));
  }
  assert.ok(purchaseFlags({...rawOptional,trace_number:''},{tradeDate:'2026-11-30',weight:2.5,uncertainFields:[]},'2026-11-30').includes('trace_number'));
  log('PASS optional slaughterhouse validation, required trace warning retained');
  for(const value of ['',null,'판독불가?','돼지']){
    assert.ok(!purchaseFlags({...rawOptional,meat_type:value},{tradeDate:'2026-11-30',weight:2.5,uncertainFields:[]},'2026-11-30').includes('meat_type'));
  }
  const matchOptional=require('../utils/ledgerReconcile').reconcile;
  assert.equal(matchOptional([{...rawOptional,meat_type:''}],[['2026-11-30','돈육',2.5,'국산','등갈비','','','001234567890','제일테스트']]).status,'existing');
  log('PASS optional meat type and historical matching');

  const previous=await pool.query("SELECT id FROM receipts WHERE doc_type='purchase' AND EXISTS (SELECT 1 FROM receipt_items WHERE receipt_id=receipts.id AND supplier='제일테스트' AND trace_number='001234567890')");
  if(previous.rowCount){
    log('Gemini key configured='+Boolean(process.env.GEMINI_API_KEY?.trim()));
    const file=path.join(require('node:os').tmpdir(),'jeil-ocr-check.png');
    fs.writeFileSync(file,fixture);
    try {
      const raw=await require('../services/ocrService').extractReceiptItems(file,'purchase');
      log('PASS actual Gemini response; rows='+raw.length);
      log('OCR synthetic comparison '+JSON.stringify({oneRow:raw.length===1,date:raw[0]?.trade_date==='2026-11-30',cut:raw[0]?.cut_name==='등갈비',weight:Number(raw[0]?.weight_kg)===2.5,unit:Number(raw[0]?.unit_price_kg)===10000,amount:Number(raw[0]?.line_amount)===25000}));
    }catch(e){log('FAIL Gemini OCR '+(e.code||'unknown'));}
    finally{fs.unlinkSync(file);}
    try{
      const g=await sheets.spreadsheets.get({spreadsheetId:report,fields:'spreadsheetId'});
      const l=await sheets.spreadsheets.get({spreadsheetId:ledger,fields:'spreadsheetId'});
      assert.equal(g.data.spreadsheetId,report);assert.equal(l.data.spreadsheetId,ledger);
      log('PASS Google Sheets authentication and both test spreadsheet reads');
    }catch(e){log('FAIL Google Sheets read '+(e.code||'unknown'));}
    const names=['GOOGLE_DRIVE_CLIENT_ID','GOOGLE_DRIVE_CLIENT_SECRET','GOOGLE_DRIVE_REFRESH_TOKEN'];
    const crypto=require('node:crypto');
    for(const name of names){
      const v=process.env[name]||'';
      log('Credential diagnostic '+name+' present='+Boolean(v)+' length='+v.length+' whitespace='+(/\s/.test(v))+' quotes='+(/^["']|["']$/.test(v))+' edgeWhitespace='+(v!==v.trim()));
    }
    try {
      const body=new URLSearchParams({client_id:(process.env.GOOGLE_DRIVE_CLIENT_ID||'').trim(),client_secret:(process.env.GOOGLE_DRIVE_CLIENT_SECRET||'').trim(),refresh_token:(process.env.GOOGLE_DRIVE_REFRESH_TOKEN||'').trim(),grant_type:'refresh_token'});
      const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body,signal:AbortSignal.timeout(20000)});
      const data=await response.json();
      log('Direct token exchange status='+response.status+' result='+(data.access_token?'SUCCESS':String(data.error||'UNKNOWN').replace(/[^a-zA-Z_]/g,'')));
    }catch(e){log('Direct token exchange transport error');}
    try{
      const {google}=require('googleapis');
      const auth=new google.auth.OAuth2((process.env.GOOGLE_DRIVE_CLIENT_ID||'').trim(),(process.env.GOOGLE_DRIVE_CLIENT_SECRET||'').trim());
      auth.setCredentials({refresh_token:(process.env.GOOGLE_DRIVE_REFRESH_TOKEN||'').trim()});
      const token=await auth.getAccessToken();assert.ok(token.token);
      log('PASS Google Drive OAuth refresh');
    }catch(e){log('FAIL Google Drive OAuth '+(e.response?.data?.error||e.code||'unknown'));return;}
    const id=previous.rows[0].id;
    const rec=(await pool.query('SELECT * FROM receipts WHERE id=$1',[id])).rows[0];
    if(!rec.sheet_synced){
      fs.mkdirSync(path.resolve(process.env.UPLOAD_DIR||'./uploads'),{recursive:true});
      const restored=path.resolve(process.env.UPLOAD_DIR||'./uploads','staging-synthetic.png');
      fs.writeFileSync(restored,fixture);
      await pool.query('UPDATE receipts SET image_url=$1 WHERE id=$2',[restored,id]);
    }
    const result=await api('/receipts/'+id+'/confirm',{method:'POST'});
    assert.ok(!result.data.warning,'report sync warning');
    const db=(await pool.query('SELECT * FROM receipts WHERE id=$1',[id])).rows[0];
    assert.ok(db.sheet_synced&&db.report_synced_at&&db.drive_file_id);
    log('PASS DB confirmed and Drive/report timestamps');
    const remote=await readArchivedImage(db.drive_file_id);const chunks=[];for await(const c of remote.data)chunks.push(c);assert.ok(Buffer.concat(chunks).equals(fixture));log('PASS Drive file bytes match');
    const it=(await pool.query('SELECT id FROM receipt_items WHERE receipt_id=$1',[id])).rows[0];
    const row=(await sheets.spreadsheets.values.get({spreadsheetId:report,range:"'매입원장'!A"+(Number(it.id)+1)+":T"+(Number(it.id)+1),valueRenderOption:'UNFORMATTED_VALUE'})).data.values[0];
    assert.equal(Number(row[12]),2.5);assert.equal(Number(row[13]),10000);assert.equal(Number(row[14]),25000);assert.equal(row[15],'검증완료');log('PASS report amount 25000');
    const read=async()=> (await sheets.spreadsheets.values.get({spreadsheetId:ledger,range:"'2026-11'!A1:I100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values;
    const before=await read();assert.equal(before.filter(r=>r[7]==='001234567890').length,1);
    await api('/receipts/'+id+'/confirm',{method:'POST'});assert.deepEqual(await read(),before);log('PASS duplicate confirmation prevented');
    // Verify existing sale and yield paths with isolated test spreadsheets.
    const saleSheet='1Tz8xj1Xp6Rnq3T_TKx7NvN3pEIHMTfmPycfhgjecYLg',yieldSheet='1LsLRtMhFrLuMtSp1lMwuamRTzM2Kg7ESJcdJf8sk_Hs';
    assert.equal(process.env.SHEET_ID_SALES,saleSheet);
    assert.equal(process.env.SHEET_ID_YIELD,yieldSheet);
    const saleExisting=(await pool.query("SELECT r.id,r.sheet_synced FROM receipts r JOIN receipt_items i ON i.receipt_id=r.id WHERE r.doc_type='sale' AND i.supplier='제일판매테스트' LIMIT 1")).rows[0];
    let sid=saleExisting?.id;
    if(!sid){
      const r=await pool.query("INSERT INTO receipts(doc_type,image_url) VALUES ('sale',$1) RETURNING id",['/tmp/staging-sale.png']);
      sid=r.rows[0].id;
      const i=(await pool.query("INSERT INTO receipt_items(receipt_id,trade_date,supplier,cut_name,weight_kg,note) VALUES($1,'2026-11-30','제일판매테스트','등갈비',2.5,'테스트') RETURNING *",[sid])).rows[0];
      await api('/receipts/'+sid+'/items',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({items:[i]})});
    }
    await api('/receipts/'+sid+'/confirm',{method:'POST'});
    const sales=(await sheets.spreadsheets.values.get({spreadsheetId:saleSheet,range:"'2026-11'!A1:E100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values;
    assert.equal(sales.filter(r=>r[1]==='제일판매테스트'&&Number(r[3])===2.5).length,1);
    await api('/receipts/'+sid+'/confirm',{method:'POST'});
    assert.deepEqual((await sheets.spreadsheets.values.get({spreadsheetId:saleSheet,range:"'2026-11'!A1:E100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values,sales);
    log('PASS sale edit, confirm, sheet contents and sequential retry');
    let y=(await pool.query("SELECT * FROM yield_measurements WHERE measured_date='2026-11-30' AND total_purchase_price=100000 AND total_revenue=150000 LIMIT 1")).rows[0];
    if(!y){y=(await api('/yields',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({measured_date:'2026-11-30',price_per_kg:5000,total_weight_kg:20,total_purchase_price:100000,parts:[{part_name:'삼겹',weight_kg:10,unit_price:15000}]})})).data.measurement;}
    assert.equal(Number(y.total_revenue),150000);assert.equal(Number(y.margin_amount),50000);assert.equal(Number(y.margin_rate),33.3);
    const details=(await api('/yields/'+y.id)).data;assert.equal(details.parts.length,12);
    await api('/yields/'+y.id+'/confirm',{method:'POST'});
    const summary=(await sheets.spreadsheets.values.get({spreadsheetId:yieldSheet,range:"'요약'!A1:G100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values;
    assert.equal(summary.filter(r=>Number(r[3])===100000&&Number(r[4])===150000&&Number(r[5])===50000&&Number(r[6])===33.3).length,1);
    await api('/yields/'+y.id+'/confirm',{method:'POST'});
    assert.deepEqual((await sheets.spreadsheets.values.get({spreadsheetId:yieldSheet,range:"'요약'!A1:G100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values,summary);
    log('PASS yield calculation, 12 parts, sheet summary and sequential retry');
    const {reconcile}=require('../utils/ledgerReconcile');
    const it2={trade_date:'2026-10-20',meat_type:'돼지',weight_kg:3.5,origin:'국내산',cut_name:'등갈비',trace_number:'001234567891',supplier:'제일과거테스트',unit_price_kg:10000,line_amount:35000};
    const row2=['2026-10-20','돈육',3.5,'국산','등갈비','','','001234567891','제일과거테스트'];
    assert.equal(reconcile([it2],[row2]).status,'existing');
    assert.equal(reconcile([it2,it2],[row2]).status,'existing');
    assert.equal(reconcile([{...it2,weight_kg:4,cut_name:'다른품목',trace_number:'다른번호',origin:'다른원산지'}],[row2]).status,'existing');
    assert.equal(reconcile([it2],[]).status,'new');
    assert.equal(reconcile([it2],[row2,row2]).status,'existing');
    assert.equal(reconcile([{...it2,supplier:'다른업체'}],[row2]).status,'new');
    assert.equal(reconcile([{...it2,trade_date:'2026-10-21'}],[row2]).status,'new');
    assert.equal(reconcile([it2,{...it2,trade_date:'2026-10-21'}],[row2]).status,'ambiguous');
    log('PASS historical date and supplier matcher unit checks');
    const {appendRows}=require('../services/sheetsService');
    const month='2026-10';
    const readOld=async()=> (await sheets.spreadsheets.values.get({spreadsheetId:ledger,range:"'"+month+"'!A1:I100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values;
    const meta=await sheets.spreadsheets.get({spreadsheetId:ledger,fields:'sheets.properties.title'});
    if(!meta.data.sheets.some(s=>s.properties.title===month))await appendRows('purchase',[it2]);
    const oldRows=await readOld();
    assert.equal(oldRows.filter(r=>r[7]===it2.trace_number).length,1);
    const old=(await pool.query("SELECT r.* FROM receipts r JOIN receipt_items i ON i.receipt_id=r.id WHERE i.supplier=$1 AND i.trace_number=$2 ORDER BY r.id LIMIT 1",[it2.supplier,it2.trace_number])).rows[0];
    const oldImage=path.resolve(process.env.UPLOAD_DIR||'./uploads','staging-historical.png');
    fs.mkdirSync(path.dirname(oldImage),{recursive:true});fs.writeFileSync(oldImage,fixture);
    let oldId=old?.id;
    if(!oldId){
      oldId=(await pool.query("INSERT INTO receipts(doc_type,image_url) VALUES ('purchase',$1) RETURNING id",[oldImage])).rows[0].id;
      const ri=(await pool.query("INSERT INTO receipt_items(receipt_id,trade_date,meat_type,weight_kg,origin,cut_name,trace_number,supplier,unit_price_kg,line_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",[oldId,it2.trade_date,it2.meat_type,it2.weight_kg,it2.origin,it2.cut_name,it2.trace_number,it2.supplier,it2.unit_price_kg,it2.line_amount])).rows[0];
      await api('/receipts/'+oldId+'/items',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({items:[ri],purchase_reviewed:true})});
    }else if(!old.sheet_synced){await pool.query('UPDATE receipts SET image_url=$1 WHERE id=$2',[oldImage,oldId]);}
    const oldResult=await api('/receipts/'+oldId+'/confirm',{method:'POST'});
    assert.ok(!oldResult.data.warning);
    if(!old?.sheet_synced)assert.equal(oldResult.data.existingLedger,true);
    assert.deepEqual(await readOld(),oldRows);
    const oldDb=(await pool.query('SELECT * FROM receipts WHERE id=$1',[oldId])).rows[0];assert.ok(oldDb.report_synced_at&&oldDb.drive_file_id);
    const oi=(await pool.query('SELECT id FROM receipt_items WHERE receipt_id=$1',[oldId])).rows[0];
    const oldReport=(await sheets.spreadsheets.values.get({spreadsheetId:report,range:"'매입원장'!A"+(oi.id+1)+":T"+(oi.id+1),valueRenderOption:'UNFORMATTED_VALUE'})).data.values[0];
    assert.equal(Number(oldReport[14]),35000);
    await api('/receipts/'+oldId+'/confirm',{method:'POST'});assert.deepEqual(await readOld(),oldRows);
    log('PASS historical ledger unchanged; report-only amount 35000 and retry');
    let dup=(await pool.query("SELECT r.id FROM receipts r JOIN receipt_items i ON i.receipt_id=r.id WHERE i.supplier=$1 AND i.trace_number=$2 AND r.id<>$3 ORDER BY r.id LIMIT 1",[it2.supplier,it2.trace_number,oldId])).rows[0];
    if(!dup){
      dup=(await pool.query("INSERT INTO receipts(doc_type,image_url,purchase_reviewed_at) VALUES ('purchase',$1,NOW()) RETURNING id",[oldImage])).rows[0];
      await pool.query("INSERT INTO receipt_items(receipt_id,trade_date,meat_type,weight_kg,origin,cut_name,trace_number,supplier,unit_price_kg,line_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[dup.id,it2.trade_date,it2.meat_type,it2.weight_kg,it2.origin,it2.cut_name,it2.trace_number,it2.supplier,it2.unit_price_kg,it2.line_amount]);
    }
    await api('/receipts/'+dup.id+'/confirm',{method:'POST'},409);
    assert.deepEqual(await readOld(),oldRows);log('PASS repeated historical scan blocked');

    return;
  }
  fs.mkdirSync(path.resolve(process.env.UPLOAD_DIR||'./uploads'),{recursive:true});
  const form=new FormData();form.append('doc_type','purchase');form.append('image',new Blob([fixture],{type:'image/png'}),'staging-fixture.png');
  log('Gemini key configured='+Boolean(process.env.GEMINI_API_KEY?.trim())+' expected format='+/^AIza[\w-]{30,}$/.test(process.env.GEMINI_API_KEY?.trim()||''));
  let receipt,items,ocrPassed=false;
  try {
    const j=await api('/receipts',{method:'POST',body:form});
    ({receipt,items}=j.data);
    ocrPassed=true;
    log('PASS actual Gemini image OCR and DB insert; rows='+items.length);
  } catch(err) {
    log('FAIL OCR independently: '+err.message+'; testing remaining services with synthetic DB fixture, not OCR');
    const image=path.resolve(process.env.UPLOAD_DIR||'./uploads','staging-synthetic.png');
    fs.writeFileSync(image,fixture);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      receipt=(await client.query("INSERT INTO receipts (doc_type,image_url,ocr_raw_json) VALUES ('purchase',$1,'[]'::jsonb) RETURNING *",[image])).rows[0];
      items=(await client.query("INSERT INTO receipt_items (receipt_id,trade_date,cut_name,meat_type,origin,weight_kg,unit_price_kg,line_amount,trace_number,supplier,slaughterhouse,raw_product_name,price_status,is_uncertain) VALUES ($1,'2026-11-30','등갈비','돼지','국내산',2.5,10000,25000,'001234567890','제일테스트','테스트도축장','국내산 돼지 등갈비','verified',TRUE) RETURNING *",[receipt.id])).rows;
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }
  assert.equal(items.length,1,'fixture must produce one row');
  const it=items[0];
  const checks={date:it.trade_date==='2026-11-30',cut:it.cut_name==='등갈비',weight:Number(it.weight_kg)===2.5,unit:Number(it.unit_price_kg)===10000,amount:Number(it.line_amount)===25000,trace:it.trace_number==='001234567890',supplier:it.supplier==='제일테스트',slaughterhouse:it.slaughterhouse==='테스트도축장'};
  if(ocrPassed)log('OCR exact-match '+JSON.stringify(checks));
  await api('/receipts/'+receipt.id+'/confirm',{method:'POST'},400);
  log('PASS unreviewed receipt blocked');
  const reviewed={...it,trade_date:'2026-11-30',supplier:'제일테스트',cut_name:'등갈비',meat_type:'돼지',origin:'국내산',weight_kg:2.5,unit_price_kg:10000,line_amount:25000,trace_number:'001234567890',slaughterhouse:'테스트도축장',grade:'',brand:'',storage_state:'',note:'',raw_product_name:'국내산 돼지 등갈비'};
  const updated=await api('/receipts/'+receipt.id+'/items',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({items:[reviewed],purchase_reviewed:true})});
  assert.equal(updated.data.items[0].price_status,'verified');log('PASS manual review and price validation');
  const result=await api('/receipts/'+receipt.id+'/confirm',{method:'POST'});
  assert.ok(!result.data.warning,'report sync warning');
  const db=(await pool.query('SELECT * FROM receipts WHERE id=$1',[receipt.id])).rows[0];
  assert.ok(db.sheet_synced&&db.report_synced_at&&db.drive_file_id);log('PASS DB confirmed, archive and report timestamps');
  const remote=await readArchivedImage(db.drive_file_id);const chunks=[];for await(const c of remote.data)chunks.push(c);assert.ok(Buffer.concat(chunks).equals(fixture));log('PASS Drive download equals uploaded bytes');
  const row=await sheets.spreadsheets.values.get({spreadsheetId:report,range:"'매입원장'!A"+(Number(it.id)+1)+":T"+(Number(it.id)+1),valueRenderOption:'UNFORMATTED_VALUE'});
  const a=row.data.values[0];assert.equal(Number(a[12]),2.5);assert.equal(Number(a[13]),10000);assert.equal(Number(a[14]),25000);assert.equal(a[15],'검증완료');log('PASS report row 2.5kg x 10000 = 25000');
  const readLedger=async()=> (await sheets.spreadsheets.values.get({spreadsheetId:ledger,range:"'2026-11'!A1:I100",valueRenderOption:'UNFORMATTED_VALUE'})).data.values;
  const before=await readLedger();assert.equal(before.filter(r=>r[7]==='001234567890').length,1);
  await api('/receipts/'+receipt.id+'/confirm',{method:'POST'});
  assert.deepEqual(await readLedger(),before);log('PASS repeated confirmation does not duplicate ledger');
  log('COMPLETE purchase storage/report test; actual OCR '+(ocrPassed?'executed':'FAILED; manual fixture used'));
}
module.exports=run;
