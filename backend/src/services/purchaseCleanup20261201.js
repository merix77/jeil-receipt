// One-time cleanup of the user-approved purchase report snapshot.
// All private record values are read at runtime from the protected Google Sheet.
// Never overwrite weight, unit price, amount or unrelated transactions.
const pool=require('../config/db');
const sheets=require('../config/google');
const RUN='purchase_cleanup_20261201_v1';
const LAST_ID=439;
const LOCK=407301;
const str=v=>String(v??'').trim();
const num=v=>v==null||v===''?null:Number(v);
const equalNum=(a,b)=>num(a)===num(b);
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
function snapshot(values){
  const out=[];
  for(let i=0;i<values.length;i++){
    const v=values[i]||[],id=Number(v[0]);
    if(!v[0])continue;
    assert(Number.isSafeInteger(id)&&id===i+1,'report row ID mismatch');
    if(id>LAST_ID)continue;
    assert(Number.isSafeInteger(Number(v[1]))&&/^2026-\d{2}-\d{2}$/.test(str(v[2]))&&str(v[3])===str(v[2]).slice(0,7),'invalid date/receipt in snapshot');
    assert(['검증완료','총액확정','중복제외'].includes(str(v[15])),'unapproved report row');
    assert(num(v[12])>0&&num(v[14])>0,'missing weight or amount');
    assert(v[15]!=='검증완료'||(num(v[13])>0&&Math.abs(Math.round(num(v[12])*num(v[13]))-num(v[14]))<=1),'invalid verified price');
    if(v[15]==='총액확정')assert(num(v[13])===null,'total-only row has unit price');
    if(v[15]!=='중복제외'&&!['포값','포장비'].includes(str(v[6])))assert(str(v[6])&&str(v[7])&&str(v[8])&&str(v[4])&&str(v[19])===[v[6],v[7],v[8]].join(' / '),'unapproved classification');
    out.push({id,receipt:Number(v[1]),date:str(v[2]),supplier:str(v[4]),name:str(v[6]),species:str(v[7]),origin:str(v[8]),weight:num(v[12]),unit:num(v[13]),amount:num(v[14]),status:str(v[15]),trace:str(v[17])});
  }
  assert(out.length===225&&new Set(out.map(x=>x.receipt)).size===45,'snapshot count changed');
  const dup=out.filter(x=>x.status==='중복제외');
  assert(dup.length===14&&[50,70].every(id=>out.filter(x=>x.receipt===id).length===7&&dup.filter(x=>x.receipt===id).length===7),'unexpected duplicate groups');
  assert(out.filter(x=>x.status==='총액확정').length===1,'total-only count mismatch');
  return out;
}
function preflight(source,db){
  const byId=new Map(db.map(v=>[Number(v.id),v]));
  const expected=new Set(source.map(v=>v.id));
  assert(db.filter(v=>!v.is_deleted&&!v.receipt_deleted&&!expected.has(Number(v.id))).length===0,'unlisted active items in matched receipts');
  let identityMismatch=0,flagMismatch=0; const pending=[];
  for(const v of source){
    const row=byId.get(v.id);
    if(!row||Number(row.receipt_id)!==v.receipt||row.doc_type!=='purchase'){identityMismatch++;continue;}
    const date=str(row.trade_date);
    if(date!==v.date&&!(date.startsWith('2006-')&&'2026'+date.slice(4)===v.date))identityMismatch++;
    if(!equalNum(row.weight_kg,v.weight)||!equalNum(row.unit_price_kg,v.unit)||!equalNum(row.line_amount,v.amount))pending.push({source:v,original:row});
    if(row.is_deleted||row.receipt_deleted||!row.sheet_synced)flagMismatch++;
  }
  assert(!identityMismatch&&!flagMismatch,`preflight blocked: identity=${identityMismatch}, state=${flagMismatch}`);
  assert(pending.length<=1&&pending.every(x=>x.source.status!=='중복제외'),'unexpected numeric discrepancies');
  return pending;
}
async function applyCleanup(){
  if(process.env.JEIL_ENV!=='production'||process.env.PURCHASE_REPORT_ENABLED!=='1')return;
  const spreadsheetId=process.env.SHEET_ID_PURCHASE_REPORT;
  if(!spreadsheetId||spreadsheetId===process.env.SHEET_ID_PURCHASE)throw new Error('report setup invalid');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[LOCK]);
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_audit (run_key TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), item_count INTEGER NOT NULL, excluded_count INTEGER NOT NULL)');
    if((await client.query('SELECT run_key FROM purchase_cleanup_audit WHERE run_key=$1',[RUN])).rowCount){
      await client.query('COMMIT');console.info('[purchase-cleanup] already applied');return;
    }
    const response=await sheets.spreadsheets.values.get({spreadsheetId,range:"'매입원장'!A2:T440",valueRenderOption:'UNFORMATTED_VALUE'});
    const src=snapshot(response.data.values||[]);
    const ids=[...new Set(src.map(v=>v.receipt))];
    const {rows:db}=await client.query(`SELECT ri.*,r.doc_type,r.is_deleted AS receipt_deleted,r.sheet_synced FROM receipt_items ri JOIN receipts r ON r.id=ri.receipt_id WHERE ri.receipt_id=ANY($1::int[]) FOR UPDATE OF ri,r`,[ids]);
    const pending=preflight(src,db);
    const pendingIds=new Set(pending.map(x=>x.source.id));
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_item_backup (run_key TEXT NOT NULL, item_id INTEGER NOT NULL, original JSONB NOT NULL, PRIMARY KEY(run_key,item_id))');
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_receipt_backup (run_key TEXT NOT NULL, receipt_id INTEGER NOT NULL, original JSONB NOT NULL, PRIMARY KEY(run_key,receipt_id))');
    await client.query('INSERT INTO purchase_cleanup_item_backup SELECT $1,id,to_jsonb(receipt_items) FROM receipt_items WHERE id=ANY($2::int[])',[RUN,src.map(v=>v.id)]);
    await client.query('INSERT INTO purchase_cleanup_receipt_backup SELECT $1,id,to_jsonb(receipts) FROM receipts WHERE id=ANY($2::int[])',[RUN,ids]);
    let kept=0,excluded=0;
    for(const v of src){
      if(pendingIds.has(v.id))continue;
      if(v.status==='중복제외'){
        const r=await client.query('UPDATE receipt_items SET is_deleted=TRUE,updated_at=NOW() WHERE id=$1 AND receipt_id=$2 AND NOT is_deleted',[v.id,v.receipt]);
        assert(r.rowCount===1,'duplicate update count');excluded++;
      }else{
        const r=await client.query(`UPDATE receipt_items SET trade_date=$1,cut_name=$2,meat_type=$3,origin=$4,supplier=$5,trace_number=$6,price_status=$7,updated_at=NOW() WHERE id=$8 AND receipt_id=$9 AND NOT is_deleted`,[v.date,v.name,v.species||null,v.origin||null,v.supplier,v.trace||null,v.status==='총액확정'?'missing':'verified',v.id,v.receipt]);
        assert(r.rowCount===1,'item update count');kept++;
      }
    }
    const removed=await client.query('UPDATE receipts SET is_deleted=TRUE,updated_at=NOW() WHERE id=ANY($1::int[]) AND NOT is_deleted',[[50,70]]);
    assert(removed.rowCount===2&&kept===211-pending.length&&excluded===14,'final count mismatch');
    const verify=await client.query('SELECT id,receipt_id,trade_date,cut_name,meat_type,origin,supplier,trace_number,weight_kg,unit_price_kg,line_amount,price_status,is_deleted FROM receipt_items WHERE id=ANY($1::int[])',[src.map(v=>v.id)]);
    assert(verify.rowCount===225,'verification count mismatch');
    const checks=new Map(verify.rows.map(v=>[Number(v.id),v]));
    for(const x of src){
      const v=checks.get(x.id);
      if(pendingIds.has(x.id)){
        const old=pending.find(z=>z.source.id===x.id).original;
        assert(v&&!v.is_deleted&&equalNum(v.weight_kg,old.weight_kg)&&equalNum(v.unit_price_kg,old.unit_price_kg)&&equalNum(v.line_amount,old.line_amount),'pending row altered');continue;
      }
      assert(v&&equalNum(v.weight_kg,x.weight)&&equalNum(v.unit_price_kg,x.unit)&&equalNum(v.line_amount,x.amount),'numeric verification failed');
      if(x.status==='중복제외')assert(v.is_deleted,'duplicate verification failed');
      else assert(!v.is_deleted&&str(v.trade_date)===x.date&&str(v.cut_name)===x.name&&str(v.meat_type)===x.species&&str(v.origin)===x.origin&&str(v.supplier)===x.supplier&&str(v.trace_number)===x.trace&&str(v.price_status)===(x.status==='총액확정'?'missing':'verified'),'classification verification failed');
    }
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_pending (run_key TEXT NOT NULL,item_id INTEGER NOT NULL, report_values JSONB NOT NULL,db_values JSONB NOT NULL,PRIMARY KEY(run_key,item_id))');
    for(const {source:v,original:o} of pending){
      await client.query('INSERT INTO purchase_cleanup_pending VALUES($1,$2,$3,$4)',[RUN,v.id,JSON.stringify({weight:v.weight,unit:v.unit,amount:v.amount}),JSON.stringify({weight:o.weight_kg,unit:o.unit_price_kg,amount:o.line_amount})]);
    }
    await client.query('INSERT INTO purchase_cleanup_audit(run_key,item_count,excluded_count) VALUES($1,$2,$3)',[RUN,kept,excluded]);
    await client.query('COMMIT');
    console.info('[purchase-cleanup] verified and committed',JSON.stringify({kept,excluded,pending:pending.length,pendingIds:[...pendingIds],receipts:ids.length,deletedReceipts:2}));
    // Private diagnostic note; never log financial values publicly.
    if(pending.length){
      try{
        const meta=await sheets.spreadsheets.get({spreadsheetId,fields:'sheets.properties'});
        const sheetId=meta.data.sheets.find(s=>s.properties.title==='매입원장').properties.sheetId;
        const requests=pending.map(({source:v,original:o})=>({updateCells:{start:{sheetId,rowIndex:v.id,columnIndex:14},rows:[{values:[{note:'DB 동기화 보류: DB 중량 '+o.weight_kg+' / 단가 '+o.unit_price_kg+' / 금액 '+o.line_amount+' ; 분석원장 중량 '+v.weight+' / 단가 '+v.unit+' / 금액 '+v.amount+' . 수치 원본 확인 전 변경하지 않음.'}]}],fields:'note'}}));
        await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests}});
        console.info('[purchase-cleanup] private discrepancy note recorded');
      }catch(err){console.warn('[purchase-cleanup] discrepancy note not written; retained in DB audit');}
    }
  }catch(err){
    await client.query('ROLLBACK').catch(()=>{});
    throw err;
  }finally{client.release();}
}

// Finish the explicitly user-approved pending correction using the protected report.
// The original mismatch and the first cleanup backup remain intact.
async function resolveApprovedPending(){
  if(process.env.JEIL_ENV!=='production'||process.env.PURCHASE_REPORT_ENABLED!=='1')return;
  const spreadsheetId=process.env.SHEET_ID_PURCHASE_REPORT;
  assert(spreadsheetId&&spreadsheetId!==process.env.SHEET_ID_PURCHASE,'report setup invalid');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[LOCK]);
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_resolution (run_key TEXT NOT NULL,item_id INTEGER NOT NULL,original JSONB NOT NULL,corrected JSONB NOT NULL,resolved_at TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY(run_key,item_id))');
    const already=await client.query('SELECT item_id FROM purchase_cleanup_resolution WHERE run_key=$1 AND item_id=$2',[RUN,231]);
    if(already.rowCount){await client.query('COMMIT');console.info('[purchase-correction] already applied');return;}
    const audit=(await client.query('SELECT item_count,excluded_count FROM purchase_cleanup_audit WHERE run_key=$1 FOR UPDATE',[RUN])).rows[0];
    assert(audit&&audit.item_count===210&&audit.excluded_count===14,'initial cleanup state mismatch');
    const pending=(await client.query('SELECT db_values FROM purchase_cleanup_pending WHERE run_key=$1 AND item_id=$2 FOR UPDATE',[RUN,231])).rows[0];
    assert(pending,'pending record missing');
    const response=await sheets.spreadsheets.values.get({spreadsheetId,range:"'매입원장'!A2:T440",valueRenderOption:'UNFORMATTED_VALUE'});
    const src=snapshot(response.data.values||[]);
    const v=src.find(x=>x.id===231);
    assert(v&&v.receipt===46&&v.status==='검증완료','approved target identity mismatch');
    const note=await sheets.spreadsheets.get({spreadsheetId,ranges:["'매입원장'!O232"],includeGridData:true,fields:'sheets(data(rowData(values(note))) )'.replace(/\s+/g,'')});
    assert((note.data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.note||'').includes('DB 동기화 승인.'),'explicit approval note missing');
    const row=(await client.query('SELECT ri.*,r.doc_type,r.is_deleted AS receipt_deleted,r.sheet_synced FROM receipt_items ri JOIN receipts r ON r.id=ri.receipt_id WHERE ri.id=$1 FOR UPDATE OF ri,r',[v.id])).rows[0];
    const original=pending.db_values;
    assert(row&&Number(row.receipt_id)===v.receipt&&row.doc_type==='purchase'&&row.sheet_synced&&!row.is_deleted&&!row.receipt_deleted&&str(row.trade_date)===v.date,'target database identity mismatch');
    assert(equalNum(row.weight_kg,original.weight)&&equalNum(row.unit_price_kg,original.unit)&&equalNum(row.line_amount,original.amount)&&equalNum(row.weight_kg,v.weight),'target changed since pending audit');
    const updated=await client.query(`UPDATE receipt_items SET cut_name=$1,meat_type=$2,origin=$3,supplier=$4,trace_number=$5,unit_price_kg=$6,line_amount=$7,price_status='verified',updated_at=NOW() WHERE id=$8 AND receipt_id=$9 AND NOT is_deleted RETURNING *`,[v.name,v.species,v.origin,v.supplier,v.trace,v.unit,v.amount,v.id,v.receipt]);
    assert(updated.rowCount===1,'correction update count');
    const check=await client.query('SELECT id,receipt_id,trade_date,cut_name,meat_type,origin,supplier,trace_number,weight_kg,unit_price_kg,line_amount,price_status,is_deleted FROM receipt_items WHERE id=ANY($1::int[])',[src.map(x=>x.id)]);
    assert(check.rowCount===225,'final verification row count');
    const byId=new Map(check.rows.map(x=>[Number(x.id),x]));
    for(const x of src){
      const d=byId.get(x.id);
      assert(d&&Number(d.receipt_id)===x.receipt&&equalNum(d.weight_kg,x.weight)&&equalNum(d.unit_price_kg,x.unit)&&equalNum(d.line_amount,x.amount),'final numeric verification failed');
      if(x.status==='중복제외')assert(d.is_deleted,'duplicate unexpectedly active');
      else assert(!d.is_deleted&&str(d.trade_date)===x.date&&str(d.cut_name)===x.name&&str(d.meat_type)===x.species&&str(d.origin)===x.origin&&str(d.supplier)===x.supplier&&str(d.trace_number)===x.trace&&str(d.price_status)===(x.status==='총액확정'?'missing':'verified'),'final classification verification failed');
    }
    await client.query('INSERT INTO purchase_cleanup_resolution(run_key,item_id,original,corrected) VALUES($1,$2,$3,$4)',[RUN,v.id,JSON.stringify(row),JSON.stringify(updated.rows[0])]);
    const changed=await client.query('UPDATE purchase_cleanup_audit SET item_count=211 WHERE run_key=$1 AND item_count=210 AND excluded_count=14',[RUN]);
    assert(changed.rowCount===1,'audit update count');
    await client.query('COMMIT');
    console.info('[purchase-correction] verified and committed',JSON.stringify({itemId:v.id,active:211,excluded:14,pending:0}));
  }catch(err){await client.query('ROLLBACK').catch(()=>{});throw err;}finally{client.release();}
}
async function correctApprovedCutNames(){
  await applyCutCorrections('purchase_cut_names_20261201', [
    {id:271,receipt:54,name:'미삼겹살'},
    {id:285,receipt:57,name:'미삼겹살'},
    {id:286,receipt:57,name:'미전지'},
    {id:351,receipt:70,name:'미삼겹살'}
  ]);
  await applyCutCorrections('purchase_canadian_belly_20261201', [
    {id:235,receipt:47,name:'수입냉장삼겹'},
    {id:236,receipt:47,name:'수입냉장삼겹'}
  ]);
  await applyCutCorrections('purchase_excel_chuck_20261202', [
    {id:442,receipt:87,name:'알목심',meatType:'수입우'}
  ]);
}

async function applyCutCorrections(runKey,corrections){
  if(process.env.JEIL_ENV!=='production'||process.env.PURCHASE_REPORT_ENABLED!=='1')return;
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[LOCK]);
    if((await client.query('SELECT run_key FROM purchase_cleanup_audit WHERE run_key=$1',[runKey])).rowCount){
      await client.query('COMMIT');
      return;
    }
    for(const {id,receipt,name,meatType} of corrections){
      const {rows:[row]}=await client.query(
        `SELECT ri.* FROM receipt_items ri JOIN receipts r ON r.id=ri.receipt_id
          WHERE ri.id=$1 AND r.id=$2 AND r.doc_type='purchase' FOR UPDATE OF ri`,[id,receipt]);
      assert(row,'purchase cut correction item missing: '+id);
      if(id===286)assert(str(row.trade_date)==='2026-10-26'&&num(row.weight_kg)===44.6&&num(row.unit_price_kg)===9000,'purchase cut correction identity mismatch: '+id);
      if(runKey==='purchase_canadian_belly_20261201'){
        assert(str(row.trade_date)==='2026-11-19'&&str(row.supplier)==='동원홈푸드'&&str(row.origin)==='캐나다','Canadian belly correction identity mismatch: '+id);
      }
      if(meatType){
        assert(str(row.trade_date)==='2026-12-02'&&str(row.supplier)==='동원홈푸드'&&str(row.origin)==='미국'&&num(row.weight_kg)===30.75&&num(row.unit_price_kg)===14600&&num(row.line_amount)===448950,'Excel chuck correction identity mismatch: '+id);
      }
      if(row.cut_name===name&&(!meatType||row.meat_type===meatType))continue;
      await client.query(
        'INSERT INTO purchase_cleanup_item_backup(run_key,item_id,original) VALUES($1,$2,$3)',
        [runKey,id,JSON.stringify(row)]);
      await client.query(
        `UPDATE receipt_items SET cut_name=$1::text,meat_type=COALESCE($3::text,meat_type),
          raw_product_name=CASE WHEN $3::text IS NOT NULL AND cut_name<>$1::text
            THEN COALESCE(NULLIF(raw_product_name,''),cut_name) ELSE raw_product_name END,
          updated_at=NOW() WHERE id=$2`,
        [name,id,meatType??null]);
    }
    await client.query('INSERT INTO purchase_cleanup_audit(run_key,item_count,excluded_count) VALUES($1,$2,0)',[runKey,corrections.length]);
    await client.query('COMMIT');
    console.info('[purchase-cut-correction] committed',corrections.length);
  }catch(err){
    await client.query('ROLLBACK');
    throw err;
  }finally{
    client.release();
  }
}

module.exports={applyCleanup,snapshot,preflight,resolveApprovedPending,correctApprovedCutNames};

