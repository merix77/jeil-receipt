const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const API_KEY = import.meta.env.VITE_API_KEY;

let ownerToken=localStorage.getItem('jeil-owner-token')||'';
let cancelledAt=0;
async function authorizedFetch(path,options={}) {
  const sentToken=ownerToken;
  const send=()=>fetch(`${BASE_URL}${path}`,{
    ...options,headers:{'x-api-key':API_KEY,...(ownerToken?{'x-owner-token':ownerToken}:{}),...options.headers}
  });
  let res=await send();
  if(res.status!==401) return res;
  const body=await res.clone().json().catch(()=>null);
  if(body?.code!=='OWNER_AUTH_REQUIRED') return res;
  if(ownerToken!==sentToken) return send();
  if(Date.now()-cancelledAt<5000) return res;
  const next=window.prompt('제일축산 소유자 접속 키를 입력해주세요. 이 기기에만 저장됩니다.');
  if(!next?.trim()) { cancelledAt=Date.now(); return res; }
  ownerToken=next.trim();
  res=await send();
  if(res.status!==401) localStorage.setItem('jeil-owner-token',ownerToken);
  else { ownerToken='';localStorage.removeItem('jeil-owner-token'); }
  return res;
}
async function request(path,options={}) {
  const res=await authorizedFetch(path,options);
  const body=await res.json();
  if(!body.success) throw new Error(body.error||'Request failed');
  return body;
}

export async function createReceipt(imageFile, docType = 'purchase') {
  const formData = new FormData();
  formData.append('image', imageFile);
  formData.append('doc_type', docType);
  return (await request('/receipts', { method: 'POST', body: formData })).data;
}

export async function updateReceiptItems(receiptId, items, purchaseReviewed = false) {
  return (
    await request(`/receipts/${receiptId}/items`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, purchase_reviewed: purchaseReviewed }),
    })
  ).data;
}

export async function confirmReceipt(receiptId) {
  return (await request(`/receipts/${receiptId}/confirm`, { method: 'POST' })).data;
}

export async function listReceipts(month) {
  return (await request(month ? `/receipts?month=${month}` : '/receipts')).data;
}

export function autoHygieneCheck() {
  return request('/hygiene/check', { method: 'POST' });
}

export function registerEducation() {
  return request('/hygiene/education', { method: 'POST' });
}

export async function createYield(payload) {
  return (
    await request('/yields', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  ).data; // { measurement, same_date_exists }
}

export async function confirmYield(id) {
  return (await request(`/yields/${id}/confirm`, { method: 'POST' })).data;
}

export async function getReceiptImageUrl(receiptId) {
  const res = await authorizedFetch(`/receipts/${receiptId}/image`);
  if (!res.ok) throw new Error('이미지를 불러오지 못했습니다');
  return URL.createObjectURL(await res.blob());
}
