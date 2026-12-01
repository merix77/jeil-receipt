import { useEffect, useState } from 'react';
import ReceiptItemRow from '../components/ReceiptItemRow.jsx';
import { updateReceiptItems, confirmReceipt, getReceiptImageUrl } from '../api/receipts.js';
import { fieldsFor, docTypeLabel } from '../fields.js';

export default function ReviewScreen({ receipt, items: initialItems, onDone }) {
  const [items, setItems] = useState(initialItems);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const purchase = receipt.doc_type === 'purchase';
  const [reviewed, setReviewed] = useState(false);
  const [imageUrl, setImageUrl] = useState(null);
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    if (!purchase) return;
    let active = true, url;
    getReceiptImageUrl(receipt.id).then(v => {
      url = v;
      if (active) setImageUrl(v); else URL.revokeObjectURL(v);
    }).catch(() => { if (active) setImageError(true); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [receipt.id, purchase]);
  const numeric = (v) => v == null || String(v).trim() === '' ? NaN : Number(String(v).replace(/,/g,''));
  const mismatches = purchase ? items.filter(it => {
    const w=numeric(it.weight_kg), u=numeric(it.unit_price_kg), a=numeric(it.line_amount);
    return !(w>0 && u>0 && a>0 && Math.abs(Math.round(w*u)-a)<=1);
  }).length : 0;

  function updateItem(index, updated) {
    setReviewed(false);
    setItems((prev) => prev.map((it, i) => (i === index ? updated : it)));
  }

  async function handleConfirm() {
    // Legal-record gate: "?"-marked guesses must be corrected against the
    // original photo before anything reaches the sheet.
    const unresolved = items.some((item) =>
      fieldsFor(receipt.doc_type).some(({key}) => !['meat_type','grade'].includes(key) && typeof item[key] === 'string' && item[key].trim().endsWith('?'))
    );
    if (unresolved) {
      setError('"?"가 남아있는 항목이 있습니다. 원본 사진과 대조해 수정한 뒤 기록해주세요.');
      return;
    }

    if (purchase && !reviewed) {
      setError('원본 사진과 대조했다는 확인을 먼저 해주세요.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateReceiptItems(receipt.id, items, reviewed);
      const result=await confirmReceipt(receipt.id);
      if(result.warning) window.alert(result.warning);
      else if(result.existingLedger) window.alert('기존 매입장부에 이미 기록된 거래입니다. 매입단가 관리에만 반영했습니다.');
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ padding: '0 16px 80px' }}>
      <h2>
        내용 확인{' '}
        <span style={{ fontSize: 14, color: 'var(--primary)' }}>
          {docTypeLabel(receipt.doc_type)}
        </span>
      </h2>
      {purchase && (
        <div style={{marginBottom:12}}>
          {imageUrl && <details open><summary>원본 거래명세서 보기</summary><a href={imageUrl} target="_blank" rel="noreferrer"><img src={imageUrl} alt="원본 거래명세서" style={{width:'100%', marginTop:8}} /></a></details>}
          {imageError && <p style={{color:'var(--warn)'}}>원본 사진을 불러오지 못했습니다. 종이 원본을 확인해주세요.</p>}
          <p style={{fontSize:13}}>기존 매입장부에 같은 거래일자와 매입처 상호가 있으면 매입단가 관리에만 반영합니다. 원본 사진은 확인 후 보관하지 않습니다. 여러 날짜 또는 업체 중 일부만 일치하면 기록을 중지합니다. 거래일자와 이력번호는 원문 그대로 확인해주세요. 오래된 날짜와 판독이 어려운 항목은 강조됩니다.</p>
          <p style={{fontSize:13, color:mismatches?'var(--warn)':'var(--primary)'}}>품목 {items.length}건 · 단가/금액 확인 필요 {mismatches}건. 단가가 없거나 중량×단가와 금액이 맞지 않는 행은 단가 통계에서 제외됩니다.</p>
        </div>
      )}
      {items.map((item, i) => (
        <ReceiptItemRow
          key={item.id}
          item={item}
          fields={fieldsFor(receipt.doc_type)}
          onChange={(updated) => updateItem(i, updated)}
        />
      ))}

      {purchase && <label style={{display:'flex',gap:8,alignItems:'flex-start',padding:'12px 0',fontSize:14}}>
        <input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} style={{width:22,height:22,flexShrink:0}}/>
        <span>원본과 날짜·품목·이력번호·중량·단가·금액을 대조했습니다. 원본에 없는 값은 비워둡니다.</span>
      </label>}
      {error && <p style={{ color: 'var(--warn)' }}>{error}</p>}

      <button
        onClick={handleConfirm}
        disabled={saving}
        className="btn-accent"
        style={{
          position: 'sticky',
          bottom: 16,
          width: '100%',
          padding: '14px',
          fontSize: 16,
        }}
      >
        {saving ? '기록 중...' : '장부에 기록하기'}
      </button>
    </div>
  );
}
