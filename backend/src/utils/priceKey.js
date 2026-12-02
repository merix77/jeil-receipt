// Approved cut aliases from the purchase master. Exact match before stripping storage.
const aliases=Object.freeze({
  "돈지육": "지육",
  "삼겹": "삼겹살",
  "앞다리": "앞다리살",
  "갈비(냉장)": "갈비",
  "꼬리반골": "꼬리반골",
  "목살(냉장)": "목살",
  "미삼겹살(냉장)": "미삼겹살",
  "스미스필드목전지": "수입목전지",
  "3배후지(냉장)": "3m후지",
  "돈갈비(냉장)": "갈비",
  "등갈비(냉장)": "등갈비",
  "등뼈(냉장)": "등뼈",
  "미전지(냉장)": "미전지",
  "블랙포크삼겹": "냉동삼겹살",
  "삼겹살(냉장)": "삼겹살",
  "올리멜삼겹": "수입냉장삼겹",
  "전지(냉장)": "전지",
  "항정살(냉장)": "항정살",
  "목전지": "수입목전지",
  "양지/차돌박이": "차돌박이",
  "앞다리/꾸리살": "꾸리살",
  "앞다리/부채살": "부채살",
  "양지/앞치마살": "치마살",
  "내쇼날(CH)갈비": "LA갈비",
  "설도/기세": "설도",
  "앞다리/거세": "앞다리살",
  "앞다리살/2": "앞다리살",
  "와규8-9설도": "와규 설도",
  "우/갈비/토시살": "토시살",
  "CH갈비": "LA갈비",
  "갈비/도축시설": "갈비",
  "갈비/제비추리": "제비추리",
  "곰천보리소사": "우족",
  "금전육우거세/냉장/업진살/3": "업진살",
  "금천육우/냉동/도가니": "도가니",
  "꼬리반골/거세": "꼬리반골",
  "늘찬육우거새/냉장/업진살/2": "업진살",
  "도가니/거세": "도가니",
  "도가니살/거세": "설도",
  "도가니살/기세": "설도",
  "목폭": "냉동삼겹살",
  "보섭살/거세": "보섭살",
  "보섭살/기세": "보섭살",
  "사골/거세": "사골",
  "사태/거세": "사태",
  "삼겹양지/사태": "사태",
  "설도/거세": "설도",
  "스지/기세": "스지",
  "안심/거세": "안심",
  "앞다리/기세": "앞다리살",
  "양지(입진)": "업진살",
  "엑셀삼겹양지": "삼겹양지",
  "우/갈비/우갈비/거세": "갈비",
  "우/갈비/제비추리": "제비추리",
  "우둔/거세": "우둔",
  "채끝/거세": "채끝",
  "티스블라전각": "볼라전각",
  "도가니살": "설도",
  "꼬리/반골": "꼬리반골",
  "미삼겹": "미삼겹살",
  "미박삼겹": "미삼겹살",
  "미박삼겹살": "미삼겹살",
  "자육": "지육"
});
const clean=v=>String(v??'').normalize('NFKC').trim();
const compact=v=>clean(v).replace(/\s+/g,'');
const fee=n=>['포값','포장비'].includes(compact(n));
function productName(it){
  let n=clean(it.cut_name); if(!n||n.endsWith('?'))return n;
  const raw=compact(it.raw_product_name);
  const excelChuck=/^엑셀(?:\(EXCEL\))?\/?냉동\/알목심(?:\/CH)?$/i;
  if(excelChuck.test(raw)||excelChuck.test(compact(n)))return '알목심';
  if(raw.includes('와규')&&raw.includes('설도'))return '와규 설도';
  if(aliases[compact(n)])return aliases[compact(n)];
  n=n.replace(/\s*\((냉장|냉동)\)\s*$/,'').trim();
  return aliases[compact(n)]||n;
}
function origin(v){const s=compact(v);return ({국산:'국내산',국산돈육:'국내산',한국:'국내산',대한민국:'국내산',미국산:'미국',호주산:'호주',캐나다산:'캐나다',멕시코산:'멕시코',독일산:'독일',스페인산:'스페인',칠레산:'칠레',네덜란드산:'네덜란드',덴마크산:'덴마크',브라질산:'브라질'})[s]||clean(v);}
const pork=new Set(['돼지','돈','돈육','돼지고기','국산돈육','수입돈','수입돈육','수입돼지']);
const beef=new Set(['소','우육','소고기','쇠고기','와규','수입우','수입우육','미국산소고기']);
const foreign=new Set(['미국','호주','독일','캐나다','멕시코','스페인','칠레','네덜란드','덴마크','브라질','뉴질랜드','프랑스','아일랜드','오스트리아','벨기에','핀란드','폴란드','스웨덴','영국','일본']);
function species(it,name=productName(it),o=origin(it.origin)){
  const s=compact(it.meat_type),raw=compact(it.cut_name);
  if(fee(name))return '';
  if(s.endsWith('?')||name.endsWith('?')||o.endsWith('?'))return clean(it.meat_type);
  if(foreign.has(o)){
    if(/^(수입목전지|삼겹살|냉동삼겹살|수입냉장삼겹|미삼겹살|족발)$/.test(name))return '수입돼지';
    if(/^(LA갈비|와규설도|설도|삼겹양지|볼라전각|알목심|사태|우족)$/.test(compact(name)))return '수입우';
    if(pork.has(s))return '수입돼지';
    if(beef.has(s)||s==='수입우')return '수입우';
    return clean(it.meat_type);
  }
  if(o==='국내산'){
    if(pork.has(s))return '돼지';
    if(/육우/.test(s+raw+compact(it.raw_product_name)))return '육우';
    if(s==='한우')return '한우';
    if(beef.has(s))return '소';
  }
  return clean(it.meat_type);
}
function normalizePurchase(it,suppliers={}){
  let cut_name=productName(it);
  const knownUS=compact(it.cut_name)==='내쇼날(CH)갈비';
  const o=knownUS?'미국':origin(it.origin);
  const supplierKey=compact(it.supplier);
  const supplier=Object.hasOwn(suppliers,supplierKey)?suppliers[supplierKey]:clean(it.supplier);
  const supplierName=compact(supplier).replace(/\(주\)|주식회사/g,'');
  const meat_type=knownUS?'수입우':species(it,cut_name,o);
  if(o==='국내산'&&meat_type==='돼지'&&['전일축산','전일축산유통'].includes(supplierName)&&cut_name==='삼겹살'){
    cut_name='미삼겹살';
  }
  if(o==='캐나다'&&meat_type==='수입돼지'&&supplierName==='동원홈푸드'&&cut_name==='삼겹살'){
    cut_name='수입냉장삼겹';
  }
  return {...it,cut_name,origin:fee(cut_name)?'':o,meat_type,supplier};
}
function priceKey(it){const x=normalizePurchase(it);return [x.cut_name||'미확인',x.meat_type||'미확인',x.origin||'미확인'].join(' / ');}
module.exports={priceKey,productName,species,origin,normalizePurchase,compact,fee};
