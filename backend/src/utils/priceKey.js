// Shared grouping rule for daily, weekly and monthly purchase-price comparisons.
// Do not combine skin-on and skinless belly, or identified Hanwoo and Yukwoo.
const clean=v=>String(v??'').normalize('NFKC').trim();
const compact=v=>clean(v).replace(/\s+/g,'');
function productName(item){
  let name=clean(item.cut_name);
  // Only remove a known legacy brand prefix, never a guessed part of a cut.
  const brand=clean(item.brand).replace(/\(.*?\)/g,'').trim();
  if(brand && name.startsWith(brand+' '))name=name.slice(brand.length).trim();
  const alias={'삼겹':'삼겹살','삼겹살':'삼겹살','올리멜삼겹':'삼겹살','올리멜삼겹살':'삼겹살','미삼겹':'미삼겹살','미삼겹살':'미삼겹살','미박삼겹':'미삼겹살','미박삼겹살':'미삼겹살','미박삽겹':'미삼겹살','꼬리반골':'꼬리/반골','꼬리/반골':'꼬리/반골','돈지육':'지육','자육':'지육','지육':'지육','도가니':'도가니살','도가니살':'도가니살','도도가나살':'도가니살'};
  return alias[compact(name)]||name;
}
function species(item,name){
  const s=compact(item.meat_type);
  if(/육우/.test(s+' '+clean(item.cut_name)+' '+clean(item.raw_product_name)))return '육우';
  if(/한우/.test(s))return '한우';
  if(['돼지','돈육','수입돈','수입돈육','국산돈육'].includes(s))return '돼지';
  if(['소','우육','수입우','수입우육','쇠고기','소고기'].includes(s))return '소';
  if(!s&&['삼겹살','미삼겹살','목전지','미전지','족발'].includes(name))return '돼지';
  return clean(item.meat_type)||'미확인';
}
function origin(v){
  const s=compact(v);
  return ({국산:'국내산',국내산:'국내산',미국산:'미국',호주산:'호주',캐나다산:'캐나다',멕시코산:'멕시코',스페인산:'스페인',칠레산:'칠레',독일산:'독일',네덜란드산:'네덜란드',덴마크산:'덴마크',브라질산:'브라질'})[s]||clean(v)||'미확인';
}
function priceKey(item){
  const name=productName(item);
  return [name||'미확인',species(item,name),origin(item.origin)].join(' / ');
}
module.exports={priceKey,productName,species,origin};
