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
  assert(dup.reduce((a,x)=>a+x.amount,0)===6944364,'duplicate total mismatch');
  assert(out.filter(x=>x.status==='총액확정').length===1,'total-only count mismatch');
  return out;
}
function preflight(source,db){
  const byId=new Map(db.map(v=>[Number(v.id),v]));
  const expected=new Set(source.map(v=>v.id));
  assert(db.filter(v=>!v.is_deleted&&!v.receipt_deleted&&!expected.has(Number(v.id))).length===0,'unlisted active items in matched receipts');
  let numericMismatch=0,identityMismatch=0,flagMismatch=0;
  for(const v of source){
    const row=byId.get(v.id);
    if(!row||Number(row.receipt_id)!==v.receipt||row.doc_type!=='purchase'){identityMismatch++;continue;}
    const date=str(row.trade_date);
    if(date!==v.date&&!(date.startsWith('2006-')&&'2026'+date.slice(4)===v.date))identityMismatch++;
    if(!equalNum(row.weight_kg,v.weight)||!equalNum(row.unit_price_kg,v.unit)||!equalNum(row.line_amount,v.amount))numericMismatch++;
    if(row.is_deleted||row.receipt_deleted||!row.sheet_synced)flagMismatch++;
  }
  assert(!identityMismatch&&!numericMismatch&&!flagMismatch,`preflight blocked: identity=${identityMismatch}, numeric=${numericMismatch}, state=${flagMismatch}`);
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
    preflight(src,db);
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_item_backup (run_key TEXT NOT NULL, item_id INTEGER NOT NULL, original JSONB NOT NULL, PRIMARY KEY(run_key,item_id))');
    await client.query('CREATE TABLE IF NOT EXISTS purchase_cleanup_receipt_backup (run_key TEXT NOT NULL, receipt_id INTEGER NOT NULL, original JSONB NOT NULL, PRIMARY KEY(run_key,receipt_id))');
    await client.query('INSERT INTO purchase_cleanup_item_backup SELECT $1,id,to_jsonb(receipt_items) FROM receipt_items WHERE id=ANY($2::int[])',[RUN,src.map(v=>v.id)]);
    await client.query('INSERT INTO purchase_cleanup_receipt_backup SELECT $1,id,to_jsonb(receipts) FROM receipts WHERE id=ANY($2::int[])',[RUN,ids]);
    let kept=0,excluded=0;
    for(const v of src){
      if(v.status==='중복제외'){
        const r=await client.query('UPDATE receipt_items SET is_deleted=TRUE,updated_at=NOW() WHERE id=$1 AND receipt_id=$2 AND NOT is_deleted',[v.id,v.receipt]);
        assert(r.rowCount===1,'duplicate update count');excluded++;
      }else{
        const r=await client.query(`UPDATE receipt_items SET trade_date=$1,cut_name=$2,meat_type=$3,origin=$4,supplier=$5,trace_number=$6,price_status=$7,updated_at=NOW() WHERE id=$8 AND receipt_id=$9 AND NOT is_deleted`,[v.date,v.name,v.species||null,v.origin||null,v.supplier,v.trace||null,v.status==='총액확정'?'missing':'verified',v.id,v.receipt]);
        assert(r.rowCount===1,'item update count');kept++;
      }
    }
    const removed=await client.query('UPDATE receipts SET is_deleted=TRUE,updated_at=NOW() WHERE id=ANY($1::int[]) AND NOT is_deleted',[[50,70]]);
    assert(removed.rowCount===2&&kept===211&&excluded===14,'final count mismatch');
    const verify=await client.query('SELECT id,receipt_id,trade_date,cut_name,meat_type,origin,supplier,trace_number,weight_kg,unit_price_kg,line_amount,price_status,is_deleted FROM receipt_items WHERE id=ANY($1::int[])',[src.map(v=>v.id)]);
    assert(verify.rowCount===225,'verification count mismatch');
    const checks=new Map(verify.rows.map(v=>[Number(v.id),v]));
    for(const x of src){
      const v=checks.get(x.id);
      assert(v&&equalNum(v.weight_kg,x.weight)&&equalNum(v.unit_price_kg,x.unit)&&equalNum(v.line_amount,x.amount),'numeric verification failed');
      if(x.status==='중복제외')assert(v.is_deleted,'duplicate verification failed');
      else assert(!v.is_deleted&&str(v.trade_date)===x.date&&str(v.cut_name)===x.name&&str(v.meat_type)===x.species&&str(v.origin)===x.origin&&str(v.supplier)===x.supplier&&str(v.trace_number)===x.trace&&str(v.price_status)===(x.status==='총액확정'?'missing':'verified'),'classification verification failed');
    }
    await client.query('INSERT INTO purchase_cleanup_audit(run_key,item_count,excluded_count) VALUES($1,$2,$3)',[RUN,kept,excluded]);
    await client.query('COMMIT');
    console.info('[purchase-cleanup] verified and committed',JSON.stringify({kept,excluded,receipts:ids.length,deletedReceipts:2}));
  }catch(err){
    await client.query('ROLLBACK').catch(()=>{});
    throw err;
  }finally{client.release();}
}
module.exports={applyCleanup,snapshot,preflight};
