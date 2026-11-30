// Historical ledger: compare only transaction date and supplier.
// Keep the detailed key solely for duplicate receipt/report detection.
const norm=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,'');
const supplier=v=>norm(v).replace(/^(?:\(주\)|주식회사)|(?:\(주\)|주식회사)$/g,'');
const date=v=>{
  const s=String(v??'').trim().replace(/[.\/]/g,'-').replace(/\s+/g,'').replace(/-$/,'');
  const m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):'';
};
const weight=v=>{
  const s=String(v??'').replace(/,/g,'').trim();
  if(!s||!Number.isFinite(Number(s))||Number(s)<=0)return '';
  return String(Math.round(Number(s)*100)/100);
};
const fromRow=r=>({trade_date:r[0],meat_type:r[1],weight_kg:r[2],origin:r[3],cut_name:r[4],grade:r[5],slaughterhouse:r[6],trace_number:r[7],supplier:r[8]});
const core=x=>[date(x.trade_date),supplier(x.supplier),norm(x.cut_name),weight(x.weight_kg),norm(x.trace_number)];
const key=x=>JSON.stringify(core(x));
const daySupplier=x=>{const d=date(x.trade_date),s=supplier(x.supplier);return d&&s?JSON.stringify([d,s]):null;};
function reconcile(items,rows){
  const existing=new Set(rows.map(fromRow).map(daySupplier).filter(Boolean));
  let matched=0,ambiguous=0;
  for(const it of items){
    const k=daySupplier(it);
    if(!k)ambiguous++;
    else if(existing.has(k))matched++;
  }
  if(matched===items.length&&items.length>0)return {status:'existing',matched,ambiguous};
  if(matched||ambiguous)return {status:'ambiguous',matched,ambiguous};
  return {status:'new',matched,ambiguous};
}
module.exports={reconcile,key};
