// Purchase OCR validation. Suspicious dates require explicit review, never automatic year correction.
function kstToday() {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = (type) => parts.find(p=>p.type===type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function parseDate(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]);
  if(y<1900||y>9999||mo<1||mo>12||d<1||d>31) return null;
  const date=new Date(Date.UTC(y,mo-1,d));
  if(date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d) return null;
  return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
}

function suspiciousDate(value,today=kstToday()) {
  const date=parseDate(value),base=parseDate(today);
  if(!date||!base) return true;
  const days=(Date.parse(base)-Date.parse(date))/86400000;
  return days<0||days>90;
}

function purchaseFlags(raw,normalized,today=kstToday()) {
  const flags=new Set(normalized.uncertainFields);
  if (!parseDate(String(raw.trade_date??'').replace(/\?$/,'').trim())||suspiciousDate(normalized.tradeDate,today)) flags.add('trade_date');
  if(!(typeof normalized.weight==='number'&&Number.isFinite(normalized.weight)&&normalized.weight>0)) flags.add('weight_kg');
  for(const field of ['meat_type','origin','cut_name','trace_number','supplier']){
    if(typeof raw[field]!=='string'||!raw[field].trim()||raw[field].trim().endsWith('?')) flags.add(field);
  }
  for(const field of ['grade','slaughterhouse']){
    if(typeof raw[field]==='string'&&raw[field].trim().endsWith('?')) flags.add(field);
  }
  if(/^(국산|국내산|한국|대한민국)$/.test(String(raw.origin??'').trim())&&!String(raw.slaughterhouse??'').trim()) flags.add('slaughterhouse');
  return [...flags];
}

module.exports = { kstToday, parseDate, suspiciousDate, purchaseFlags };
