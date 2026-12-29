(function(){
  'use strict';
  const $=id=>document.getElementById(id),api=window.CardScore;
  function create(host) {
    const table=$('score-rows'),add=$('score-add'),duration=$('score-duration');
    const score=()=>host.project().score;
    const blocked=()=>host.busy() || host.project().mode!=='score';
    const fields=document.querySelectorAll('[data-score]');
    const switches=['mode','align','fit'];
    function syncRows(){
      const rows=score().rows;
      const fragment=document.createDocumentFragment();
      rows.forEach((data,i)=>{
        const row=document.createElement('div');
        row.className='score-row';
        for(const key of ['label','value']){
          const input=document.createElement('input');
          input.type='text';input.maxLength=48;input.dataset.column=key;input.dataset.row=String(i);
          input.setAttribute('aria-label',(i+1)+'行目の'+(key==='label'?'項目名':'値・単位'));
          input.value=data[key];input.placeholder=key==='label'?'項目名':'値';
          row.appendChild(input);
        }
        const remove=document.createElement('button');
        remove.type='button';remove.dataset.removeRow=String(i);remove.textContent='×';
        remove.title=(i+1)+'行目を削除';remove.setAttribute('aria-label',remove.title);
        remove.disabled=rows.length===1;
        row.appendChild(remove);fragment.appendChild(row);
      });
      table.replaceChildren(fragment);
      add.disabled=rows.length>=api.limit;
    }
    function syncMode(){
      const s=score(),text=s.mode==='text';
      $('score-table').hidden=text;$('score-free').hidden=!text;
      $('score-value-label').hidden=text;
      $('score-color-label').textContent=text?'文字色':'項目';
      for(const key of switches) {
        document.querySelectorAll('[data-score-'+key+']').forEach(button=>{
          button.setAttribute('aria-pressed',String(button.getAttribute('data-score-'+key)===s[key]));
        });
      }
    }
    function syncField(input){
      const key=input.dataset.score,value=score()[key];
      if(input.value!==String(value))input.value=value;
      if(input.type==='range'){
        const label=String(value)+(key==='spacing'?'%':'');
        input.nextElementSibling.value=label;
        input.setAttribute('aria-valuetext',label);
      }
    }
    function syncDuration(){
      const length=host.remaining();
      duration.hidden=!(length>0);
      if(length>0)duration.textContent='動画に合わせる · '+Math.min(120,Math.max(.5,length)).toFixed(2)+'秒';
    }
    function sync(){
      syncRows();syncMode();fields.forEach(syncField);syncDuration();
    }
    function focusRow(index,column) {
      const input=table.querySelector('[data-row="'+index+'"][data-column="'+column+'"]');
      if(input){input.focus();input.select();}
    }
    function focusText(cell){
      if(blocked())return;
      if(!$('editor-panes').hidden)$('tab-settings').click();
      if(score().mode==='text')$('score-free').querySelector('textarea').focus();
      else focusRow(cell?cell.index:0,cell?cell.column:'label');
    }
    for(const key of switches) {
      document.querySelectorAll('[data-score-'+key+']').forEach(button=>button.addEventListener('click',()=>{
        if(blocked())return;
        const value=button.getAttribute('data-score-'+key);
        if(value===score()[key])return;
        score()[key]=value;syncMode();host.edit(null);
      }));
    }
    fields.forEach(input=>input.addEventListener('input',()=>{
      if(blocked())return;
      const key=input.dataset.score;
      score()[key]=input.type==='range'?input.valueAsNumber:input.value;
      if(input.type==='range')syncField(input);
      host.edit(key);
    }));
    table.addEventListener('input',e=>{
      if(blocked() || !e.target.dataset.column)return;
      const d=e.target.dataset;
      score().rows[+d.row][d.column]=e.target.value;
      host.edit(d.row+':'+d.column);
    });
    table.addEventListener('click',e=>{
      if(blocked() || e.target.dataset.removeRow===undefined || score().rows.length===1)return;
      score().rows.splice(+e.target.dataset.removeRow,1);syncRows();host.edit(null);
    });
    function append(){
      if(blocked() || score().rows.length>=api.limit)return;
      score().rows.push({label:'',value:''});syncRows();host.edit(null);focusRow(score().rows.length-1,'label');
    }
    add.addEventListener('click',append);
    table.addEventListener('keydown',e=>{
      if(blocked() || e.isComposing || e.keyCode===229 || !e.target.dataset.column)return;
      const i=+e.target.dataset.row,key=e.target.dataset.column,rows=score().rows;
      if(e.key==='Enter'){
        e.preventDefault();
        if(key==='label')focusRow(i,'value');
        else if(i+1<rows.length)focusRow(i+1,'label');
        else append();
      } else if(e.altKey && ['ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();
        const j=i+(e.key==='ArrowUp'?-1:1);
        if(j<0 || j>=rows.length)return;
        [rows[i],rows[j]]=[rows[j],rows[i]];syncRows();host.edit(null);focusRow(j,key);
      }
    });
    function reset(keys){
      if(blocked())return;
      const defaults=api.defaults();
      keys.forEach(key=>score()[key]=defaults[key]);syncMode();fields.forEach(syncField);host.edit(null);
    }
    $('score-reset-frame').addEventListener('click',()=>reset(['width','left','shift','fit']));
    $('score-reset').addEventListener('click',()=>reset(['font','size','spacing','textY','align','color','valueColor','delimiter']));
    duration.addEventListener('click',()=>{
      const length=host.remaining();
      if(!blocked() && length>0)host.duration(Math.min(120,Math.max(.5,Math.ceil(length*1000-1e-6)/1000)));
    });
    return {sync,syncDuration,focusText};
  }

  // A recognizable movie aperture for the gallery and the unassigned preview.
  // The exported image never includes this artwork or any local file names.
  function guide(c,p,tile){
    const r=api.layout(p).video;
    c.save();c.translate(r.x,r.y);c.scale(r.width/1080,r.height/605);
    c.beginPath();c.rect(0,0,1080,605);c.clip();
    if(tile){
      const sky=c.createLinearGradient(0,0,0,605);
      sky.addColorStop(0,'#3a60b7');sky.addColorStop(.5,'#ffab92');sky.addColorStop(1,'#57256a');
      c.fillStyle=sky;c.fillRect(0,0,1080,605);
      c.fillStyle='#ffe597';c.beginPath();c.arc(780,224,104,0,2*Math.PI);c.fill();
      for(let i=0;i<3;i++) {
        c.beginPath();c.moveTo(-20,605);
        for(let j=0;j<21;j++)c.lineTo(j*56,290+85*i+74*Math.sin(j*.69+i*3)-30*Math.cos(1.7*j));
        c.lineTo(1100,605);c.fillStyle=['#613778','#39255f','#171538'][i];c.fill();
      }
      c.fillStyle='#0b0d2ca0';c.beginPath();c.arc(540,302,112,0,Math.PI*2);c.fill();
      c.fillStyle='#fff';c.beginPath();c.moveTo(507,241);c.lineTo(507,363);c.lineTo(603,302);c.fill();
    }else{
      c.fillStyle='#1c1f2c';c.fillRect(0,0,1080,605);
      c.strokeStyle='#6979bc';c.lineWidth=5;c.setLineDash([20,16]);c.strokeRect(4,4,1072,597);
      c.setLineDash([]);c.fillStyle='#5865f2';c.beginPath();c.arc(540,249,62,0,Math.PI*2);c.fill();
      c.fillStyle='#fff';c.fillRect(514,245,52,8);c.fillRect(536,223,8,52);
      c.font='600 44px "Yu Gothic",Meiryo,sans-serif';c.textAlign='center';c.fillText('動画を選択',540,386);
    }
    c.restore();
  }
  // CEP cannot play every Premiere codec (e.g. ProRes). Fetch one still
  // after scrubbing settles. No background decoder runs during playback.
  function poster(bridge,path,paint,error){
    let timer,request,last=-1,info,image;
    function cancel(){
      clearTimeout(timer);
      if(request)request.abort();
      request=null;last=-1;
    }
    function seek(t){
      t=Math.round(t*1000)/1000;
      if(last===t)return;
      cancel();last=t;
      timer=setTimeout(async()=>{
        const job=request=new AbortController();
        const timeout=setTimeout(()=>job.abort(),15000);
        try{
          if(!info){
            const result=await bridge.playheadInfo(path,job.signal);
            if(job.signal.aborted)return;
            info=result;
          }
          const time=info.duration>0?Math.min(t,Math.max(0,info.duration-.001)):t;
          const data=await bridge.playheadFrame(path,info,time,job.signal);
          if(job.signal.aborted)return;
          const first=!image;
          if(!image){
            image=document.createElement('canvas');
            image.width=info.width;image.height=info.height;
          }
          const ctx=image.getContext('2d'),pixels=ctx.createImageData(image.width,image.height);
          pixels.data.set(data);ctx.putImageData(pixels,0,0);
          paint(image,info.duration,first);
        }catch(_){
          if(request===job)error();
        }finally{
          clearTimeout(timeout);
          if(request===job)request=null;
        }
      },100);
    }
    return {seek,cancel};
  }
  window.CardScorePanel={create,guide,poster};
}());
