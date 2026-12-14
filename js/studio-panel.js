(function() {
  'use strict';
  const $=id=>document.getElementById(id), studio=window.CardStudio;
  const root=$('studio-settings'), fields=$('studio-fields'), quick=$('studio-quick'), feedback=$('studio-feedback');
  const swatches=$('studio-swatches'), fileInput=$('studio-subtitle-file');
  const bridge=window.CardBridge;

  function button(parent,title,click) {
    const node=document.createElement('button');
    node.type='button';node.textContent=title;
    node.addEventListener('click',click);
    parent.appendChild(node);
    return node;
  }
  function field(spec) {
    const wrapper=document.createElement('label');
    wrapper.textContent=spec.label;
    const input=document.createElement(['select','textarea'].includes(spec.type)?spec.type:'input');
    if (input.tagName==='INPUT')input.type=spec.type;
    input.id='studio-'+spec.key;input.dataset.studio=spec.key;
    if(spec.choices)for(const [value,title] of Object.entries(spec.choices))input.add(new Option(title,value));
    if(spec.type==='number'){input.min=spec.min;input.max=spec.max;input.step=spec.step;}
    if(spec.type==='text' || spec.type==='textarea'){input.maxLength=spec.max;input.autocomplete='off';input.spellcheck=false;}
    if(spec.type==='textarea')input.rows=spec.key==='script'?5:2;
    if(['text','textarea'].includes(spec.type) && !/^name\d$/.test(spec.key))wrapper.className='wide';
    if(spec.key==='tag' && !spec.value)input.placeholder='空欄で倍率を表示';
    wrapper.appendChild(input);fields.appendChild(wrapper);
  }
  function note(message,error=false) {
    feedback.textContent=message;
    feedback.classList.toggle('error',error);
  }
  function decode(buffer) {
    const data=new Uint8Array(buffer);
    if(data[0]===255 && data[1]===254)return new TextDecoder('utf-16le').decode(data);
    if(data[0]===254 && data[1]===255)return new TextDecoder('utf-16be').decode(data);
    try {return new TextDecoder('utf-8',{fatal:true}).decode(data);}
    catch (_) {return new TextDecoder('shift_jis',{fatal:true}).decode(data);}
  }

  window.CardStudioPanel=function bind({project,time,change,seek,busy,remaining}) {
    let lastMode='', pending=false;
    function basePanel(p) {
      const spec=studio.tools[p.mode];
      $('studio-legend').textContent=spec.name;
      fields.replaceChildren();quick.replaceChildren();swatches.replaceChildren();
      for(const meta of spec.fields)if(!['accent','ink','font'].includes(meta.key))field(meta);
      for(const [name,value] of [['初期色',spec.accent],['ミント','#43e6bd'],['ブルー','#639cff'],['ピンク','#ff759c'],['イエロー','#ffcf55'],['ライラック','#b89aff']]){
        const swatch=button(swatches,'',()=>{
          const input=$('studio-accent');
          input.value=value;
          input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        swatch.title=name;swatch.style.setProperty('--swatch',value);
        swatch.dataset.hex=value;swatch.setAttribute('aria-label',name);
      }
      if(p.mode==='captions'){
        button(quick,'原稿を開く',()=>openFile()).title='SRT・TXT（UTF-8、UTF-16、Shift_JIS）';
        button(quick,'SRTを保存',saveCaptions).id='studio-save-srt';
        for(const [name,step] of [['前の字幕',-1],['次の字幕',1]])button(quick,name,()=>{
          const p=project();
          try{
            const list=studio.cues(p);
            let i=studio.cueAt(list,time());
            if (i<0) {
              const next=list.findIndex(item=>item.from>time());
              i=(next===-1?list.length:next)-(step>0?1:0);
            }
            const cue=list[(i+step+list.length)%list.length];
            seek((cue.from+cue.to)/2);
          }catch(e){note(e.message,true);}
        });
      }
      if(p.mode==='timer' || p.mode==='stinger') {
        const durations=p.mode==='timer'?[3,5,10,30,60]:[.6,1,1.2,2];
        durations.forEach(seconds=>{
          const btn=button(quick,seconds+'秒',()=>{
            project().duration=seconds;
            change({refresh:true,time:studio.sampleTime(project())});
          });
          btn.dataset.seconds=seconds;
        });
      }
      if(p.mode==='stinger')button(quick,'カット点へ',()=>seek(studio.sampleTime(project())));
      if(p.mode==='loupe' || p.mode==='pointer') {
        button(quick,'中央に戻す',()=>{
          const p=project();Object.assign(p[p.mode],{x:50,y:50});sync(p);change({});
        });
        button(quick,'位置を指定',()=>seek(studio.sampleTime(project())));
      }
      if(p.mode==='shorts'){
        for(const [label,width,height] of [['縦 9:16',1080,1920],['正方形',1080,1080],['横 16:9',1920,1080]]){
          const btn=button(quick,label,()=>{
            const p=project();
            for (const card of p.cards) {
              card.mediaX=Math.round(card.mediaX*width/p.width);
              card.mediaY=Math.round(card.mediaY*height/p.height);
            }
            p.width=width;p.height=height;change({refresh:true});
          });
          btn.dataset.format=width+'x'+height;
        }
      }
      if(p.mode==='compare') {
        for(const [name,value] of [['変更前',0],['半分',50],['変更後',100]]){
          button(quick,name,()=>{
            const p=project();Object.assign(p.compare,{split:value,travel:'fixed'});sync(p);change({});
          }).title='境界線を固定';
        }
        button(quick,'自動ワイプ',()=>{
          const p=project();p.compare.travel='once';sync(p);change({time:p.duration/2});
        });
      }
      if(['shorts','loupe','compare','chapter','nameplate'].includes(p.mode)){
        const clip=button(quick,'動画尺に合わせる',()=>{
          const lengths=remaining();
          if(!lengths.length || busy())return;
          const left=Math.min(...lengths);
          if(left<.5){note('動画の残りが0.5秒未満です。再生開始位置を確認してください。',true);return;}
          const current=project();
          current.duration=Math.min(120,Math.floor(left*1000+1e-6)/1000);
          change({refresh:true,time:studio.sampleTime(current)});
          note(left>120?'上限の120秒に設定しました。':(lengths.length>1?'短い動画の残り':'動画の残り')+'に合わせて '+current.duration+' 秒に設定しました。');
        });
        clip.id='studio-clip-length';
        clip.title='再生開始位置からの残り時間に設定。複数の動画があるときは短い方を使用';
      }
      syncDuration();
    }
    function syncDuration(){
      const clip=$('studio-clip-length');
      if(clip)clip.hidden=!remaining().length;
      quick.hidden=!quick.querySelector('button:not([hidden])');
    }
    function extras(p) {
      const s=p[p.mode];
      for(const el of quick.querySelectorAll('[data-seconds]'))el.setAttribute('aria-pressed',String(+el.dataset.seconds===p.duration));
      for(const el of quick.querySelectorAll('[data-format]'))el.setAttribute('aria-pressed',String(el.dataset.format===p.width+'x'+p.height));
      for(const el of swatches.children)el.setAttribute('aria-pressed',String(el.dataset.hex===s.accent));
      if(p.mode==='ranking'){
        for(let i=0;i<5;i++)for(const prefix of ['name','score'])$('studio-'+prefix+i).parentNode.hidden=i>=s.count;
      }
      if(p.mode==='shorts')$('studio-shade').parentNode.hidden=s.backdrop!=='blur';
      if(p.mode==='loupe')$('studio-shade').parentNode.hidden=s.base!=='show';
      if(p.mode==='compare'){
        $('studio-split').parentNode.hidden=s.travel!=='fixed';
        $('studio-pause').parentNode.hidden=s.travel==='fixed';
      }
      if(p.mode==='timer')$('studio-alert').parentNode.hidden=s.direction!=='down';
      if(p.mode==='captions'){
        const issue=studio.validate(p)[0];
        $('studio-script').parentElement.firstChild.textContent=s.timing==='srt'?'原稿（SRTの時刻と本文）':'原稿（1行ごとに切り替え）';
        $('studio-save-srt').disabled=!!issue || pending;
        note(issue || studio.cues(p).length+'件 · '+Number(p.duration.toFixed(3))+'秒',!!issue);
      } else if(p.mode==='stinger'){
        const frame=studio.cutFrame(p);
        note('カット点は先頭から '+frame+' フレーム後（'+Number((frame/p.fps).toFixed(3))+'秒）');
      } else if(p.mode==='pointer' || p.mode==='loupe')note('プレビューをクリック・ドラッグして位置を指定');
      else note('');
    }
    function sync(p) {
      const active=studio.has(p.mode);
      root.hidden=!active;
      if(!active)return;
      if(lastMode!==p.mode){basePanel(p);lastMode=p.mode;}
      root.querySelectorAll('[data-studio]').forEach(input=>{
        const value=String(p[p.mode][input.dataset.studio]);
        if(input.value!==value)input.value=value;
      });
      extras(p);
    }
    function update(e) {
      const input=e.target,key=input.dataset.studio,p=project();
      if(!key || busy() || !studio.has(p.mode))return;
      const s=p[p.mode];
      const typed=input.type==='number', was=s[key];
      if(typed && (input.value==='' || !Number.isFinite(+input.value))){
        if(e.type==='change')input.value=was;
        return;
      }
      let next=input.value;
      if(typed) {
        next=Math.min(+input.max,Math.max(+input.min,+next));
        if(+input.step===1)next=Math.round(next);
        if(e.type==='change')input.value=next;
      }
      if(next===was)return;
      s[key]=next;
      let cueTime;
      if(p.mode==='captions' && ['script','timing'].includes(key)) {
        const before=s.timing;
        if(key==='script' && /\d\d:\d\d:\d\d[,.]\d+\s*-->/.test(next)) s.timing='srt';
        if(s.timing==='srt'){
          $('studio-timing').value='srt';
          try {
            const list=studio.readSrt(s.script);
            const end=list[list.length-1].to;
            if(key==='timing' || before!==s.timing || end>p.duration)p.duration=Math.max(.5,end);
          }catch(_){/* Invalid drafts remain editable with an inline error. */}
        }
      }
      if(p.mode==='captions' && (key==='script' || key==='timing')){
        try {
          const list=studio.cues(p);
          let i=0;
          if(key==='script'){
            const beforeCursor=s.script.slice(0,input.selectionStart);
            i=s.timing==='srt'?beforeCursor.split(/\n[ \t]*\n+/).length-1:beforeCursor.split('\n').slice(0,-1).filter(x=>x.trim()).length;
          }
          const current=list[Math.min(i,list.length-1)];
          cueTime=(current.from+current.to)/2;
        }catch(_){/* Keep showing the validation problem in this editor. */}
      }
      const slots=p.mode==='ranking' && key==='count';
      const refresh=slots || key==='backdrop' || key==='base' || (cueTime!==undefined && s.timing==='srt');
      extras(p);
      change({refresh,slots,time:cueTime,order:p.mode==='ranking' && key.startsWith('name')});
    }
    root.addEventListener('input',update);root.addEventListener('change',update);
    async function openFile(file) {
      const p=project();
      if(pending || busy() || p.mode!=='captions')return;
      if(!file && !bridge.pickSubtitle){fileInput.value='';fileInput.click();return;}
      pending=true;
      try {
        if(file && file.size>256*1024)throw new Error('256KB以下の原稿を選んでください。');
        const info=file?{name:file.name,data:await file.arrayBuffer()}:await bridge.pickSubtitle();
        if(!info || p!==project() || busy() || !$('editor-dialog').open)return;
        const script=decode(info.data).replace(/\r\n?/g,'\n').trim();
        if(!script || script.length>16000)throw new Error('原稿は1〜16,000文字にしてください。');
        const timing=/\.srt$/i.test(info.name) || /\d{1,3}:\d\d:\d\d[,.]\d+\s*-->/.test(script)?'srt':'weighted';
        const draft={...p,captions:{...p.captions,script,timing}};
        const list=studio.cues(draft);
        if(timing==='srt')draft.duration=Math.max(.5,list[list.length-1].to);
        else draft.duration=Math.min(120,Math.max(p.duration,list.length*2.5));
        const issue=studio.validate(draft)[0];
        if(issue)throw new Error(issue);
        p.captions=draft.captions;p.duration=draft.duration;
        change({refresh:true,time:studio.sampleTime(p)});
      } catch(e){note(e.message,true);}
      finally{pending=false;if(p===project())$('studio-save-srt').disabled=!!studio.validate(p).length;}
    }
    fileInput.addEventListener('change',()=>{if(fileInput.files[0])openFile(fileInput.files[0]);});
    async function saveCaptions(){
      const p=project();
      if(pending || busy() || studio.validate(p).length)return;
      pending=true;
      try {
        const data=studio.srt(p);
        if(bridge.saveSubtitle){
          const target=await bridge.saveSubtitle(data);
          if(target && p===project())note('SRTを保存しました。'+target);
        } else {
          const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['\uFEFF',data],{type:'text/plain;charset=utf-8'}));
          a.href=url;a.download='NOLAB-kid.srt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
        }
      }catch(e){note(e.message,true);}
      finally{pending=false;}
    }
    return {sync,syncDuration};
  };
}());
