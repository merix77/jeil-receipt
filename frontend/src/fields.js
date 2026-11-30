// 항목 필드의 단일 정의 — 확인 화면과 조회 화면이 함께 사용
const PURCHASE_FIELDS = [
  { key: 'trade_date', label: '거래년월일' },
  { key: 'meat_type', label: '축종(선택)' },
  { key: 'weight_kg', label: '물량(kg)' },
  { key: 'origin', label: '원산지' },
  { key: 'cut_name', label: '부위명칭' },
  { key: 'grade', label: '등급' },
  { key: 'slaughterhouse', label: '도축장명(선택)' },
  { key: 'trace_number', label: '이력번호' },
  { key: 'supplier', label: '매입처' },
  { key: 'raw_product_name', label: '원본 상품명' },
  { key: 'brand', label: '브랜드' },
  { key: 'storage_state', label: '보관 상태' },
  { key: 'unit_price_kg', label: '단가(원/kg)' },
  { key: 'line_amount', label: '금액(원)' },
];

// 판매분은 시트 컬럼이 5개뿐 — 매입 컬럼에 대응해 저장됨
const SALE_FIELDS = [
  { key: 'trade_date', label: '판매년월일' },
  { key: 'supplier', label: '판매처' },
  { key: 'cut_name', label: '판매부위' },
  { key: 'weight_kg', label: '판매량' },
  { key: 'note', label: '비고' },
];

export const fieldsFor = (docType) => (docType === 'sale' ? SALE_FIELDS : PURCHASE_FIELDS);
export const docTypeLabel = (docType) => (docType === 'sale' ? '판매분' : '매입분');
