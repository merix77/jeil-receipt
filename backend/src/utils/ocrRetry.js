// Retry only the OCR provider call, never the receipt DB or ledger write.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function failure(kind,status){
  const err=new Error(kind);
  err.kind=kind;err.providerStatus=status;
  return err;
}
function classify(err){
  if(err?.kind)return err.kind;
  const status=Number(err?.status??err?.statusCode??err?.code);
  const msg=String(err?.message??'');
  if(status===429||/RESOURCE_EXHAUSTED/.test(msg))return 'quota';
  if(status===404||/NOT_FOUND/.test(msg))return 'model';
  if([408,500,502,503,504].includes(status)||/UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|AbortError/i.test(msg+' '+err?.name))return 'temporary';
  return 'permanent';
}
async function recognizeWithFallback({models,generate,wait=sleep,random=Math.random,log=()=>{},timeoutMs=0,maxAttempts=2}){
  const unique=[...new Set(models.filter(Boolean))];
  const failures=[];
  for(const model of unique){
    for(let attempt=1;attempt<=maxAttempts;attempt++){
      const started=Date.now();
      const controller=new AbortController();
      let timer;
      try{
        const call=Promise.resolve().then(()=>generate(model,controller.signal));
        const response=timeoutMs>0?await Promise.race([call,new Promise((_,reject)=>{timer=setTimeout(()=>{reject(failure('timeout',408));controller.abort();},timeoutMs);})]):await call;
        let parsed;
        try{parsed=JSON.parse(response.text);}catch{}
        if(!Array.isArray(parsed)||parsed.some(item=>!item||typeof item!=='object'||Array.isArray(item)))throw failure('format');
        log({model,attempt,result:'ok',rows:parsed.length,elapsed_ms:Date.now()-started});
        return parsed;
      }catch(err){
        const kind=classify(err);
        failures.push(kind);
        log({model,attempt,result:kind,status:Number(err?.status||err?.providerStatus)||undefined,elapsed_ms:Date.now()-started});
        if(kind==='permanent')throw failure(kind,Number(err?.status)||undefined);
        // Quota and unavailable model: move directly to the alternate.
        if(kind==='quota'||kind==='model'||kind==='timeout'||attempt===maxAttempts)break;
        await wait(800+Math.floor(random()*400));
      }finally{clearTimeout(timer);}
    }
  }
  if(failures.includes('temporary')||failures.includes('timeout'))throw failure('temporary');
  if(failures.includes('format'))throw failure('format');
  if(failures.includes('quota'))throw failure('quota');
  throw failure('model');
}
module.exports={recognizeWithFallback,classify};
