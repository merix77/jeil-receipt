const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

function driveClient() {
  const names=['GOOGLE_DRIVE_CLIENT_ID','GOOGLE_DRIVE_CLIENT_SECRET','GOOGLE_DRIVE_REFRESH_TOKEN'];
  if(names.some(n=>!process.env[n])) throw new Error('Google Drive OAuth 인증 설정이 필요합니다.');
  const auth=new google.auth.OAuth2((process.env.GOOGLE_DRIVE_CLIENT_ID||'').trim(),(process.env.GOOGLE_DRIVE_CLIENT_SECRET||'').trim());
  auth.setCredentials({refresh_token:(process.env.GOOGLE_DRIVE_REFRESH_TOKEN||'').trim()});
  return google.drive({version:'v3',auth});
}
const FOLDER='application/vnd.google-apps.folder';
const escapeQuery=v=>String(v).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
async function folder(drive,parent,name,key) {
  const found=await drive.files.list({q:"trashed = false and mimeType = '"+FOLDER+"' and '"+escapeQuery(parent)+"' in parents and appProperties has { key='jeilFolder' and value='"+escapeQuery(key)+"' }",fields:'files(id)',pageSize:100});
  if(found.data.files?.length) return found.data.files[0].id;
  const made=await drive.files.create({requestBody:{name,mimeType:FOLDER,parents:[parent],appProperties:{jeilFolder:key}},fields:'id'});
  return made.data.id;
}
async function getFile(drive,id) {
  try { const r=await drive.files.get({fileId:id,fields:'id,trashed,appProperties,webViewLink'}); return r.data.trashed?null:r.data; }
  catch(e) { if(Number(e.code||e.response?.status)===404) return null; throw e; }
}
const fileLink=id=>'https://drive.google.com/file/d/'+encodeURIComponent(id)+'/view';
async function reserveDriveFileId(client,receipt) {
  if(receipt.drive_file_id) return receipt.drive_file_id;
  const ids=await driveClient().files.generateIds({count:1,space:'drive',type:'files'});
  const id=ids.data.ids[0];
  await client.query('UPDATE receipts SET drive_file_id=$1 WHERE id=$2',[id,receipt.id]);
  return id;
}
async function archivePurchase(client,receipt,items) {
  const drive=driveClient();
  const id=await reserveDriveFileId(client,receipt);
  const existing=await getFile(drive,id);
  if(existing) {
    if(existing.appProperties?.jeilReceipt!==String(receipt.id)) throw new Error('원본 파일 식별자가 일치하지 않습니다.');
    return id;
  }
  const date=items[0].trade_date, month=date.slice(0,7);
  // Staging must never discover or write into the production archive root.
  const staging=process.env.JEIL_ENV==='staging';
  const root=staging
    ? await folder(drive,'root','[테스트 전용] 제일축산 거래내역서','root-staging-v1')
    : process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || await folder(drive,'root','제일축산 PREMIUM 거래내역서','root-v1');
  const year=await folder(drive,root,date.slice(0,4)+'년','year-'+date.slice(0,4));
  const target=await folder(drive,year,month.slice(5)+'월','month-'+month);
  const supplier=String(items[0].supplier||'매입처미확인').replace(/[\\/:*?"<>|]/g,'_').slice(0,80);
  const ext=path.extname(receipt.image_url).toLowerCase();
  const mime=({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'})[ext];
  if(!mime) throw new Error('지원하지 않는 원본 사진 형식입니다.');
  if(!fs.existsSync(receipt.image_url)) throw new Error('서버에 원본 사진이 없습니다. 원본을 다시 촬영해야 합니다.');
  await drive.files.create({requestBody:{id,name:date+'_'+supplier+'_'+receipt.id+ext,parents:[target],appProperties:{jeilReceipt:String(receipt.id)}},media:{mimeType:mime,body:fs.createReadStream(receipt.image_url)},fields:'id'});
  return id;
}
async function readArchivedImage(id) {
  const drive=driveClient();
  return drive.files.get({fileId:id,alt:'media'},{responseType:'stream'});
}
module.exports={archivePurchase,readArchivedImage,fileLink,reserveDriveFileId};
