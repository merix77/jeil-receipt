const {timingSafeEqual}=require('crypto');
function equal(a,b) {
  if(typeof a!=='string'||typeof b!=='string') return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
// Global limit protects a four-digit PIN even against rotating IP addresses.
// Reset only after a successful unlock or expiry; never record the PIN.
const WINDOW_MS=15*60*1000, MAX_ATTEMPTS=5;
let attempts=0, windowEnd=0;
function requireApiKey(req,res,next) {
  if(!equal(req.header('x-api-key'),process.env.API_KEY)) {
    return res.status(401).json({success:false,error:'Unauthorized',code:'UNAUTHORIZED'});
  }
  const secret=process.env.OWNER_ACCESS_TOKEN;
  if(process.env.PURCHASE_REPORT_ENABLED==='1'&&(!secret||secret.length<32)) {
    return res.status(503).json({success:false,error:'서버의 소유자 보안 설정을 확인해주세요.',code:'OWNER_SECURITY_SETUP'});
  }
  if(req.method==='POST'&&req.path==='/auth/unlock'){
    res.set('Cache-Control','no-store');
    const pin=process.env.OWNER_PIN;
    if(!secret||secret.length<32||!pin)return res.status(503).json({success:false,error:'접속키 설정을 확인해주세요.',code:'OWNER_SECURITY_SETUP'});
    const now=Date.now();
    if(now>=windowEnd){attempts=0;windowEnd=now+WINDOW_MS;}
    if(attempts>=MAX_ATTEMPTS){
      res.set('Retry-After',String(Math.ceil((windowEnd-now)/1000)));
      return res.status(429).json({success:false,error:'접속키 입력 횟수를 초과했습니다. 잠시 후 다시 시도해주세요.',code:'OWNER_RATE_LIMIT'});
    }
    if(!equal(req.body?.pin,pin)){
      attempts++;
      return res.status(401).json({success:false,error:'접속키가 올바르지 않습니다.',code:'OWNER_PIN_INVALID'});
    }
    attempts=0;windowEnd=0;
    return res.json({success:true,data:{token:secret}});
  }
  if(secret&&!equal(req.header('x-owner-token'),secret)) {
    return res.status(401).json({success:false,error:'소유자 접속 키가 필요합니다.',code:'OWNER_AUTH_REQUIRED'});
  }
  next();
}
module.exports=requireApiKey;
