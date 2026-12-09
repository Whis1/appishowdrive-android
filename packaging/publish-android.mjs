import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {assertVerifiedAndroidAudio} from './verify-audio-evidence.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8')),versionMatch=/^version:\s*(\d+\.\d+\.\d+)\+(\d+)\s*$/m.exec(fs.readFileSync(path.join(root,'pubspec.yaml'),'utf8'));
assert.ok(versionMatch);const version=versionMatch[1],build=Number(versionMatch[2]),repo='Whis1/appishowdrive-android',apkPath=path.join(root,'build/app/outputs/flutter-apk/app-release.apk'),bytes=fs.readFileSync(apkPath),sha256=createHash('sha256').update(bytes).digest('hex'),verification=read('qa-artifacts/prepublish-verification.json');
assert.equal(verification.version,version);assert.equal(verification.build,build);assert.equal(verification.apkSha256,sha256);assert.equal(verification.passed,true);assert.equal(verification.realAndroidAudioTest,true);
assertVerifiedAndroidAudio(root,verification);
const productionEntry=JSON.parse(fs.readFileSync(path.join(root,'build/production-entrypoint.json'),'utf8').replace(/^\uFEFF/,''));assert.equal(productionEntry.target,'lib/main.dart','Never publish an integration-test entry point');assert.equal(productionEntry.apkSha256,sha256,'Rebuild the production entry point before publishing');
const tools=path.join(process.env.USERPROFILE,'.cache/appishowdrive-android-tools/sdk/build-tools/36.0.0'),env={...process.env,JAVA_HOME:'C:/Program Files/Android/openjdk/jdk-21.0.8'},check=spawnSync(path.join(env.JAVA_HOME,'bin/java.exe'),['-jar',path.join(tools,'lib/apksigner.jar'),'verify','--print-certs',apkPath],{windowsHide:true,encoding:'utf8',env});
assert.equal(check.status,0,'APK signature failed');const certificate=/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i.exec(check.stdout)?.[1]?.toLowerCase();assert.ok(certificate);
assert.equal(certificate,verification.certificateSha256,'The verified permanent signing certificate must match');
const badging=spawnSync(path.join(tools,'aapt.exe'),['dump','badging',apkPath],{windowsHide:true,encoding:'utf8'});assert.equal(badging.status,0);assert.match(badging.stdout,/package: name='com\.ishowdrive\.chat'/);assert.match(badging.stdout,new RegExp("versionCode='"+build+"'"));assert.ok(badging.stdout.includes("versionName='"+version+"'"));
const git=spawnSync('git',['credential','fill'],{input:'protocol=https\nhost=github.com\n\n',encoding:'utf8',windowsHide:true,env:{...process.env,GCM_INTERACTIVE:'Never',GIT_TERMINAL_PROMPT:'0'}}),credential=Object.fromEntries((git.stdout||'').split(/\r?\n/).filter(x=>x.includes('=')).map(x=>{const at=x.indexOf('=');return[x.slice(0,at),x.slice(at+1)]}));assert.ok(credential.password,'Authorized GitHub credential unavailable');
const headers={Authorization:'Bearer '+credential.password,'User-Agent':'APPISHOWDRIVE-Android','X-GitHub-Api-Version':'2022-11-28',Accept:'application/vnd.github+json'},base='https://api.github.com/repos/'+repo;
async function api(url,options={}){const response=await fetch(url,{...options,headers:{...headers,...options.headers}});if(!response.ok)throw Error('GitHub HTTP'+response.status+' '+url.split('?')[0]);return response.status===204?null:response.json();}
const repository=await fetch(base,{headers});if(repository.status===404)await api('https://api.github.com/user/repos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'appishowdrive-android',description:'APPISHOWDRIVE community Android edition of RealtimeChat: Twitch + Kick, TTS and GitHub APK updates.',private:false,auto_init:false})});else assert.equal(repository.status,200);
function command(args){const r=spawnSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8',env:{...process.env,GCM_INTERACTIVE:'Never',GIT_TERMINAL_PROMPT:'0'}});if(r.status!==0)throw Error(r.stderr||'Git command failed');return r.stdout.trim();}
// Commit only tracked source and nonignored additions. Private keys, build
// outputs, test reports, internal work notes and local SDK paths are ignored.
const inheritedHistory=spawnSync('git',['merge-base','--is-ancestor','v2.11.2','HEAD'],{cwd:root,windowsHide:true});assert.notEqual(inheritedHistory.status,0,'Use the reviewed public source snapshot; do not push upstream history containing old service-account keys');
command(['add','-A']);const staged=command(['diff','--cached','--name-only']).split(/\r?\n/).filter(Boolean);assert.ok(!staged.some(x=>/signing\.private|\.p12$|\.jks$|key\.properties$|local\.properties$|qa-artifacts\//i.test(x)));
command(['config','user.name','ISHOWDRIVE Community']);command(['config','user.email','Whis1@users.noreply.github.com']);if(staged.length)command(['commit','-m','APPISHOWDRIVE Android '+version+': Aura commands and chat actions']);
const remotes=command(['remote']).split(/\r?\n/);if(!remotes.includes('origin'))command(['remote','add','origin','https://github.com/'+repo+'.git']);assert.equal(command(['remote','get-url','origin']),'https://github.com/'+repo+'.git');command(['push','-u','origin','HEAD:main']);
const tag='android-v'+version,name='APPISHOWDRIVE-Android.apk',notes=fs.readFileSync(path.join(root,'packaging/RELEASE-NOTES.md'),'utf8');
const companionName='APPISHOWDRIVE-Voce-OBS.zip',companion=fs.readFileSync(path.join(root,'build/obs',companionName)),companionSha=createHash('sha256').update(companion).digest('hex');
const lookup=await fetch(base+'/releases/tags/'+tag,{headers});
let draft;
if(lookup.status===404){
 // The tag does not exist until the draft is published. Resume its uploads.
 draft=(await api(base+'/releases?per_page=100')).find(release=>release.tag_name===tag);
}else{
 assert.equal(lookup.status,200);
 draft=await lookup.json();
}
const releaseDetails={tag_name:tag,target_commitish:command(['rev-parse','HEAD']),name:'APPISHOWDRIVE Android '+version,body:notes,draft:true,prerelease:false};
if(draft){
 assert.equal(draft.draft,true,'This version is already public; never replace released APKs');
 draft=await api(base+'/releases/'+draft.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(releaseDetails)});
}else{
 draft=await api(base+'/releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(releaseDetails)});
}
const releaseMeta={schema:1,package:'com.ishowdrive.chat',version,build,bytes:bytes.length,sha256,url:'https://github.com/'+repo+'/releases/download/'+tag+'/'+name,signingCertificateSha256:certificate,releasedAt:draft.created_at};
for(const[file,type,data]of[[name,'application/vnd.android.package-archive',bytes],[companionName,'application/zip',companion],['android-update.json','application/json',Buffer.from(JSON.stringify(releaseMeta,null,2)+'\n')],['SHA256.txt','text/plain',Buffer.from(sha256+'  '+name+'\n'+companionSha+'  '+companionName+'\n')]]){const digest=createHash('sha256').update(data).digest('hex'),existing=draft.assets?.find(x=>x.name===file);if(existing){assert.equal(existing.digest,'sha256:'+digest);continue;}const uploaded=await api(draft.upload_url.replace(/\{.*$/,'')+'?name='+encodeURIComponent(file),{method:'POST',headers:{'Content-Type':type},body:data});assert.equal(uploaded.size,data.length);assert.equal(uploaded.digest,'sha256:'+digest);console.log('Uploaded and verified: '+file);}
const released=await api(base+'/releases/'+draft.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({draft:false,make_latest:'true'})});assert.equal(released.draft,false);fs.writeFileSync(path.join(root,'qa-artifacts/published-release.json'),JSON.stringify({repo,release:released.html_url,...releaseMeta},null,2));console.log(JSON.stringify({published:true,version,build,release:released.html_url,bytes:bytes.length,sha256,certificate}));
