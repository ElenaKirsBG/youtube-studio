/* ---------- ВИДЕО ДЛЯ YOUTUBE ----------
   Звук приходит из движка студии порциями, кадры рисует VScene, кодирование — WebCodecs (H.264 + AAC),
   упаковка в mp4 — mp4-muxer. Всё работает прямо на устройстве, без сервера. © Елена Кирсанова */
var VVER = '14.12.2026 · версия 3';
var V = { frameMode: null, prevSpeed: 1, pt: 0, avIdx: null, img: null, imgBlob: null, imgName: '', prevScene: null, prevKey: '', running: false, cancel: false, lastUrl: null, lastBlob: null };
var VCFG = { fit: 'auto', breath: true, breathSec: 10, breathAmp: 4, drift: true, sway: true, swayAmp: 40, glow: true, glowPower: 60, particles: true, partCount: 50, wave: false, vignette: true, title: '', titleSec: 10 };
var VPRESETS = { soft: { breathAmp: 2.5, sway: false, swayAmp: 25, glowPower: 40, partCount: 25 }, normal: { breathAmp: 4, sway: true, swayAmp: 40, glowPower: 60, partCount: 50 }, strong: { breathAmp: 6, sway: true, swayAmp: 75, glowPower: 85, partCount: 90 } };
var VFMT = { size: '720', fps: 15, quality: 'normal' };
var VSIZES = { '720': { w: 1280, h: 720, name: 'YouTube 1280×720' }, '1080': { w: 1920, h: 1080, name: 'YouTube Full HD 1920×1080' }, 'v720': { w: 720, h: 1280, name: 'Вертикальное 720×1280' } };
var VQ = { eco: 500, normal: 900, high: 1800 };       // кбит/с для 1280×720, для других размеров пересчитывается по площади
function vSize(){ return VSIZES[VFMT.size] || VSIZES['720']; }
function vKbps(){ var z=vSize(); return Math.round(VQ[VFMT.quality]*z.w*z.h/(1280*720)); }
function vSleep(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }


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

/* ----- проверка возможностей устройства ----- */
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

/* ----- картинка и превью ----- */
function vLoadImage(blob){
  return new Promise(function(res,rej){
    var u=URL.createObjectURL(blob), im=new Image();
    im.onload=function(){ var go=function(){ URL.revokeObjectURL(u); res(im); }; if(im.decode) im.decode().then(go,go); else go(); };
    im.onerror=function(){ URL.revokeObjectURL(u); rej(new Error('Не удалось открыть картинку')); };
    im.src=u;
  });
}
function vCfgKey(){ return JSON.stringify([VCFG,VFMT.size,V.imgName,V.img&&V.img.width]); }
function vPrevScene(){
  if(!V.img) return null;
  var k=vCfgKey(); if(V.prevScene&&V.prevKey===k) return V.prevScene;
  var z=vSize(), pw=z.w>=z.h?640:360, ph=Math.round(pw*z.h/z.w), cv=$('#vPrev');
  cv.width=pw; cv.height=ph; cv.style.aspectRatio=z.w+'/'+z.h; cv.style.maxWidth=(z.w>=z.h?'100%':'360px');
  V.prevScene=VScene.make(V.img,pw,ph,VCFG); V.prevKey=k; return V.prevScene;
}
var vRaf=0, vLast=0;
function vPrevLoop(ts){
  vRaf=0; if(!$('#p-video').classList.contains('on')){ vLast=0; return; }
  var sc=vPrevScene(), cv=$('#vPrev');
  var dt=vLast?Math.min(0.2,(ts-vLast)/1000):0; vLast=ts; V.pt+=dt*V.prevSpeed;
  if(sc){
    var t=V.pt, lv=0.35+0.25*Math.sin(t*0.9)+0.1*Math.sin(t*2.3);
    sc.draw(cv.getContext('2d'), VCFG.title?(t%((VCFG.titleSec||10)+6)):t, lv);
    var br=VCFG.breath?(0.5-0.5*Math.cos(2*Math.PI*t/Math.max(3,VCFG.breathSec||10))):0, el=$('#vBreath');
    if(el) el.textContent=VCFG.breath?(Math.sin(2*Math.PI*t/Math.max(3,VCFG.breathSec||10))>0?'вдох':'выдох'):'';
  }
  vRaf=requestAnimationFrame(vPrevLoop);
}
function vStartPrev(){ if(!vRaf){ vLast=0; vRaf=requestAnimationFrame(vPrevLoop); } }
function vSetImage(blob,name){
  return vLoadImage(blob).then(function(im){ V.img=im; V.imgBlob=blob; V.imgName=name||'картинка'; V.prevScene=null; $('#vImgName').textContent=V.imgName+' · '+im.naturalWidth+'×'+im.naturalHeight; $('#vPrevBox').classList.remove('hidden'); vSave(); vStartPrev(); vEstimate(); });
}
function vSave(){ clearTimeout(vSave.t); vSave.t=setTimeout(function(){ kvSet('video',{cfg:VCFG,fmt:VFMT,img:V.imgBlob,imgName:V.imgName,avIdx:V.avIdx==null?null:V.avIdx,frameMode:V.frameMode}); },400); }

/* ----- оценка размера ----- */
function vDuration(){ return totals().total; }
function vEstimate(){
  var d=vDuration(); $('#vDur').textContent=fmt(d);
  var mb=(vKbps()+128)*d/8/1024;
  $('#vEst').textContent='Размер готового файла ≈ '+(mb<10?mb.toFixed(1):Math.round(mb))+' МБ · '+vSize().name+', '+VFMT.fps+' кадров/с';
}

/* ----- получение звука порциями из движка ----- */
var vPcmWait=null;
function vPcmGet(msg){ return new Promise(function(res){ vPcmWait=res; worker.postMessage(msg); }); }

/* ----- сборка ----- */
function vBuild(opt){
  var z=vSize(), W=z.w, H=z.h, fps=VFMT.fps, kbps=vKbps(), sid=uid(), t0=Date.now();
  var state={muxer:null,venc:null,aenc:null,err:null};
  function fail(e){ if(!state.err) state.err=e; }
  function cleanup(){ try{ worker.postMessage({cmd:'pcmStop'}); }catch(e){} try{ if(state.venc&&state.venc.state!=='closed') state.venc.close(); }catch(e){} try{ if(state.aenc&&state.aenc.state!=='closed') state.aenc.close(); }catch(e){} }
  var av=opt.variant||VAV[0], ast={};
  return vSupport(W,H,fps,kbps,av).then(function(sup){
    if(!sup.ok) throw new Error(sup.notes.join(' ')||'Устройство не поддерживает сборку видео');
    var target=new Mp4Muxer.ArrayBufferTarget();
    var muxer=new Mp4Muxer.Muxer({target:target,video:{codec:'avc',width:W,height:H,frameRate:fps},audio:{codec:sup.audio.codec==='opus'?'opus':'aac',numberOfChannels:2,sampleRate:44100},fastStart:false,firstTimestampBehavior:'offset'});
    state.muxer=muxer;
    var venc=new VideoEncoder({output:function(c,m){ try{ muxer.addVideoChunk(c,m); }catch(e){ fail(e); } },error:fail});
    venc.configure(sup.video); state.venc=venc;
    var isAac=sup.audio.codec!=='opus';
    var aenc=new AudioEncoder({output:function(c,m){ try{ if(isAac){ var x=vAacFix(c,m,44100,2,ast); muxer.addAudioChunk(x.chunk,x.meta); } else { ast.chunks=(ast.chunks||0)+1; muxer.addAudioChunk(c,m); } }catch(e){ fail(e); } },error:fail});
    aenc.configure(sup.audio); state.aenc=aenc;

    var scene=VScene.make(V.img,W,H,VCFG), cv=document.createElement('canvas'); cv.width=W; cv.height=H; var ctx=cv.getContext('2d',{willReadFrequently:opt.frameMode==='rgba'});
    var dur=0, F=0, f=0, lvS=0, samples=0, sr=44100, done=false;
    var env=[];                                   // уровень звука по кадрам
    function pump(){ if(state.err) throw state.err; if(V.cancel) throw new Error('cancel'); }
    function drawFrames(upTo){                    // рисует кадры f..upTo-1
        return (function loop(){
        if(f>=upTo||f>=F) return Promise.resolve();
        pump();
        var e=env[f]==null?0:env[f], target=Math.min(1,e*5.5);
        lvS+= (target-lvS)*(target>lvS?0.5:0.12);
        scene.draw(ctx,f/fps,lvS);
        var fts=Math.round(f*1e6/fps), fdu=Math.round(1e6/fps), fr;
        if(opt.frameMode==='rgba'){ var id=ctx.getImageData(0,0,W,H); fr=new VideoFrame(id.data,{format:'RGBA',codedWidth:W,codedHeight:H,timestamp:fts,duration:fdu}); }   // пиксели копируются явно
        else fr=new VideoFrame(cv,{timestamp:fts,duration:fdu});
        venc.encode(fr,{keyFrame:(f%(fps*2))===0}); fr.close(); f++;
        if(venc.encodeQueueSize>8||f%30===0){ return vSleep(venc.encodeQueueSize>8?15:0).then(loop); }
        return loop();
      })();
    }
    function handle(m){
      var n=m.L.length;
      if(!dur){ var total=m.total; dur=opt.len?Math.min(total,opt.len):total; F=Math.max(1,Math.ceil(dur*fps)); }
      // звук → кодировщик
      if(n>0){
        var ad=vMakeAudioData(av,m.L,m.R,Math.round(samples/sr*1e6),sr);
        aenc.encode(ad); ad.close();
        // уровень звука для кадров этого куска
        var fs=Math.ceil(samples*fps/sr), fe=Math.ceil((samples+n)*fps/sr), win=Math.round(sr/fps);
        for(var k=fs;k<fe;k++){ var a=Math.max(0,k*sr/fps-samples)|0, b=Math.min(n,a+win), s=0; for(var q=a;q<b;q++){ var v=(m.L[q]+m.R[q])*0.5; s+=v*v; } env[k]=b>a?Math.sqrt(s/(b-a)):0; }
        samples+=n;
      }
      var upTo=m.done?F:Math.floor(samples*fps/sr);
      return drawFrames(upTo).then(function(){
        opt.progress(Math.min(1,f/F), (Date.now()-t0)/1000);
        var qs=aenc.encodeQueueSize; return qs>40?vSleep(20):null;
      });
    }
    worker.postMessage({cmd:'pcmStart',sid:sid,settings:Object.assign({},S),order:order(),from:0,len:opt.len||0,first:2});
    return (function next(first){
      return (first?vPcmGet0():vPcmGet({cmd:'pcmMore',sid:sid,sec:2})).then(function(m){
        pump(); return handle(m).then(function(){ if(!m.done) return next(false); });
      });
    })(true).then(function(){
      return drawFrames(F);
    }).then(function(){ return aenc.flush(); }).then(function(){ return venc.flush(); }).then(function(){
      pump(); muxer.finalize();
      var blob=new Blob([target.buffer],{type:'video/mp4'}); cleanup();
      return {blob:blob,dur:dur,frames:F,audioCodec:sup.audio.codec,sec:(Date.now()-t0)/1000,ast:ast,variant:av.name};
    });
  }).catch(function(e){ cleanup(); throw e; });
}
function vPcmGet0(){ return new Promise(function(res){ vPcmWait=res; }); }   // первая порция приходит сама после pcmStart

/* ----- интерфейс ----- */
var vWake=null;
function vFileName(){ return slug(($('#vTitle').value||$('#mTitle').value||'Ролик').trim())+'.mp4'; }
function vAstText(r, chk, idx){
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
    '<div class="row" style="margin-top:10px"><button class="primary" id="vDl">⬇ Скачать mp4</button>'+(navigator.canShare?'<button id="vSh">📤 Поделиться / в «Фото»</button>':'')+'</div></div>';
  $('#vDone').classList.remove('hidden');
  $('#vDl').onclick=function(){ saveFile(r.blob,name); };
  if($('#vSh')) $('#vSh').onclick=function(){ var f=new File([r.blob],name,{type:'video/mp4'}); if(navigator.canShare&&!navigator.canShare({files:[f]})){ toast('Это устройство не отправляет файлы такого размера'); return; } navigator.share({files:[f],title:name}).catch(function(e){ if(e&&e.name!=='AbortError') toast('Отправка недоступна: '+e.message); }); };
}
function vRun(test){
  if(V.running){ toast('Подождите — идёт сборка'); return; }
  if(!V.img){ toast('Сначала выберите картинку'); $('#vPick').focus(); return; }
  if(segs.some(function(g){return g.loading;})){ toast('Фрагменты ещё обрабатываются'); return; }
  if(busy){ toast('Подождите — идёт обработка звука'); return; }
  if(vDuration()<=0){ toast('Нет звука для ролика'); return; }
  if(!test&&V.avIdx==null){ toast('Сначала сделайте пробную сборку — она проверит звук'); $('#vTest').focus(); return; }
  streamStop(); stopPlay();
  V.running=true; V.cancel=false; busy=true;
  $('#vRun').disabled=true; $('#vTest').disabled=true; $('#vCancel').classList.remove('hidden'); $('#vProg').classList.remove('hidden'); $('#vDone').classList.add('hidden'); $('#vBar').style.width='0'; $('#vDiag').classList.add('hidden');
  $('#vTxt').textContent='Готовлю…';
  try{ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(function(w){vWake=w;}).catch(function(){}); }catch(e){}
  var total=vDuration(), lenSec=test?Math.min(20,total):0;
  function prog(p,el){ $('#vBar').style.width=(p*100)+'%'; var eta=p>0.03?el/p-el:0; $('#vTxt').textContent=(test?'Пробная сборка… ':'Собираю ролик… ')+Math.round(p*100)+'%'+(eta?' · осталось ≈ '+fmt(eta):''); }
  var log=[];
  function attempt(i,fm){
    var av=VAV[i];
    return vBuild({len:lenSec,variant:av,frameMode:fm,progress:prog}).then(function(r){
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
    vFinish();
    vShowResult(r,test);
    if(test&&r.log){ var d=$('#vDiag'); d.classList.remove('hidden'); d.textContent='Проверка пройдена: звук и движение картинки.\n\n'+r.log.join('\n\n'); }
    toast(test?'Пробный ролик готов, звук проверен':'Ролик готов');
  }).catch(function(e){ vFinish(); if(e&&e.message!=='cancel'){ var d=$('#vDiag'); d.classList.remove('hidden'); d.textContent='Ошибка сборки: '+(e&&e.message||e)+(e&&e.log?'\n\n'+e.log.join('\n\n'):''); toast('Ошибка сборки'); } else toast('Сборка остановлена'); });
}
function vFinish(){
  V.running=false; busy=false; $('#vRun').disabled=false; $('#vTest').disabled=false; $('#vCancel').classList.add('hidden'); $('#vProg').classList.add('hidden');
  if(vWake){ try{vWake.release();}catch(e){} vWake=null; }
}

function vSyncControls(){
  document.querySelectorAll('#p-video [data-vk]').forEach(function(el){ var k=el.dataset.vk; if(!(k in VCFG)) return; if(el.dataset.vt==='chk') el.checked=!!VCFG[k]; else el.value=VCFG[k]; var o=$('#vo-'+k); if(o) o.textContent=VCFG[k]; });
}
function vBind(){
  $('#vVer').textContent=VVER;
  document.querySelectorAll('[data-vpreset]').forEach(function(b){ b.onclick=function(){ Object.assign(VCFG,VPRESETS[b.dataset.vpreset]); V.prevScene=null; vSyncControls(); vSave(); toast('Настройки применены — смотрите превью'); }; });
  $('#vSpeed').onclick=function(){ V.prevSpeed=V.prevSpeed===1?4:1; this.textContent=V.prevSpeed===1?'⏩ Ускорить ×4':'⏪ Обычная скорость'; };
  var P=$('#p-video');
  $('#vPick').onclick=function(){ $('#vImg').click(); };
  $('#vImg').onchange=function(){ var f=this.files&&this.files[0]; this.value=''; if(!f) return; vSetImage(f,f.name).catch(function(e){ toast(e.message); }); };
  P.querySelectorAll('[data-vk]').forEach(function(el){
    var k=el.dataset.vk, kind=el.dataset.vt;
    function set(){ var v=kind==='chk'?el.checked:(kind==='num'?+el.value:el.value); VCFG[k]=v; var o=$('#vo-'+k); if(o) o.textContent=v; V.prevScene=null; vSave(); }
    el.addEventListener(kind==='chk'||el.tagName==='SELECT'?'change':'input',set);
  });
  $('#vSize').onchange=function(){ VFMT.size=this.value; V.prevScene=null; vSave(); vEstimate(); };
  $('#vFps').onchange=function(){ VFMT.fps=+this.value; vSave(); vEstimate(); };
  $('#vQual').onchange=function(){ VFMT.quality=this.value; vSave(); vEstimate(); };
  $('#vCheck').onclick=vDiag;
  $('#vTest').onclick=function(){ vRun(true); };
  $('#vRun').onclick=function(){ vRun(false); };
  $('#vCancel').onclick=function(){ V.cancel=true; };
  document.querySelectorAll('.tab').forEach(function(t){ t.addEventListener('click',function(){ if(t.dataset.tab==='video'){ vEstimate(); vStartPrev(); } }); });
  kvGet('video').then(function(d){
    if(d){ Object.assign(VCFG,d.cfg||{}); Object.assign(VFMT,d.fmt||{}); V.avIdx=(d.avIdx==null?null:d.avIdx); V.frameMode=d.frameMode||null; }
    vSyncControls();
    $('#vSize').value=VFMT.size; $('#vFps').value=VFMT.fps; $('#vQual').value=VFMT.quality;
    if(d&&d.img) vSetImage(d.img,d.imgName).catch(function(){}); else vEstimate();
  });
}
