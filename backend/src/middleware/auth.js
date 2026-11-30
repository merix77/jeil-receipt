const {timingSafeEqual}=require('crypto');
function equal(a,b) {
  if(typeof a!=='string'||typeof b!=='string') return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
function requireApiKey(req,res,next) {
  if(!equal(req.header('x-api-key'),process.env.API_KEY)) {
    return res.status(401).json({success:false,error:'Unauthorized',code:'UNAUTHORIZED'});
  }
  const secret=process.env.OWNER_ACCESS_TOKEN;
  if(process.env.PURCHASE_REPORT_ENABLED==='1'&&(!secret||secret.length<32)) {
    return res.status(503).json({success:false,error:'서버의 소유자 보안 설정을 확인해주세요.',code:'OWNER_SECURITY_SETUP'});
  }
  if(secret&&!equal(req.header('x-owner-token'),secret)) {
    return res.status(401).json({success:false,error:'소유자 접속 키가 필요합니다.',code:'OWNER_AUTH_REQUIRED'});
  }
  next();
}
module.exports=requireApiKey;
