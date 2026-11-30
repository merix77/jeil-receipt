// Detect actual image bytes; browser Blob uploads can have no filename extension.
function imageFormat(b){
  if(!Buffer.isBuffer(b))return null;
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return {ext:'.jpg',mime:'image/jpeg'};
  if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {ext:'.png',mime:'image/png'};
  if(b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return {ext:'.webp',mime:'image/webp'};
  return null;
}
module.exports={imageFormat};
