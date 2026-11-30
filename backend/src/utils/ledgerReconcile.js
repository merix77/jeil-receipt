// Exact row reconciliation for historical purchase ledgers. Match row multiplicity.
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
const meat=v=>({'돼지':'돼지','돈육':'돼지','돼지고기':'돼지','쇠고기':'소','소고기':'소','우육':'소','소':'소'}[norm(v)]||norm(v));
const origin=v=>({'국산':'국내산','한국':'국내산','대한민국':'국내산','미국산':'미국','호주산':'호주'}[norm(v)]||norm(v));
const fromRow=r=>({trade_date:r[0],meat_type:r[1],weight_kg:r[2],origin:r[3],cut_name:r[4],grade:r[5],slaughterhouse:r[6],trace_number:r[7],supplier:r[8]});
const core=x=>[date(x.trade_date),supplier(x.supplier),norm(x.cut_name),weight(x.weight_kg),norm(x.trace_number)];
const required=x=>{const a=core(x);return a.slice(0,4).every(Boolean)};
const key=x=>JSON.stringify(core(x));
function compatible(a,b){
  return key(a)===key(b)&&(!meat(a.meat_type)||!meat(b.meat_type)||meat(a.meat_type)===meat(b.meat_type))&&(!origin(a.origin)||!origin(b.origin)||origin(a.origin)===origin(b.origin));
}
function possible(a,b){
  const x=core(a),y=core(b);
  if(!x[0]||x[0]!==y[0])return false;
  return Boolean((x[4]&&x[4]===y[4])||(x[1]&&x[1]===y[1]&&(x[2]===y[2]||x[3]===y[3])));
}
function reconcile(items,rows){
  const existing=rows.map(fromRow).filter(required);
  const used=new Set();let matched=0,ambiguous=0;
  // Prefer exact rows; never match the same row twice.
  for(const it of items){
    if(!required(it)){ambiguous++;continue;}
    const j=existing.findIndex((row,i)=>!used.has(i)&&compatible(it,row));
    if(j>=0){used.add(j);matched++;}
    else if(existing.some(row=>possible(it,row)))ambiguous++;
  }
  if(matched===items.length&&items.length>0)return {status:'existing',matched,ambiguous};
  if(matched||ambiguous)return {status:'ambiguous',matched,ambiguous};
  return {status:'new',matched,ambiguous};
}
module.exports={reconcile,key};
