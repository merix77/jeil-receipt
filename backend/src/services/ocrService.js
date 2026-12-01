const fs = require('fs');
const {imageFormat}=require('../utils/imageFormat');
const { GoogleGenAI } = require('@google/genai');
const { recognizeWithFallback } = require('../utils/ocrRetry');

const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// 일시 오류를 재시도하고 한도 또는 장애가 지속되면 대체 모델을 사용한다.
// GEMINI_MODEL로 우선 모델을 바꿀 수 있음.
const MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite',
  process.env.GEMINI_LAST_RESORT_MODEL || 'gemini-flash-latest',
];

// 판매분은 세금계산서를 촬영해 영업자간 거래내역서(판매) 시트에 기록한다.
// 우리(제일축산)가 공급자이므로 '판매처'는 공급받는자 상호.
const SALE_PROMPT = `다음은 세금계산서 사진입니다. 판매 기록에 필요한 항목만 추출하세요.
아래 JSON 배열 형식으로만 응답하세요. 설명, 코드블록 표시, 다른 텍스트는 절대 포함하지 마세요.

[
  {
    "trade_date": "YYYY-MM-DD",
    "supplier": "공급받는자의 상호(법인명)",
    "cut_name": "품목",
    "weight_kg": "수량 숫자 문자열",
    "note": "비고란 내용"
  }
]

규칙:
- "trade_date"는 상단 '작성' 년월일(작성일자)을 YYYY-MM-DD로 변환해 넣으세요.
  품목 행에 적힌 월·일이 아니라 작성일자를 사용합니다. 모든 항목이 같은 작성일자를 가집니다.
- "supplier"에는 반드시 **공급받는자(구매자)** 쪽 상호를 넣으세요. 공급자(판매자) 상호가 아닙니다.
- 하단 품목 표의 각 행(월/일/품목/규격/수량/단가/공급가액/세액/비고)이 한 항목 = 한 행
- 품목이 비어있는 행은 제외하고, 실제로 기재된 행만 추출
- 금액(단가·공급가액·세액·합계금액)은 추출하지 마세요
- 값을 찾을 수 없으면 빈 문자열("")
- 읽기 어려운 글자는 추정값 뒤에 "?" 표시
- 반드시 유효한 JSON 배열만 응답`;

const EXTRACTION_PROMPT = `다음은 축산물 거래명세서(또는 거래내역서) 사진입니다. 제일축산의 매입 기록을 위해 원본에 보이는 내용을 정확히 전사하세요.
사진이 90도 또는 180도 회전되어 있으면 문서 방향을 먼저 바로잡아 읽으세요.
아래 JSON 배열 형식으로만 응답하세요.

[
  {
    "trade_date": "YYYY-MM-DD",
    "meat_type": "",
    "weight_kg": "숫자 문자열",
    "origin": "",
    "cut_name": "",
    "grade": "",
    "trace_number": "",
    "supplier": "",
    "unit_price_kg": "",
    "line_amount": ""
  }
]

규칙:
- 표 머리글을 먼저 읽고 각 품목 행의 열 위치에 맞추어 추출. 빈 행, 합계, 다른 문서의 행은 제외. 동일 이력번호의 별도 행도 모두 보존.
- 거래일자는 상단 일자/거래일자/배송일자를 사용. 가공일자, 도축일자, 최종입금일, 하단의 다른 문서 날짜는 사용 금지. 연도 네 자리 특히 0과 6을 원본에서 재확인. 26년처럼 두 자리 표기는 명확할 때 2026년으로 해석. 가려지거나 판독 불가하면 빈 문자열. 오늘 날짜를 추정해 채우지 말 것.
- 공급자(매도인) 상호를 supplier에 입력. 문서 제목이 매출이어도 공급받는자가 제일축산이면 매입 기록이다.
- 물량은 중량(kg) 열만 사용. 수량/BOX 열과 혼동하지 말 것.
- unit_price_kg는 kg당 단가, line_amount는 해당 품목 행의 공급가액/금액을 원본 숫자 그대로 추출. 합계·전일미수·부가세·입금액과 혼동 금지. 박스당/개당 단가인지 불명확하거나 단가 열이 없으면 빈 문자열. 값을 임의 계산하여 채우지 말 것.
- 표의 품명, 상품명, 품목명, 품목은 모두 동일한 품명 열로 해석한다. cut_name에는 원문 품명 표기를 최대한 유지한다. 스미스필드 목전지, 블랙포크 삼겹, 올리멜 삼겹, 내쇼날(CH)갈비, 와규 설도처럼 표준화에 필요한 브랜드와 규격 표기는 자르지 않는다. 서버가 확정 품목 기준표로 정리한다. 품명이나 상품명 또는 품목 안에 '육우'가 명시되어 있으면 반드시 meat_type을 '육우'로 기록한다. 한우와 육우를 혼동하지 말고, 축종을 확인할 수 없으면 비워둔다. 등급이 없거나 불확실하면 빈 문자열로 둔다.
- 부위명은 원문 보존 우선(서버에서 별도 표준화): 설도를 척갈비로, 등갈비를 돈갈비로 바꾸지 말 것. 목전지, 미전지, 미삼겹살, 보섭살, 도가니살, 꾸리살, 부채살, 앞다리/꾸리살 등은 서로 다른 부위를 임의 통합하지 말 것. '삼겹'은 삼겹살, '미삼겹'은 미삼겹살로 통일하되 두 품명은 서로 구분할 것.
- 이력번호는 문자열로 원문 그대로, 앞의 0 또는 영문 L을 유지. 유사 숫자를 추정하지 말 것. 도축장명, 브랜드, 원본 상품명, 보관상태는 추출하지 말 것.
- 원본에 없으면 빈 문자열(""). 일부 판독이 불확실하면 추정값 끝에 "?" 표시. 완전히 읽을 수 없다면 빈 문자열. 임의 추정 금지.
- 응답 전에 각 행의 날짜, 부위명, 중량, 이력번호를 원본과 다시 대조.
- 유효한 JSON 배열만 응답`;

function mediaTypeFromExt(imagePath) {
  const ext = imagePath.toLowerCase().split('.').pop();
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function ocrError(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

// Provider-specific error semantics stay in this file so a future model swap
// (e.g. Gemini → Claude) only touches the OCR service.
async function extractReceiptItems(imagePath, docType = 'purchase') {
  const bytes=fs.readFileSync(imagePath);
  const format=imageFormat(bytes);
  if(!format)throw ocrError(422,'OCR_IMAGE_FORMAT','JPG, PNG 또는 WEBP 사진을 선택해주세요.');
  const imageBase64=bytes.toString('base64');

  const request = {
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: format.mime, data: imageBase64 } },
          { text: docType === 'sale' ? SALE_PROMPT : EXTRACTION_PROMPT },
        ],
      },
    ],
    config: { responseMimeType: 'application/json' },
  };

  try {
    return await recognizeWithFallback({
      models:MODELS,
      timeoutMs:25000,
      maxAttempts:1,
      generate:(model,signal)=>genAI.models.generateContent({model,...request,config:{...request.config,abortSignal:signal,...(/^gemini-3\.(5|1)-flash-lite$/.test(model)?{thinkingConfig:{thinkingLevel:'MINIMAL'}}:{})}}),
      log:info=>console.info('[OCR]',JSON.stringify(info))
    });
  } catch(err) {
    if(err.kind==='quota')throw ocrError(429,'OCR_QUOTA_EXCEEDED','AI 인식 사용량 한도에 도달했습니다. 잠시 후 같은 사진으로 다시 시도해주세요.');
    if(err.kind==='temporary')throw ocrError(503,'OCR_BUSY','AI 서버가 혼잡합니다. 자동 재시도와 대체 모델도 실패했습니다. 같은 사진으로 다시 시도해주세요.');
    if(err.kind==='format')throw ocrError(502,'OCR_FORMAT','AI 응답을 해석하지 못했습니다. 같은 사진으로 다시 시도해주세요.');
    if(err.kind==='model')throw ocrError(503,'OCR_MODEL_UNAVAILABLE','AI 모델이 일시적으로 사용할 수 없는 상태입니다.');
    console.error('[OCR] provider request rejected; status='+String(err.providerStatus||'unknown'));
    throw ocrError(502,'OCR_FAILED','AI 인식 요청이 실패했습니다. 서버 설정 또는 사진 형식을 확인해주세요.');
  }
}

module.exports = { extractReceiptItems };
