const pool = require('../config/db');
const fs = require('node:fs/promises');
const { extractReceiptItems } = require('../services/ocrService');
const { appendRows, hasPurchaseMarker, preparePurchaseWrite, reconcilePurchaseLedger } = require('../services/sheetsService');
const { readArchivedImage } = require('../services/driveArchive');
const { syncPurchaseReport } = require('../services/purchaseReportService');
const { normalizePurchase } = require('../utils/priceKey');
const { supplierAliases, ruleKey, productRules, saveProductRules } = require('../services/purchaseMaster');
const { parseDate, kstToday, purchaseFlags, parseMoney, priceStatus, normalizeMoney } = require('../utils/purchaseValidation');

// The OCR prompt tells Gemini to mark unreadable guesses with a trailing "?".
// That marker is fine in VARCHAR columns (the UI highlights it), but it must
// never reach the DATE/NUMERIC columns — normalize both here so a blurry photo
// can't crash an insert or the duplicate check.
function normalizeTypedFields(raw) {
  const uncertainFields = [];

  let tradeDate = typeof raw.trade_date === 'string' ? raw.trade_date.trim() : '';
  if (tradeDate.endsWith('?')) {
    tradeDate = tradeDate.slice(0, -1).trim();
    uncertainFields.push('trade_date');
  }
  tradeDate = parseDate(tradeDate) || '';
  if (!tradeDate) {
    tradeDate = kstToday();
    if (!uncertainFields.includes('trade_date')) uncertainFields.push('trade_date');
  }

  let weightRaw = typeof raw.weight_kg === 'string' ? raw.weight_kg.trim() : raw.weight_kg;
  if (typeof weightRaw === 'string' && weightRaw.endsWith('?')) {
    weightRaw = weightRaw.slice(0, -1).trim();
    uncertainFields.push('weight_kg');
  }
  const parsed = Number(weightRaw);
  const weight = weightRaw !== '' && weightRaw != null && Number.isFinite(parsed) ? parsed : null;
  if (weight === null && raw.weight_kg && !uncertainFields.includes('weight_kg')) {
    uncertainFields.push('weight_kg');
  }

  return { tradeDate, weight, uncertainFields };
}

// Same statement re-photographed = every extracted item already exists.
// Purchases match on (trade_date, trace_number) — the legally unique pair.
// Sales have no such identifier, so they match on (trade_date, supplier, cut_name, weight).
// Items lacking the identifying values can't be matched, so a receipt where none
// were read always passes.
async function isDuplicateReceipt(docType, items) {
  const isSale = docType === 'sale';
  const cols = isSale
    ? ['trade_date', 'supplier', 'cut_name', 'weight_kg']
    : ['trade_date', 'trace_number'];
  const casts = isSale ? ['::date', '', '', '::numeric'] : ['::date', ''];

  const keyed = items
    .filter((it) => (isSale ? it.supplier && it.cut_name && it.weight != null : it.trace_number))
    .map((it) =>
      isSale
        ? [it.tradeDate, it.supplier, it.cut_name, it.weight]
        : [it.tradeDate, it.trace_number]
    );
  const rowsToCheck = [...new Map(keyed.map((v) => [v.join('|'), v])).values()];
  if (rowsToCheck.length === 0) return false;

  const placeholders = rowsToCheck
    .map((_, i) => `(${cols.map((_, j) => `$${i * cols.length + j + 1}${casts[j]}`).join(', ')})`)
    .join(', ');

  const { rows } = await pool.query(
    `SELECT COUNT(DISTINCT (${cols.map((c) => `ri.${c}`).join(', ')})) AS n
     FROM receipt_items ri
     JOIN receipts r ON r.id = ri.receipt_id
     WHERE r.is_deleted = FALSE AND ri.is_deleted = FALSE AND r.doc_type = $${rowsToCheck.length * cols.length + 1}
       AND (${cols.map((c) => `ri.${c}`).join(', ')}) IN (${placeholders})`,
    [...rowsToCheck.flat(), docType]
  );
  return Number(rows[0].n) === rowsToCheck.length;
}

const ITEM_COLUMNS = [
  'receipt_id', 'trade_date', 'meat_type', 'weight_kg', 'origin', 'cut_name',
  'grade', 'slaughterhouse', 'trace_number', 'supplier', 'note', 'is_uncertain', 'uncertain_fields',
  'raw_product_name', 'brand', 'storage_state', 'unit_price_kg', 'line_amount', 'price_status',
];

async function createReceipt(req, res) {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'image file is required', code: 'MISSING_IMAGE' });
  }

  const docType = req.body.doc_type === 'sale' ? 'sale' : 'purchase';
  const imageUrl = req.file.path;
  const startedAt=Date.now();
  console.info('[OCR timing]',JSON.stringify({phase:'received',docType,bytes:req.file.size}));

  // OCR and validation run before any DB write, so failures leave nothing to clean up.
  let items;
  try {
    items = await extractReceiptItems(imageUrl, docType);
    console.info('[OCR timing]',JSON.stringify({phase:'extracted',elapsed_ms:Date.now()-startedAt,rows:items.length}));
  } catch (err) {
    console.info('[OCR timing]',JSON.stringify({phase:'failed',elapsed_ms:Date.now()-startedAt,code:err.code||'OCR_FAILED'}));
    // No database row exists: failed OCR uploads can be removed safely.
    await fs.unlink(imageUrl).catch(()=>{});
    return res.status(err.status || 502).json({ success: false, error: err.message, code: err.code || 'OCR_FAILED' });
  }

  if (items.length === 0) {
    await fs.unlink(imageUrl).catch(()=>{});
    return res.status(422).json({
      success: false,
      error: '사진에서 거래 항목을 찾지 못했습니다. 다시 촬영해주세요.',
      code: 'OCR_EMPTY',
    });
  }

  let suppliers={},rules=new Map();
  if(docType==='purchase') {
    try { suppliers=await supplierAliases(); rules=(await productRules()).byKey; } catch(err){ await fs.unlink(imageUrl).catch(()=>{});return res.status(503).json({success:false,error:'품목관리 기준표 연결을 확인해주세요.',code:'MASTER_UNAVAILABLE'}); }
  }
  const normalized = items.map((item) => {
    const normalized = { ...item, ...normalizeTypedFields(item) };
    if (docType === 'purchase') {
      if(!parseDate(String(item.trade_date??'').replace(/\?$/,'').trim())) normalized.tradeDate=null;
      normalized.uncertainFields = purchaseFlags(item, normalized);
      const standard=normalizePurchase(normalized,suppliers);
      for(const k of ['cut_name','meat_type','origin','supplier'])normalized[k]=standard[k];
      const raw=String(item.raw_product_name||item.cut_name||'').trim();
      const rule=rules.get(ruleKey(standard.supplier,standard.origin,raw));
      if(rule){normalized.cut_name=rule.cut_name;normalized.meat_type=rule.meat_type;}
      normalized.raw_product_name=raw||null;
      normalized.grade = optionalText(item.grade);
      normalized.slaughterhouse = normalized.brand = normalized.storage_state = null;
      normalized.unit_price_kg = normalizeMoney(item.unit_price_kg, 'unit_price_kg', normalized.uncertainFields);
      normalized.line_amount = normalizeMoney(item.line_amount, 'line_amount', normalized.uncertainFields);
      normalized.price_status = priceStatus(normalized.weight, normalized.unit_price_kg, normalized.line_amount);
      if (normalized.price_status === 'mismatch') normalized.uncertainFields.push('unit_price_kg', 'line_amount');
      normalized.uncertainFields = [...new Set(normalized.uncertainFields)];
    }
    return normalized;
  });

  if (docType === 'sale' && await isDuplicateReceipt(docType, normalized)) {
    return res.status(409).json({
      success: false,
      error: docType === 'sale'
        ? '이미 등록된 판매 내역서입니다 (같은 판매일자·판매처·부위·판매량의 항목이 모두 존재).'
        : '이미 등록된 거래명세서입니다 (같은 거래일자·이력번호의 항목이 모두 존재).',
      code: 'DUPLICATE_RECEIPT',
    });
  }

  // Both inserts in one transaction: a failure (e.g. a VARCHAR overflow from a
  // garbled OCR value) must not leave an item-less receipt row behind.
  const client = await pool.connect();
  let receipt, insertedItems;
  try {
    await client.query('BEGIN');

    ({ rows: [receipt] } = await client.query(
      'INSERT INTO receipts (doc_type, image_url, ocr_raw_json) VALUES ($1, $2, $3) RETURNING id,created_at,doc_type,image_url,sheet_synced',
      [docType, imageUrl, JSON.stringify(items)]
    ));

    const params = [];
    const valuesSql = normalized
      .map((item, i) => {
        params.push(
          receipt.id, item.tradeDate, optionalText(item.meat_type), item.weight, item.origin,
          item.cut_name, item.grade, optionalText(item.slaughterhouse), item.trace_number, item.supplier,
          item.note, item.uncertainFields.length > 0, item.uncertainFields,
          item.raw_product_name, item.brand, item.storage_state, item.unit_price_kg, item.line_amount, item.price_status
        );
        const base = i * ITEM_COLUMNS.length;
        return `(${ITEM_COLUMNS.map((_, j) => `$${base + j + 1}`).join(', ')})`;
      })
      .join(', ');

    ({ rows: insertedItems } = await client.query(
      `INSERT INTO receipt_items (${ITEM_COLUMNS.join(', ')}) VALUES ${valuesSql} RETURNING *`,
      params
    ));

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  console.info('[OCR timing]',JSON.stringify({phase:'review_ready',elapsed_ms:Date.now()-startedAt,rows:insertedItems.length}));
  res.json({ success: true, data: { receipt, items: insertedItems }, message: 'OCR extraction complete' });
}

function optionalText(value) {
  const s=typeof value==='string'?value.trim():'';
  return s.endsWith('?')?'':s;
}

function invalid(message, code = 'INVALID_ITEMS', status = 400) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  return err;
}

async function updateReceiptItems(req, res) {
  const { id } = req.params;
  const { items, purchase_reviewed } = req.body;
  if (!Array.isArray(items) || !items.length || items.some(it => !it || typeof it !== 'object')) {
    throw invalid('검토할 품목이 없습니다.');
  }
  const client = await pool.connect();
  const updated = [];
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[407301]);
    const { rows: [receipt] } = await client.query(
      'SELECT * FROM receipts WHERE id = $1 AND is_deleted = FALSE FOR UPDATE', [id]
    );
    if (!receipt) throw invalid('해당 거래명세서를 찾을 수 없습니다.', 'NOT_FOUND', 404);
    if (receipt.sheet_synced || receipt.ledger_write_started_at) {
      throw invalid('이미 기록했거나 장부 반영 확인이 필요한 거래입니다.', 'RECEIPT_LOCKED', 409);
    }
    const purchase = receipt.doc_type === 'purchase';
    if (purchase && purchase_reviewed !== true) {
      throw invalid('날짜·품목·이력번호·금액을 원본과 대조했다는 확인이 필요합니다.', 'REVIEW_REQUIRED');
    }
    const { rows: existing } = await client.query(
      'SELECT id,raw_product_name FROM receipt_items WHERE receipt_id = $1 AND is_deleted = FALSE', [id]
    );
    const actual = new Set(existing.map(it => String(it.id)));
    const submitted = new Set(items.map(it => String(it.id)));
    if (items.length !== existing.length || submitted.size !== actual.size || [...submitted].some(v => !actual.has(v))) {
      throw invalid('품목이 누락되었거나 중복되었습니다. 화면을 다시 열어주세요.');
    }
    const suppliers=purchase?await supplierAliases():{};
    const originals=new Map(existing.map(row=>[String(row.id),row.raw_product_name]));
    const remembered=new Map();
    for (const submittedItem of items) {
      const item=purchase?normalizePurchase(submittedItem,suppliers):submittedItem;
      const raw=originals.get(String(item.id));
      if(purchase&&raw){
        item.cut_name=String(submittedItem.cut_name??'').trim();
        item.meat_type=optionalText(submittedItem.meat_type);
      }
      if(purchase&&submittedItem.remember_classification===true){
        const values=[item.supplier,item.origin,raw,item.cut_name,item.meat_type];
        if(values.some(v=>!String(v??'').trim()||String(v).includes('?')))throw invalid('분류를 기억하려면 거래처·원산지·원본 품명·품명·축종을 확인해주세요.');
        const key=ruleKey(item.supplier,item.origin,raw);
        const previous=remembered.get(key);
        if(previous&&(previous[3]!==values[3]||previous[4]!==values[4]))throw invalid('같은 상품의 저장 분류가 서로 다릅니다.');
        remembered.set(key,values);
      }
      const date = parseDate(item.trade_date);
      if (!date) throw invalid('거래년월일을 실제 날짜로 입력해주세요.', 'INVALID_TRADE_DATE');
      if (Object.entries(item).some(([key,v]) => (!purchase || ['trade_date','weight_kg','origin','cut_name','trace_number','supplier','unit_price_kg','line_amount'].includes(key)) && typeof v === 'string' && v.trim().endsWith('?'))) {
        throw invalid('물음표가 남아 있는 항목을 원본과 대조해주세요.', 'REVIEW_REQUIRED');
      }
      const w = item.weight_kg == null || String(item.weight_kg).trim() === '' ? null : Number(item.weight_kg);
      if (w !== null && (!Number.isFinite(w) || w < 0 || w >= 1e8)) throw invalid('물량(kg)을 확인해주세요.', 'INVALID_WEIGHT');
      if (purchase && (!(w > 0) || !String(item.cut_name ?? '').trim() || !String(item.supplier ?? '').trim())) {
        throw invalid('매입처·품목명·중량은 반드시 확인해주세요.');
      }
      const u = purchase ? parseMoney(item.unit_price_kg) : null;
      const a = purchase ? parseMoney(item.line_amount) : null;
      if ((u !== null && !(Number.isFinite(u) && u > 0)) || (a !== null && !(Number.isFinite(a) && a > 0))) {
        throw invalid('단가와 금액은 양수로 입력하거나 원본에 없으면 비워주세요.', 'INVALID_PRICE');
      }
      const status = purchase ? priceStatus(w,u,a) : null;
      const { rows: [row] } = await client.query(
        `UPDATE receipt_items SET
          trade_date=$1, meat_type=$2, weight_kg=$3, origin=$4, cut_name=$5,
          grade=$6, slaughterhouse=$7, trace_number=$8, supplier=$9, note=$10,
          raw_product_name=$11, brand=$12, storage_state=$13, unit_price_kg=$14,
          line_amount=$15, price_status=$16, is_uncertain=FALSE, uncertain_fields=NULL, updated_at=NOW()
         WHERE id=$17 AND receipt_id=$18 AND is_deleted=FALSE RETURNING *`,
        [date,optionalText(item.meat_type),w,item.origin,item.cut_name,optionalText(item.grade),purchase?null:optionalText(item.slaughterhouse),
          item.trace_number,item.supplier,item.note,purchase?raw:item.raw_product_name,purchase?null:item.brand,purchase?null:item.storage_state,
          u,a,status,item.id,id]
      );
      updated.push(row);
    }
    if (purchase) {
      await client.query('UPDATE receipts SET purchase_reviewed_at=NOW() WHERE id=$1',[id]);
      await saveProductRules(remembered);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
  res.json({success:true,data:{items:updated},message:'Items updated'});
}

// Same-day identical whole purchase receipts are flagged only after review.
// Multiple rows sharing one trace number remain separate; compare row multiplicity.
function purchaseFingerprint(items) {
  return items.map(require('../utils/ledgerReconcile').key).sort().join('\n');
}
async function duplicateConfirmedPurchase(client,id,items) {
  const dates=[...new Set(items.map(it=>it.trade_date))];
  const {rows}=await client.query(
    `SELECT ri.receipt_id,ri.trade_date,ri.supplier,ri.cut_name,ri.trace_number,ri.weight_kg,ri.unit_price_kg,ri.line_amount,r.purchase_reviewed_at,r.report_synced_at
       FROM receipt_items ri JOIN receipts r ON r.id=ri.receipt_id
       WHERE r.doc_type='purchase' AND r.sheet_synced=TRUE AND NOT r.is_deleted AND NOT ri.is_deleted
         AND r.id<>$1 AND r.id IN (
           SELECT receipt_id FROM receipt_items WHERE trade_date=ANY($2::date[]) 
         )`,[id,dates]);
  const groups=new Map();
  for(const row of rows) {
    if(!groups.has(row.receipt_id)) groups.set(row.receipt_id,[]);
    groups.get(row.receipt_id).push(row);
  }
  const fingerprint=purchaseFingerprint(items);
  // Same supplier/date and entire receipt's monetary/weight multiset is a
  // potential duplicate even if OCR misread a cut name or trace number.
  // Never remove automatically; stop and preserve the new receipt for review.
  const financialFingerprint=rows=>{
    const keys=[];
    for(const it of rows){
      const d=parseDate(String(it.trade_date??'')),s=String(it.supplier??'').normalize('NFKC').replace(/\s+/g,'').replace(/^\(주\)|^주식회사/,'');
      const w=Number(it.weight_kg),u=parseMoney(it.unit_price_kg),a=parseMoney(it.line_amount);
      if(!d||!s||!Number.isFinite(w)||w<=0||!Number.isFinite(a)||a<=0||u!==null&&(!Number.isFinite(u)||u<=0))return null;
      keys.push(JSON.stringify([d,s,w,u,a]));
    }
    return keys.length?keys.sort().join('\n'):null;
  };
  const finance=financialFingerprint(items);
  return [...groups.values()].filter(group=>purchaseFingerprint(group)===fingerprint||(finance!==null&&financialFingerprint(group)===finance)).map(group=>group[0]);
}

const reportingEnabled=()=>process.env.PURCHASE_REPORT_ENABLED==='1';
async function completePurchaseReport(client,receipt,items) {
  // No permanent photo storage for new purchases. Keep only the extracted values.
  // Existing historic Drive files are not deleted or modified.
  if(!reportingEnabled()||receipt.report_synced_at)return null;
  try {
    await syncPurchaseReport({...receipt,drive_file_id:null},items);
    await client.query('UPDATE receipts SET report_synced_at=NOW(),archive_error=NULL WHERE id=$1',[receipt.id]);
    return null;
  } catch(err) {
    console.error('Purchase report sync failed:',err.message);
    const message='매입단가 관리 반영에 실패했습니다. 거래 조회에서 재전송해주세요.';
    await client.query('UPDATE receipts SET archive_error=$1 WHERE id=$2',[message,receipt.id]);
    return message;
  }
}

// Recover only previously confirmed, reviewed purchase receipts.
// This path NEVER appends to the legal purchase ledger.
async function recoverConfirmedReports(){
  if(!reportingEnabled())return;
  const client=await pool.connect();
  let locked=false;
  try{
    await client.query('SELECT pg_advisory_lock($1)',[407301]);locked=true;
    const {rows}=await client.query("SELECT id FROM receipts WHERE doc_type='purchase' AND sheet_synced=TRUE AND NOT is_deleted AND purchase_reviewed_at IS NOT NULL AND report_synced_at IS NULL ORDER BY id LIMIT 100");
    let synced=0,warnings=0,failed=0;
    for(const {id} of rows){
      try{
        const receipt=(await client.query('SELECT * FROM receipts WHERE id=$1',[id])).rows[0];
        const items=(await client.query('SELECT * FROM receipt_items WHERE receipt_id=$1 AND NOT is_deleted ORDER BY id',[id])).rows;
        if(!items.length||items.some(it=>it.is_uncertain||!parseDate(it.trade_date))){failed++;continue;}
        const warning=await completePurchaseReport(client,receipt,items);
        const state=(await client.query('SELECT report_synced_at FROM receipts WHERE id=$1',[id])).rows[0];
        if(state.report_synced_at)synced++;else failed++;
        if(warning)warnings++;
      }catch(err){failed++;console.error('[purchase-recovery] receipt failed:',err.message);}
    }
    console.info('[purchase-recovery]',JSON.stringify({selected:rows.length,synced,warnings,failed}));
  }finally{
    try{if(locked)await client.query('SELECT pg_advisory_unlock($1)',[407301]);}finally{client.release();}
  }
}

async function confirmPurchase(req,res) {
  const id=req.params.id;
  const client=await pool.connect();
  let locked=false,transaction=false;
  try {
    // Serializes purchase ledger and report writes across processes.
    await client.query('SELECT pg_advisory_lock($1)',[407301]);
    locked=true;
    await client.query('BEGIN'); transaction=true;
    const {rows:[receipt]}=await client.query(
      "SELECT * FROM receipts WHERE id=$1 AND doc_type='purchase' AND is_deleted=FALSE FOR UPDATE",[id]);
    if(!receipt) throw invalid('해당 매입 거래를 찾을 수 없습니다.','NOT_FOUND',404);
    const {rows:items}=await client.query(
      'SELECT * FROM receipt_items WHERE receipt_id=$1 AND is_deleted=FALSE ORDER BY id',[id]);
    if(!items.length) throw invalid('기록할 항목이 없습니다.','NO_ITEMS',422);
    if(receipt.sheet_synced) {
      await client.query('COMMIT'); transaction=false;
      // Historic records are not retrospectively archived or treated as price-verified.
      const warning=receipt.purchase_reviewed_at ? await completePurchaseReport(client,receipt,items) : null;
      return res.json({success:true,data:{receiptId:id,warning},message:'장부에 기록된 건입니다'});
    }
    if(!receipt.purchase_reviewed_at||items.some(it=>it.is_uncertain||!parseDate(it.trade_date))) {
      throw invalid('원본과 대조한 뒤 장부에 기록해주세요.','REVIEW_REQUIRED');
    }
    if(await hasPurchaseMarker(id)) {
      await client.query('UPDATE receipts SET sheet_synced=TRUE,sheet_synced_at=NOW(),sync_error=NULL WHERE id=$1',[id]);
      await client.query('COMMIT'); transaction=false;
    } else {
      if(receipt.ledger_write_started_at) {
        throw invalid('이전 장부 전송 결과가 불확실합니다. 중복 방지를 위해 기존 장부 확인이 필요합니다.','LEDGER_RECONCILE_REQUIRED',409);
      }
      const duplicates=await duplicateConfirmedPurchase(client,id,items);
      if(duplicates.some(d=>d.report_synced_at||d.purchase_reviewed_at)) {
        throw invalid('동일 거래가 이미 매입단가 관리에 등록되었거나 반영 대기 중입니다. 기존 거래를 조회해주세요.','DUPLICATE_RECEIPT',409);
      }
      const reconciliation=await reconcilePurchaseLedger(items);
      if(reconciliation.status==='ambiguous'||(duplicates.length&&reconciliation.status!=='existing')) {
        throw invalid('기존 매입장부에 일부 거래일자와 매입처만 일치하거나 기존 등록 상태가 다릅니다. 거래일자와 매입처 상호를 확인해주세요.','LEDGER_RECONCILE_REQUIRED',409);
      }
      if(reconciliation.status==='existing'){
        if(!reportingEnabled()) throw invalid('매입단가 관리 연결 설정을 확인해주세요. 기존 장부에는 추가하지 않았습니다.','REPORT_DISABLED',503);
        await client.query('UPDATE receipts SET sheet_synced=TRUE,sheet_synced_at=NOW(),sync_error=NULL WHERE id=$1',[id]);
        await client.query('COMMIT'); transaction=false;
        const warning=await completePurchaseReport(client,receipt,items);
        await fs.unlink(receipt.image_url).catch(()=>{});
        return res.json({success:true,data:{receiptId:id,warning,existingLedger:true},message:'기존 매입장부에 이미 기록되어 매입단가 관리에만 반영했습니다.'});
      }
      await client.query('COMMIT'); transaction=false;
      // Legal and report writes do not depend on Drive or permanent photo storage.
      const write=await preparePurchaseWrite(id,items);
      await client.query('UPDATE receipts SET ledger_write_started_at=NOW() WHERE id=$1',[id]);
      try {
        await write();
        await client.query('UPDATE receipts SET sheet_synced=TRUE,sheet_synced_at=NOW(),sync_error=NULL WHERE id=$1',[id]);
      } catch(err) {
        console.error('Purchase ledger write failed:',err.message);
        await client.query('UPDATE receipts SET sync_error=$1 WHERE id=$2',['장부 전송 결과 확인 필요',id]);
        throw invalid('장부 전송 결과가 불확실합니다. 중복 방지를 위해 재전송 전에 장부를 확인합니다.','LEDGER_RECONCILE_REQUIRED',502);
      }
    }
    const warning=await completePurchaseReport(client,receipt,items);
    await fs.unlink(receipt.image_url).catch(()=>{});
    res.json({success:true,data:{receiptId:id,warning},message:'장부 기록 완료'});
  } catch(err) {
    if(transaction) await client.query('ROLLBACK');
    throw err;
  } finally {
    try { if(locked) await client.query('SELECT pg_advisory_unlock($1)',[407301]); }
    finally { client.release(); }
  }
}

async function confirmReceipt(req, res) {
  const { id } = req.params;

  const { rows: [receipt] } = await pool.query(
    'SELECT id, doc_type, sheet_synced, purchase_reviewed_at FROM receipts WHERE id = $1 AND is_deleted = FALSE',
    [id]
  );
  if (!receipt) {
    return res.status(404).json({ success: false, error: '해당 영수증을 찾을 수 없습니다', code: 'NOT_FOUND' });
  }
  if (receipt.doc_type === 'purchase') return confirmPurchase(req,res);
  // Double-tap / client retry must not append the same rows to the ledger twice.
  if (receipt.sheet_synced) {
    return res.json({ success: true, data: { receiptId: id }, message: '이미 시트에 반영된 건입니다' });
  }

  const { rows: items } = await pool.query(
    'SELECT * FROM receipt_items WHERE receipt_id = $1 AND is_deleted = FALSE ORDER BY trade_date',
    [id]
  );
  if (items.length === 0) {
    return res.status(422).json({ success: false, error: '기록할 항목이 없습니다', code: 'NO_ITEMS' });
  }

  try {
    await appendRows(receipt.doc_type, items);
    await pool.query(
      'UPDATE receipts SET sheet_synced = TRUE, sheet_synced_at = NOW(), sync_error = NULL WHERE id = $1',
      [id]
    );
  } catch (err) {
    console.error(err);
    await pool.query('UPDATE receipts SET sync_error = $1 WHERE id = $2', [err.message, id]);
    return res.status(502).json({ success: false, error: 'Google Sheets sync failed', code: 'SYNC_FAILED' });
  }

  res.json({ success: true, data: { receiptId: id }, message: 'Synced to Google Sheets' });
}

async function listReceipts(req, res) {
  const { month } = req.query; // optional "YYYY-MM"

  const params = [];
  let where = 'r.is_deleted = FALSE';
  if (month) {
    params.push(month);
    where += ` AND to_char(r.created_at, 'YYYY-MM') = $1`;
  }

  const { rows } = await pool.query(
    `SELECT r.id, r.created_at, r.doc_type, r.image_url, r.sheet_synced, r.sheet_synced_at, r.sync_error, r.purchase_reviewed_at, r.ledger_write_started_at,
            r.drive_file_id, r.report_synced_at, r.archive_error,
            COALESCE(
              json_agg(
                json_build_object(
                  'id', ri.id, 'trade_date', ri.trade_date, 'meat_type', ri.meat_type,
                  'weight_kg', ri.weight_kg, 'origin', ri.origin, 'cut_name', ri.cut_name,
                  'grade', ri.grade, 'slaughterhouse', ri.slaughterhouse,
                  'trace_number', ri.trace_number, 'supplier', ri.supplier, 'note', ri.note,
                  'is_uncertain', ri.is_uncertain, 'uncertain_fields', ri.uncertain_fields,
                  'raw_product_name', ri.raw_product_name, 'brand', ri.brand, 'storage_state', ri.storage_state,
                  'unit_price_kg', ri.unit_price_kg, 'line_amount', ri.line_amount, 'price_status', ri.price_status
                ) ORDER BY ri.id
              ) FILTER (WHERE ri.id IS NOT NULL), '[]'
            ) AS items
     FROM receipts r
     LEFT JOIN receipt_items ri ON ri.receipt_id = r.id AND ri.is_deleted = FALSE
     WHERE ${where}
     GROUP BY r.id
     ORDER BY r.created_at DESC`,
    params
  );

  res.json({ success: true, data: rows.map(r=>({...r,report_pending:reportingEnabled() && r.doc_type==='purchase' && Boolean(r.purchase_reviewed_at) && !r.report_synced_at})), message: 'OK' });
}

async function getReceiptImage(req, res) {
  const { id } = req.params;

  const { rows: [receipt] } = await pool.query(
    'SELECT image_url, drive_file_id FROM receipts WHERE id = $1 AND is_deleted = FALSE',
    [id]
  );
  if (!receipt) {
    return res.status(404).json({ success: false, error: 'Receipt not found', code: 'NOT_FOUND' });
  }

  if(receipt.drive_file_id) {
    try {
      const archived=await readArchivedImage(receipt.drive_file_id);
      res.set('Content-Type',archived.headers['content-type']||'application/octet-stream');
      archived.data.on('error',err=>res.destroy(err));
      return archived.data.pipe(res);
    } catch(err) { console.warn('Drive image unavailable:',err.message); }
  }
  res.sendFile(receipt.image_url);
}

module.exports = { createReceipt, updateReceiptItems, confirmReceipt, listReceipts, getReceiptImage, recoverConfirmedReports };
