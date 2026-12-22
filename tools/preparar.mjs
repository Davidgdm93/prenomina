// Uso: MAPA='{"idOrigen":"p1",...}' node preparar.mjs <pagina.html> <rosters.jsonl> <config.jsonl> <nominas.jsonl> <codigo publico | -> <carpeta data>
// La página es la del artefacto Pre nómina (de ahí salen los convenios PIL y TCP) y los .jsonl, sus colecciones (db_list con as_file).
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {webcrypto as c} from 'node:crypto';
import vm from 'node:vm';
const [,,html,rf,cf,nf,pub,out]=process.argv,MAPA=JSON.parse(process.env.MAPA||'{}');
mkdirSync(out,{recursive:true});
if(pub==='-'){writeFileSync(out+'/datos.json','{"v":1}\n');process.exit()}
const rows=f=>readFileSync(f,'utf8').split('\n').filter(l=>l.trim().startsWith('{')).map(l=>JSON.parse(l));
const page=readFileSync(html,'utf8'),a=page.indexOf('const PIL='),b=page.indexOf('const BUILTIN=');
if(a<0||b<a)throw new Error('No encuentro los convenios en la página');
const models=JSON.parse(vm.runInNewContext(page.slice(a,b)+';JSON.stringify({[PIL.id]:PIL,[TCP.id]:TCP})',{},{timeout:2000}));
const principal=Object.keys(MAPA).find(k=>MAPA[k]==='p1');
const id=s=>{const m=/^(?:([a-z]+)_)?(\d{4}-\d{2})$/.exec(s);if(!m)throw new Error('Id raro: '+s);const p=MAPA[m[1]||principal];if(!p)throw new Error('Falta en MAPA: '+m[1]);return p+'_'+m[2]};
const rosters={},nominas={},profiles={};
for(const r of rows(rf))rosters[id(r.id)]={days:r.data.days};
for(const r of rows(nf)){const {trabajador,subida,...d}=r.data;nominas[id(r.id)]=d}
const main=rows(cf).find(r=>r.id==='main').data.profiles;
for(const k of Object.keys(MAPA)){profiles[MAPA[k]]={...main[k],id:MAPA[k]}}
const plain=new TextEncoder().encode(JSON.stringify({v:1,updated:new Date().toISOString(),models,profiles,rosters,nominas}));
const [x,y]=pub.trim().replace('PRENOMINA-PUBLICO-','').split('.'),b64=u=>Buffer.from(u).toString('base64url'),EC={name:'ECDH',namedCurve:'P-256'};
const P=await c.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x,y},EC,false,[]);
const e=await c.subtle.generateKey(EC,true,['deriveBits']),epk=new Uint8Array(await c.subtle.exportKey('raw',e.publicKey));
const hk=await c.subtle.importKey('raw',await c.subtle.deriveBits({name:'ECDH',public:P},e.privateKey,256),'HKDF',false,['deriveKey']);
const aes=await c.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:epk,info:new TextEncoder().encode('prenomina-v1')},hk,{name:'AES-GCM',length:256},false,['encrypt']);
const iv=c.getRandomValues(new Uint8Array(12)),ct=new Uint8Array(await c.subtle.encrypt({name:'AES-GCM',iv},aes,plain));
writeFileSync(out+'/datos.json',JSON.stringify({v:1,epk:b64(epk),iv:b64(iv),ct:b64(ct)})+'\n');
