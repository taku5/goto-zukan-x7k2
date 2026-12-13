/* 五島図鑑: Supabase 同期（window.claude の db / assets と同じ形で提供する） */
(function(){
  var C=window.GOTO_CONFIG;
  if(!C||!C.url||!C.key||/^\s*$/.test(C.url)||C.url.indexOf('ここに')>=0)return;
  var BASE=C.url.replace(/\/+$/,'')+'/rest/v1/',pass='',PKEY='goto-zukan-pass';
  try{pass=localStorage.getItem(PKEY)||'';}catch(e){}
  function hdr(extra){var h={apikey:C.key,'x-passcode':pass};if(String(C.key).indexOf('sb_')!==0)h.Authorization='Bearer '+C.key;for(var k in extra)h[k]=extra[k];return h;}
  function req(path,opt){opt=opt||{};opt.headers=hdr(opt.headers||{});return fetch(BASE+path,opt).then(function(r){
    if(!r.ok)return r.text().then(function(t){var e=new Error('HTTP '+r.status+' '+t.slice(0,120));e.status=r.status;throw e;});
    return r.status===204?null:r.text().then(function(t){return t?JSON.parse(t):null;});
  });}
  function uid(){return (self.crypto&&crypto.randomUUID)?crypto.randomUUID().replace(/-/g,'').slice(0,20):(Date.now().toString(36)+Math.random().toString(36).slice(2,10));}
  /* --- 合言葉の画面 --- */
  function check(){return req('zukan_check?select=id').then(function(a){return Array.isArray(a)&&a.length>0;}).catch(function(){return false;});}
  function ask(msg){
    return new Promise(function(res){
      var o=document.createElement('div');
      o.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(10,20,22,.92);display:flex;align-items:center;justify-content:center;padding:20px;font:16px system-ui,sans-serif';
      o.innerHTML='<form style="background:#f6f8f4;color:#14262b;border-radius:14px;padding:22px;max-width:340px;width:100%;box-sizing:border-box"><h2 style="margin:0 0 6px;font-size:20px">五島図鑑</h2><p style="margin:0 0 12px;font-size:14px;line-height:1.6">みんなで共有する「合言葉」を入れてください。</p><input id="gz-pass" type="password" autocomplete="off" style="width:100%;box-sizing:border-box;font-size:17px;padding:10px;border:1px solid #9aa7a3;border-radius:8px"><p id="gz-msg" style="color:#a03030;font-size:13px;min-height:18px;margin:6px 0"></p><button type="submit" style="width:100%;font-size:16px;padding:12px;border:0;border-radius:10px;background:#ad2540;color:#fff">開く</button></form>';
      document.body.appendChild(o);
      var f=o.querySelector('form'),i=o.querySelector('#gz-pass'),m=o.querySelector('#gz-msg');
      m.textContent=msg||'';setTimeout(function(){i.focus();},50);
      f.addEventListener('submit',function(ev){ev.preventDefault();pass=i.value.trim();
        if(!/^[\x21-\x7e]+$/.test(pass)){m.textContent='合言葉は半角の英数字・記号で入れてください。';pass='';return;}
        m.textContent='確認中…';
        check().then(function(ok){if(ok){try{localStorage.setItem(PKEY,pass);}catch(e){}o.remove();res();}else{m.textContent='合言葉が違うか、接続できません。';}});});
    });
  }
  var ready=null;
  function gate(){if(!ready)ready=check().then(function(ok){return ok?null:ask(pass?'合言葉を確認してください。':'');});return ready;}

  /* --- db --- */
  var cache={records:{},points:{}},lis={records:[],points:[]},sig={records:'',points:''};
  function notify(n,force){
    var docs=Object.keys(cache[n]).map(function(id){var d=cache[n][id];return {id:id,data:function(){return d;}};});
    lis[n].forEach(function(cb){try{cb({docs:docs,metadata:{fromCache:false}});}catch(e){}});
  }
  function pull(n){
    return req(n+'?select=id,data').then(function(rows){
      var m={};rows.forEach(function(r){m[r.id]=r.data;});
      var s=JSON.stringify(rows.map(function(r){return [r.id,r.data];}).sort());
      var first=sig[n]==='';
      if(s!==sig[n]){sig[n]=s;cache[n]=m;notify(n);}else if(first)notify(n);
    });
  }
  function put(n,id,data){return req(n+'?on_conflict=id',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({id:id,data:data})}).then(function(){cache[n][id]=data;sig[n]='';return pull(n).catch(function(){});});}
  function del(n,id){return req(n+'?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}}).then(function(){delete cache[n][id];sig[n]='';return pull(n).catch(function(){});});}
  function ref(n,id){
    id=id||uid();
    return {id:id,
      set:function(d){return put(n,id,JSON.parse(JSON.stringify(d)));},
      update:function(p){var cur=Object.assign({},cache[n][id]||{},p);return put(n,id,cur);},
      delete:function(){return del(n,id);}};
  }
  var dbShim={
    collection:function(n){return {doc:function(id){return ref(n,id);},onSnapshot:function(cb,err){
      lis[n].push(cb);
      pull(n).catch(function(e){if(err)err(e);});
      return function(){lis[n]=lis[n].filter(function(x){return x!==cb;});};}};},
    doc:function(path){var p=path.split('/');return ref(p[0],p[1]);}
  };
  setInterval(function(){if(document.hidden)return;['records','points'].forEach(function(n){if(lis[n].length)pull(n).catch(function(){});});},8000);
  document.addEventListener('visibilitychange',function(){if(!document.hidden)['records','points'].forEach(function(n){if(lis[n].length)pull(n).catch(function(){});});});

  /* --- 写真 --- */
  var urls={},pend={},queue=[],running=0,idbp=null;
  function idb(){if(idbp)return idbp;idbp=new Promise(function(res){try{var q=indexedDB.open('goto-zukan-sync',1);q.onupgradeneeded=function(){q.result.createObjectStore('ph');};q.onsuccess=function(){res(q.result);};q.onerror=function(){res(null);};}catch(e){res(null);}});return idbp;}
  function idbGet(id){return idb().then(function(d){return d?new Promise(function(r){try{var q=d.transaction('ph').objectStore('ph').get(id);q.onsuccess=function(){r(q.result||null);};q.onerror=function(){r(null);};}catch(e){r(null);}}):null;});}
  function idbPut(id,b){return idb().then(function(d){if(d)try{d.transaction('ph','readwrite').objectStore('ph').put(b,id);}catch(e){}});}
  function idbDel(id){return idb().then(function(d){if(d)try{d.transaction('ph','readwrite').objectStore('ph').delete(id);}catch(e){}});}
  function done(id,blob){urls[id]=URL.createObjectURL(blob);window.dispatchEvent(new Event('sb-photo'));}
  function pump(){
    while(running<3&&queue.length){(function(id){
      running++;
      idbGet(id).then(function(b){if(b)return b;
        return req('photos?select=data&id=eq.'+encodeURIComponent(id)).then(function(a){
          if(!a||!a[0])return null;return fetch(a[0].data).then(function(r){return r.blob();}).then(function(bl){idbPut(id,bl);return bl;});});
      }).then(function(b){if(b)done(id,b);}).catch(function(){}).then(function(){running--;delete pend[id];pump();});
    })(queue.shift());}
  }
  var PH='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  window.__sbPhoto=function(id){
    if(urls[id])return urls[id];
    if(!pend[id]){pend[id]=1;queue.push(id);pump();}
    return PH;
  };
  function toDataURL(b){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result);};r.onerror=rej;r.readAsDataURL(b);});}
  var assetsShim={
    upload:function(blob){
      var id='sb:'+uid();
      return toDataURL(blob).then(function(d){return req('photos',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({id:id,data:d})});})
        .then(function(){urls[id]=URL.createObjectURL(blob);idbPut(id,blob);return {id:id,url:urls[id]};});
    },
    delete:function(id){idbDel(id);delete urls[id];return req('photos?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}});}
  };
  window.claude={use:function(name){
    if(name!=='db'&&name!=='assets')return Promise.resolve(null);
    return gate().then(function(){return name==='db'?dbShim:assetsShim;});
  }};
})();
