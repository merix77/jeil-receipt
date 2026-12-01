import { useEffect, useState } from 'react';
import { createReceipt, listReceipts, autoHygieneCheck, registerEducation } from '../api/receipts.js';
import { compressReceiptImage } from '../api/compressImage.js';
import CameraCapture from '../components/CameraCapture.jsx';
import { todayStr, monthStr, localDateStr } from '../dates.js';

// 주의: 아래 시트 ID는 백엔드 env SHEET_ID_HYGIENE_CHECK / SHEET_ID_HYGIENE_EDU 와
// 같은 값이다. 시트를 교체하면 반드시 양쪽을 함께 수정할 것(한쪽만 바꾸면
// 버튼이 기록하는 시트 ≠ 링크가 여는 시트로 어긋남).
const HYGIENE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1_Ud__ZfAFF8xFhfMa-oWkfC0YSx6otrrSE5tdBGiFnY';
const EDU_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1vVdyIGuYhGELd8OZHaSNyjGXqqOOapcXAk44kkJsUWM';

const cardStyle = {
  flex: 1,
  padding: '16px 8px',
  fontSize: 15,
  fontWeight: 700,
  color: 'var(--primary)',
  background: 'transparent',
  border: '1.5px solid var(--primary)',
  borderRadius: 10,
  lineHeight: 1.4,
};

export default function HomeScreen({ onExtracted, onOpenHistory, onOpenYield, onOpenCostCalc }) {
  const [todayCount, setTodayCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [phase,setPhase]=useState('');
  const [startedAt,setStartedAt]=useState(null);
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{if(!loading||startedAt===null)return;const tick=()=>setElapsed(Math.floor((Date.now()-startedAt)/1000));tick();const id=setInterval(tick,500);return()=>clearInterval(id);},[loading,startedAt]);
  const [error, setError] = useState(null);
  const [retryPhoto, setRetryPhoto] = useState(null);
  const [showCamera, setShowCamera] = useState(false);
  const [docType, setDocType] = useState('purchase');
  const [hygieneMsg, setHygieneMsg] = useState(null);
  const [hygieneLoading, setHygieneLoading] = useState(false);
  const [eduMsg, setEduMsg] = useState(null);
  const [eduLoading, setEduLoading] = useState(false);

  useEffect(() => {
    listReceipts(monthStr(new Date()))
      .then((receipts) => {
        const today = todayStr();
        setTodayCount(receipts.filter((r) => localDateStr(r.created_at) === today).length);
      })
      .catch(console.error);
  }, []);

  async function uploadFile(file, type, alreadyCompressed = false) {
    setLoading(true);
    setStartedAt(Date.now());setElapsed(0);setPhase(alreadyCompressed?'서버로 전송 · AI 인식 요청 중':'사진 압축 중');
    setDocType(type);
    setError(null);
    setRetryPhoto(null);
    let compressed;
    try {
      compressed = alreadyCompressed ? file : await compressReceiptImage(file);
      setPhase('서버로 전송 · AI 인식 요청 중');
      const { receipt, items } = await createReceipt(compressed, type);
      onExtracted(receipt, items);
    } catch (err) {
      setError(err.message);
      // Retry only explicit OCR failures: no receipt was inserted in these cases.
      if(compressed && ['OCR_BUSY','OCR_QUOTA_EXCEEDED','OCR_FORMAT','OCR_MODEL_UNAVAILABLE','OCR_FAILED'].includes(err.code)) setRetryPhoto({file:compressed,type});
    } finally {
      setLoading(false);setPhase('');
    }
  }

  function openCamera(type) {
    setRetryPhoto(null);
    setDocType(type);
    setError(null);
    setShowCamera(true);
  }

  function handleCapture(file) {
    setShowCamera(false);
    uploadFile(file, docType);
  }

  function handleFileChange(e) {
    const file = e.target.files[0];
    e.target.value='';
    if (file) uploadFile(file, docType);
  }

  async function handleHygieneCheck() {
    setHygieneLoading(true);
    setHygieneMsg(null);
    try {
      const { message } = await autoHygieneCheck();
      setHygieneMsg(message);
    } catch (err) {
      setHygieneMsg(`등록 실패: ${err.message}`);
    } finally {
      setHygieneLoading(false);
    }
  }

  async function handleEducation() {
    setEduLoading(true);
    setEduMsg(null);
    try {
      const { message } = await registerEducation();
      setEduMsg(message);
    } catch (err) {
      setEduMsg(`등록 실패: ${err.message}`);
    } finally {
      setEduLoading(false);
    }
  }

  return (
    <div style={{ padding: '0 16px' }}>
      <button
        onClick={() => openCamera('purchase')}
        disabled={loading}
        className="btn-accent"
        style={{
          width: '100%',
          marginTop: 24,
          padding: '26px 8px',
          fontSize: 17,
          whiteSpace: 'nowrap',
          fontFamily: 'var(--font-title)',
          borderRadius: 12,
        }}
      >
        {loading && docType === 'purchase' ? '분석 중...' : '📷 거래내역서(매입) 촬영하기'}
      </button>

      <button
        onClick={() => openCamera('sale')}
        disabled={loading}
        className="btn-accent"
        style={{
          width: '100%',
          marginTop: 10,
          padding: '26px 8px',
          fontSize: 17,
          whiteSpace: 'nowrap',
          fontFamily: 'var(--font-title)',
          borderRadius: 12,
        }}
      >
        {loading && docType === 'sale' ? '분석 중...' : '📷 영업자간거래내역서(판매) 촬영하기'}
      </button>

      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 16,
          marginTop: 10,
          color: 'var(--ink-muted)',
          fontSize: 14,
        }}
      >
        {['purchase', 'sale'].map((type) => (
          <label key={type} style={{ textDecoration: 'underline' }}>
            {type === 'purchase' ? '매입' : '판매'} 갤러리에서 선택
            <input
              type="file"
              accept="image/*"
              onClick={() => setDocType(type)}
              onChange={handleFileChange}
              disabled={loading}
              style={{ display: 'none' }}
            />
          </label>
        ))}
      </div>

      <button
        onClick={onOpenHistory}
        style={{
          width: '100%',
          marginTop: 12,
          padding: '18px 16px',
          fontSize: 17,
          fontWeight: 700,
          fontFamily: 'var(--font-title)',
          color: 'var(--primary)',
          background: 'transparent',
          border: '2px solid var(--primary)',
          borderRadius: 12,
        }}
      >
        🔍 거래내역 조회하기
      </button>

      {loading && <div role="status" aria-live="polite" style={{marginTop:12,padding:12,border:'1px solid var(--hairline)',borderRadius:8}}><strong>{phase}</strong><div style={{marginTop:6,fontSize:13}}>경과 시간 {elapsed}초{elapsed>=25?' · 응답 지연 시 자동으로 대체 모델을 사용합니다.':''}</div></div>}

      {error && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            border: '1px solid var(--warn)',
            background: 'var(--accent-bg)',
            color: 'var(--warn)',
            borderRadius: 8,
          }}
        >
          {retryPhoto?'AI 인식 실패':'처리 실패'}: {error}
          {retryPhoto && <button className="btn-accent" style={{display:'block',width:'100%',marginTop:10,padding:'10px'}} disabled={loading} onClick={()=>uploadFile(retryPhoto.file,retryPhoto.type,true)}>같은 사진 다시 인식</button>}
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
        <button onClick={handleHygieneCheck} disabled={hygieneLoading} style={cardStyle}>
          🧼
          <br />
          {hygieneLoading ? '등록 중...' : '위생점검 자동등록'}
        </button>
        <button onClick={handleEducation} disabled={eduLoading} style={cardStyle}>
          📋
          <br />
          {eduLoading ? '등록 중...' : '위생교육 결과서 등록'}
        </button>
      </div>

      {hygieneMsg && <p style={{ marginTop: 8, color: 'var(--ink-muted)', fontSize: 14 }}>{hygieneMsg}</p>}
      {eduMsg && <p style={{ marginTop: 8, color: 'var(--ink-muted)', fontSize: 14 }}>{eduMsg}</p>}

      <button onClick={onOpenYield} style={{ ...cardStyle, width: '100%', marginTop: 10 }}>
        📊
        <br />
        돼지 수율표
      </button>

      <button onClick={onOpenCostCalc} style={{ ...cardStyle, width: '100%', marginTop: 10 }}>
        🧮
        <br />
        부분육 원가 계산기
      </button>

      <hr style={{ border: 'none', borderTop: '1px solid var(--hairline)', margin: '24px 0 0' }} />

      <p style={{ padding: '14px 0', margin: 0, fontSize: 15 }}>
        오늘 기록 <strong style={{ color: 'var(--primary)' }}>{todayCount}건</strong>
      </p>

      <div style={{ display: 'flex', gap: 16, paddingBottom: 24, fontSize: 13 }}>
        <a href={HYGIENE_SHEET_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--ink-muted)' }}>
          위생점검표 시트 열기 ↗
        </a>
        <a href={EDU_SHEET_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--ink-muted)' }}>
          위생교육 시트 열기 ↗
        </a>
      </div>

      {showCamera && (
        <CameraCapture onCapture={handleCapture} onClose={() => setShowCamera(false)} />
      )}
    </div>
  );
}
