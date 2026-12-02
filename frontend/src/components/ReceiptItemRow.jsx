// Two uncertainty signals: a trailing "?" the OCR left in the value itself, and
// the backend's uncertain_fields list (e.g. an unreadable date replaced with today).
function isUncertain(item, key) {
  if ((key === 'grade' || key === 'meat_type')) return false;
  const value = item[key];
  if (typeof value === 'string' && value.trim().endsWith('?')) return true;
  return Array.isArray(item.uncertain_fields) && item.uncertain_fields.includes(key);
}

export default function ReceiptItemRow({ item, fields, onChange, purchase }) {
  return (
    <div style={{ borderBottom: '1px solid var(--hairline)', padding: '8px 0' }}>
      {fields.map(({ key, label }) => {
        const uncertain = isUncertain(item, key);
        return (
          <div key={key} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ width: 80, color: 'var(--ink-muted)' }}>{label}</label>
            <input
              value={(key === 'grade' || key === 'meat_type') && String(item[key] ?? '').trim().endsWith('?') ? '' : (item[key] ?? '')}
              onChange={(e) => onChange({ ...item, [key]: e.target.value })}
              style={{
                flex: 1,
                border: uncertain ? '2px solid var(--warn)' : '1px solid var(--hairline)',
                background: uncertain ? 'var(--accent-bg)' : 'transparent',
              }}
            />
            {uncertain && <span style={{ color: 'var(--warn)' }}>원본 대조 필요</span>}
          </div>
        );
      })}
      {purchase && item.raw_product_name && <div style={{padding:'8px 0'}}>
        <div style={{fontSize:13}}>원본 품명 · {item.raw_product_name}</div>
        <label><input type="checkbox" checked={item.remember_classification===true}
          onChange={e=>onChange({...item,remember_classification:e.target.checked})} />
          다음에도 이 분류 사용</label>
      </div>}
    </div>
  );
}
