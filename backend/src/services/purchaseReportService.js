const sheets=require('../config/google');
const {fileLink}=require('./driveArchive');
const {priceKey}=require('../utils/priceKey');
const TAB='매입원장';
const HEADERS=['품목ID','거래ID','거래일','월','거래처','원본 상품명','품목','축종','원산지','등급','보관상태','브랜드','중량(kg)','단가(원/kg)','공급가액(원)','가격 검증','원본 사진','이력번호','도축장','품목 비교키'];
const priceLabels={verified:'검증완료',missing:'미입력',mismatch:'불일치',invalid:'오류'};
const cellNumber=v=>v==null||v===''?'':Number(v);
const trim=v=>String(v??'').trim();
const normOrigin=v=>['국산','국내산','한국','대한민국'].includes(trim(v))?'국내산':trim(v);
function reportRow(receipt,it) {
  const key=priceKey(it);
  return [Number(it.id),Number(receipt.id),it.trade_date,it.trade_date.slice(0,7),it.supplier,it.raw_product_name,it.cut_name,it.meat_type,normOrigin(it.origin),it.grade,it.storage_state,it.brand,cellNumber(it.weight_kg),cellNumber(it.unit_price_kg),cellNumber(it.line_amount),(it.price_status==='missing'&&(it.unit_price_kg==null||it.unit_price_kg==='')&&Number(it.line_amount)>0?'총액확정':priceLabels[it.price_status]||'미입력'),receipt.drive_file_id?fileLink(receipt.drive_file_id):'',it.trace_number,it.slaughterhouse,key];
}
function toCell(v) {
  return {userEnteredValue:typeof v==='number'&&Number.isFinite(v)?{numberValue:v}:{stringValue:String(v??'')}};
}
async function syncPurchaseReport(receipt,items) {
  const spreadsheetId=process.env.SHEET_ID_PURCHASE_REPORT;
  if(!spreadsheetId) throw new Error('매입 보고서 연결 설정이 필요합니다.');
  if(spreadsheetId===process.env.SHEET_ID_PURCHASE||spreadsheetId===process.env.SHEET_ID_SALES) throw new Error('기존 법정 장부에는 매입 분석 원장을 기록할 수 없습니다.');
  const meta=await sheets.spreadsheets.get({spreadsheetId,fields:'sheets.properties'});
  const props=meta.data.sheets.find(s=>s.properties.title===TAB)?.properties;
  if(!props) throw new Error('매입원장 탭이 없습니다.');
  const header=await sheets.spreadsheets.values.get({spreadsheetId,range:"'매입원장'!A1:T1"});
  const actualHeaders=[...(header.data.values?.[0]||[])];
  if(actualHeaders[6]==='품명')actualHeaders[6]='품목';
  if(JSON.stringify(actualHeaders)!==JSON.stringify(HEADERS)) throw new Error('매입원장 열 구성이 일치하지 않습니다.');
  const requests=[];
  const maxRow=Math.max(...items.map(it=>Number(it.id)+1));
  if(!Number.isSafeInteger(maxRow)||maxRow<2||maxRow>400000) throw new Error('매입원장 행 번호 범위를 확인해주세요.');
  const grid=props.gridProperties;
  // Refuse to overwrite a row moved by manual sorting or insertion.
  const existing=await sheets.spreadsheets.values.get({spreadsheetId,range:"'매입원장'!A:A"});
  const ids=existing.data.values||[];
  const idLocations=new Map();
  for(let i=1;i<ids.length;i++){
    const id=String(ids[i]?.[0]??'').trim();
    if(!id) continue;
    if(idLocations.has(id)||Number(id)!==i) throw new Error('매입원장 행 위치가 바뀌었습니다. 원장 정렬/행 삽입 여부를 확인해주세요.');
    idLocations.set(id,i);
  }
  for(const it of items) {
    const rowIndex=Number(it.id);
    if(!Number.isSafeInteger(rowIndex)||rowIndex<1) throw new Error('품목 식별자가 올바르지 않습니다.');
    const occupant=String(ids[rowIndex]?.[0]??'').trim();
    if(occupant&&occupant!==String(it.id)) throw new Error('기존 원장 행 덮어쓰기 위험으로 반영을 중지합니다.');
  }
  if(maxRow>grid.rowCount) requests.push({appendDimension:{sheetId:props.sheetId,dimension:'ROWS',length:maxRow-grid.rowCount}});
  for(const it of items) {
    // Each DB item owns a fixed row (ID + 1). Retrying writes the same cells.
    const rowIndex=Number(it.id);
    requests.push({updateCells:{start:{sheetId:props.sheetId,rowIndex,columnIndex:0},rows:[{values:reportRow(receipt,it).map(toCell)}],fields:'userEnteredValue'}});
  }
  await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests}});
}
module.exports={syncPurchaseReport,reportRow,HEADERS};
