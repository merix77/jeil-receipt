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
module.exports={supplierAliases};
