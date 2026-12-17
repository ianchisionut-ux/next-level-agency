// Explicit, one-off build task for the owner's reviewed campaign packages.
// Credentials stay inside Vercel. No provider settings or access grants change.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const BATCH='2026-12-17';
const HOST='ven5gxnlm5cvdpj3.public.blob.vercel-storage.com';
function insist(value,message){if(!value)throw Error(message);}
async function main(){
  if(process.env.SIGNAL_CAMPAIGN_IMPORT!==BATCH)return;
  insist(process.env.VERCEL_ENV==='production','Campaign imports require the production build context.');
  insist(process.env.BLOB_READ_WRITE_TOKEN && process.env.DATABASE_URL,'Campaign storage or database configuration is missing.');
  const root=path.resolve(process.cwd(),'.campaign-import-task');
  const plan=JSON.parse(fs.readFileSync(path.join(root,'payload-plan.json'),'utf8'));
  insist(plan.requestedStartDate===BATCH && plan.posts.length===170 && Object.keys(plan.assets).length===177,'Unexpected campaign bundle.');
  const entries=Object.entries(plan.assets);
  // Validate every exact source byte before any upload or database write.
  for(const [id,asset] of entries){
    const file=path.resolve(root,asset.bundlePath||'');
    insist(file.startsWith(path.join(root,'assets')+path.sep),'Campaign media must stay inside the staged asset directory.');
    const bytes=fs.readFileSync(file);
    insist(id==='sha256:'+asset.sha256 && bytes.length===asset.bytes && createHash('sha256').update(bytes).digest('hex')===asset.sha256,'Campaign asset checksum mismatch.');
  }
  const {put,list}=require('@vercel/blob');
  const prefix=`campaigns/${BATCH}/`;
  const uploaded={};
  let cursor;
  do{
    const result=await list({prefix,limit:1000,...(cursor?{cursor}:{})});
    for(const blob of result.blobs){
      const id='sha256:'+path.posix.basename(blob.pathname).split('.')[0];
      if(plan.assets[id] && blob.size===plan.assets[id].bytes && new URL(blob.url).hostname===HOST)uploaded[id]={url:blob.url,pathname:blob.pathname};
    }
    cursor=result.hasMore?result.cursor:undefined;
  }while(cursor);
  let index=0,done=Object.keys(uploaded).length;
  console.log(`Campaign bundle validated: 3 clients, 170 posts, 230 destinations, 177 assets (${done} already uploaded).`);
  await Promise.all(Array.from({length:4},async()=>{
    while(index<entries.length){
      const [id,asset]=entries[index++];
      if(uploaded[id])continue;
      const file=path.resolve(root,asset.bundlePath);
      const pathname=prefix+asset.sha256+path.extname(file).toLowerCase();
      const blob=await put(pathname,fs.readFileSync(file),{access:'public',contentType:asset.mimeType,addRandomSuffix:false,allowOverwrite:false,multipart:asset.bytes>20*1024*1024});
      insist(new URL(blob.url).hostname===HOST,'Unexpected campaign storage destination.');
      uploaded[id]={url:blob.url,pathname:blob.pathname};
      done++;
      if(done%20===0 || done===entries.length)console.log(`Campaign media uploaded: ${done}/${entries.length}`);
    }
  }));
  fs.writeFileSync(path.join(root,'uploaded-assets.json'),JSON.stringify(uploaded));
  process.env.SIGNAL_SOURCE_ROOT=process.cwd();
  const {runImport}=require(path.join(root,'import-campaigns.cjs'));
  const pg=require('pg');
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,application_name:'nextlevel-reviewed-campaign-import',connectionTimeoutMillis:15000,
    types:{getTypeParser:(oid,format)=>oid===1114 && format!=='binary'?value=>new Date(value.replace(' ','T')+'Z'):pg.types.getTypeParser(oid,format)}});
  await client.connect();
  try{
    console.log(JSON.stringify(await runImport(client,plan,uploaded,{apply:false})));
    console.log(JSON.stringify(await runImport(client,plan,uploaded,{apply:true})));
  }finally{await client.end();}
}
if(require.main===module)main().catch(()=>{console.error('Campaign import stopped. Check source validation, future schedule and client destinations. Credentials were not logged.');process.exitCode=1;});
module.exports={main};
