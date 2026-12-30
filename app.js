(function(){
"use strict";
const VERSION="3.0.7";
const RL={hv:"Hora de vuelo (€)",nf:"Factor hora nocturna",noct:"Hora nocturna (€)",dieta:"Dieta de vuelo (€)",pern:"Dieta de pernocta (€)",dNac:"Dieta nacional sin pernocta (€)",dInt:"Dieta internacional sin pernocta (€)",dIntT:"Dieta internacional sin pernocta tributable (€)",pNac:"Dieta nacional con pernocta (€)",pInt:"Dieta internacional con pernocta (€)",imag:"Imaginaria / guardia (€)",sa:"Día de SA (€)",curso:"Dieta de curso (€)",al:"Hora de actividad en tierra (€)",vac:"Vacaciones (€/día)",ced:"Día libre cedido (€)",pali:"Plus alimenticio (€/día)",sb:"Prima de sobrecargo (€/mes)"};
/* RV (reserva) se guarda como SA con rv:true: cuenta igual que un SA en todo */
const TYPES={FLT:"Vuelo",SA:"SA",RV:"Reserva (RV)",SBY:"Guardia",OFF:"Libre",VAC:"Vacaciones",CRS:"Curso / sim",PER:"Permiso",MED:"Médico",OTH:"Otro"};
const KCLS={FLT:"k-4s",SA:"k-sa",RV:"k-rv",SBY:"k-sby",OFF:"k-off",VAC:"k-vac",CRS:"k-crs",PER:"k-per",MED:"k-med",OTH:"k-oth"};
const MES=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

let profiles={}, models={}, noms={}, months={}, pid="p1";
const FIRST="2026-09"; /* primera nómina de la app */
/* Cada pantalla es una nómina. ym es el mes trabajado que paga: siempre el anterior (nómina = nextKey(ym)) */
const now=new Date(); const NOW=now.getFullYear()+"-"+pad(now.getMonth()+1); let ym=prevKey(NOW), editing=null, editType="FLT";

function $(id){return document.getElementById(id)}
function pad(n){return (n<10?"0":"")+n}
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
const eurF=new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR",useGrouping:"always",maximumFractionDigits:2});
const eur0=new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR",useGrouping:"always",maximumFractionDigits:0});
const eur=v=>eurF.format(v||0);
const pc=v=>String(+v||0).replace(".",",");
const nm=k=>MES[+k.split("-")[1]-1].toLowerCase();
function hm(h){h=Math.max(0,+h||0);const m=Math.round(h*60);return Math.floor(m/60)+":"+pad(m%60)}
function parseH(s){s=String(s||"").trim().replace(",",".");if(!s)return 0;const m=s.match(/^(\d+)\s*[:h]\s*(\d{1,2})?$/i);if(m)return (+m[1])+(+(m[2]||0))/60;const f=parseFloat(s);return isFinite(f)?f:0}
function mins(s){const m=String(s||"").match(/^(\d{1,2}):(\d{2})/);return m?(+m[1])*60+(+m[2]):NaN}
function lsGet(k){try{const v=localStorage.getItem("prenomina."+k);return v?JSON.parse(v):null}catch(e){return null}}
function lsSet(k,v){try{localStorage.setItem("prenomina."+k,JSON.stringify(v));return true}catch(e){return false}}
function toast(t){const el=$("toast");el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{el.hidden=true},2400)}
function dim(key){const p=key.split("-");return new Date(+p[0],+p[1],0).getDate()}
function addYears(d,y){const r=new Date(d);r.setFullYear(r.getFullYear()+y);return r}
function fdate(d,o){return d.toLocaleDateString("es-ES",o||{day:"numeric",month:"long",year:"numeric"})}
const P=()=>profiles[pid];
const modelOf=p=>p.model||models[p.modelId];
const mk=(id,key)=>id+"|"+key;

/* ---------- niveles ---------- */
function chain(p,M){
  let i=Math.max(0,Math.min(+p.lvl||0,M.levels.length-1)), t=p.lvlDate?new Date(p.lvlDate+"T00:00:00"):null;
  const out=[{i:i,from:t}];
  if(!p.auto||!t)return out;
  for(let g=0;g<40;g++){const y=+M.levels[i].years||0;if(!y)break;let j=i+1;while(j<M.levels.length&&M.levels[j].skip)j++;if(j>=M.levels.length)break;t=addYears(t,y);i=j;out.push({i:i,from:t})}
  return out;
}
function levelAt(p,M,date){const c=chain(p,M);let r=c[0].i;c.forEach(s=>{if(s.from&&date>=s.from)r=s.i});return r}
/* p.cobro={lvl,hasta}: nivel que paga la empresa hasta esa nómina; la siguiente trae los atrasos hasta el nivel que toca */
const paidLevel=(p,M,key)=>p.cobro&&key<=p.cobro.hasta?p.cobro.lvl:levelAt(p,M,new Date(+key.split("-")[0],+key.split("-")[1]-1,1));
function contractPr(p,key){if(!p.contract)return 1;const n=dim(key),c=p.contract.slice(0,7);return key<c?0:key>c?1:(n-+p.contract.slice(8,10)+1)/n}
function arrears(p,M,key){const c=p.cobro;if(!c||!p.contract||nextKey(c.hasta)!==key)return 0;let a=0;
  for(let k=p.contract.slice(0,7);k<key;k=nextKey(k)){const q=k.split("-"),L=M.levels[levelAt(p,M,new Date(+q[0],+q[1]-1,1))],O=M.levels[c.lvl];
    M.fixed.forEach(f=>{if(!(f.opt&&!(p.opts||{})[f.id]))a+=((+L.fx[f.id]||0)-(+O.fx[f.id]||0))*contractPr(p,k)})}
  return Math.max(0,a)}
/* p.extras={"AAAA-MM":[{n,uds,r}|{n,v}]}: pagos sueltos de esa nómina; r es un importe del convenio */
function extrasOf(p,M,key){const L=M.levels[levelAt(p,M,new Date(+key.split("-")[0],+key.split("-")[1]-1,1))];
  return ((p.extras||{})[key]||[]).map(x=>{const u=x.r?((L.r&&L.r[x.r]!=null)?+L.r[x.r]:+M.r[x.r]||0):0;return {n:x.n,d:x.r?x.uds+" × "+eur(u):"",v:x.r?x.uds*u:+x.v||0}})}
const ARR_IRPF=15; /* tipo fijo de los atrasos de años anteriores (art. 80.1.5.º RIRPF) */
function annual(M,L,p){return M.fixed.reduce((a,f)=>a+((f.opt&&!(p.opts||{})[f.id])?0:(+L.fx[f.id]||0)*f.pagas),0)}

/* ---------- cálculo ---------- */
function actH(d,M){
  if(d.act!=null&&d.act!=="")return +d.act||0;
  let a=mins(d.rep),b=mins(d.end);if(isNaN(a)||isNaN(b))return 0;if(b<a)b+=1440;
  return (b-a+(+M.pre||0)+(+M.post||0))/60;
}
/* Límite exento de la dieta del tripulante (art. 9 RIRPF): España o extranjero, según dónde haga más vuelos ese día */
const ES=new Set("MAD BCN VLC ALC AGP PMI IBZ MAH SVQ BIO SDR OVD VGO SCQ LCG LEI GRX XRY RMU MJV REU GRO LEN VLL SLM ZAZ HSK PNA EAS VIT RJL RGS BJZ ABC ODB ILD CDT TEV LPA TFN TFS ACE FUE SPC GMZ VDE MLN JCU".split(" "));
function abroad(d){const a=String(d.route||"").toUpperCase().match(/[A-Z]{3}/g)||[];if(a.length<2)return !!d.intl;let i=0;for(let k=1;k<a.length;k++)if(!ES.has(a[k-1])||!ES.has(a[k]))i++;return i>0&&i>=a.length-1-i}
/* IRPF de cada mes: el de la nómina en que se cobró; si aún no ha llegado, el puesto a mano o el de la última nómina */
function realIrpf(n){if(n.irpfPct!=null)return +n.irpfPct;let b=+n.totalDevengos||0;(n.lineas||[]).forEach(l=>{const v=+l.importe||0;
  if(l.tipo==="devengo"&&/exent|abono comidas/i.test(l.concepto))b-=v;else if(l.tipo==="especie"&&!/seguro/i.test(l.concepto))b+=v});return b>0?Math.round((+n.irpf||0)/b*1e4)/100:0}
/* irpfPrev {desde,v}: retención prevista desde esa nómina, hasta que llegue la primera nómina real de ese mes o posterior */
/* p.llega: día del mes siguiente en que llega la nómina */
const late=(p,nk)=>nk<NOW&&!(p.llega&&nextKey(nk)===NOW&&now.getDate()<=p.llega);
function lastNom(id,before){const k=Object.keys(noms).filter(x=>x.indexOf(id+"_")===0&&x.slice(id.length+1)<before).sort().pop();return k?k.slice(id.length+1):null}
function irpfOf(id,key){const nk=nextKey(key),n=noms[id+"_"+nk];if(n)return {v:realIrpf(n),src:"real",nk,n};
  const l=lastNom(id,nk)||Object.keys(noms).filter(x=>x.indexOf(id+"_")===0).map(x=>x.slice(id.length+1)).sort()[0]||null,pv=profiles[id].irpfPrev,prev=!!pv&&nk>=pv.desde&&!(l&&l>=pv.desde),auto=prev?+pv.v:l?realIrpf(noms[id+"_"+l]):+profiles[id].irpf||0,man=(profiles[id].irpfMan||{})[key];
  return {v:man!=null?+man:auto,auto,src:man!=null?"man":prev?"prev":l?"last":"set",nk:l}}
const EXL={pInt:91.35,pInt34:91.35,dInt:48.08,dIntT:0,pNac:53.34,dNac:26.67};
function dayPay(d,p,M,rate){
  const o={horas:0,noct:0,dietas:0,pali:0,imag:0,otros:0,exc:0,dN:0,dI:0,pN:0,pI:0,pern:0,dT:0,p34:0,ex:0};
  if(!d)return o;
  const stay=()=>{ if(M.diet==="nacint"){ if(d.intl){o.dietas+=rate("pInt");o.pI++}else{o.dietas+=rate("pNac");o.pN++} } else {o.dietas+=rate("pern");o.pern++} };
  if(d.t==="FLT"){
    const b=+d.block||0,n=+d.night||0;
    if(!M.hourMin)o.horas=b*rate("hv");
    o.noct=M.night==="factor"?n*(rate("nf")-1)*rate("hv"):n*rate("noct");
    if(M.diet==="nacint"){ if(d.pn)stay(); else if(d.intl){o.dietas+=rate("dInt");o.dI++} else {o.dietas+=rate("dNac");o.dN++} }
    else {o.dietas+=rate("dieta");o.dN++;if(d.pn)stay()}
    if(d.pali)o.pali=rate("pali");
    if(M.actRatio)o.exc=Math.max(0,actH(d,M)-M.actRatio*b);
  }
  else if(d.t==="SA"){o.imag=rate("sa");if((p.opts||{}).saDieta){o.dietas+=rate("dieta");o.dN++}}
  else if(d.t==="SBY"){o.imag=rate("imag")}
  else if(d.t==="VAC"){o.otros=rate("vac")}
  else if(d.t==="CRS"){o.otros=rate("curso")+(+d.gh||0)*rate("al");if(d.pn)stay()}
  else if(d.t==="OFF"){if(d.ced)o.otros=rate("ced")}
  else if(d.pn)stay();
  if(M.diet==="nacint"){
    if(d.diet!=null){o.dietas=0;o.dN=o.dI=o.pN=o.pI=0;
      String(d.diet).split("+").forEach(k=>{if(!k||k==="none")return;const a=k==="pInt34"?0.75*rate("pInt"):rate(k);o.dietas+=a;o.ex+=Math.min(a,EXL[k]||0);
        if(k==="pInt")o.pI++;else if(k==="pInt34")o.p34++;else if(k==="dInt")o.dI++;else if(k==="dIntT")o.dT++;else if(k==="pNac")o.pN++;else if(k==="dNac")o.dN++})}
    else o.ex=o.pI*Math.min(rate("pInt"),EXL.pInt)+o.dI*Math.min(rate("dInt"),EXL.dInt)+o.pN*Math.min(rate("pNac"),EXL.pNac)+o.dN*Math.min(rate("dNac"),EXL.dNac);
  }
  o.total=o.horas+o.noct+o.dietas+o.pali+o.imag+o.otros;
  return o;
}
function tierPay(exc,act){let s=0;if(!act||!act.length)return 0;for(let i=0;i<act.length&&exc>i*10;i++)s+=Math.min(10,exc-i*10)*act[i];if(exc>act.length*10)s+=(exc-act.length*10)*act[act.length-1];return s}
/* media diaria de vacaciones: la que ya pagó la empresa; si no, los variables de los 6 meses anteriores (de la nómina real si la hay) */
function vacAvg(id,key){let sum=0,n=0,k=key;
  for(let i=0,q=key;i<6;i++,q=prevKey(q)){const nn=noms[id+"_"+q],l=nn&&(nn.lineas||[]).find(x=>x.tipo==="devengo"&&/promedio vacac/i.test(x.concepto)),mo=months[mk(id,prevKey(q))],v=mo?Object.values(mo.days||{}).filter(d=>d&&d.t==="VAC").length:0;if(l&&v)return {avg:l.importe/v*30,n:1,src:q}}
  for(let i=0;i<6;i++){k=prevKey(k);const real=noms[id+"_"+nextKey(k)],mo=months[mk(id,k)],has=mo&&!mo.empty&&!mo.example&&Object.keys(mo.days||{}).length,c=has?compute(id,k,true):null;if(c&&c.c.VAC>=20)continue;
    if(real){sum+=(real.lineas||[]).filter(x=>x.tipo==="devengo"&&/horas vuelo|imaginaria|nocturn|horas actividad/i.test(x.concepto)).reduce((a,x)=>a+(+x.importe||0),0);n++}
    else if(c){sum+=c.horas+c.noct+c.imag+c.actPay;n++}}
  return {avg:n?sum/n:0,n}}
const extraName=k=>"Paga extra de "+(k.slice(5)==="12"?"Navidad":k.slice(5)==="06"?"verano":nm(k));
/* quien no tiene las extras prorrateadas las cobra aparte, sin Seguridad Social (cotizan cada mes). Dentro de su nómina se enseñan por separado */
function extraOf(pr,real){const e=pr.r1.extraPaid||0;if(!e)return null;
  const g=real?(real.lineas||[]).filter(l=>l.tipo==="devengo"&&/paga extra/i.test(l.concepto)).reduce((a,l)=>a+(+l.importe||0),0):e;
  return g>.005?{gross:g,net:g*(1-pr.v/100)}:null}
function compute(id,key,noVac){
  const p=profiles[id],M=modelOf(p),mo=months[mk(id,key)]||{days:{}},days=mo.days||{},pp=key.split("-"),y=+pp[0],m=+pp[1]-1,n=dim(key);
  const li=paidLevel(p,M,key),L=M.levels[li],rate=k=>(L.r&&L.r[k]!=null)?+L.r[k]:(+M.r[k]||0);
  const r={li,L,M,p,rate,horas:0,noct:0,dietas:0,pali:0,imag:0,otros:0,exc:0,block:0,night:0,sec:0,dN:0,dI:0,pN:0,pI:0,pern:0,dT:0,p34:0,ex:0,nPali:0,gh:0,
    c:{f2:0,f4:0,fx:0,SA:0,RV:0,SBY:0,OFF:0,VAC:0,CRS:0,PER:0,MED:0,OTH:0},rows:[]};
  let pr=1; if(p.contract){const c=new Date(p.contract+"T00:00:00");if(c.getFullYear()===y&&c.getMonth()===m)pr=(n-c.getDate()+1)/n;else if(new Date(y,m+1,0)<c)pr=0}
  r.pr=pr;
  for(const k in days){const d=days[k];if(!d)continue;const q=dayPay(d,p,M,rate);
    ["horas","noct","dietas","pali","imag","otros","exc","dN","dI","pN","pI","pern","dT","p34","ex"].forEach(f=>{r[f]+=q[f]});
    if(q.pali)r.nPali++;
    if(M.diet!=="nacint"&&q.dN)r.ex+=Math.min(d.t==="FLT"&&abroad(d)?66.11:36.06,rate("dieta"));
    if(d.t==="FLT"){r.block+=+d.block||0;r.night+=+d.night||0;r.sec+=+d.sec||0;if(+d.sec===2)r.c.f2++;else if(+d.sec===4)r.c.f4++;else r.c.fx++}
    else if(r.c[d.t]!=null)r.c[d.t]++;
    if(d.t==="SA"&&d.rv)r.c.RV++;
  }
  /* la nómina de AEX redondea las horas del mes a centésimas */
  const h2=x=>Math.round(x*100)/100;
  if(M.id==="aea-tcp")r.noct=M.night==="factor"?h2(r.night)*(rate("nf")-1)*rate("hv"):h2(r.night)*rate("noct");
  if(M.id==="aee-fo"){r.horas=h2(r.block)*rate("hv");r.noct=M.night==="factor"?h2(r.night)*(rate("nf")-1)*rate("hv"):h2(r.night)*rate("noct")}
  if(M.hourMin){const red=r.c.VAC+r.c.MED+r.c.CRS;r.minH=M.hourMin*Math.max(0,n-red)/n;r.minRed=red;r.over=Math.max(0,r.block-r.minH);r.horas=h2(r.over)*rate("hv")}
  r.actPay=M.actRatio?tierPay(r.exc,L.act):0;
  /* filas */
  r.fix=0;r.rows.push(["sec","Fijos"]);
  M.fixed.forEach(f=>{if(f.opt&&!(p.opts||{})[f.id])return;const a=(+L.fx[f.id]||0)*pr;r.fix+=a;
    if(M.id==="aee-fo"&&f.id==="base"){const b=a*12/14,m=(+L.fx.base||0)*12/14;
      r.rows.push(["Salario base · "+L.n,eur(m)+" al mes · 14 pagas"+(pr<1?" · prorrateado desde el contrato":""),b]);
      r.rows.push(["Prorrata pagas extra","Las 2 pagas extra repartidas en los 12 meses",a-b]);return}
    r.rows.push([f.n+(f.id==="base"?" · "+L.n:""),eur(+L.fx[f.id]||0)+" al mes · "+f.pagas+" pagas"+(pr<1?" · prorrateado desde el contrato":""),a])});
  if(+p.sb&&M.r.sb){const a=M.r.sb*(+p.sb)*pr;r.fix+=a;r.rows.push(["Prima de sobrecargo",Math.round(p.sb*100)+" % de "+eur(M.r.sb),a])}
  if((M.extraMonths||[]).indexOf(m+1)>=0){let ex=0;M.fixed.forEach(f=>{if(f.pagas>12&&!(f.opt&&!(p.opts||{})[f.id]))ex+=(+L.fx[f.id]||0)});
    if(ex){r.extraPaid=ex*pr;r.fix+=ex*pr;r.rows.push([extraName(key),"Salario base y complementos de 14 pagas · se cobra aparte de la nómina",ex*pr])}}
  r.rows.push(["sec","Variables"]);
  if(M.hourMin){const mh=hm(r.minH),why=r.minRed?" (mínimo de "+M.hourMin+" h prorrateado por "+r.minRed+" días de vacaciones, baja o curso)":"";r.rows.push(["Horas de vuelo 1",r.over?hm(r.over)+" por encima de "+mh+" h"+why+" × "+eur(rate("hv")):hm(r.block)+" de "+mh+" h"+why+": se pagan a partir de ahí",r.horas])}
  else r.rows.push(["Prima hora de vuelo",hm(r.block)+" × "+eur(rate("hv")),r.horas]);
  if(r.noct)r.rows.push(M.night==="factor"?["Nocturnidad",hm(r.night)+" nocturnas factorizadas × "+rate("nf"),r.noct]:["Horas nocturnas",hm(r.night)+" × "+eur(rate("noct")),r.noct]);
  if(M.actRatio)r.rows.push(["Horas de actividad",hm(r.exc)+" de exceso sobre "+M.actRatio+" h de actividad por hora de vuelo",r.actPay]);
  if(M.diet==="nacint"){
    if(r.dN)r.rows.push(["Dieta nacional sin pernocta",r.dN+" días × "+eur(rate("dNac")),r.dN*rate("dNac")]);
    if(r.dI)r.rows.push(["Dieta internacional sin pernocta",r.dI+" días × "+eur(rate("dInt")),r.dI*rate("dInt")]);
    if(r.pN)r.rows.push(["Dieta nacional con pernocta",r.pN+" días × "+eur(rate("pNac")),r.pN*rate("pNac")]);
    if(r.pI)r.rows.push(["Dieta internacional con pernocta",r.pI+" días × "+eur(rate("pInt")),r.pI*rate("pInt")]);
    if(r.p34)r.rows.push(["¾ dieta internacional con pernocta","Salidas nocturnas de largo radio con menos de 2 h de actividad ese día · "+r.p34+" × "+eur(0.75*rate("pInt")),r.p34*0.75*rate("pInt")]);
    if(r.dT)r.rows.push(["Dieta internacional sin pernocta tributable","Día de llegada de vuelo transoceánico · "+r.dT+" × "+eur(rate("dIntT")),r.dT*rate("dIntT")]);
    if(!(r.dN+r.dI+r.pN+r.pI+r.p34+r.dT))r.rows.push(["Dietas","Sin días con dieta",0]);
  }else{
    r.rows.push(["Dietas de vuelo",r.dN+" días × "+eur(rate("dieta")),r.dN*rate("dieta")]);
    if(r.pern)r.rows.push(["Dietas de pernocta",r.pern+" noches × "+eur(rate("pern")),r.pern*rate("pern")]);
  }
  if(r.pali)r.rows.push(["Plus alimenticio",r.nPali+" días × "+eur(rate("pali")),r.pali]);
  if(r.c.SBY)r.rows.push(["Imaginarias (guardias)",r.c.SBY+" días × "+eur(rate("imag")),r.c.SBY*rate("imag")]);
  if(r.c.SA&&rate("sa"))r.rows.push(["SA",r.c.SA+" días × "+eur(rate("sa")),r.c.SA*rate("sa")]);
  if(r.otros)r.rows.push(["Vacaciones, cursos y libres cedidos","",r.otros]);
  r.vacPay=0;if(M.diet==="nacint"&&!noVac&&r.c.VAC){const va=vacAvg(id,key);r.vacPay=va.avg/30*r.c.VAC;r.vacN=va.n;
    r.rows.push(["Vacaciones · media de variables",r.c.VAC+" días × "+eur(va.avg/30)+"/día"+(va.src?" · como en la nómina de "+nm(va.src):va.n?" · media de "+va.n+(va.n===1?" mes":" meses")+" con datos de los 6 anteriores (horas de vuelo, actividad, imaginaria y nocturnas), art. 6.4":" · faltan meses anteriores para calcular la media"),r.vacPay])}
  r.vars=r.horas+r.noct+r.dietas+r.pali+r.imag+r.otros+r.actPay+r.vacPay;
  r.total=r.fix+r.vars;
  const exento=M.diet==="nacint"?r.ex:r.ex+r.c.CRS*Math.min(36.06,rate("curso"));r.exento=exento;
  r.base=Math.max(0,r.total-exento);r.irpfAmt=r.base*irpfOf(id,key).v/100;const prorr=(M.extraMonths||[]).length?M.fixed.reduce((a,f)=>a+((f.pagas>12&&!(f.opt&&!(p.opts||{})[f.id]))?(+L.fx[f.id]||0)*(f.pagas-12)/12:0),0)*pr:0;
  r.prorr=prorr;r.ssBase=Math.max(0,r.base-(r.extraPaid||0)+prorr);r.ssMinUsed=(+p.ssMin||0)>r.ssBase;r.ssAmt=r.ssBase*(+p.ss||0)/100+Math.max(0,(+p.ssMin||0)-r.ssBase)*0.0485;
  r.net=r.total-r.irpfAmt-r.ssAmt;
  return r;
}
const isTrip=d=>d&&d.t==="OTH"&&(!!d.diet||/layover|llegada|^\s*(dh|vs)\b|situaci/i.test(d.note||""));
function kind(d){if(!d)return "";if(isTrip(d))return "k-lay";if(d.t==="FLT")return (+d.sec||0)>=3?"k-4s":"k-2s";return d.rv?"k-rv":KCLS[d.t]||"k-oth"}
function tag(d){
  if(d.t==="FLT"){const s=+d.sec||0;return [s?s+(s===1?" salto":" saltos"):"Vuelo",s?s+"S":"V"]}
  if(isTrip(d)){const n=d.note||"",ap=(n.match(/\b(?!DH\b|VS\b)[A-Z]{3}\b/)||[""])[0];
    if(/layover/i.test(n)){const la=(n.match(/layover\s+([A-Z]{3})/i)||[])[1]||"";return ["Layover"+(la?" "+la:""),la?la.toUpperCase():"LAY"]}
    if(/llegada/i.test(n))return ["Llegada",ap?"←"+ap:"LLEG"];
    if(/^\s*(dh|vs)\b|situaci/i.test(n))return ["Vuelo en situación","DH"];
    return [n||"En viaje",ap||"VIA"]}
  return {SA:d.rv?["Reserva","RV"]:["Sin actividad","SA"],SBY:["Guardia","GU"],OFF:[d.ced?"Libre cedido":"Libre","L"],VAC:["Vacaciones","VAC"],CRS:["Curso / sim","CUR"],PER:[d.note||"Permiso","PER"],MED:[d.note||"Médico","MED"],OTH:[d.note||"Otro","—"]}[d.t];
}
/* ---------- render ---------- */
const ICO={p1:'<span class="ico stripes" aria-hidden="true"><i></i><i></i><i></i></span>',p2:'<svg class="ico" viewBox="0 0 32 12" width="30" height="11" aria-hidden="true"><path fill="currentColor" d="M16 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM0 2h10l1 4-1 3H4l1.5-2.5H1.5zM32 2H22l-1 4 1 3h6l-1.5-2.5h4z"/></svg>'};
const KN={"k-lay":"Viaje","k-sa":"SA","k-rv":"Reserva","k-sby":"Guardia","k-off":"Libre","k-vac":"Vacaciones","k-crs":"Curso / sim","k-per":"Permiso","k-med":"Médico","k-oth":"Otros"};
const bars=(b,k,L,sign)=>{L=L.filter(x=>x[1]>.005);$(b).innerHTML=L.map(x=>'<i style="flex:'+x[1].toFixed(2)+' 0 0;background:var('+x[2]+')"></i>').join("");$(k).innerHTML=L.filter(x=>!x[4]).map(x=>'<span><i style="background:var('+x[2]+')"></i>'+x[0]+' <b>'+(sign||"")+eur0.format(x[1])+"</b></span>").join("")};
function render(){
  document.documentElement.classList.toggle('pf-p2',pid==='p2');renderShell();if(!P())return;
  const p=P(),mo=cur(),pp=ym.split("-"),y=+pp[0],m=+pp[1]-1,n=dim(ym),r=compute(pid,ym),M=r.M,ir=irpfOf(pid,ym),nk=nextKey(ym),pay=payOf(pid,nk),real=pay.real,pr=pay.pr,A=MES[m].toLowerCase(),N=nm(nk),before=contractPr(p,ym)===0;
  $("prev").disabled=nk<=FIRST;
  $("who").innerHTML=Object.keys(profiles).map(id=>'<button class="whoBtn" data-p="'+id+'" aria-pressed="'+(id===pid)+'">'+(ICO[id]||"")+"<span>"+esc(profiles[id].name)+"</span></button>").join("");
  const lt=!real&&late(p,nk),done=ym<NOW;
  $("mname").textContent="Nómina de "+N;
  $("msub").textContent=nk.slice(0,4)+" · "+(before?"solo el fijo, desde el "+fdate(new Date(p.contract+"T00:00:00"),{day:"numeric",month:"long"}):"horas de "+A)+(lt?" · falta la nómina":!real&&p.llega&&nk<=NOW?" · llega el "+p.llega+" "+nm(nextKey(nk)).slice(0,3):"");
  $("hLbl").className="lb"+(real?" ok":"");$("hLbl").innerHTML=real?TICK+"Neto cobrado":lt?"Neto estimado":"Neto previsto";
  $("banner").hidden=before||!!real||!mo.empty;$("banTxt").textContent="Esta nómina solo cuenta el fijo. Pásale a Claude en el chat el roster de "+A+" de "+p.name+".";
  const big=eur(pay.net).split(",");$("hNet").innerHTML=pay.known?(real?big[0]+"<small>,"+big[1]+"</small>":eur0.format(pay.net)):"—";$("hGross").textContent=eur0.format(pay.gross);
  const xp=pay.xp;$("hSplit").hidden=!xp;if(xp){const bx=(a,n,g)=>'<div class="box"><span>'+a+'</span><b>'+(real?eur(n):eur0.format(n))+"</b><small>"+eur0.format(g)+" brutos</small></div>";
    $("hSplit").innerHTML=bx("Nómina de "+N,pay.net-xp.net,pay.gross-xp.gross)+bx(extraName(nk),xp.net,xp.gross)}
  /* del bruto al neto */
  const vI=real?+real.irpf||0:pr.irpf,vS=real?+real.ss||0:pr.ss,oth=Math.max(0,pay.gross-pay.net-vI-vS);
  /* con atrasos conviven dos tipos: se enseña el que resulta de todo el mes */
  const pcI=pc(Math.round((pr.arrEx&&!real?vI/(pr.base+especie(pid,nk,1))*100:ir.v)*10)/10);
  bars("hBar","hKeys",[["Neto",pay.net,"--net",0,1],["IRPF <em>"+pcI+" %</em>",vI,"--irpf"],["Seg. Social <em>"+pc(p.ss)+" %</em>",vS,"--ss"],["Otros descuentos",oth,"--seg-otros"]],"−");
  if(!(vI>.005))$("hKeys").insertAdjacentHTML("afterbegin",'<span><i style="background:var(--irpf)"></i>IRPF <em>0 %</em></span>');
  $("hBar").setAttribute("aria-label","Del bruto te quedan "+eur0.format(pay.net));
  if(document.activeElement!==$("hIrpf"))$("hIrpf").value=ir.v;$("hIrpf").readOnly=!!real;if(document.activeElement!==$("hSs"))$("hSs").value=p.ss;$("hSs").readOnly=!!real;
  $("hRet").textContent="−"+eur0.format(vI+vS);$("rIrpf").textContent=(vI>.005?"−":"")+eur(vI);$("rSs").textContent=(vS>.005?"−":"")+eur(vS);
  $("hRetInfo").textContent=(ir.src==="real"?"Lo que te retuvieron en esta nómina.":ir.src==="last"?"IRPF copiado de la nómina de "+nm(ir.nk)+". Toca los porcentajes para cambiarlos.":ir.src==="prev"?"IRPF previsto. Cuando llegue la nómina, se usará su retención real. Toca los porcentajes para cambiarlos.":ir.src==="man"?"IRPF puesto a mano para esta nómina.":"IRPF de Ajustes: aún no hay nóminas.")+(pr.arrEx&&!real?" Los atrasos llevan un "+ARR_IRPF+" % fijo.":"");
  const xg=xp?xp.gross:0,segs=real?realSegs(real,!!xp):[["Fijo",pr.fix-xg,"--seg-fijo"],["Paga extra",xg,"--seg-extra"],["Horas",pr.r0.horas+pr.r0.noct+pr.r0.actPay,"--seg-horas"],["Dietas",pr.r0.dietas+pr.r0.pali,"--seg-dietas"],["Guardias",pr.r0.imag,"--seg-imag"],["Atrasos",pr.arr,"--seg-atr"],["Días vendidos",pr.xt,"--seg-venta"],[pr.r0.vacPay?"Vacaciones y otros":"Otros",pr.r0.otros+(pr.r0.vacPay||0)+(pr.bd?pr.bd.v:0),"--seg-otros"]];
  bars("cBar","cKeys",segs);
  renderStrip(nk);

  const fl=r.c.f2+r.c.f4+r.c.fx,sa=r.rate("sa");
  $("tiles").innerHTML=[[hm(r.block),"Horas block",M.hourMin?(r.over?hm(r.over)+" sobre "+hm(r.minH):"faltan "+hm(r.minH-r.block)+" para "+hm(r.minH)):r.night?hm(r.night)+" nocturnas":""],[fl,"Días de vuelo",r.sec+(r.sec===1?" salto":" saltos")],[r.c.OFF,"Días libres",r.c.VAC?"+ "+r.c.VAC+" vacaciones":"de "+n+" días"]].map(t=>"<div><b>"+t[0]+"</b><span>"+t[1]+"</span><small>"+t[2]+"</small></div>").join("");

  /* hogar */
  let sumG=0,sumN=0,cnt=0,allReal=true;const ids=Object.keys(profiles);
  $("homeT").textContent="Nóminas de "+N;
  const hr=(ic,a,b,c,d)=>'<span class="hi">'+ic+'</span><span class="hn"><b>'+a+"</b><small>"+b+'</small></span><span class="hv"><b>'+c+"</b><small>"+d+"</small></span>";
  $("home").innerHTML=ids.map(id=>{const q=profiles[id],c=payOf(id,nk),B=x=>'<button type="button" data-p="'+id+'">'+x+"</button>";
    if(!c.known)return B(hr(ICO[id]||"",esc(q.name),"Falta el roster de "+A,"—",""));
    sumG+=c.gross;sumN+=c.net;cnt++;if(!c.real)allReal=false;
    return B(hr(ICO[id]||"",esc(q.name),(c.real?"Cobrado":(late(q,nk)?"Estimado":"Previsto"))+(c.xp?" · "+eur0.format(c.xp.net)+" son la extra":""),eur0.format(c.net),eur0.format(c.gross)+" brutos"))}).join("")+
    '<div class="t">'+hr("","Entre los dos",cnt<ids.length?(cnt?"Falta uno":"Faltan los rosters"):allReal?"Todo cobrado":"Con previsiones",cnt?eur0.format(sumN):"—",cnt?eur0.format(sumG)+" brutos":"")+"</div>";

  $("work").hidden=before;$("workN").textContent="Se paga en la nómina de "+N+"."+(r.c.SA&&!sa?" Los días de SA"+(r.c.RV?" y de reserva":"")+" no se cobran aparte.":"")+" Toca un día para cambiarlo.";
  $("calT").innerHTML=MES[m]+" <span>"+y+"</span>";$("bNextR").textContent=MES[(m+1)%12]+" ›";$("bNextR").hidden=!Object.keys(monthOf(pid,nk).days).length;
  let h=["L","M","X","J","V","S","D"].map(w=>'<div class="wd">'+w+"</div>").join("");
  const off=(new Date(y,m,1).getDay()+6)%7,isNow=(now.getFullYear()===y&&now.getMonth()===m),K=i=>i<1||i>n?"":kind(mo.days[i]),cnts={},secs={};for(let b=0;b<off;b++)h+='<div class="day blank"></div>';
  for(let i=1;i<=n;i++){const d=mo.days[i],k=K(i),w=(off+i-1)%7,cls="day "+k+(!k||w===0||K(i-1)!==k?" a":"")+(!k||w===6||K(i+1)!==k?" z":"")+(isNow&&now.getDate()===i?" today":"");
    if(!d){h+='<button class="'+cls+'" data-d="'+i+'" aria-label="Día '+i+', sin actividad"><span class="n">'+i+"</span></button>";continue}
    cnts[k]=(cnts[k]||0)+1;if(d.t==="FLT")(secs[k]=secs[k]||new Set()).add(+d.sec||0);
    const tg=tag(d),bk=d.t==="FLT"&&d.block?hm(d.block):"";
    h+='<button class="'+cls+'" data-d="'+i+'" aria-label="Día '+i+", "+esc(tg[0])+(d.route?", "+esc(d.route):"")+(bk?", "+bk+" horas":"")+'"><span class="n">'+i+'</span><span class="l">'+esc(tg[1])+"</span>"+(bk?'<span class="h">'+bk+"</span>":"")+"</button>"}
  $("grid").innerHTML=h;
  $("legend").innerHTML=["k-2s","k-4s"].concat(Object.keys(KN)).filter(k=>cnts[k]).map(k=>{const S=secs[k]?[...secs[k]].filter(Boolean).sort():[];
    return '<span><i class="'+k+'"></i>'+(KN[k]||(S.length?S.join(" y ")+(S.length===1&&S[0]===1?" salto":" saltos"):"Vuelo"))+" <b>"+cnts[k]+"</b></span>"}).join("");

  const line=(a,b,v,neg)=>"<tr><td>"+esc(a)+(b?"<small>"+esc(b)+"</small>":"")+'</td><td class="num'+(neg?" neg":"")+'">'+(neg?"−":"")+eur(v)+"</td></tr>",sec=t=>'<tr class="sec"><td colspan="2">'+t+"</td></tr>";
  $("tblN").textContent=real?"Los conceptos de tu nómina real.":"Lo que calcula la app con tu roster de "+A+" y tu convenio.";
  if(real){const L=real.lineas||[],of=t=>L.filter(l=>l.tipo===t);
    $("tbl").innerHTML=sec("Lo que te pagan")+of("devengo").map(l=>line(l.concepto,"",+l.importe)).join("")+'<tr class="sub2"><td>Bruto</td><td class="num">'+eur(+real.totalDevengos)+"</td></tr>"+
      sec("Lo que te quitan")+of("deduccion").map(l=>line(l.concepto,"",+l.importe,1)).join("")+(+real.irpf?"":line("IRPF","No te retuvieron nada",0))+'<tr class="tot"><td>Neto cobrado</td><td class="num">'+eur(+real.liquido)+"</td></tr>"+
      (of("especie").length?sec("En especie: cotiza, pero no lo cobras")+of("especie").map(l=>line(l.concepto,"",+l.importe)).join(""):"")}
  else{const cutAt=q=>q.findIndex(x=>x[0]==="sec"&&x[1]==="Variables"),F1=pr.r1.rows.slice(1,cutAt(pr.r1.rows)),isX=x=>x[0]===extraName(nk),fx=F1.filter(x=>!isX(x)),xr=F1.filter(isX),vr=pr.r0.rows.slice(cutAt(pr.r0.rows)+1).filter(x=>x[2]>0);
    $("tbl").innerHTML=sec("Fijo de "+N)+fx.map(x=>line(x[0],x[1],x[2])).join("")+(before?"":sec("Horas y dietas de "+A)+(vr.length?vr.map(x=>line(x[0],x[1],x[2])).join(""):line("Sin variables","",0))+(pr.bd?line("Comidas a bordo y ventas · estimado",hm(pr.bd.b)+" × "+eur(pr.bd.rt)+" · media de "+pr.bd.n+(pr.bd.n===1?" nómina":" nóminas")+", rebajada un 10 %",pr.bd.v):""))+
      (pr.arr||pr.xs.length?sec("Pagos aparte")+(pr.arr?line("Atrasos de "+M.levels[levelAt(p,M,new Date(+nk.slice(0,4),+nk.slice(5)-1,1))].n,"Diferencia de nivel hasta la nómina de "+nm(p.cobro.hasta),pr.arr):"")+pr.xs.map(x=>line(x.n,x.d,x.v)).join(""):"")+
      (xr.length?sec("Aparte de la nómina")+xr.map(x=>line(x[0],x[1],x[2])).join(""):"")+
      '<tr class="sub2"><td>Bruto</td><td class="num">'+eur(pr.total)+"</td></tr>"+sec("Lo que te quitan")+
      line("IRPF · "+pc(ir.v)+" %"+(pr.arrEx?" + atrasos":""),pr.arrEx?"Los atrasos de años anteriores llevan un "+ARR_IRPF+" % fijo":"La parte exenta de las dietas no tributa",pr.irpf,1)+line("Seguridad Social · "+pc(p.ss)+" %","Sobre "+eur(pr.base),pr.ss,1)+(xp?sec("Lo que te llega")+line("Nómina de "+N,"",pr.net-xp.net)+line(extraName(nk),"Con el mismo IRPF y sin Seguridad Social, que ya se paga cada mes",xp.net):"")+
      '<tr class="tot"><td>Neto previsto</td><td class="num">'+eur(pr.net)+"</td></tr>"}
  $("payNote").textContent=real?"":(M.payNote||"")+(M.hourMin?" Las horas de vuelo se pagan por block (calzos a calzos). La actividad, que solo cuenta para las horas de actividad, va desde la firma "+hm(M.pre/60)+" antes de la primera salida hasta "+M.post+" min después de calzos en la última llegada, salvo que indiques la actividad del día.":"");

  const ch=chain(p,M),li=levelAt(p,M,new Date(y,m,1)),L=M.levels[li];$("lvNow").textContent=M.levels[paidLevel(p,M,nk)].n;
  const idx=ch.findIndex(s=>s.i===li),nx=ch[idx+1];
  if(nx&&ch[idx].from){const a=ch[idx].from,z=nx.from,ref=new Date(y,m,Math.min(n,isNow?now.getDate():n)),pc=Math.max(0,Math.min(1,(ref-a)/(z-a)));
    $("lvProg").hidden=false;$("lvBar").style.width=(pc*100).toFixed(1)+"%";
    const NL=M.levels[nx.i];$("lvTxt").textContent="Pasa a "+NL.n+" el "+fdate(z)+" · faltan "+Math.max(0,Math.ceil((z-ref)/864e5))+" días. El fijo anual sube "+eur0.format(annual(M,NL,p)-annual(M,L,p))+"."}
  else{$("lvProg").hidden=true;$("lvTxt").textContent=p.auto&&p.lvlDate?"Último nivel de la tabla.":"Indica en Ajustes desde cuándo está en este nivel para ver cuándo sube al siguiente."}
  if(p.cobro&&nk<=p.cobro.hasta)$("lvTxt").textContent="Hasta la nómina de "+nm(p.cobro.hasta)+" te pagan como "+M.levels[p.cobro.lvl].n+"; la diferencia va en los atrasos de "+nm(nextKey(p.cobro.hasta))+". "+$("lvTxt").textContent;
  const list=ch.length>1?ch:M.levels.map((_,i)=>({i:i,from:null})).filter(s=>!M.levels[s.i].skip||s.i===li);
  $("lvSteps").innerHTML=list.map(s=>{const LL=M.levels[s.i];return '<li class="'+(s.i===li?"on":"")+'"><span>'+esc(LL.n)+(s.from?" · desde "+fdate(s.from,{month:"short",year:"numeric"}):"")+'</span><span class="num">'+eur0.format(annual(M,LL,p))+" / año</span></li>"}).join("");
  renderCmp();$("cvName").textContent=M.name+(p.model?" · modificado en este móvil":"");$("cvYear").textContent="Tablas de "+M.year;$("cvNote").textContent=(M.note||"").replace(/usa Actualizar convenio/,"pásaselas a Claude en el chat");
}
/* ---------- datos: lo publicado manda; encima van los cambios de este móvil ---------- */
let pub=null,box=lsGet("box"),key=lsGet("key"),loc=lsGet("local")||{};
loc.months=loc.months||{};loc.profiles=loc.profiles||{};
const J=v=>JSON.stringify(v===undefined?null:v);
const pubDays=k=>{const p=k.split("|"),x=pub&&pub.rosters[p[0]+"_"+p[1]];return x?x.days:null};
function applyPub(){
  profiles={};months={};noms={};models={};if(!pub)return;
  models=pub.models;noms=pub.nominas||{};
  Object.keys(pub.rosters).forEach(d=>{const m=/^([a-z0-9]+)_(\d{4}-\d{2})$/.exec(d);if(m)months[mk(m[1],m[2])]={days:JSON.parse(J(pub.rosters[d].days))}});
  Object.keys(loc.months).forEach(k=>{const x=loc.months[k];if(x.base===J(pubDays(k)))months[k]={days:JSON.parse(J(x.days))};else delete loc.months[k]});
  /* un mes que solo tiene vacaciones apuntadas sigue pendiente de roster */
  Object.keys(months).forEach(k=>{const v=Object.values(months[k].days);if(v.length&&v.length<28&&v.every(d=>d&&d.t==="VAC"))months[k].empty=true});
  Object.keys(pub.profiles).forEach(id=>{const q=JSON.parse(J(pub.profiles[id])),o=loc.profiles[id]||{};
    Object.keys(o).forEach(f=>{if(o[f].base===J(pub.profiles[id][f]))q[f]=JSON.parse(J(o[f].v));else delete o[f]});
    q.id=id;q.opts=q.opts||{};profiles[id]=q});
  if(!profiles[pid])pid=Object.keys(profiles)[0];
}
function monthOf(id,key){const k=mk(id,key);if(!months[k])months[k]={days:{},empty:true};return months[k]}
const cur=()=>monthOf(pid,ym);
function saveLoc(){if(!lsSet("local",loc))toast("No se ha podido guardar en este móvil")}
function saveMonth(){const k=mk(pid,ym),mo=months[k];delete mo.empty;const base=J(pubDays(k));
  if(base===J(mo.days))delete loc.months[k];else loc.months[k]={base:base,days:mo.days};saveLoc()}
function saveProfiles(){Object.keys(profiles).forEach(id=>{const o={},src=pub.profiles[id];
  Object.keys(profiles[id]).forEach(f=>{if(f!=="id"&&J(profiles[id][f])!==J(src[f]))o[f]={base:J(src[f]),v:profiles[id][f]}});loc.profiles[id]=o});saveLoc()}
const hasLocal=()=>Object.keys(loc.months).length>0||Object.keys(loc.profiles).some(id=>Object.keys(loc.profiles[id]).length);

/* ---------- clave y cifrado (ECDH P-256 + AES-GCM): la clave se crea en el móvil y nunca se publica ---------- */
const b64=u=>btoa(String.fromCharCode.apply(null,u)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const PUBP="PRENOMINA-PUBLICO-",SECP="PRENOMINA-CLAVE-",EC={name:"ECDH",namedCurve:"P-256"};
const pubCode=k=>PUBP+k.x+"."+k.y,secCode=k=>SECP+k.d+"."+k.x+"."+k.y;
const importKey=k=>crypto.subtle.importKey("jwk",{kty:"EC",crv:"P-256",ext:true,key_ops:["deriveBits"],d:k.d,x:k.x,y:k.y},EC,false,["deriveBits"]);
async function newKey(){const k=await crypto.subtle.generateKey(EC,true,["deriveBits"]),j=await crypto.subtle.exportKey("jwk",k.privateKey);return {d:j.d,x:j.x,y:j.y}}
async function readSecret(t){t=String(t||"").replace(/\s+/g,"");const i=t.indexOf(SECP);if(i<0)throw 0;const q=t.slice(i+SECP.length).split("."),k={d:q[0],x:q[1],y:q[2]};await importKey(k);return k}
async function decrypt(b,k){
  const epk=await crypto.subtle.importKey("raw",unb64(b.epk),EC,false,[]),bits=await crypto.subtle.deriveBits({name:"ECDH",public:epk},await importKey(k),256);
  const hk=await crypto.subtle.importKey("raw",bits,"HKDF",false,["deriveKey"]);
  const aes=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:unb64(b.epk),info:new TextEncoder().encode("prenomina-v1")},hk,{name:"AES-GCM",length:256},false,["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(b.iv)},aes,unb64(b.ct))));
}
const net={loading:false,err:false,last:0},w={paste:false,anyway:false,msg:"",lock:""};
async function unlock(){
  pub=null;w.lock="";
  if(key){if(!box||!box.ct)w.lock="none";else try{pub=await decrypt(box,key)}catch(e){w.lock="bad"}}
  applyPub();
}
async function refresh(force){
  if(net.loading||(!force&&Date.now()-net.last<60000))return;
  if(!navigator.onLine){net.err=true;renderShell();return}
  net.last=Date.now();net.loading=true;renderShell();
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),12000);let ch=false;
  try{const r=await fetch("data/datos.json?t="+Date.now(),{cache:"no-store",signal:ac.signal});if(!r.ok||r.redirected)throw 0;const b=await r.json();
    if(!b||b.v!==1)throw 0;net.err=false;
    if((b.ct||!box)&&(!box||b.ct!==box.ct)){box=b;lsSet("box",b);await unlock();ch=true}
  }catch(e){net.err=true}
  clearTimeout(t);net.loading=false;
  if(ch&&!document.querySelector("dialog[open]"))render();else renderShell();
}

/* ---------- cabecera, bienvenida y datos ---------- */
const when=s=>{const d=new Date(s||"");return isNaN(d)?"—":d.toLocaleDateString("es-ES",{day:"numeric",month:"short"})+", "+pad(d.getHours())+":"+pad(d.getMinutes())};
const standalone=navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;
function renderShell(){
  const off=!navigator.onLine||net.err,s=$("sync");s.classList.toggle("off",off);s.textContent=net.loading?"Actualizando…":off?"Sin conexión":pub?"Al día":"";
  $("who").hidden=$("content").hidden=$("bSet").hidden=!pub;$("content").style.display=pub?"contents":"none";
  const el=$("welcome");let h="";
  if(!pub){
    const err=w.msg?'<p class="err">'+esc(w.msg)+"</p>":"",code=key?'<div class="code">'+esc(pubCode(key))+'</div><button class="btn primary" type="button" data-w="copyPub">Copiar código público</button>':"";
    if(!key&&!standalone&&!w.anyway)h='<h2>Instala Pre nómina</h2><ol class="inst"><li>Abre esta página en Safari y pulsa el botón de compartir.</li><li>Elige «Añadir a pantalla de inicio».</li><li>Abre Pre nómina desde su icono y activa allí tu clave.</li></ol><button class="linkbtn" type="button" data-w="anyway">Seguir en el navegador</button>';
    else if(!key)h=w.paste?'<h2>Pega la clave</h2><textarea id="secIn" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Clave"></textarea>'+err+'<button class="btn primary" type="button" data-w="use">Activar</button><button class="btn" type="button" data-w="back">Volver</button>'
      :'<h2>Activa tus datos</h2><p class="small">Los rosters y las nóminas están cifrados. Solo se abren con tu clave, que se guarda en este móvil.</p>'+err+'<button class="btn primary" type="button" data-w="new">Crear clave nueva</button><button class="btn" type="button" data-w="paste">Ya tengo una clave</button>';
    else if(w.lock==="bad")h='<h2>Esta clave no abre los datos</h2><p class="small">Se publicaron con otra clave. Usa la buena o pásale este código a Claude para volver a publicarlos.</p>'+code+'<button class="btn" type="button" data-w="reset">Usar otra clave</button>';
    else h='<h2>Un último paso</h2><p class="small">Pásale este código a Claude en el chat para que cifre y publique tus datos. No es secreto: sirve para cerrarlos, no para abrirlos.</p>'+code+'<button class="btn" type="button" data-w="look">'+(net.loading?"Buscando…":"Ya está, buscar mis datos")+"</button>";
  }
  if(!(w.paste&&$("secIn")&&!w.msg&&!pub))el.innerHTML=h;
  el.hidden=!h;renderData();
}
function renderData(){$("dUpd").textContent=pub?when(pub.updated):"—";$("refresh").disabled=net.loading;$("refresh").textContent=net.loading?"Buscando…":"Buscar novedades";$("discard").hidden=!hasLocal();$("ver").textContent="Pre nómina "+VERSION}
async function setKey(k){if(!lsSet("key",k)){w.msg="Este móvil no deja guardar la clave. Comprueba que no estés en navegación privada.";return renderShell()}
  key=k;w.msg="";w.paste=false;try{navigator.storage.persist()}catch(e){}await unlock();render();refresh(true)}
function copy(t,b){const old=b.textContent;try{navigator.clipboard.writeText(t).then(()=>{b.textContent="Copiado";setTimeout(()=>{b.textContent=old},1600)},()=>toast("No se ha podido copiar"))}catch(e){toast("No se ha podido copiar")}}
$("welcome").addEventListener("click",async e=>{const b=e.target.closest("[data-w]");if(!b)return;const a=b.dataset.w;
  if(a==="anyway"){w.anyway=true;renderShell()}
  else if(a==="paste"||a==="back"){w.paste=false;w.msg="";if(a==="back")renderShell();else{$("welcome").innerHTML="";w.paste=true;renderShell()}}
  else if(a==="new"){b.disabled=true;try{await setKey(await newKey())}catch(x){w.msg="No se ha podido crear la clave en este móvil.";renderShell()}}
  else if(a==="use"){const v=$("secIn").value;try{await setKey(await readSecret(v))}catch(x){w.msg=v.includes(PUBP)?"Ese es el código público. Necesitas la clave.":"Esa clave no es válida. Cópiala entera.";renderShell()}}
  else if(a==="reset"){try{localStorage.removeItem("prenomina.key")}catch(x){}key=null;await unlock();render()}
  else if(a==="copyPub")copy(pubCode(key),b);
  else if(a==="look")refresh(true)});
$("refresh").addEventListener("click",()=>refresh(true).then(()=>toast(net.err?"Sin conexión: ves lo último descargado":"Tienes lo último publicado")));
$("copySec").addEventListener("click",e=>copy(secCode(key),e.target));$("copyPub2").addEventListener("click",e=>copy(pubCode(key),e.target));
$("discard").addEventListener("click",()=>{if(!confirm("¿Descartar los cambios hechos en este móvil y volver a lo publicado?"))return;loc={months:{},profiles:{}};saveLoc();applyPub();$("dSet").close();render();toast("Cambios descartados")});


function nextKey(key){const p=key.split("-"),d=new Date(+p[0],+p[1],1);return d.getFullYear()+"-"+pad(d.getMonth()+1)}
function prevKey(key){const p=key.split("-"),d=new Date(+p[0],+p[1]-2,1);return d.getFullYear()+"-"+pad(d.getMonth()+1)}
function go(delta){const p=ym.split("-"),d=new Date(+p[0],+p[1]-1+delta,1),k=d.getFullYear()+"-"+pad(d.getMonth()+1);if(nextKey(k)<FIRST)return;ym=d.getFullYear()+"-"+pad(d.getMonth()+1);render()}
function setProfile(id){if(!profiles[id])return;pid=id;lsSet("active",id);render();window.scrollTo(0,0)}
$("who").addEventListener("click",e=>{const b=e.target.closest("button[data-p]");if(b)setProfile(b.dataset.p)});
$("home").addEventListener("click",e=>{const b=e.target.closest("button[data-p]");if(b)setProfile(b.dataset.p)});
/* ---------- editor de día ---------- */
function show(id,on){$(id).closest("label").hidden=!on}
function setType(t){editType=t;[].forEach.call($("dayTypes").children,b=>b.setAttribute("aria-pressed",b.dataset.t===t));
  const M=modelOf(P()),fl=t==="FLT",away=fl||t==="CRS"||t==="OTH"||t==="PER";
  ["fSec","fBlock","fNight","fRoute"].forEach(id=>show(id,fl));
  show("fAct",fl&&!!M.actRatio);show("fGh",t==="CRS"&&M.r.al!=null||t==="CRS"&&M.levels[0].r&&M.levels[0].r.al!=null);
  show("fIntl",away&&M.diet==="nacint");show("fPn",away);show("fPali",fl&&M.r.pali!=null);show("fCed",t==="OFF"&&M.r.ced!=null);
  show("fRep",!(t==="OFF"||t==="VAC"));show("fEnd",!(t==="OFF"||t==="VAC"));
  $("fNightL").textContent=M.night==="factor"?"Horas de vuelo nocturnas (h:mm)":"Horas de actividad nocturna (h:mm)";
  $("fRepL").textContent=fl&&M.actRatio?"Primera salida":"Firma";$("fEndL").textContent=fl&&M.actRatio?"Última llegada":"Fin de actividad"}
function openDay(i){editing=i;const d=cur().days[i]||{t:"FLT",sec:2},p=ym.split("-");
  $("dayTitle").textContent=new Date(+p[0],+p[1]-1,i).toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long"});
  $("fSec").value=d.sec||"";$("fBlock").value=d.block?hm(d.block):"";$("fNight").value=d.night?hm(d.night):"";$("fAct").value=d.act?hm(d.act):"";$("fGh").value=d.gh?hm(d.gh):"";
  $("fRoute").value=d.route||"";$("fRep").value=d.rep||"";$("fEnd").value=d.end||"";$("fPn").checked=!!d.pn;$("fCed").checked=!!d.ced;$("fIntl").checked=!!d.intl;$("fPali").checked=!!d.pali;$("fNote").value=d.note||"";
  setType(d.rv?"RV":d.t||"FLT");$("dDay").showModal()}
function realMonth(){const mo=cur();if(mo.example)months[mk(pid,ym)]={days:{}};return months[mk(pid,ym)]}
const vis=id=>!$(id).closest("label").hidden;
$("dayTypes").innerHTML=Object.keys(TYPES).map(t=>'<button type="button" class="'+KCLS[t]+'" data-t="'+t+'">'+TYPES[t]+"</button>").join("");
$("dayTypes").addEventListener("click",e=>{const b=e.target.closest("button");if(b)setType(b.dataset.t)});
$("grid").addEventListener("click",e=>{const b=e.target.closest(".day[data-d]");if(b)openDay(+b.dataset.d)});
$("fDay").addEventListener("submit",e=>{e.preventDefault();const t=editType,d=t==="RV"?{t:"SA",rv:true}:{t:t};
  if(t==="FLT"){d.sec=Math.max(0,parseInt($("fSec").value,10)||0);d.block=+parseH($("fBlock").value).toFixed(3);d.night=+parseH($("fNight").value).toFixed(3);if($("fRoute").value.trim())d.route=$("fRoute").value.trim().toUpperCase();
    if(vis("fAct")&&$("fAct").value.trim())d.act=+parseH($("fAct").value).toFixed(3);if(vis("fPali")&&$("fPali").checked)d.pali=true}
  if(vis("fGh")&&$("fGh").value.trim())d.gh=+parseH($("fGh").value).toFixed(3);
  if(vis("fPn")&&$("fPn").checked)d.pn=true;if(vis("fIntl")&&$("fIntl").checked)d.intl=true;if(vis("fCed")&&$("fCed").checked)d.ced=true;
  if(t!=="OFF"&&t!=="VAC"){if($("fRep").value.trim())d.rep=$("fRep").value.trim();if($("fEnd").value.trim())d.end=$("fEnd").value.trim()}
  if($("fNote").value.trim())d.note=$("fNote").value.trim();
  realMonth().days[editing]=d;saveMonth();$("dDay").close();render();toast("Día guardado")});
$("dayClear").addEventListener("click",()=>{const mo=realMonth();delete mo.days[editing];saveMonth();$("dDay").close();render()});
$("dayCancel").addEventListener("click",()=>$("dDay").close());
$("bBlank").addEventListener("click",()=>{months[mk(pid,ym)]={days:{}};saveMonth();render()});
$("prev").addEventListener("click",()=>go(-1));$("next").addEventListener("click",()=>go(1));
/* ---------- ajustes ---------- */
let setLvl=0;
function fillRates(){const p=P(),M=modelOf(p),L=M.levels[setLvl];$("sLvName").textContent=L.n;let h="";
  M.fixed.forEach(f=>{h+="<label>"+esc(f.n)+' (€/mes)<input type="number" step="0.01" data-fx="'+f.id+'" value="'+(+L.fx[f.id]||0)+'"></label>'});
  Object.keys(L.r||{}).forEach(k=>{h+="<label>"+esc(RL[k]||k)+'<input type="number" step="0.01" data-lr="'+k+'" value="'+L.r[k]+'"></label>'});
  Object.keys(M.r).forEach(k=>{h+="<label>"+esc(RL[k]||k)+'<input type="number" step="0.01" data-r="'+k+'" value="'+M.r[k]+'"></label>'});
  if(M.hourMin)h+='<label>Horas de vuelo incluidas en el fijo<input type="number" step="1" data-m="hourMin" value="'+M.hourMin+'"></label>';
  if(M.actRatio)h+='<label>Firma antes de la salida (min)<input type="number" step="5" data-m="pre" value="'+(M.pre||0)+'"></label><label>Fin tras la llegada (min)<input type="number" step="5" data-m="post" value="'+(M.post||0)+'"></label>';
  $("sRates").innerHTML=h}
$("bSet").addEventListener("click",()=>{if(!P())return;const p=P(),M=modelOf(p);$("setWho").textContent=p.name;
  $("sName").value=p.name;$("sRole").value=p.role;$("sLevel").innerHTML=M.levels.map((L,i)=>'<option value="'+i+'">'+esc(L.n)+"</option>").join("");
  setLvl=Math.min(+p.lvl||0,M.levels.length-1);$("sLevel").value=setLvl;$("sLvlDate").value=p.lvlDate||"";$("sAuto").checked=!!p.auto;$("sContract").value=p.contract||"";
  $("sSbWrap").hidden=M.r.sb==null;$("sSb").value=String(+p.sb||0);$("sIrpf").value=p.irpf;$("sSs").value=p.ss;
  let o="";M.fixed.filter(f=>f.opt).forEach(f=>{o+='<label class="full check"><input type="checkbox" data-opt="'+f.id+'"'+((p.opts||{})[f.id]?" checked":"")+"> Cobra "+esc(f.n.toLowerCase())+"</label>"});
  if(M.r.sa!=null&&M.r.dieta!=null)o+='<label class="full check"><input type="checkbox" data-opt="saDieta"'+((p.opts||{}).saDieta?" checked":"")+"> El día de SA devenga dieta de vuelo</label>";
  $("sOpts").innerHTML=o;fillRates();renderData();$("dSet").showModal();$("dSet").scrollTop=0});
$("sLevel").addEventListener("change",()=>{setLvl=+$("sLevel").value;fillRates()});
$("setCancel").addEventListener("click",()=>$("dSet").close());
$("fSet").addEventListener("submit",e=>{e.preventDefault();const p=P(),M0=modelOf(p),M=JSON.parse(JSON.stringify(M0)),L=M.levels[setLvl];let ch=false;
  const num=el=>{const v=parseFloat(el.value);return isFinite(v)?v:null};
  $("sRates").querySelectorAll("input").forEach(el=>{const v=num(el);if(v==null)return;
    if(el.dataset.fx){if(L.fx[el.dataset.fx]!==v){L.fx[el.dataset.fx]=v;ch=true}}
    else if(el.dataset.lr){if(L.r[el.dataset.lr]!==v){L.r[el.dataset.lr]=v;ch=true}}
    else if(el.dataset.r){if(M.r[el.dataset.r]!==v){M.r[el.dataset.r]=v;ch=true}}
    else if(el.dataset.m){if(M[el.dataset.m]!==v){M[el.dataset.m]=v;ch=true}}});
  if(ch)p.model=M;
  p.name=$("sName").value.trim()||p.name;p.role=$("sRole").value.trim()||p.role;p.lvl=+$("sLevel").value;p.lvlDate=$("sLvlDate").value||"";p.auto=$("sAuto").checked;p.contract=$("sContract").value||"";
  p.sb=+$("sSb").value||0;const a=parseFloat($("sIrpf").value),b=parseFloat($("sSs").value);if(isFinite(a))p.irpf=a;if(isFinite(b))p.ss=b;
  p.opts=p.opts||{};$("sOpts").querySelectorAll("input[data-opt]").forEach(el=>{p.opts[el.dataset.opt]=el.checked});
  saveProfiles();$("dSet").close();render();toast("Ajustes guardados")});
/* ---------- nómina real frente a previsión ---------- */
/* lo pagado en especie no se cobra, pero cotiza y tributa (el seguro, solo cotiza); sin nómina todavía, solo el seguro de la última */
function especie(id,key,irpf){const real=noms[id+"_"+key],l=real?key:lastNom(id,key),n=l&&noms[id+"_"+l];
  return n?(n.lineas||[]).filter(x=>x.tipo==="especie"&&(/seguro/i.test(x.concepto)?!irpf:!!real)).reduce((a,x)=>a+(+x.importe||0),0):0}
/* comidas a bordo y ventas: no salen del roster. Media por hora de vuelo de las nóminas reales, rebajada un 10 % */
const blockOf=(id,k)=>{const mo=months[mk(id,k)];return mo?Object.values(mo.days||{}).reduce((a,d)=>a+(d&&d.t==="FLT"?+d.block||0:0),0):0};
function bordo(id,key){if(noms[id+"_"+key])return null;let a=0,h=0,n=0;
  Object.keys(noms).forEach(q=>{if(q.indexOf(id+"_")!==0)return;const b=blockOf(id,prevKey(q.slice(id.length+1)));if(!b)return;
    a+=(noms[q].lineas||[]).filter(l=>l.tipo==="devengo"&&/abono comidas|comisi[oó]n/i.test(l.concepto)).reduce((x,l)=>x+(+l.importe||0),0);h+=b;n++});
  const b=blockOf(id,prevKey(key)),rt=h?Math.floor(a/h*90)/100:0;return rt&&b?{v:rt*b,b,rt,n}:null}
function predPay(id,key){
  const pk=prevKey(key),prevEmpty=!!monthOf(id,pk).empty;monthOf(id,key);const r1=compute(id,key),r0=compute(id,pk),p=profiles[id];
  const arr=arrears(p,modelOf(p),key),arrEx=arr&&key.slice(0,4)>p.cobro.hasta.slice(0,4),xs=extrasOf(p,modelOf(p),key),xt=xs.reduce((a,x)=>a+x.v,0),bd=bordo(id,key),total=r1.fix+r0.vars+arr+xt+(bd?bd.v:0),ex=r0.exento||0,base=Math.max(0,total-ex);
  const ssBase=Math.max(0,base-(r1.extraPaid||0)+(r1.prorr||0)+especie(id,key));
  const ss=ssBase*(+p.ss||0)/100+Math.max(0,(+p.ssMin||0)*contractPr(p,key)-ssBase)*0.0485,v=irpfOf(id,pk).v,esI=especie(id,key,1),irpf=arrEx?Math.max(0,base-arr+esI)*v/100+arr*ARR_IRPF/100:(base+esI)*v/100;
  return {bd,r0,r1,v,base,arr,arrEx,xs,xt,pk,prevEmpty,fix:r1.fix,vars:r0.vars,total,ss,irpf,net:total-ss-irpf};
}
const TICK='<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/* lo cobrado si hay nómina; si no, lo previsto */
function payOf(id,nk){const real=noms[id+"_"+nk]||null,pr=predPay(id,nk),xp=extraOf(pr,real);
  return real?{real,pr,xp,known:true,net:+real.liquido,gross:+real.totalDevengos,ret:(+real.irpf||0)+(+real.ss||0)}:{real:null,pr,xp,known:!pr.prevEmpty||(contractPr(profiles[id],pr.pk)===0&&contractPr(profiles[id],nk)>0),net:pr.net,gross:pr.total,ret:pr.irpf+pr.ss}}
function realSegs(n,xp){const o={};(n.lineas||[]).filter(l=>l.tipo==="devengo").forEach(l=>{const c=l.concepto,k=xp&&/paga extra/i.test(c)?"Paga extra":/atraso/i.test(c)?"Atrasos":/libre|cedid/i.test(c)?"Días vendidos":/dieta|comida|alimentic/i.test(c)?"Dietas":/imaginaria/i.test(c)?"Guardias":/hora|nocturn/i.test(c)?"Horas":/base|disponib|transporte|paga|raz[oó]n viaje|sobrecargo|complementos? it/i.test(c)?"Fijo":"Otros";o[k]=(o[k]||0)+(+l.importe||0)});
  return [["Fijo","--seg-fijo"],["Paga extra","--seg-extra"],["Horas","--seg-horas"],["Dietas","--seg-dietas"],["Guardias","--seg-imag"],["Atrasos","--gold"],["Días vendidos","--seg-venta"],["Otros","--seg-otros"]].map(x=>[x[0],o[x[0]]||0,x[1]])}
function renderStrip(sel){
  let last=NOW;Object.keys(noms).forEach(k=>{if(k.indexOf(pid+"_")===0&&k.slice(pid.length+1)>last)last=k.slice(pid.length+1)});
  Object.keys(months).forEach(k=>{const q=k.split("|");if(q[0]===pid&&!months[k].empty&&nextKey(q[1])>last)last=nextKey(q[1])});if(sel>last)last=sel;
  const L=[];for(let k=FIRST;k<=last;k=nextKey(k))L.push([k,payOf(pid,k)]);const mx=Math.max.apply(null,L.map(x=>x[1].known?x[1].gross:0))||1;
  $("strip").innerHTML=L.map(x=>{const k=x[0],c=x[1],cls=c.real?"ok":"est";return '<button type="button" data-k="'+k+'" class="'+cls+'"'+(k===sel?' aria-current="true"':"")+' aria-label="Nómina de '+nm(k)+", "+(c.known?eur0.format(c.net)+(c.real?" cobrados":" previstos"):"sin datos")+'"><b class="num">'+(c.known?eur0.format(c.net):"—")+'</b><span class="col">'+(c.known?'<span class="gr" style="height:'+Math.max(6,c.gross/mx*100).toFixed(0)+'%"><i style="height:'+(c.net/c.gross*100).toFixed(1)+'%"></i></span>':"")+'</span><span class="mo">'+nm(k).slice(0,3)+(c.real?TICK:"")+"</span></button>"}).join("");
  const st=$("strip"),on=st.querySelector("[aria-current]");if(on)st.scrollLeft=on.offsetLeft-(st.clientWidth-on.offsetWidth)/2}
$("strip").addEventListener("click",e=>{const b=e.target.closest("button[data-k]");if(b){ym=prevKey(b.dataset.k);render()}});
$("bNextR").addEventListener("click",()=>go(1));
/* deslizar cambia de nómina */
["pay","work"].forEach(id=>{const el=$(id);let x=0,y=0;el.addEventListener("touchstart",e=>{x=e.touches.length===1?e.touches[0].clientX:NaN;y=e.touches[0].clientY},{passive:true});
  el.addEventListener("touchend",e=>{const t=e.changedTouches[0],dx=t.clientX-x;if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(t.clientY-y))go(dx<0?1:-1)},{passive:true})});
function renderCmp(){
  const el=$("cmp"),nk=nextKey(ym),pay=payOf(pid,nk),real=pay.real,pr=pay.pr;$("oCmp").hidden=!real||contractPr(P(),ym)===0;if($("oCmp").hidden)return;
  if(pr.prevEmpty){$("sCmp").textContent="Falta el roster";el.innerHTML="<p class=\"fine\">Falta el roster de "+nm(ym)+" de "+esc(P().name)+" para comparar esta nómina.</p>";return}
  const f2=v=>(+v||0).toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:"always"}),d=pay.net-pr.net,sg=v=>(v>0?"+":v<0?"−":"")+f2(Math.abs(v)),ok=Math.abs(d)<5;
  const row=(n,a,b,neg,cls)=>{if(neg){a=-a;b=-b}const q=b-a;return '<tr class="'+(cls||"")+'"><td>'+n+'</td><td class="num">'+f2(a)+'</td><td class="num">'+f2(b)+'</td><td class="num"><span class="'+(Math.abs(q)<1?"":q>0?"pos":"neg2")+'">'+sg(Math.abs(q)<.005?0:q)+"</span></td></tr>"};
  /* concepto a concepto */
  const D=(real.lineas||[]).filter(l=>l.tipo==="devengo"),EXR=/abono comidas|comisi[oó]n|objetivos/i,sum=t=>D.filter(l=>t(l.concepto)).reduce((a,l)=>a+(+l.importe||0),0),r0=pr.r0,cd=r0.c.CRS*r0.rate("curso");
  const RX=[["Atrasos",/atraso/i,pr.arr],["Días vendidos",/libre|cedid/i,pr.xt],["Vacaciones",/vacac/i,r0.vacPay],["Dietas",/dieta/i,r0.dietas+cd],["Plus alimenticio",/alimentic/i,r0.pali],["Guardias",/imaginaria/i,r0.imag],["Nocturnidad",/nocturn/i,r0.noct],["Horas de actividad",/horas actividad/i,r0.actPay],["Horas de vuelo",/hora/i,r0.horas],["Paga extra",pay.pr.r1.extraPaid?/paga extra/i:/^$/,pay.pr.r1.extraPaid||0],["Fijo",/base|disponib|transporte|paga|raz[oó]n viaje|sobrecargo|complementos? it/i,pr.fix-(pr.r1.extraPaid||0)],["Otros",/./,r0.otros-cd]];
  const cat=c=>EXR.test(c)?"":RX.find(x=>x[1].test(c))[0],conc=RX.map(x=>[x[0],x[2],sum(c=>cat(c)===x[0])]).reverse().filter(x=>Math.abs(x[1])>.005||x[2]);conc.sort((a,b)=>(a[0]==="Otros")-(b[0]==="Otros"));
  const ex=[["Comidas a bordo",/abono comidas/i],["Comisión de ventas",/comisi[oó]n/i],["Prima por objetivos",/objetivos/i]].map(x=>[x[0],sum(c=>x[1].test(c))]).filter(x=>x[1]),exT=ex.reduce((a,x)=>a+x[1],0),exB=exT-sum(c=>/abono comidas/i.test(c)),dq=d-(exT-exB*((+P().ss||0)+pr.v)/100);
  const fx=ex.length?'<p class="fine">'+ex.map(x=>x[0]+" ("+f2(x[1])+" €)").join(", ").replace(/, ([^,]*,\d\d €\))$/," y $1")+" no salen del roster. Contándolo, la app se desvía <b>"+f2(Math.abs(dq))+" €</b>.</p>":"";
  $("sCmp").textContent=Math.abs(d)<.015?"Al céntimo":"A "+f2(Math.abs(ex.length?dq:d))+" €";
  el.innerHTML='<div class="vs"><div class="box est"><span>Calculado</span><b class="num">'+f2(pr.net)+' €</b><small>Con el roster de '+nm(ym)+'</small></div><div class="box real"><span>Cobrado</span><b class="num">'+f2(pay.net)+' €</b><small>Nómina de '+nm(nk)+'</small></div></div>'+
    '<p class="vsdif">'+(Math.abs(d)<.015?"✓ Cuadra al céntimo.":Math.abs(d)<1?"✓ Clavado: menos de 1 € de diferencia.":(ok?"✓ Casi clavado: ":"")+"<b>"+f2(Math.abs(d))+" €</b> "+(d>0?"más":"menos")+" de lo calculado.")+'</p>'+fx+'<table><tr><th></th><th>Calculado</th><th>Real</th><th>Dif.</th></tr>'+
    conc.map(x=>row(x[0],x[1],x[2])).join("")+ex.map(x=>'<tr><td>'+x[0]+'</td><td class="num">—</td><td class="num">'+f2(x[1])+"</td><td></td></tr>").join("")+
    row("Bruto",pr.total,+real.totalDevengos,0,"sum")+row("Seg. Social",pr.ss,+real.ss,1)+row("IRPF",pr.irpf,+real.irpf,1)+row("Neto",pr.net,pay.net,0,"liq")+"</table>";
}
/* ---------- retenciones en la cabecera ---------- */
let retT=null;
["hIrpf","hSs"].forEach(id=>{const el=$(id),key=id==="hIrpf"?"irpf":"ss",max=id==="hIrpf"?60:20;
  el.addEventListener("input",()=>{const v=parseFloat(el.value.replace(",","."));if(!isFinite(v))return;const x=Math.max(0,Math.min(max,v));if(key==="irpf"){const q=irpfOf(pid,ym);if(q.src==="real")return;const m=Object.assign({},P().irpfMan);if(x===q.auto)delete m[ym];else m[ym]=x;if(Object.keys(m).length)P().irpfMan=m;else delete P().irpfMan}else P()[key]=x;render();clearTimeout(retT);retT=setTimeout(saveProfiles,800)});
  el.addEventListener("change",()=>{clearTimeout(retT);if(el.readOnly)return;el.value=key==="irpf"?irpfOf(pid,ym).v:P()[key];saveProfiles();toast("Retención de "+P().name+" guardada")})});

/* ---------- pantalla de carga de iOS, dibujada a la medida del móvil ---------- */
function splash(){
  if(standalone||!/iP(hone|ad)/.test(navigator.userAgent))return;
  try{const r=devicePixelRatio,W=screen.width*r,H=screen.height*r,c=document.createElement("canvas"),x=c.getContext("2d"),im=new Image();c.width=W;c.height=H;
    im.onload=()=>{x.fillStyle="#0B2C1F";x.fillRect(0,0,W,H);const s=W*.3,l=(W-s)/2,t=H*.38;x.save();x.beginPath();x.roundRect(l,t,s,s,s*.225);x.clip();x.drawImage(im,l,t,s,s);x.restore();
      const k=document.createElement("link");k.rel="apple-touch-startup-image";k.href=c.toDataURL("image/png");document.head.append(k)};
    im.src="icons/icon-512.png"}catch(e){}
}
/* ---------- arranque ---------- */
const day0=new Date().toDateString();
document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible"||document.querySelector("dialog[open]"))return;if(new Date().toDateString()!==day0)return location.reload();refresh()});
addEventListener("online",()=>refresh(true));addEventListener("offline",renderShell);
(async()=>{
  const a=lsGet("active");if(a)pid=a;
  await unlock();render();refresh(true);splash();
  if("serviceWorker" in navigator){const had=!!navigator.serviceWorker.controller;let done=false;
    navigator.serviceWorker.addEventListener("controllerchange",()=>{if(had&&!done&&!w.paste&&!document.querySelector("dialog[open]")){done=true;location.reload()}});
    navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).catch(()=>{})}
})();

})();
