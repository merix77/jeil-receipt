const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const API_KEY = import.meta.env.VITE_API_KEY;

let ownerToken='';
try { ownerToken=localStorage.getItem('jeil-owner-token')||''; } catch {}
let cancelledAt=0;
let unlockPending=null;
async function unlock(){
  if(unlockPending)return unlockPending;
  if(Date.now()-cancelledAt<5000)return false;
  unlockPending=(async()=>{
    const pin=window.prompt('제일축산 접속키를 입력해주세요. 최초 한 번만 인증하면 됩니다.');
    if(!pin?.trim()){cancelledAt=Date.now();return false;}
    const res=await fetch(BASE_URL+'/auth/unlock',{
      method:'POST',headers:{'x-api-key':API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({pin:pin.trim()})
    });
    const body=await res.json().catch(()=>null);
    if(!res.ok||!body?.data?.token){
      cancelledAt=Date.now();
      window.alert(body?.error||'접속키 인증에 실패했습니다.');
      return false;
    }
    ownerToken=body.data.token;
    try{localStorage.setItem('jeil-owner-token',ownerToken);}catch{}
    return true;
  })().finally(()=>{unlockPending=null;});
  return unlockPending;
}
async function authorizedFetch(path,options={}) {
  const sentToken=ownerToken;
  const send=()=>fetch(BASE_URL+path,{
    ...options,headers:{'x-api-key':API_KEY,...(ownerToken?{'x-owner-token':ownerToken}:{}),...options.headers}
  });
  const res=await send();
  if(res.status!==401)return res;
  const body=await res.clone().json().catch(()=>null);
  if(body?.code!=='OWNER_AUTH_REQUIRED')return res;
  if(ownerToken!==sentToken&&ownerToken)return send();
  if(await unlock())return send();
  return res;
}
async function request(path,options={}) {
  const res=await authorizedFetch(path,options);
  const body=await res.json();
  if(!body.success){const err=new Error(body.error||'Request failed');err.code=body.code;throw err;}
  return body;
}

export async function createReceipt(imageFile, docType = 'purchase') {
  const formData = new FormData();
  const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[imageFile.type]||'jpg';
  formData.append('image', imageFile, 'receipt.'+ext);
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

export async function restorePurchasePhoto(id,file){
  const form=new FormData();
  form.append('image',file,'receipt.jpg');
  return (await request('/receipts/'+id+'/image/restore',{method:'POST',body:form})).data;
}
