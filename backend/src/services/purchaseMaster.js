// Read supplier aliases from the user's master sheet, never publish supplier relationships in code.
const sheets=require('../config/google');
const {compact}=require('../utils/priceKey');
let cache=null, expires=0;
async function supplierAliases(){
  if(cache&&Date.now()<expires)return cache;
  const spreadsheetId=process.env.SHEET_ID_PURCHASE_REPORT;
  if(!spreadsheetId)return {};
  const r=await sheets.spreadsheets.values.get({spreadsheetId,range:"'품목관리'!A110:E141",valueRenderOption:'UNFORMATTED_VALUE'});
  const map=Object.create(null);
  for(const row of r.data.values||[])if(row[4]==='매입처'&&row[0]&&row[1])map[compact(row[0])]=String(row[1]).trim();
  if(!Object.keys(map).length)throw new Error('매입처 표준화 기준표를 확인해주세요.');
  cache=Object.freeze(map);expires=Date.now()+300000;return cache;
}
const ruleKey=(supplier,origin,raw)=>JSON.stringify([supplier,origin,raw].map(compact));
async function productRules(){
  const spreadsheetId=process.env.SHEET_ID_PURCHASE_REPORT;
  const byKey=new Map();
  if(!spreadsheetId)return {byKey,nextRow:2};
  let rows;
  try{
    const result=await sheets.spreadsheets.values.get({spreadsheetId,range:"'품목관리'!M2:Q"});
    rows=result.data.values||[];
  }catch(err){
    if(/exceeds grid limits/i.test(String(err.message)))return {byKey,nextRow:2};
    throw err;
  }
  rows.forEach(([supplier,origin,raw,cut_name,meat_type],index)=>{
    if([supplier,origin,raw,cut_name,meat_type].every(Boolean)){
      byKey.set(ruleKey(supplier,origin,raw),{row:index+2,cut_name,meat_type});
    }
  });
  return {byKey,nextRow:rows.length+2};
}

// Review writes are serialized by the receipt controller's database lock.
async function saveProductRules(rules){
  if(!rules.size)return;
  const current=await productRules();
  const data=[];
  for(const [key,values] of rules){
    const row=current.byKey.get(key)?.row??current.nextRow++;
    data.push({range:"'품목관리'!M"+row+":Q"+row,values:[values]});
  }
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId:process.env.SHEET_ID_PURCHASE_REPORT,
    requestBody:{valueInputOption:'RAW',data}
  });
}
module.exports={supplierAliases,ruleKey,productRules,saveProductRules};
