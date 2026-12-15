/* ---------- ВИДЕО ДЛЯ YOUTUBE И СОЦСЕТЕЙ ----------
   Звук (студия / готовый файл / звук из видео) смешивается порциями, кадры рисует VScene, кодирование — WebCodecs (H.264 + AAC),
   упаковка в mp4 — mp4-muxer. Всё работает на устройстве, без сервера. © Елена Кирсанова */

/* ----- звук: варианты подачи в кодировщик и приведение AAC к виду, который нужен mp4 -----
   Разные браузеры по-разному отдают AAC: «сырые» кадры с описанием (как Chrome) или кадры ADTS без описания.
   Упаковщик mp4 ждёт сырые кадры и 2 байта описания (AudioSpecificConfig), иначе файл получается немым. */
var VAV = [
  { name: 'f32-planar',      fmt: 'f32-planar', aac: null },
  { name: 'f32-planar+aac',  fmt: 'f32-planar', aac: { format: 'aac' } },
  { name: 's16+aac',         fmt: 's16',        aac: { format: 'aac' } },
  { name: 'f32+aac',         fmt: 'f32',        aac: { format: 'aac' } }
];
function vHex(u,n){ var o=[]; for(var i=0;i<Math.min(n,u.length);i++) o.push((u[i]<16?'0':'')+u[i].toString(16)); return o.join(''); }
function vAsc(aot,sfi,ch){ var v=(aot<<11)|(sfi<<7)|(ch<<3); return new Uint8Array([v>>8,v&255]); }
var VSFI=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];
function vAacFix(chunk, meta, sr, ch, st){
  var buf=new Uint8Array(chunk.byteLength); chunk.copyTo(buf);
  var data=buf, desc=null, isAdts=buf.length>7&&buf[0]===0xFF&&(buf[1]&0xF0)===0xF0;
  if(isAdts){
    var hl=(buf[1]&1)?7:9, aot=((buf[2]>>6)&3)+1, sfi=(buf[2]>>2)&15, c=((buf[2]&1)<<2)|(buf[3]>>6);
    data=buf.subarray(hl); desc=vAsc(aot,sfi,c||ch);
  } else if(meta&&meta.decoderConfig&&meta.decoderConfig.description){
    var d=meta.decoderConfig.description; desc=d instanceof ArrayBuffer?new Uint8Array(d):new Uint8Array(d.buffer,d.byteOffset,d.byteLength);
  } else { var si=VSFI.indexOf(sr); desc=vAsc(2,si<0?4:si,ch); }
  if(st){ st.chunks=(st.chunks||0)+1; st.bytes=(st.bytes||0)+data.length;
    if(st.chunks===1){ st.adts=isAdts; st.first=vHex(buf,8); st.desc=vHex(desc,8); st.hasDesc=!!(meta&&meta.decoderConfig&&meta.decoderConfig.description);
      st.cfgRate=meta&&meta.decoderConfig&&meta.decoderConfig.sampleRate; st.cfgCh=meta&&meta.decoderConfig&&meta.decoderConfig.numberOfChannels; } }
  var nc=new EncodedAudioChunk({type:'key',timestamp:chunk.timestamp,duration:chunk.duration||Math.round(1024/sr*1e6),data:data});
  return { chunk:nc, meta:{ decoderConfig:{ codec:'mp4a.40.2', sampleRate:sr, numberOfChannels:ch, description:desc } } };
}
function vMakeAudioData(av,L,R,ts,sr){
  var n=L.length, i, data, fmt=av.fmt;
  if(fmt==='f32-planar'){ data=new Float32Array(n*2); data.set(L,0); data.set(R,n); }
  else if(fmt==='f32'){ data=new Float32Array(n*2); for(i=0;i<n;i++){ data[2*i]=L[i]; data[2*i+1]=R[i]; } }
  else { data=new Int16Array(n*2); for(i=0;i<n;i++){ var a=L[i]<-1?-1:L[i]>1?1:L[i], b=R[i]<-1?-1:R[i]>1?1:R[i]; data[2*i]=a<0?a*32768:a*32767; data[2*i+1]=b<0?b*32768:b*32767; } }
  return new AudioData({format:fmt,sampleRate:sr,numberOfFrames:n,numberOfChannels:2,timestamp:ts,data:data});
}
/* проверка готового файла: декодируем звук из mp4 и смотрим, есть ли в нём сигнал */
function vAudioCheck(blob){
  return blob.arrayBuffer().then(function(ab){
    var C=window.OfflineAudioContext||window.webkitOfflineAudioContext, ctx=new C(2,1,44100);
    return new Promise(function(res,rej){ var done=false, t=setTimeout(function(){ if(!done) rej(new Error('таймаут декодирования')); },30000);
      var ok=function(b){ done=true; clearTimeout(t); res(b); }, bad=function(e){ done=true; clearTimeout(t); rej(e||new Error('не декодируется')); };
      var p=ctx.decodeAudioData(ab,ok,bad); if(p&&p.then) p.then(ok,bad); });
  }).then(function(buf){
    var pk=0, ss=0, n=0;
    for(var c=0;c<buf.numberOfChannels;c++){ var d=buf.getChannelData(c); for(var i=0;i<d.length;i+=7){ var v=Math.abs(d[i]); if(v>pk) pk=v; ss+=v*v; n++; } }
    return {ok:pk>0.004, peak:pk, rms:Math.sqrt(ss/Math.max(1,n)), dur:buf.duration};
  }).catch(function(e){ return {ok:false,error:String(e&&e.message||e)}; });
}



/* проверка готового файла: кадры в разные моменты должны отличаться (если включены эффекты движения) */
function vMotionCheck(blob,dur){
  return new Promise(function(res){
    var v=document.createElement('video'), u=URL.createObjectURL(blob), done=false;
    function fin(o){ if(done) return; done=true; try{ URL.revokeObjectURL(u); }catch(e){} res(o); }
    setTimeout(function(){ fin({ok:true,unknown:true,diff:0,error:'таймаут'}); },20000);
    v.muted=true; v.playsInline=true; v.preload='auto'; v.src=u;
    var cv=document.createElement('canvas'); cv.width=64; cv.height=36; var x=cv.getContext('2d',{willReadFrequently:true});
    function grab(t){ return new Promise(function(r,j){ v.onseeked=function(){ try{ x.drawImage(v,0,0,64,36); r(x.getImageData(0,0,64,36).data); }catch(e){ j(e); } }; v.currentTime=t; }); }
    v.onerror=function(){ fin({ok:true,unknown:true,diff:0,error:'видео не открывается для проверки'}); };
    v.onloadedmetadata=function(){
      var t1=Math.max(0.3,dur*0.2), t2=Math.max(1,dur*0.65);
      grab(t1).then(function(a){ return grab(t2).then(function(b){
        var d=0,n=0; for(var i=0;i<a.length;i+=4){ d+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); n+=3; }
        var m=d/n; fin({ok:m>0.6,diff:m});
      }); }).catch(function(e){ fin({ok:true,unknown:true,diff:0,error:String(e&&e.message||e)}); });
    };
  });
}
function vMotionOn(){ return !!(VCFG.breath||VCFG.drift||VCFG.particles||VCFG.wave||VCFG.sway); }


function vAvcCandidates(w,h){ return (w*h<=921600)?['avc1.4d001f','avc1.64001f','avc1.42001f']:['avc1.4d0028','avc1.640028','avc1.42002a']; }
function vSupport(w,h,fps,kbps,av){
  var out={ok:false,video:null,audio:null,notes:[]};
  if(typeof VideoEncoder==='undefined'||typeof AudioEncoder==='undefined'||typeof VideoFrame==='undefined'||typeof AudioData==='undefined'){
    out.notes.push('В этом браузере нет кодировщика видео (WebCodecs). Нужен iOS 26 или новее / свежий Chrome.'); return Promise.resolve(out);
  }
  var cands=vAvcCandidates(w,h), i=0;
  function tryVideo(){
    if(i>=cands.length) return Promise.resolve(null);
    var base={codec:cands[i++],width:w,height:h,bitrate:kbps*1000,framerate:fps,latencyMode:'quality',bitrateMode:'variable'};
    var withAvc=Object.assign({avc:{format:'avc'}},base);
    return VideoEncoder.isConfigSupported(withAvc).then(function(r){ if(r&&r.supported) return withAvc; return VideoEncoder.isConfigSupported(base).then(function(r2){ return r2&&r2.supported?base:null; }); })
      .catch(function(){ return null; }).then(function(c){ return c||tryVideo(); });
  }
  return tryVideo().then(function(vc){
    out.video=vc; if(!vc) out.notes.push('Видео H.264 '+w+'×'+h+' на этом устройстве не кодируется.');
    var ac0={codec:'mp4a.40.2',sampleRate:44100,numberOfChannels:2,bitrate:128000}, ac=(av&&av.aac)?Object.assign({aac:av.aac},ac0):ac0;
    return AudioEncoder.isConfigSupported(ac).then(function(r){ if(r&&r.supported) return ac; if(ac!==ac0) return AudioEncoder.isConfigSupported(ac0).then(function(r0){ return r0&&r0.supported?ac0:null; }); return null; }).then(function(okc){
      if(okc) return okc;
      var oc={codec:'opus',sampleRate:44100,numberOfChannels:2,bitrate:128000};
      return AudioEncoder.isConfigSupported(oc).then(function(r2){ if(r2&&r2.supported){ out.notes.push('Звук AAC не поддерживается, будет Opus (YouTube обычно принимает, но это нужно проверить).'); return oc; } return null; });
    }).catch(function(){ return null; }).then(function(a){
      out.audio=a; if(!a) out.notes.push('Звук AAC и Opus в mp4 на этом устройстве не кодируется.');
      out.ok=!!(vc&&a); return out;
    });
  });
}

/* ----- MP3 без «целиком в память»: разбор кадров и декодирование кусками по минуте ----- */
var VBR1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0], VBR2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160,0];
var VSR1=[44100,48000,32000,0], VSR2=[22050,24000,16000,0], VSR25=[11025,12000,8000,0];
function vMp3Index(u8){
  var pos=0; if(u8[0]===0x49&&u8[1]===0x44&&u8[2]===0x33) pos=10+(((u8[6]&127)<<21)|((u8[7]&127)<<14)|((u8[8]&127)<<7)|(u8[9]&127));
  var frames=[], sr0=0, ch0=0, spf=0, info=false;
  while(pos+4<=u8.length){
    if(u8[pos]!==0xFF||(u8[pos+1]&0xE0)!==0xE0){ pos++; continue; }
    var ver=(u8[pos+1]>>3)&3, layer=(u8[pos+1]>>1)&3;
    if(ver===1||layer!==1){ pos++; continue; }
    var bi=(u8[pos+2]>>4)&15, si=(u8[pos+2]>>2)&3, pad=(u8[pos+2]>>1)&1;
    if(bi===0||bi===15||si===3){ pos++; continue; }
    var m1=ver===3, br=(m1?VBR1:VBR2)[bi]*1000, sr=(m1?VSR1:(ver===2?VSR2:VSR25))[si];
    var len=Math.floor((m1?144:72)*br/sr)+pad, ch=((u8[pos+3]>>6)&3)===3?1:2;
    if(pos+len>u8.length) break;
    if(!frames.length){
      var head=''; for(var k=4;k<48&&pos+k<u8.length;k++) head+=String.fromCharCode(u8[pos+k]);
      if(head.indexOf('Xing')>=0||head.indexOf('Info')>=0){ info=true; pos+=len; continue; }   // служебный кадр LAME — звука в нём нет
      sr0=sr; ch0=ch; spf=m1?1152:576;
    } else if(sr!==sr0){ pos++; continue; }
    frames.push({o:pos,len:len}); pos+=len;
  }
  return frames.length>50?{frames:frames,sr:sr0,ch:ch0,spf:spf,trim:info?1105:0}:null;
}
function vDecodeBuf(ab){
  var C=window.OfflineAudioContext||window.webkitOfflineAudioContext, ctx=new C(2,1,44100);
  return new Promise(function(res,rej){ var p=ctx.decodeAudioData(ab,res,rej); if(p&&p.then) p.then(res,rej); });
}
function vToI16(x,i0,dst,o,n){ for(var i=0;i<n;i++){ var v=x[i0+i]; dst[o+i]=v<-1?-32768:v>1?32767:(v<0?v*32768:v*32767); } }
function vDecodeMp3(u8,idx,progress){
  var fr=idx.frames, n=fr.length, spf=idx.spf, total=n*spf, L=new Int16Array(total), R=idx.ch>1?new Int16Array(total):null;
  var P=6, CH=Math.max(200,Math.round(60*idx.sr/spf));
  function chunk(a){
    if(a>=n) return Promise.resolve();
    var b=Math.min(n,a+CH), s=Math.max(0,a-P), last=fr[b-1], sl=u8.subarray(fr[s].o,last.o+last.len);
    var ab=sl.buffer.slice(sl.byteOffset,sl.byteOffset+sl.byteLength);
    return vDecodeBuf(ab).then(function(buf){
      var exp=(b-s)*spf; if(buf.length!==exp) throw new Error('mp3len '+buf.length+' != '+exp);
      var sk=(a-s)*spf, cnt=(b-a)*spf; vToI16(buf.getChannelData(0),sk,L,a*spf,cnt);
      if(R) vToI16(buf.getChannelData(buf.numberOfChannels>1?1:0),sk,R,a*spf,cnt);
      if(progress) progress(b/n); return chunk(b);
    });
  }
  return chunk(0).then(function(){ var tr=Math.min(idx.trim||0,total-1); return {L:L.subarray(tr),R:(R||L).subarray(tr),n:total-tr}; });
}
function vDecodeFull(blob){
  return blob.arrayBuffer().then(vDecodeBuf).then(function(buf){
    var n=buf.length, L=new Int16Array(n), R; vToI16(buf.getChannelData(0),0,L,0,n);
    if(buf.numberOfChannels>1){ R=new Int16Array(n); vToI16(buf.getChannelData(1),0,R,0,n); } else R=L;
    return {L:L,R:R,n:n};
  });
}
/* любой аудиофайл → {L,R,n} (Int16, 44100 Гц). MP3 читается кусками, остальное целиком. */
function vDecodeAny(blob,progress){
  return blob.arrayBuffer().then(function(ab){
    var u8=new Uint8Array(ab), idx=null;
    try{ idx=vMp3Index(u8); }catch(e){}
    if(idx&&idx.sr===44100){
      return vDecodeMp3(u8,idx,progress).catch(function(e){ console.warn('mp3 по кускам не вышло, читаю целиком:',e&&e.message); return vDecodeFull(blob); });
    }
    return vDecodeFull(blob);
  });
}

/* ===== состояние ===== */
var VVER = '15.12.2026 · версия 5';
var V = { media: [], scenes: [], caps: [], aud: { studio: null, file: false, vid: false, fileVol: 100, vidVol: 100, manual: 30, fileName: '', fileDur: 0, fileBlob: null },
  saveLib: true, frameMode: null, avIdx: null, prevSpeed: 1, playing: true, scrub: false, pt: 0,
  prevScene: null, prevKey: '', running: false, cancel: false, lastUrl: null, lastBlob: null, lastName: '' };
var VCFG = { fit: 'auto', xfade: 2,
  breath: true, breathPat: 'sin', breathSec: 10, breathAmp: 8, bIn: 4, bH1: 2, bOut: 6, bH2: 0, bright: 12,
  pulse: false, pulseBpm: 60, pulseAmp: 3,
  drift: true, sway: true, swayAmp: 40,
  glow: true, glowPower: 65, glowColor: 'warm',
  ripples: false, ripSec: 6, ripAmp: 40,
  particles: true, partCount: 50, wave: false, vignette: true, title: '', titleSec: 10 };
var VFMT = { size: '720', fps: 15, quality: 'normal' };
var VSIZES = {
  '720':  { w: 1280, h: 720,  name: 'YouTube 1280×720' },
  '1080': { w: 1920, h: 1080, name: 'YouTube Full HD 1920×1080' },
  'r916': { w: 1080, h: 1920, name: 'Reels / Stories / Pinterest 1080×1920 (9:16)' },
  'f45':  { w: 1080, h: 1350, name: 'Instagram, лента 1080×1350 (4:5)' },
  'sq':   { w: 1080, h: 1080, name: 'Квадрат 1080×1080' },
  'pin':  { w: 1000, h: 1500, name: 'Pinterest 1000×1500 (2:3)' },
  'v720': { w: 720,  h: 1280, name: 'Вертикальное 720×1280 (лёгкое)' }
};
var VQ = { eco: 500, normal: 900, high: 1800 };       // кбит/с на кадр 1280×720; для других размеров — по площади
var VPRESETS = {
  soft:   { breath: true, breathAmp: 4, bright: 5, sway: false, swayAmp: 25, glowPower: 40, partCount: 25, ripples: false, pulse: false },
  normal: { breath: true, breathAmp: 8, bright: 12, sway: true, swayAmp: 40, glowPower: 65, partCount: 50, ripples: false, pulse: false },
  strong: { breath: true, breathAmp: 16, bright: 35, sway: true, swayAmp: 75, glowPower: 90, partCount: 100, ripples: true, ripAmp: 45, pulse: false }
};
var VRHYTHMS = {
  smooth: { breath: true, breathPat: 'sin', breathSec: 10, pulse: false },
  r478:   { breath: true, breathPat: '478', breathAmp: 12, bright: 25, pulse: false },
  box:    { breath: true, breathPat: 'box', breathAmp: 12, bright: 25, pulse: false },
  coh:    { breath: true, breathPat: 'coh', breathAmp: 10, bright: 20, pulse: false },
  heart:  { breath: true, breathPat: 'sin', breathSec: 12, breathAmp: 4, pulse: true, pulseBpm: 60, pulseAmp: 5, glow: true, glowPower: 75 }
};
function vSize(){ return VSIZES[VFMT.size] || VSIZES['720']; }
function vKbps(){ var z=vSize(); return Math.round(VQ[VFMT.quality]*z.w*z.h/(1280*720)); }
function vSleep(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
function vParseT(s){ s=String(s).trim().replace(',','.'); if(s.indexOf(':')>=0){ var p=s.split(':').map(Number); return p.length===3?p[0]*3600+p[1]*60+p[2]:p[0]*60+p[1]; } var n=parseFloat(s); return isNaN(n)?0:n; }
var kvDel=function(k){ return tx('kv','readwrite',function(s){ s.delete(k); }); };
if(CATS.indexOf('Видео')<0) CATS.push('Видео');

/* ===== звук ===== */
function vStudioOn(){ return V.aud.studio==null ? segs.length>0 : !!V.aud.studio; }
function vVideoScenes(){ return V.scenes.filter(function(s){ return s.kind==='video'; }); }
function vDuration(){
  var d=0;
  if(vStudioOn()) d=Math.max(d,totals().total);
  if(V.aud.file&&V.aud.fileDur) d=Math.max(d,V.aud.fileDur);
  if(V.aud.vid) vVideoScenes().forEach(function(s){ d=Math.max(d,s.start+(s.dur||0)); });
  return d>0?d:Math.max(3,+V.aud.manual||30);
}
/* порции звука студии из движка */
var vPcmWait=null;
function vPcmGet(msg){ return new Promise(function(res){ vPcmWait=res; worker.postMessage(msg); }); }
function vStudioFeed(sid,len){
  var q=[], qn=0, done=false, off=0, sr=44100;
  function push(m){ if(m.L.length){ q.push({L:m.L,R:m.R}); qn+=m.L.length; } if(m.done) done=true; }
  function fill(n){ if(qn>=n||done) return Promise.resolve(); return vPcmGet({cmd:'pcmMore',sid:sid,sec:Math.max(2,Math.ceil((n-qn)/sr))}).then(function(m){ push(m); return fill(n); }); }
  return vPcmGet({cmd:'pcmStart',sid:sid,settings:Object.assign({},S),order:order(),from:0,len:len||0,first:2}).then(function(m){
    push(m);
    return { read:function(n){
      return fill(n).then(function(){
        var L=new Float32Array(n), R=new Float32Array(n), o=0;
        while(o<n&&q.length){ var c=q[0], take=Math.min(n-o,c.L.length-off); L.set(c.L.subarray(off,off+take),o); R.set(c.R.subarray(off,off+take),o); o+=take; off+=take; qn-=take; if(off>=c.L.length){ q.shift(); off=0; } }
        return {L:L,R:R};
      });
    } };
  });
}
/* общий план звука: студия + готовый файл + звук из видео, смешанные по времени */
function vAudioPlan(dur,sid,lenLimit,onStatus){
  var sr=44100, srcs=[], tasks=[], studio=null;
  if(V.aud.file&&V.aud.fileBlob){
    tasks.push(vDecodeAny(V.aud.fileBlob,function(p){ if(onStatus) onStatus('Читаю аудиофайл… '+Math.round(p*100)+'%'); }).then(function(b){ srcs.push({b:b,off:0,vol:V.aud.fileVol/100,end:b.n}); }));
  }
  if(V.aud.vid){
    var vs=vVideoScenes().sort(function(a,b){return a.start-b.start;});
    vs.forEach(function(s,i){
      var nxt=null; V.scenes.slice().sort(function(a,b){return a.start-b.start;}).some(function(x){ if(x.start>s.start){ nxt=x; return true; } return false; });
      var endS=nxt?Math.round((nxt.start-s.start+(VCFG.xfade||2))*sr):1e12;
      tasks.push(vDecodeFull(s.blob).then(function(b){ srcs.push({b:b,off:Math.round(s.start*sr),vol:V.aud.vidVol/100,end:Math.min(b.n,endS)}); }).catch(function(){}));
    });
  }
  return Promise.all(tasks).then(function(){
    return vStudioOn() ? vStudioFeed(sid,lenLimit) : null;
  }).then(function(st){
    studio=st;
    return {
      read:function(pos,n){
        var p=studio?studio.read(n):Promise.resolve({L:new Float32Array(n),R:new Float32Array(n)});
        return p.then(function(m){
          var L=m.L, R=m.R;
          srcs.forEach(function(s){
            var a=pos-s.off, b=a+n; if(b<=0||a>=s.end) return;
            var i0=Math.max(0,a), i1=Math.min(s.end,b);
            for(var i=i0;i<i1;i++){ var o=i-a; L[o]+=s.b.L[i]/32768*s.vol; R[o]+=s.b.R[i]/32768*s.vol; }
          });
          for(var k=0;k<n;k++){ var l=L[k], r=R[k];
            if(l>0.95||l<-0.95) L[k]=(l<0?-1:1)*(0.95+0.05*Math.tanh((Math.abs(l)-0.95)/0.05));
            if(r>0.95||r<-0.95) R[k]=(r<0?-1:1)*(0.95+0.05*Math.tanh((Math.abs(r)-0.95)/0.05)); }
          return {L:L,R:R};
        });
      },
      close:function(){ try{ worker.postMessage({cmd:'pcmStop'}); }catch(e){} }
    };
  });
}

/* ===== проверка устройства ===== */
function vDiag(){
  var z=vSize(), box=$('#vDiag'); box.classList.remove('hidden'); box.textContent='Проверяю…';
  vSupport(z.w,z.h,VFMT.fps,vKbps()).then(function(s){
    var L=[];
    L.push((s.video?'✓':'✗')+' Видео H.264 '+z.w+'×'+z.h+', '+VFMT.fps+' кадров/с'+(s.video?' ('+s.video.codec+')':''));
    L.push((s.audio?'✓':'✗')+' Звук '+(s.audio?(s.audio.codec==='opus'?'Opus':'AAC'):'—'));
    L.push((navigator.wakeLock?'✓':'✗')+' Экран не гаснет во время сборки');
    L.push((navigator.canShare?'✓':'✗')+' Меню «Поделиться» (сохранить в Фото)');
    var el=document.createElement('div'); el.innerHTML=L.map(esc).join('<br>')+(s.notes.length?'<br><br>'+s.notes.map(esc).join('<br>'):'')+'<br><br><b>'+(s.ok?'Устройство готово к сборке видео.':'Сборка видео здесь невозможна — напишите мне, подберём запасной вариант.')+'</b>';
    box.innerHTML=''; box.appendChild(el);
  });
}

/* ===== картинки и видео ===== */
function vLoadImage(blob){
  return new Promise(function(res,rej){
    var u=URL.createObjectURL(blob), im=new Image();
    im.onload=function(){ var go=function(){ res(im); }; if(im.decode) im.decode().then(go,go); else go(); };
    im.onerror=function(){ URL.revokeObjectURL(u); rej(new Error('Не удалось открыть картинку')); };
    im.src=u; im._url=u;
  });
}
function vLoadVideo(blob){
  return new Promise(function(res,rej){
    var u=URL.createObjectURL(blob), v=document.createElement('video'), done=false;
    v.muted=true; v.defaultMuted=true; v.playsInline=true; v.setAttribute('playsinline',''); v.preload='auto'; v.loop=true;
    function fin(ok){ if(done) return; done=true; clearTimeout(tm); if(ok) res(v); else { URL.revokeObjectURL(u); rej(new Error('Не удалось открыть видео (формат не поддерживается этим телефоном)')); } }
    var tm=setTimeout(function(){ fin(false); },25000);
    v.onloadedmetadata=function(){ var go=function(){ fin(true); }; v.addEventListener('seeked',go,{once:true}); try{ v.currentTime=Math.min(0.1,(v.duration||1)/2); }catch(e){ go(); } setTimeout(go,3000); };
    v.onerror=function(){ fin(false); };
    v.src=u; v._url=u;
  });
}
function vIsVideo(f){ return /^video\//.test(f.type)||/\.(mp4|mov|m4v|webm)$/i.test(f.name||''); }
function vThumb(el,kind){
  var c=document.createElement('canvas'); c.width=112; c.height=75; var x=c.getContext('2d'); x.fillStyle='#222'; x.fillRect(0,0,112,75);
  try{
    var iw=kind==='video'?el.videoWidth:(el.naturalWidth||el.width), ih=kind==='video'?el.videoHeight:(el.naturalHeight||el.height), s=Math.max(112/iw,75/ih);
    x.drawImage(el,(112-iw*s)/2,(75-ih*s)/2,iw*s,ih*s);
  }catch(e){}
  return c.toDataURL('image/jpeg',0.6);
}
function vFmtT(t){ t=Math.round(Math.max(0,t)*10)/10; var m=Math.floor(t/60), s=t-m*60, str=(Number.isInteger(s)?String(s):s.toFixed(1)); if(s<10) str='0'+str; return m+':'+str; }

/* --- коллекция: всё, что вы добавляете, сохраняется на устройстве и доступно для новых роликов --- */
function vSaveMedia(){ return kvSet('vmedia',V.media); }
function vMediaAdd(file){
  var isVid=vIsVideo(file);
  return (isVid?vLoadVideo(file):vLoadImage(file)).then(function(el){
    var kind=isVid?'video':'image', meta=V.media.find(function(m){ return m.name===file.name&&m.size===file.size; });
    if(!meta){ meta={id:uid(),kind:kind,name:file.name,size:file.size,dur:isVid?(el.duration||0):0,thumb:vThumb(el,kind),created:Date.now()}; V.media.push(meta); kvSet('vm:'+meta.id,file); vSaveMedia(); }
    return {meta:meta,el:el,blob:file};
  });
}
function vSceneFrom(meta,el,blob,start){
  return { id:uid(), mid:meta.id, kind:meta.kind, name:meta.name, blob:blob, el:el, dur:meta.kind==='video'?(el.duration||meta.dur||0):0, start:start||0, mode:'loop', thumb:meta.thumb };
}
function vNextStart(){
  var last=V.scenes.length?V.scenes.slice().sort(function(a,b){return a.start-b.start;})[V.scenes.length-1]:null;
  return last?Math.round((last.start+Math.max(8,last.dur&&last.dur<60?last.dur:10))*10)/10:0;
}
function vAddFiles(files,toRoller){
  var list=Array.prototype.slice.call(files), p=Promise.resolve();
  list.forEach(function(f){
    p=p.then(function(){
      return vMediaAdd(f).then(function(r){ if(toRoller) V.scenes.push(vSceneFrom(r.meta,r.el,r.blob,vNextStart())); }).catch(function(e){ toast(f.name+': '+e.message); });
    });
  });
  return p.then(function(){ V.prevScene=null; vRenderScenes(); vRenderMedia(); vSave(); vEstimate(); vStartPrev(); });
}
function vAddFromMedia(id){
  var meta=V.media.find(function(m){return m.id===id;}); if(!meta) return;
  kvGet('vm:'+id).then(function(b){
    if(!b){ toast('Файл не найден в коллекции'); return; }
    return (meta.kind==='video'?vLoadVideo(b):vLoadImage(b)).then(function(el){
      V.scenes.push(vSceneFrom(meta,el,b,vNextStart())); V.prevScene=null; vRenderScenes(); vSave(); vEstimate(); vStartPrev(); toast('Добавлено в ролик: '+meta.name);
    });
  }).catch(function(e){ toast(e.message); });
}
function vRenderMedia(){
  var box=$('#vMedia'), tot=V.media.reduce(function(a,m){return a+m.size;},0);
  $('#vMediaCount').textContent=V.media.length?V.media.length+' шт. · '+(tot/1048576).toFixed(0)+' МБ':'';
  box.innerHTML=V.media.length?V.media.slice().sort(function(a,b){return b.created-a.created;}).map(function(m){
    return '<div class="mcell" data-mid="'+m.id+'" style="width:calc(50% - 5px);background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px">'+
      '<img alt="" src="'+m.thumb+'" style="width:100%;height:74px;object-fit:cover;border-radius:8px;background:#222">'+
      '<div class="small" style="margin-top:4px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(m.kind==='video'?'🎞 ':'🖼 ')+esc(m.name)+'</div>'+
      '<div class="small muted">'+(m.kind==='video'?fmt(m.dur)+' · ':'')+(m.size/1048576).toFixed(1)+' МБ</div>'+
      '<div class="row" style="gap:6px;margin-top:6px"><button class="mini mAdd">＋ В ролик</button><button class="mini ghost danger mDel">✕</button></div></div>';
  }).join(''):'<p class="muted small" style="margin:8px 0 0;width:100%">Коллекция пуста. Всё, что вы добавите в ролик, сохранится здесь, и можно будет использовать снова.</p>';
}
function vMediaEvents(){
  $('#vMedia').addEventListener('click',function(e){
    var cell=e.target.closest('.mcell'); if(!cell) return; var id=cell.dataset.mid;
    if(e.target.closest('.mAdd')) return vAddFromMedia(id);
    var d=e.target.closest('.mDel'); if(!d) return;
    if(!d.dataset.arm){ d.dataset.arm='1'; d.textContent='Удалить?'; setTimeout(function(){ if(d.isConnected){ delete d.dataset.arm; d.textContent='✕'; } },3500); return; }
    V.scenes=V.scenes.filter(function(s){ if(s.mid===id){ try{ if(s.el&&s.el._url) URL.revokeObjectURL(s.el._url); }catch(x){} return false; } return true; });
    V.media=V.media.filter(function(m){return m.id!==id;}); kvDel('vm:'+id); vSaveMedia();
    V.prevScene=null; setTimeout(function(){ vRenderScenes(); vRenderMedia(); },0); vSave(); vEstimate(); toast('Удалено из коллекции');
  });
  $('#vMediaPick').onclick=function(){ $('#vMediaIn').click(); };
  $('#vMediaIn').onchange=function(){ var fl=this.files; if(!fl||!fl.length) return; var a=Array.prototype.slice.call(fl); this.value=''; vAddFiles(a,false).then(function(){ toast('Сохранено в коллекции'); }); };
}
function vSegStarts(){ var t=S.intro, out=[]; segs.forEach(function(g,k){ out.push({k:k,name:g.name||('Фрагмент '+(k+1)),start:t}); t+=g.dur+(+g.pause||0); }); return out; }
function vRenderScenes(){
  var starts=vSegStarts(), box=$('#vScenes');
  V.scenes.sort(function(a,b){ return a.start-b.start; });
  if(V.scenes.length) V.scenes[0].start=0;
  var modes=[['loop','🔁 зациклить'],['pingpong','↔ туда-обратно'],['once','▶ один раз']];
  box.innerHTML=V.scenes.length?V.scenes.map(function(s,i){
    return '<div class="item" data-sid="'+s.id+'" style="margin-top:8px;padding:10px"><div class="row" style="flex-wrap:nowrap;gap:10px;align-items:flex-start">'+
      '<img alt="" src="'+s.thumb+'" style="width:84px;height:56px;object-fit:cover;border-radius:8px;flex:none;background:#222">'+
      '<div style="flex:1;min-width:0"><div class="small" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(s.kind==='video'?'🎞 ':'🖼 ')+esc(s.name)+(s.kind==='video'?' · '+fmt(s.dur):'')+'</div>'+
      '<div class="row" style="gap:6px;margin-top:6px"><span class="small muted">с</span><input type="text" class="vsStart" value="'+vFmtT(s.start)+'" inputmode="numeric" style="width:78px;padding:6px 8px"'+(i===0?' disabled':'')+'>'+
      (starts.length&&i>0?'<select class="vsSeg" style="width:auto;max-width:150px;padding:6px 8px"><option value="">к фрагменту…</option>'+starts.map(function(g){ return '<option value="'+g.start+'">'+(g.k+1)+'. '+esc(String(g.name).slice(0,18))+' · '+fmt(g.start)+'</option>'; }).join('')+'</select>':'')+
      '<button class="mini ghost danger vsDel">✕</button></div>'+
      (s.kind==='video'?'<div class="row" style="gap:6px;margin-top:6px"><span class="small muted">Видео короче сцены:</span><select class="vsMode" style="width:auto;padding:6px 8px">'+modes.map(function(m){ return '<option value="'+m[0]+'"'+((s.mode||'loop')===m[0]?' selected':'')+'>'+m[1]+'</option>'; }).join('')+'</select></div>':'')+
      '</div></div></div>';
  }).join(''):'<p class="muted small" style="margin:8px 0 0">Добавьте хотя бы одну картинку или видео.</p>';
  $('#vSceneTools').classList.toggle('hidden',V.scenes.length<2);
}
function vSceneEvents(){
  var box=$('#vScenes');
  box.addEventListener('change',function(e){
    var card=e.target.closest('.item'); if(!card) return; var s=V.scenes.find(function(x){return x.id===card.dataset.sid;}); if(!s) return;
    if(e.target.classList.contains('vsStart')) s.start=Math.max(0,vParseT(e.target.value));
    else if(e.target.classList.contains('vsSeg')){ if(!e.target.value) return; s.start=Math.round(+e.target.value*10)/10; }
    else if(e.target.classList.contains('vsMode')){ s.mode=e.target.value; if(s.el&&!s.el.paused) s.el.pause(); }
    else return;
    V.prevScene=null; setTimeout(vRenderScenes,0); vSave(); vEstimate();
  });
  box.addEventListener('click',function(e){
    var b=e.target.closest('.vsDel'); if(!b) return; var card=b.closest('.item'), i=V.scenes.findIndex(function(x){return x.id===card.dataset.sid;}); if(i<0) return;
    var s=V.scenes[i]; try{ if(s.el&&s.el._url) URL.revokeObjectURL(s.el._url); }catch(x){} V.scenes.splice(i,1);
    V.prevScene=null; setTimeout(vRenderScenes,0); vSave(); vEstimate();
  });
  $('#vSpread').onclick=function(){ var n=V.scenes.length, d=vDuration(); V.scenes.forEach(function(s,i){ s.start=Math.round(i*d/n*10)/10; }); V.prevScene=null; setTimeout(vRenderScenes,0); vSave(); toast('Сцены распределены равномерно'); };
}

/* ===== подписи: шрифт, размер, стиль как в соцсетях ===== */
var VCAPPRESETS = {
  classic:    { font:'sans',       style:'shadow',  size:5.6, color:'#ffffff', bg:'#000000', anim:'fade',       upper:false, align:'center' },
  plate:      { font:'sans',       style:'plate',   size:5.2, color:'#ffffff', bg:'#000000', anim:'fade',       upper:false, align:'center' },
  marker:     { font:'montserrat', style:'marker',  size:5.2, color:'#111111', bg:'#ffe36b', anim:'pop',        upper:false, align:'center' },
  outline:    { font:'oswald',     style:'outline', size:7.5, color:'#ffffff', bg:'#000000', anim:'pop',        upper:true,  align:'center' },
  neon:       { font:'comfortaa',  style:'neon',    size:6.0, color:'#ffffff', bg:'#ff3da6', anim:'fade',       upper:false, align:'center' },
  typewriter: { font:'typewriter', style:'shadow',  size:4.8, color:'#ffffff', bg:'#000000', anim:'typewriter', upper:false, align:'left' },
  script:     { font:'marck',      style:'shadow',  size:8.5, color:'#fff6e8', bg:'#000000', anim:'slide',      upper:false, align:'center' },
  elegant:    { font:'playfair',   style:'shadow',  size:5.6, color:'#fff6e8', bg:'#000000', anim:'fade',       upper:false, align:'center' }
};
V.capDef=Object.assign({},VCAPPRESETS.plate);
var VCAPKEYS=['font','style','size','color','bg','anim','upper','align'];
function vFontsLink(){
  if(document.getElementById('vFontsLink')) return;
  var l=document.createElement('link'); l.id='vFontsLink'; l.rel='stylesheet';
  l.href='https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700&family=Oswald:wght@500;600&family=Playfair+Display:wght@600;700&family=Yeseva+One&family=Lobster&family=Pacifico&family=Marck+Script&family=Caveat:wght@600;700&family=Amatic+SC:wght@700&family=Comfortaa:wght@600;700&display=swap';
  document.head.appendChild(l);
}
function vEnsureFonts(keys){
  if(!document.fonts||!document.fonts.load) return Promise.resolve();
  var F=VScene.fonts, uniq={}; (keys||[]).forEach(function(k){ uniq[k]=1; });
  return Promise.all(Object.keys(uniq).map(function(k){
    var f=F[k]; if(!f||!f.gf) return null;
    return Promise.race([document.fonts.load(f.w+' 48px '+f.css.split(',')[0],'Аaя Abc').catch(function(){}), vSleep(4000)]);
  }));
}
function vCapKeys(){ return V.caps.map(function(c){ return c.font||'sans'; }); }
function vNewCap(start,end){
  var t=Object.assign({id:uid(),text:'',start:start,end:end,y:(vSize().h>vSize().w?76:84)},V.capDef);
  return t;
}
function vRenderCaps(){
  var box=$('#vCaps'), F=VScene.fonts;
  function opt(list,val){ return list.map(function(o){ return '<option value="'+o[0]+'"'+(String(o[0])===String(val)?' selected':'')+'>'+o[1]+'</option>'; }).join(''); }
  var fontOpts=Object.keys(F).map(function(k){ return [k,F[k].n]; });
  var styleOpts=[['shadow','Классика с тенью'],['plate','Тёмная плашка'],['marker','Маркер (цветной фон)'],['outline','Контур'],['neon','Неон']];
  var animOpts=[['fade','Плавное появление'],['slide','Выезд снизу'],['pop','Всплытие'],['typewriter','Печатается по буквам'],['none','Без анимации']];
  var alignOpts=[['center','По центру'],['left','Слева'],['right','Справа']];
  box.innerHTML=V.caps.length?V.caps.map(function(c){
    var y=c.y!=null?c.y:84, sz=typeof c.size==='number'?c.size:5.6;
    return '<div class="item" data-cid="'+c.id+'" style="margin-top:8px;padding:10px"><textarea class="vcText" rows="2" style="min-height:56px" placeholder="Текст подписи">'+esc(c.text)+'</textarea>'+
      '<div class="row" style="gap:6px;margin-top:6px"><span class="small muted">с</span><input type="text" class="vcS" value="'+vFmtT(c.start)+'" inputmode="numeric" style="width:76px;padding:6px 8px"><span class="small muted">до</span><input type="text" class="vcE" value="'+vFmtT(c.end)+'" inputmode="numeric" style="width:76px;padding:6px 8px"><button class="mini vcSee">👁 Показать</button><button class="mini ghost danger vcDel">✕</button></div>'+
      '<div class="sl" style="margin-top:6px"><label>Высота</label><input type="range" class="vcY" min="5" max="95" step="1" value="'+y+'"><span class="v">'+y+'</span></div>'+
      '<details style="margin-top:6px"><summary class="small" style="cursor:pointer;font-weight:700">🎨 Шрифт и оформление</summary>'+
      '<div class="grid2" style="margin-top:8px"><div><label class="f">Шрифт</label><select class="vcFont">'+opt(fontOpts,c.font||'sans')+'</select></div><div><label class="f">Стиль</label><select class="vcStyle">'+opt(styleOpts,c.style==='yellow'?'shadow':(c.style||'shadow'))+'</select></div></div>'+
      '<div class="sl" style="margin-top:6px"><label>Размер</label><input type="range" class="vcSize" min="3" max="12" step="0.2" value="'+sz+'"><span class="v">'+sz+'</span></div>'+
      '<div class="row" style="gap:10px;margin-top:6px"><label class="small muted">Цвет текста <input type="color" class="vcColor" value="'+(c.color||'#ffffff')+'" style="width:44px;height:30px;padding:0;border:none;background:none"></label>'+
      '<label class="small muted">Цвет фона / свечения <input type="color" class="vcBg" value="'+(c.bg||'#000000')+'" style="width:44px;height:30px;padding:0;border:none;background:none"></label></div>'+
      '<div class="grid2" style="margin-top:6px"><div><label class="f">Выравнивание</label><select class="vcAlign">'+opt(alignOpts,c.align||'center')+'</select></div><div><label class="f">Анимация</label><select class="vcAnim">'+opt(animOpts,c.anim||'fade')+'</select></div></div>'+
      '<label class="chk" style="margin-top:6px"><input type="checkbox" class="vcUpper"'+(c.upper?' checked':'')+'> <span>ЗАГЛАВНЫМИ БУКВАМИ</span></label>'+
      '<button class="mini vcAll" style="margin-top:6px">Применить это оформление ко всем подписям</button></details></div>';
  }).join(''):'<p class="muted small" style="margin:8px 0 0">Подписей пока нет.</p>';
}
function vCapEvents(){
  var box=$('#vCaps');
  function cap(e){ var card=e.target.closest('.item'); return card?V.caps.find(function(c){return c.id===card.dataset.cid;}):null; }
  function remember(c){ VCAPKEYS.forEach(function(k){ V.capDef[k]=c[k]; }); }
  box.addEventListener('input',function(e){
    var c=cap(e); if(!c) return; var t=e.target, card=t.closest('.item');
    if(t.classList.contains('vcText')){ c.text=t.value; }
    else if(t.classList.contains('vcY')){ c.y=+t.value; t.parentNode.querySelector('.v').textContent=t.value; }
    else if(t.classList.contains('vcSize')){ c.size=+t.value; t.parentNode.querySelector('.v').textContent=t.value; remember(c); }
    else if(t.classList.contains('vcColor')){ c.color=t.value; remember(c); }
    else if(t.classList.contains('vcBg')){ c.bg=t.value; remember(c); }
    else return;
    vSave();
  });
  box.addEventListener('change',function(e){
    var c=cap(e); if(!c) return; var t=e.target;
    if(t.classList.contains('vcS')){ c.start=vParseT(t.value); if(c.end<=c.start) c.end=c.start+3; setTimeout(vRenderCaps,0); }
    else if(t.classList.contains('vcE')){ c.end=vParseT(t.value); if(c.end<=c.start) c.end=c.start+3; setTimeout(vRenderCaps,0); }
    else if(t.classList.contains('vcFont')){ c.font=t.value; remember(c); vEnsureFonts([c.font]); }
    else if(t.classList.contains('vcStyle')){ c.style=t.value; if(c.style==='marker'&&c.color==='#ffffff'){ c.color='#111111'; c.bg='#ffe36b'; } if(c.style==='neon'&&c.bg==='#000000') c.bg='#ff3da6'; remember(c); setTimeout(vRenderCaps,0); }
    else if(t.classList.contains('vcAlign')){ c.align=t.value; remember(c); }
    else if(t.classList.contains('vcAnim')){ c.anim=t.value; remember(c); }
    else if(t.classList.contains('vcUpper')){ c.upper=t.checked; remember(c); }
    else return;
    vSave();
  });
  box.addEventListener('click',function(e){
    var c=cap(e); if(!c) return;
    if(e.target.closest('.vcDel')){ V.caps=V.caps.filter(function(x){return x!==c;}); setTimeout(vRenderCaps,0); vSave(); }
    else if(e.target.closest('.vcSee')){ V.pt=c.start+Math.min(1.5,(c.end-c.start)/2); V.playing=false; V.scrub=false; $('#vPlay').textContent='▶ Играть'; vEnsureFonts([c.font||'sans']); vStartPrev(); $('#vPrev').scrollIntoView({behavior:'smooth',block:'center'}); }
    else if(e.target.closest('.vcAll')){ V.caps.forEach(function(x){ VCAPKEYS.forEach(function(k){ x[k]=c[k]; }); }); remember(c); setTimeout(vRenderCaps,0); vSave(); toast('Оформление применено ко всем подписям'); }
  });
  document.querySelectorAll('[data-vcpreset]').forEach(function(b){ b.onclick=function(){
    var pr=VCAPPRESETS[b.dataset.vcpreset]; Object.assign(V.capDef,pr);
    V.caps.forEach(function(x){ Object.assign(x,pr); });
    vEnsureFonts([pr.font]); setTimeout(vRenderCaps,0); vSave(); toast(V.caps.length?'Стиль применён ко всем подписям':'Стиль выбран для новых подписей');
  }; });
  $('#vcAdd').onclick=function(){ var t=Math.round(V.pt*10)/10; V.caps.push(vNewCap(t,t+4)); vEnsureFonts([V.capDef.font]); setTimeout(vRenderCaps,0); vSave(); };
  $('#vcSplit').onclick=function(){
    var txt=$('#vcAuto').value.trim(); if(!txt){ toast('Вставьте текст для подписей'); return; }
    var from=vParseT($('#vcFrom').value||'0'), to=vParseT($('#vcTo').value||'0')||vDuration();
    if(to<=from){ toast('Конец должен быть позже начала'); return; }
    var parts=txt.indexOf('\n')>=0?txt.split(/\n+/):(txt.match(/[^.!?…]+[.!?…]*/g)||[txt]);
    parts=parts.map(function(p){return p.trim();}).filter(Boolean);
    var tot=parts.reduce(function(a,p){return a+p.length+8;},0), t=from;
    parts.forEach(function(p){ var d=(p.length+8)/tot*(to-from), c=vNewCap(Math.round(t*10)/10,Math.round((t+d-0.1)*10)/10); c.text=p; V.caps.push(c); t+=d; });
    $('#vcAuto').value=''; vEnsureFonts([V.capDef.font]); setTimeout(vRenderCaps,0); vSave(); toast('Добавлено подписей: '+parts.length);
  };
}

/* ===== превью ===== */
function vSceneList(){ return V.scenes.map(function(s){ return {src:s.el,kind:s.kind,start:s.start,dur:s.dur,mode:s.mode||'loop'}; }); }
function vPrevKey(){ var z=vSize(); return JSON.stringify([z.w,z.h,VCFG.fit,VCFG.vignette,VCFG.title,VCFG.xfade,V.scenes.map(function(s){return s.id+':'+s.start;})]); }
function vPrevScene(){
  var k=vPrevKey(); if(V.prevScene&&V.prevKey===k) return V.prevScene;
  var z=vSize(), pw=z.w>z.h?640:(z.w===z.h?480:360), ph=Math.round(pw*z.h/z.w), cv=$('#vPrev');
  cv.width=pw; cv.height=ph; cv.style.aspectRatio=z.w+'/'+z.h; cv.style.maxWidth=(z.w>z.h?'100%':'360px');
  if(V.prevScene) V.prevScene.pauseAll();
  var sc=VScene.make(pw,ph,VCFG); sc.setScenes(vSceneList(),VCFG.xfade); sc.setCapsGetter(function(){ return V.caps; });
  V.prevScene=sc; V.prevKey=k; return sc;
}
var vRaf=0, vLast=0, vPrevBusy=false;
function vPrevLoop(ts){
  vRaf=0;
  if(!$('#p-video').classList.contains('on')){ vLast=0; if(V.prevScene) V.prevScene.pauseAll(); return; }
  var dt=vLast?Math.min(0.2,(ts-vLast)/1000):0; vLast=ts;
  var D=vDuration(); if(V.playing&&!V.scrub&&!vPrevBusy) V.pt+=dt*V.prevSpeed; if(V.pt>D) V.pt=0;
  if(V.scenes.length){
    var sc=vPrevScene(), cv=$('#vPrev');
    if(!vPrevBusy){
      var live=V.playing&&!V.scrub&&V.prevSpeed===1, p=sc.prepare(V.pt,live);
      var paint=function(){
        var t=V.pt, lv=0.35+0.25*Math.sin(t*0.9)+0.1*Math.sin(t*2.3);
        sc.draw(cv.getContext('2d'),t,lv);
        var ph=sc.breath(t), el=$('#vBreath'); if(el) el.textContent=(VCFG.breath||VCFG.pulse)?(VCFG.breath?ph.ph:'♥'):'';
        $('#vTime').textContent=fmt(t)+' / '+fmt(D);
        if(!V.scrub){ var sk=$('#vSeek'); sk.max=Math.max(1,Math.round(D*10)/10); sk.value=t; }
      };
      if(p){ vPrevBusy=true; p.then(function(){ vPrevBusy=false; paint(); }); } else paint();
    }
  }
  vRaf=requestAnimationFrame(vPrevLoop);
}
function vStartPrev(){ if(!vRaf){ vLast=0; vRaf=requestAnimationFrame(vPrevLoop); } }

/* ===== сохранение настроек ===== */
function vSave(){ clearTimeout(vSave.t); vSave.t=setTimeout(function(){
  kvSet('video',{ v:4, title:($('#vTitle')||{}).value||'', cfg:VCFG, fmt:VFMT, avIdx:V.avIdx==null?null:V.avIdx, frameMode:V.frameMode, saveLib:V.saveLib, capDef:V.capDef,
    aud:{ studio:V.aud.studio, file:V.aud.file, vid:V.aud.vid, fileVol:V.aud.fileVol, vidVol:V.aud.vidVol, manual:V.aud.manual, fileName:V.aud.fileName, fileDur:V.aud.fileDur },
    scenes:V.scenes.map(function(s){ return {id:s.id,mid:s.mid,kind:s.kind,name:s.name,start:s.start,mode:s.mode||'loop',thumb:s.thumb}; }), caps:V.caps });
},400); }
function vEstimate(){
  var d=vDuration(); $('#vDur').textContent=fmt(d);
  var mb=(vKbps()+128)*d/8/1024;
  $('#vEst').textContent='Размер готового файла ≈ '+(mb<10?mb.toFixed(1):Math.round(mb))+' МБ · '+vSize().name+', '+VFMT.fps+' кадров/с';
  var sk=$('#vSeek'); if(sk) sk.max=Math.max(1,Math.round(d*10)/10);
}

/* ===== сборка ===== */
function vBuild(opt){
  var z=vSize(), W=z.w, H=z.h, fps=VFMT.fps, kbps=vKbps(), sid=uid(), t0=Date.now();
  var full=vDuration(), dur=opt.len?Math.min(opt.len,full):full, F=Math.max(1,Math.ceil(dur*fps)), sr=44100, N=Math.round(dur*sr);
  var av=opt.variant||VAV[0], ast={}, state={err:null,venc:null,aenc:null}, plan=null, scene=null;
  function fail(e){ if(!state.err) state.err=e; }
  function cleanup(){ try{ if(plan) plan.close(); }catch(e){} try{ worker.postMessage({cmd:'pcmStop'}); }catch(e){} try{ if(scene) scene.pauseAll(); }catch(e){} try{ if(state.venc&&state.venc.state!=='closed') state.venc.close(); }catch(e){} try{ if(state.aenc&&state.aenc.state!=='closed') state.aenc.close(); }catch(e){} }
  return vEnsureFonts(vCapKeys()).then(function(){ return vSupport(W,H,fps,kbps,av); }).then(function(sup){
    if(!sup.ok) throw new Error(sup.notes.join(' ')||'Устройство не поддерживает сборку видео');
    var target=new Mp4Muxer.ArrayBufferTarget();
    var muxer=new Mp4Muxer.Muxer({target:target,video:{codec:'avc',width:W,height:H,frameRate:fps},audio:{codec:sup.audio.codec==='opus'?'opus':'aac',numberOfChannels:2,sampleRate:44100},fastStart:false,firstTimestampBehavior:'offset'});
    var venc=new VideoEncoder({output:function(c,m){ try{ muxer.addVideoChunk(c,m); }catch(e){ fail(e); } },error:fail});
    venc.configure(sup.video); state.venc=venc;
    var isAac=sup.audio.codec!=='opus';
    var aenc=new AudioEncoder({output:function(c,m){ try{ if(isAac){ var x=vAacFix(c,m,44100,2,ast); muxer.addAudioChunk(x.chunk,x.meta); } else { ast.chunks=(ast.chunks||0)+1; muxer.addAudioChunk(c,m); } }catch(e){ fail(e); } },error:fail});
    aenc.configure(sup.audio); state.aenc=aenc;

    scene=VScene.make(W,H,VCFG); scene.setScenes(vSceneList(),VCFG.xfade); scene.setCapsGetter(function(){ return V.caps; });
    var cv=document.createElement('canvas'); cv.width=W; cv.height=H; var ctx=cv.getContext('2d',{willReadFrequently:opt.frameMode==='rgba'});
    var f=0, lvS=0, env=[], pos=0;
    function pump(){ if(state.err) throw state.err; if(V.cancel) throw new Error('cancel'); }
    function renderOne(){
      var e=env[f]==null?0:env[f], tg=Math.min(1,e*5.5); lvS+=(tg-lvS)*(tg>lvS?0.5:0.12);
      scene.draw(ctx,f/fps,lvS);
      var fts=Math.round(f*1e6/fps), fdu=Math.round(1e6/fps), fr;
      if(opt.frameMode==='rgba'){ var id=ctx.getImageData(0,0,W,H); fr=new VideoFrame(id.data,{format:'RGBA',codedWidth:W,codedHeight:H,timestamp:fts,duration:fdu}); }
      else fr=new VideoFrame(cv,{timestamp:fts,duration:fdu});
      venc.encode(fr,{keyFrame:(f%(fps*2))===0}); fr.close(); f++;
    }
    function drawFrames(upTo){
      return new Promise(function(res,rej){
        (function loop(){
          try{
            var guard=0;
            while(f<upTo&&f<F){
              pump();
              var p=scene.prepare(f/fps,false);
              if(p){ p.then(function(){ try{ renderOne(); }catch(e){ return rej(e); } loop(); }).catch(rej); return; }
              renderOne(); guard++;
              if(venc.encodeQueueSize>8||guard>=30){ setTimeout(loop,venc.encodeQueueSize>8?15:0); return; }
            }
            res();
          }catch(e){ rej(e); }
        })();
      });
    }
    function step(){
      if(pos>=N) return drawFrames(F);
      pump();
      var n=Math.min(2*sr,N-pos);
      return plan.read(pos,n).then(function(m){
        var ad=vMakeAudioData(av,m.L,m.R,Math.round(pos/sr*1e6),sr); aenc.encode(ad); ad.close();
        var fs=Math.ceil(pos*fps/sr), fe=Math.ceil((pos+n)*fps/sr), win=Math.round(sr/fps);
        for(var k=fs;k<fe;k++){ var a=Math.max(0,Math.round(k*sr/fps)-pos), b=Math.min(n,a+win), s=0; for(var q=a;q<b;q++){ var v=(m.L[q]+m.R[q])*0.5; s+=v*v; } env[k]=b>a?Math.sqrt(s/(b-a)):0; }
        pos+=n;
        var upTo=pos>=N?F:Math.floor(pos*fps/sr);
        return drawFrames(upTo).then(function(){
          opt.progress(Math.min(1,f/F),(Date.now()-t0)/1000);
          return aenc.encodeQueueSize>40?vSleep(20):null;
        }).then(step);
      });
    }
    return vAudioPlan(dur,sid,opt.len,opt.status).then(function(pl){ plan=pl; return step(); })
      .then(function(){ return aenc.flush(); }).then(function(){ return venc.flush(); }).then(function(){
        pump(); muxer.finalize();
        var blob=new Blob([target.buffer],{type:'video/mp4'}); cleanup();
        return {blob:blob,dur:dur,frames:F,audioCodec:sup.audio.codec,sec:(Date.now()-t0)/1000,ast:ast,variant:av.name};
      });
  }).catch(function(e){ cleanup(); throw e; });
}

/* ===== запуск ===== */
var vWake=null;
function vFileName(){ return slug(($('#vTitle').value||$('#mTitle').value||'Ролик').trim())+'.mp4'; }
function vAstText(r,chk,idx){
  var a=r.ast||{}, L=['Вариант '+(idx+1)+' ('+r.variant+'), звук '+(r.audioCodec==='opus'?'Opus':'AAC')+': кадров звука '+(a.chunks||0)+(a.bytes?', '+a.bytes+' байт':'')];
  if(r.audioCodec!=='opus'&&a.chunks) L.push('первый кадр: '+a.first+(a.adts?' (ADTS)':'')+', описание от браузера: '+(a.hasDesc?'есть':'нет')+', передано: '+a.desc+', частота '+(a.cfgRate||'—')+', каналов '+(a.cfgCh||'—'));
  L.push(chk.error?'проверка файла: ошибка — '+chk.error:'проверка файла: '+(chk.ok?'звук есть ✓':'тишина ✗')+', пик '+(chk.peak||0).toFixed(3)+', длина '+(chk.dur||0).toFixed(1)+' с');
  return L.join('\n');
}
function vShowResult(r,test){
  if(V.lastUrl) URL.revokeObjectURL(V.lastUrl);
  V.lastBlob=r.blob; V.lastUrl=URL.createObjectURL(r.blob);
  var name=(test?'ТЕСТ ':'')+vFileName(); V.lastName=name;
  $('#vDone').innerHTML='<div class="item"><div class="t">✓ '+esc(name)+'</div><div class="small muted">'+fmt(r.dur)+' · '+(r.blob.size/1048576).toFixed(1)+' МБ · собрано за '+fmt(r.sec)+' · звук '+(r.audioCodec==='opus'?'Opus':'AAC')+'</div>'+
    '<video controls playsinline preload="metadata" src="'+V.lastUrl+'" style="width:100%;margin-top:8px;border-radius:12px;background:#000;max-height:60vh"></video>'+
    '<div class="row" style="margin-top:10px"><button class="primary" id="vDl">⬇ Скачать mp4</button>'+(navigator.canShare?'<button id="vSh">📤 Поделиться / в «Фото»</button>':'')+'</div>'+
    (r.savedLib?'<div class="small muted" style="margin-top:8px">Сохранено в «Библиотеке» (вкладка «Мои медитации»).</div>':'')+'</div>';
  $('#vDone').classList.remove('hidden');
  $('#vDl').onclick=function(){ saveFile(r.blob,name); };
  if($('#vSh')) $('#vSh').onclick=function(){ var f=new File([r.blob],name,{type:'video/mp4'}); if(navigator.canShare&&!navigator.canShare({files:[f]})){ toast('Это устройство не отправляет файлы такого размера'); return; } navigator.share({files:[f],title:name}).catch(function(e){ if(e&&e.name!=='AbortError') toast('Отправка недоступна: '+e.message); }); };
}
function vSaveLib(r){
  var title=($('#vTitle').value||$('#mTitle').value||'Ролик').trim();
  var item={id:uid(),kind:'video',title:title,category:'Видео',client:'',desc:'',autoNotes:false,duration:r.dur,created:Date.now(),size:r.blob.size,kbps:0,blob:r.blob,music:{},w:vSize().w,h:vSize().h};
  return libPut(item).then(function(){ renderLib(); r.savedLib=true; });
}
function vRun(test){
  if(V.running){ toast('Подождите — идёт сборка'); return; }
  if(!V.scenes.length){ toast('Сначала добавьте картинку или видео'); $('#vPick').focus(); return; }
  if(segs.some(function(g){return g.loading;})){ toast('Фрагменты ещё обрабатываются'); return; }
  if(busy){ toast('Подождите — идёт обработка звука'); return; }
  if(V.aud.file&&!V.aud.fileBlob){ toast('Выберите аудиофайл или снимите галочку'); return; }
  if(!test&&V.avIdx==null){ toast('Сначала сделайте пробную сборку — она проверит звук'); $('#vTest').focus(); return; }
  streamStop(); stopPlay(); if(V.prevScene) V.prevScene.pauseAll();
  V.running=true; V.cancel=false; busy=true;
  $('#vRun').disabled=true; $('#vTest').disabled=true; $('#vCancel').classList.remove('hidden'); $('#vProg').classList.remove('hidden'); $('#vDone').classList.add('hidden'); $('#vBar').style.width='0'; $('#vDiag').classList.add('hidden');
  $('#vTxt').textContent='Готовлю…';
  try{ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(function(w){vWake=w;}).catch(function(){}); }catch(e){}
  var lenSec=test?Math.min(20,vDuration()):0, log=[], status='';
  function prog(p,el){ $('#vBar').style.width=(p*100)+'%'; var eta=p>0.03?el/p-el:0; $('#vTxt').textContent=(test?'Пробная сборка… ':'Собираю ролик… ')+Math.round(p*100)+'%'+(eta?' · осталось ≈ '+fmt(eta):''); }
  function stat(t){ $('#vTxt').textContent=t; }
  function attempt(i,fm){
    return vBuild({len:lenSec,variant:VAV[i],frameMode:fm,progress:prog,status:stat}).then(function(r){
      if(!test) return r;
      $('#vTxt').textContent='Проверяю, что в файле есть звук…';
      return vAudioCheck(r.blob).then(function(chk){
        log.push(vAstText(r,chk,i));
        if(!chk.ok){
          if(r.audioCodec==='opus'||i+1>=VAV.length){ var e=new Error('В пробном ролике нет звука.'); e.log=log; throw e; }
          return attempt(i+1,fm);
        }
        V.avIdx=i;
        if(!vMotionOn()){ V.frameMode=fm; vSave(); r.log=log; return r; }
        $('#vTxt').textContent='Проверяю, что картинка движется…';
        return vMotionCheck(r.blob,r.dur).then(function(mc){
          log.push('движение картинки: '+(mc.unknown?'проверить не удалось ('+mc.error+')':(mc.ok?'есть ✓':'нет ✗'))+', отличие кадров '+mc.diff.toFixed(2)+', способ получения кадров: '+fm);
          if(mc.ok){ V.frameMode=fm; vSave(); r.log=log; return r; }
          if(fm==='canvas') return attempt(i,'rgba');
          var e2=new Error('В пробном ролике картинка не двигается.'); e2.log=log; throw e2;
        });
      });
    });
  }
  attempt(test?(V.avIdx==null?0:V.avIdx):V.avIdx, V.frameMode||'canvas').then(function(r){
    var p=(!test&&V.saveLib)?vSaveLib(r).catch(function(e){ toast('В библиотеку не сохранилось: '+(e&&e.message||e)); }):Promise.resolve();
    return p.then(function(){
      vFinish(); vShowResult(r,test);
      if(test&&r.log){ var d=$('#vDiag'); d.classList.remove('hidden'); d.textContent='Проверка пройдена: звук и движение картинки.\n\n'+r.log.join('\n\n'); }
      toast(test?'Пробный ролик готов, звук проверен':'Ролик готов');
    });
  }).catch(function(e){ vFinish(); if(e&&e.message!=='cancel'){ var d=$('#vDiag'); d.classList.remove('hidden'); d.textContent='Ошибка сборки: '+(e&&e.message||e)+(e&&e.log?'\n\n'+e.log.join('\n\n'):''); toast('Ошибка сборки'); } else toast('Сборка остановлена'); });
}
function vFinish(){
  V.running=false; busy=false; $('#vRun').disabled=false; $('#vTest').disabled=false; $('#vCancel').classList.add('hidden'); $('#vProg').classList.add('hidden');
  if(vWake){ try{vWake.release();}catch(e){} vWake=null; }
  V.prevScene=null; vStartPrev();
}

/* ===== элементы управления ===== */
function vSyncControls(){
  document.querySelectorAll('#p-video [data-vk]').forEach(function(el){ var k=el.dataset.vk; if(!(k in VCFG)) return; if(el.dataset.vt==='chk') el.checked=!!VCFG[k]; else el.value=VCFG[k]; var o=$('#vo-'+k); if(o) o.textContent=VCFG[k]; });
  $('#vCustomB').classList.toggle('hidden',VCFG.breathPat!=='custom'); $('#vSinB').classList.toggle('hidden',VCFG.breathPat!=='sin');
}
function vSyncAudioUI(){
  $('#aStudio').checked=vStudioOn(); $('#aFile').checked=!!V.aud.file; $('#aVid').checked=!!V.aud.vid;
  $('#aFileBox').classList.toggle('hidden',!V.aud.file); $('#aVidBox').classList.toggle('hidden',!V.aud.vid);
  $('#aFileName').textContent=V.aud.fileName?V.aud.fileName+(V.aud.fileDur?' · '+fmt(V.aud.fileDur):''):'Не выбран';
  $('#aFileVol').value=V.aud.fileVol; $('#vo-aFileVol').textContent=V.aud.fileVol; $('#aVidVol').value=V.aud.vidVol; $('#vo-aVidVol').textContent=V.aud.vidVol;
  var none=!vStudioOn()&&!(V.aud.file&&V.aud.fileDur)&&!(V.aud.vid&&vVideoScenes().length);
  $('#aManualBox').classList.toggle('hidden',!none); $('#aManual').value=V.aud.manual;
}
function vAudioDur(blob){ return new Promise(function(res){ var a=new Audio(), u=URL.createObjectURL(blob); a.preload='metadata'; a.onloadedmetadata=function(){ URL.revokeObjectURL(u); res(a.duration||0); }; a.onerror=function(){ URL.revokeObjectURL(u); res(0); }; setTimeout(function(){ res(0); },8000); a.src=u; }); }

function vBind(){
  $('#vVer').textContent=VVER;
  var P=$('#p-video');
  /* сцены и подписи */
  vSceneEvents(); vCapEvents(); vMediaEvents(); vFontsLink();
  $('#vPick').onclick=function(){ $('#vImg').click(); };
  $('#vImg').onchange=function(){ var fl=this.files; if(!fl||!fl.length) return; var a=Array.prototype.slice.call(fl); this.value=''; vAddFiles(a,true); };
  /* звук */
  $('#aStudio').onchange=function(){ V.aud.studio=this.checked; vSyncAudioUI(); vEstimate(); vSave(); };
  $('#aFile').onchange=function(){ V.aud.file=this.checked; if(this.checked&&!V.aud.fileBlob) $('#aFileIn').click(); vSyncAudioUI(); vEstimate(); vSave(); };
  $('#aVid').onchange=function(){ V.aud.vid=this.checked; vSyncAudioUI(); vEstimate(); vSave(); };
  $('#aFilePick').onclick=function(){ $('#aFileIn').click(); };
  $('#aFileIn').onchange=function(){
    var f=this.files&&this.files[0]; this.value=''; if(!f) return;
    V.aud.fileBlob=f; V.aud.fileName=f.name; V.aud.file=true; V.aud.studio=false; kvSet('vaud',f);
    vAudioDur(f).then(function(d){ V.aud.fileDur=d; vSyncAudioUI(); vEstimate(); vSave(); toast('Звук студии выключен: ролик будет с вашим файлом без изменений'); });
  };
  $('#aFileVol').oninput=function(){ V.aud.fileVol=+this.value; $('#vo-aFileVol').textContent=this.value; vSave(); };
  $('#aVidVol').oninput=function(){ V.aud.vidVol=+this.value; $('#vo-aVidVol').textContent=this.value; vSave(); };
  $('#aManual').onchange=function(){ V.aud.manual=Math.max(3,+this.value||30); vEstimate(); vSave(); };
  /* эффекты */
  P.querySelectorAll('[data-vk]').forEach(function(el){
    var k=el.dataset.vk, kind=el.dataset.vt;
    function set(){ var v=kind==='chk'?el.checked:(kind==='num'?+el.value:el.value); VCFG[k]=v; var o=$('#vo-'+k); if(o) o.textContent=v; if(k==='breathPat') vSyncControls(); if(k==='xfade') V.prevScene=null; vSave(); }
    el.addEventListener(kind==='chk'||el.tagName==='SELECT'?'change':'input',set);
  });
  document.querySelectorAll('[data-vpreset]').forEach(function(b){ b.onclick=function(){ Object.assign(VCFG,VPRESETS[b.dataset.vpreset]); vSyncControls(); vSave(); toast('Настройки применены — смотрите превью'); }; });
  document.querySelectorAll('[data-vrhythm]').forEach(function(b){ b.onclick=function(){ Object.assign(VCFG,VRHYTHMS[b.dataset.vrhythm]); vSyncControls(); vSave(); toast('Ритм применён — смотрите превью'); }; });
  /* превью */
  $('#vSpeed').onclick=function(){ V.prevSpeed=V.prevSpeed===1?4:1; this.textContent=V.prevSpeed===1?'⏩ ×4':'⏪ ×1'; };
  $('#vPlay').onclick=function(){ V.playing=!V.playing; this.textContent=V.playing?'⏸ Пауза':'▶ Играть'; };
  $('#vSeek').oninput=function(){ V.scrub=true; V.pt=+this.value; };
  $('#vSeek').onchange=function(){ V.scrub=false; };
  /* сборка */
  $('#vSize').onchange=function(){ VFMT.size=this.value; V.prevScene=null; vSave(); vEstimate(); };
  $('#vFps').onchange=function(){ VFMT.fps=+this.value; vSave(); vEstimate(); };
  $('#vQual').onchange=function(){ VFMT.quality=this.value; vSave(); vEstimate(); };
  $('#vSaveLib').onchange=function(){ V.saveLib=this.checked; vSave(); };
  $('#vTitle').addEventListener('input',function(){ vSave(); });
  $('#vCheck').onclick=vDiag;
  $('#vTest').onclick=function(){ vRun(true); };
  $('#vRun').onclick=function(){ vRun(false); };
  $('#vCancel').onclick=function(){ V.cancel=true; };
  document.querySelectorAll('.tab').forEach(function(t){ t.addEventListener('click',function(){ if(t.dataset.tab==='video'){ vSyncAudioUI(); vEstimate(); vRenderScenes(); vStartPrev(); } }); });

  kvGet('vmedia').then(function(x){ V.media=x||[]; vRenderMedia(); });
  kvGet('video').then(function(d){
    d=d||{};
    Object.assign(VCFG,d.cfg||{}); Object.assign(VFMT,d.fmt||{}); V.avIdx=(d.avIdx==null?null:d.avIdx); V.frameMode=d.frameMode||null;
    if(d.saveLib!=null) V.saveLib=!!d.saveLib;
    if(d.capDef) Object.assign(V.capDef,d.capDef);
    if(d.title) $('#vTitle').value=d.title;
    if(d.aud) Object.assign(V.aud,d.aud);
    V.caps=d.caps||[];
    vSyncControls(); $('#vSize').value=VFMT.size; $('#vFps').value=VFMT.fps; $('#vQual').value=VFMT.quality; $('#vSaveLib').checked=V.saveLib;
    vRenderCaps();
    var metas=d.scenes||[], p=Promise.resolve();
    metas.forEach(function(mm){ p=p.then(function(){ return kvGet('vm:'+(mm.mid||mm.id)).then(function(b){ if(!b) return;
      return (mm.kind==='video'?vLoadVideo(b):vLoadImage(b)).then(function(el){ V.scenes.push({id:mm.id,mid:mm.mid||mm.id,kind:mm.kind,name:mm.name,blob:b,el:el,dur:mm.kind==='video'?(el.duration||0):0,start:mm.start||0,mode:mm.mode||'loop',thumb:mm.thumb||vThumb(el,mm.kind)}); }).catch(function(){}); }); }); });
    if(d.img&&!metas.length){ p=p.then(function(){ var f=d.img; try{ f.name=d.imgName||'картинка'; }catch(e){} return vAddFiles([f],true); }).catch(function(){}); }
    if(V.aud.file) p=p.then(function(){ return kvGet('vaud').then(function(b){ if(b){ V.aud.fileBlob=b; if(!V.aud.fileDur) return vAudioDur(b).then(function(x){ V.aud.fileDur=x; }); } else { V.aud.file=false; } }); });
    return p.then(function(){ vRenderScenes(); vSyncAudioUI(); vEstimate(); vStartPrev(); });
  });
}
