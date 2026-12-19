import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {EventEmitter} from 'node:events';
import {createZipBlob} from '../public/batch/zip.js';
import {renderProduct,mp4Type} from '../public/batch/render.js';
import {productDescription,productFilename} from '../public/batch/description.js';
const root=new URL('../',import.meta.url);
const noNetwork=async()=>{throw Error('Unexpected external request in offline test');};
const fixtureAudio=Buffer.from('fixture-audio');
async function api(path,{key='',fetch=noNetwork,edgeError=false,edgeEmpty=false,dnsAddress='203.0.113.10'}={}){
 const calls=[]; const ssml=[];
 class FakeWS extends EventEmitter {
  constructor(){super();queueMicrotask(()=>this.emit('open'));}
  send(message,callback){callback();if(message.includes('Path:ssml')){ssml.push(message);queueMicrotask(()=>{if(edgeError){this.emit('error',Error('mock TTS failure'));return;}if(!edgeEmpty)this.emit('message',Buffer.concat([Buffer.from('Path:audio\r\n'),fixtureAudio]),true);this.emit('message',Buffer.from('Path:turn.end'),false);});}}
  close(){}
 }
 const ctx=vm.createContext({Response,Request,URL,AbortSignal,Buffer,TextEncoder,TextDecoder,performance,process:{env:{GEMINI_API_KEY:key}},console:{error(){},log(){}},fetch:async(url,opts)=>{calls.push({url:String(url),opts});return fetch(url,opts);}});
 const modules=new Map();
 const stub=(name,exports)=>new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v);},{context:ctx,identifier:name});
 const load=(id)=>{if(modules.has(id))return modules.get(id);let m;
  if(id==='@vercel/functions')m=stub(id,{metric:()=>{}});
  else if(id==='ws')m=stub(id,{default:FakeWS});
  else if(id==='node:crypto')m=stub(id,{default:crypto});
  else if(id==='node:net')m=stub(id,{default:net});
  else if(id==='node:dns/promises')m=stub(id,{default:{lookup:async()=>[{address:dnsAddress,family:4}]}});
  else m=new vm.SourceTextModule(readFileSync(new URL(id,root),'utf8'),{context:ctx,identifier:id});
  modules.set(id,m);return m;};
 const entry=load(path);
 await entry.link((specifier,referencing)=>load(specifier.startsWith('.')?new URL(specifier,new URL(referencing.identifier,root)).href:specifier));await entry.evaluate();
 return {ns:entry.namespace,calls,ssml};
}
const req=(body)=>new Request('http://localhost/api',{method:'POST',body:JSON.stringify(body)});
const get=(url)=>new Request('http://localhost/api/image-proxy?url='+encodeURIComponent(url));
const batch={mode:'batch',title:'Blue ceramic mug',price:'USD 12',link:'https://example.test/product',narrationLang:'en-US'};
const json=(data,status=200)=>Response.json(data,{status});
const g=(data)=>json({candidates:[{content:{parts:[{text:JSON.stringify(data)}]}}]});
test('Gemini batch USA no-key factual fallback, zero upstream calls',async()=>{const h=await api('api/script.js');const r=await h.ns.POST(req(batch));const j=await r.json();assert.equal(r.status,200);assert.equal(j.fallback,true);assert.equal(j.narrationLang,'en-US');assert.ok(j.seoDescription.includes(batch.link));assert.equal(h.calls.length,0);});
test('Gemini batch Brasil no-key fallback preserves Portuguese and product link',async()=>{const h=await api('api/script.js');const j=await (await h.ns.POST(req({...batch,narrationLang:'pt-BR',price:'BRL 12'}))).json();assert.equal(j.narrationLang,'pt-BR');assert.match(j.script,/Confira/);assert.ok(j.seoDescription.includes(batch.link));});
test('Gemini batch missing title rejects',async()=>{const h=await api('api/script.js');assert.equal((await h.ns.POST(req({...batch,title:''}))).status,400);});
test('Gemini batch successful provider response and locale prompt (mock)',async()=>{const h=await api('api/script.js',{key:'fixture-key',fetch:async()=>g({script:'Confira este produto.',seoTitle:'Produto',seoDescription:'Link de afiliado: '+batch.link,seoTags:'produto'})});const j=await (await h.ns.POST(req({...batch,narrationLang:'pt-BR'}))).json();assert.equal(j.script,'Confira este produto.');assert.equal(h.calls.length,1);assert.match(h.calls[0].opts.body,/Brazilian Portuguese/);});
test('Gemini batch unavailable/429 returns clearly marked fallback without retry',async()=>{const h=await api('api/script.js',{key:'fixture-key',fetch:async()=>json({error:'quota'},429)});const j=await (await h.ns.POST(req(batch))).json();assert.equal(j.fallback,true);assert.equal(h.calls.length,1);});
test('Gemini batch malformed upstream response falls back',async()=>{const h=await api('api/script.js',{key:'fixture-key',fetch:async()=>json({candidates:[{content:{parts:[{text:'invalid JSON'}]}}]})});assert.equal((await (await h.ns.POST(req(batch))).json()).fallback,true);});
test('Gemini manual no key fails with actionable status',async()=>{const h=await api('api/script.js');const r=await h.ns.POST(req({productName:'Mug',specifications:'Blue'}));assert.equal(r.status,503);assert.equal((await r.json()).code,'GEMINI_NOT_CONFIGURED');});
test('Gemini manual permission denied response',async()=>{const h=await api('api/script.js',{key:'fixture-key',fetch:async()=>json({error:{status:'PERMISSION_DENIED',message:'denied'}},403)});assert.equal((await h.ns.POST(req({productName:'Mug',specifications:'Blue'}))).status,403);});
test('TTS missing text and oversize script rejected',async()=>{const h=await api('api/tts.js');assert.equal((await h.ns.POST(req({text:''}))).status,400);assert.equal((await h.ns.POST(req({text:'a'.repeat(5001)}))).status,400);});
test('TTS English and Brazilian voice routes, XML escaped (mock socket)',async()=>{const h=await api('api/tts.js');for(const voiceId of ['en-US-AriaNeural','pt-BR-FranciscaNeural','id-ID-GadisNeural']){const j=await (await h.ns.POST(req({text:'A & B < C',voiceId}))).json();assert.equal(j.ok,true);assert.equal(j.voiceId,voiceId);assert.deepEqual(Buffer.from(j.audioBase64,'base64'),fixtureAudio);assert.ok(h.ssml.at(-1).includes(voiceId));assert.match(h.ssml.at(-1),/A &amp; B &lt; C/);}});
test('TTS provider error and empty output fail closed (mock socket)',async()=>{for(const options of [{edgeError:true},{edgeEmpty:true}]){const h=await api('api/tts.js',options);const r=await h.ns.POST(req({text:'test',voiceId:'en-US-AriaNeural'}));assert.equal(r.status,502);assert.equal((await r.json()).ok,false);}});
test('Gemini TTS missing key returns 503',async()=>{const h=await api('api/tts.js');assert.equal((await h.ns.POST(req({text:'test',voiceId:'gemini:Aoede'}))).status,503);});
test('Gemini TTS mocked PCM is packaged as RIFF/WAV',async()=>{const h=await api('api/tts.js',{key:'fixture-key',fetch:async()=>json({candidates:[{content:{parts:[{inlineData:{mimeType:'audio/L16;rate=24000',data:Buffer.from([0,0,1,0]).toString('base64')}}]}}]})});const j=await (await h.ns.POST(req({text:'test',voiceId:'gemini:Aoede'}))).json();const wav=Buffer.from(j.audioBase64,'base64');assert.equal(wav.subarray(0,4).toString(),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.equal(wav.readUInt32LE(40),4);});
test('image proxy rejects malformed and non-http URL, local host/IP',async()=>{const h=await api('api/image-proxy.js');for(const url of ['','not-a-url','file:///etc/passwd'])assert.equal((await h.ns.GET(get(url))).status,400);for(const url of ['http://localhost/test','http://127.0.0.1/test','http://192.168.1.1/test'])assert.equal((await h.ns.GET(get(url))).status,422);assert.equal(h.calls.length,0);});
test('image proxy rejects DNS resolving to private address',async()=>{const h=await api('api/image-proxy.js',{dnsAddress:'10.0.0.2'});assert.equal((await h.ns.GET(get('https://example.test/photo'))).status,422);assert.equal(h.calls.length,0);});
test('image proxy forwards the exact fixture image bytes',async()=>{const image=Buffer.from([137,80,78,71,13,10,26,10]);const h=await api('api/image-proxy.js',{fetch:async()=>new Response(image,{headers:{'content-type':'image/png'}})});const r=await h.ns.GET(get('https://example.test/original.png'));assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),image);assert.equal(h.calls[0].url,'https://example.test/original.png');});
test('image proxy rejects HTML, empty bytes, oversized bytes, upstream error',async()=>{for(const [response,status] of [[new Response('<html>',{headers:{'content-type':'text/html'}}),422],[new Response(new Uint8Array(),{headers:{'content-type':'image/png'}}),422],[new Response(new Uint8Array(10*1024*1024+1),{headers:{'content-type':'image/png'}}),413],[new Response('not found',{status:404}),422]]){const h=await api('api/image-proxy.js',{fetch:async()=>response});assert.equal((await h.ns.GET(get('https://example.test/a'))).status,status);}});
test('ZIP real archive bytes accepted by Python zipfile with correct payloads',async()=>{const directory=mkdtempSync(join(tmpdir(),'9tube-zip-'));try{const b=await createZipBlob([{name:'01-demo.mp4',blob:new Blob(['fixture-video'])},{name:'01-demo.txt',blob:new Blob(['description'])}]);const file=join(directory,'archive.zip');writeFileSync(file,Buffer.from(await b.arrayBuffer()));execFileSync('python',['-c',`import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert z.read('01-demo.mp4')==b'fixture-video'; assert z.read('01-demo.txt')==b'description'`,file]);}finally{rmSync(directory,{recursive:true,force:true});}});
test('description preserves language, product link, disclosure and safe filename',()=>{const row={title:'Ceramic mug / blue',country:'BR',narrationLang:'pt-BR',price:'R$ 12',link:batch.link};const d=productDescription(row);assert.match(d,/comissão/);assert.ok(d.includes(batch.link));assert.equal(productFilename(row,0),'01-Ceramic-mug-blue');});
test('TTS rejects unsupported voice without silently choosing another language',async()=>{const h=await api('api/tts.js');for(const voiceId of ['unknown-voice','gemini:Unknown']){const r=await h.ns.POST(req({text:'test',voiceId}));assert.equal(r.status,400);assert.equal((await r.json()).code,'INVALID_VOICE');}assert.equal(h.ssml.length,0);});
test('Gemini batch rejects unsupported explicit language instead of defaulting to English',async()=>{const h=await api('api/script.js');const r=await h.ns.POST(req({...batch,narrationLang:'id-ID'}));assert.equal(r.status,400);assert.equal((await r.json()).code,'UNSUPPORTED_LANGUAGE');});
test('image proxy manually checks redirect destination before following',async()=>{const h=await api('api/image-proxy.js',{fetch:async(url,opts)=>{assert.equal(opts.redirect,'manual');return new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}});}});const r=await h.ns.GET(get('https://example.test/photo'));assert.equal(r.status,422);assert.equal(h.calls.length,1);assert.equal(h.calls[0].opts.redirect,'manual');});
test('image proxy supports public redirect with destination validation',async()=>{const h=await api('api/image-proxy.js',{fetch:async(url,opts)=>String(url).endsWith('/photo')?new Response(null,{status:302,headers:{location:'/image.png'}}):new Response('image-fixture',{headers:{'content-type':'image/png'}})});const r=await h.ns.GET(get('https://example.test/photo'));assert.equal(r.status,200);assert.equal(h.calls.length,2);assert.equal(h.calls[1].url,'https://example.test/image.png');});
