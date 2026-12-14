(function(){
  'use strict';
  const $=id=>document.getElementById(id),bridge=window.CardBridge;
  const dialog=$('queue-dialog'), group=$('queue-group'), all=$('queue-all'), list=$('queue-items');
  const start=$('queue-start'), cancel=$('queue-cancel'), close=$('queue-close'), folder=$('queue-folder');
  const progress=$('queue-progress'), note=$('queue-note'), load=$('queue-import');
  let state, rows=[], busy=false, firstMovie=null;
  function selected(){return rows.filter(row=>row.input.checked);}
  function counts(){
    const chosen=selected(),seconds=chosen.reduce((n,row)=>n+row.item.project.duration,0);
    all.checked=rows.length>0 && chosen.length===rows.length;
    all.indeterminate=chosen.length>0 && !all.checked;
    $('queue-size').textContent=chosen.length+' / '+rows.length+'件 · '+Number(seconds.toFixed(2))+'秒';
    start.disabled=busy || !chosen.length || !bridge.renderBatch;
    start.textContent=chosen.length?'保存先を選んで作成':'演出を選択';
  }
  function feedback(text,error=false){
    note.textContent=text;
    note.classList.toggle('error',error);
    note.title=text;
  }
  function reset(){
    firstMovie=null;folder.hidden=true;progress.hidden=true;
    feedback(bridge.renderBatch?'新しいフォルダーに1件ずつ保存します。':'書き出しはPremiere版で利用できます。');
  }
  function rowFor(item,checked){
    const label=document.createElement('label'), input=document.createElement('input');
    const text=document.createElement('span'), status=document.createElement('small'), detail=document.createElement('span');
    input.type='checkbox';input.checked=checked;
    text.textContent=item.name;text.title=item.name;
    status.textContent=item.project.duration+'秒';detail.hidden=true;
    label.className='queue-row';label.append(input,text,status,detail);list.appendChild(label);
    return {item,input,label,status,detail};
  }
  function populate(filtered){
    list.replaceChildren();reset();
    rows=state.presets.filter(p=>p.groupId===group.value).map(item=>rowFor(item,!filtered || filtered.has(item.id)));
    counts();
  }
  $('queue-open').addEventListener('click',()=>{
    if(busy || window.CardPanel.isBusy() || dialog.open)return;
    state=window.CardLibraryPanel.getState();
    const ids=new Set(state.presets.map(p=>p.groupId));
    group.replaceChildren();
    for(const g of state.groups)if(ids.has(g.id))group.add(new Option('# '+g.name,g.id));
    if(!group.options.length)return;
    if(ids.has(state.activeGroupId))group.value=state.activeGroupId;
    const visible=new Set(Array.from($('saved-gallery').querySelectorAll('[data-open-preset]'),el=>el.dataset.openPreset));
    populate($('main-search').value.trim()?visible:null);
    dialog.showModal();
  });
  group.addEventListener('change',()=>populate());
  all.addEventListener('change',()=>{for(const row of rows)row.input.checked=all.checked;counts();});
  list.addEventListener('change',counts);
  close.addEventListener('click',()=>{if(!busy)dialog.close();});
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>{state=null;rows=[];list.replaceChildren();});
  folder.addEventListener('click',async()=>{
    if(!firstMovie || busy)return;
    try {await bridge.openOutputFolder(firstMovie);}catch(e){feedback(e.message,true);}
  });
  function lock(value){
    busy=value;
    for(const el of [group,load,all,close,...rows.map(row=>row.input)])el.disabled=value;
    start.hidden=value;cancel.hidden=!value;cancel.disabled=false;
    progress.hidden=!value;folder.hidden=value || !firstMovie;
    counts();
  }
  function mark(row,state,status,detail){
    row.label.dataset.state=state;
    row.status.textContent=status;
    row.detail.hidden=!detail;row.detail.textContent=detail || '';
  }
  start.addEventListener('click',async()=>{
    const jobs=selected();
    if(!jobs.length || busy || !bridge.renderBatch)return;
    lock(true);progress.value=0;
    feedback('保存先を選んでください。');
    const previous=jobs.map(row=>[row.label.dataset.state || '',row.status.textContent,row.detail.textContent]);
    for(const row of jobs)mark(row,'waiting','待機');
    function update(data){
      const row=jobs[data.index];
      progress.value=100*(data.index+data.progress/100)/data.total;
      if(data.state==='processing'){
        mark(row,data.state,data.progress+'%');
        if(!data.progress)row.label.scrollIntoView({block:'nearest'});
        if(!cancel.disabled)feedback((data.index+1)+' / '+data.total+'件目　'+row.item.name);
      }else if(data.state==='failed')mark(row,data.state,'失敗',data.error);
      else if(data.state==='cancelled')mark(row,data.state,'中止');
      else {
        mark(row,data.state,data.importError?'保存済み':data.imported?'読込済み':'完了',data.importError);
        row.input.checked=false;counts();
      }
    }
    try {
      const result=await bridge.renderBatch(jobs.map(row=>row.item),{importAfter:load.checked,onUpdate:update});
      if(!result){
        jobs.forEach((row,i)=>mark(row,...previous[i]));
        feedback('保存先の選択をキャンセルしました。');return;
      }
      const saved=result.results.filter(item=>item.outputPath);
      const warnings=saved.filter(item=>item.importError);
      const failed=result.results.length-saved.length;
      const todo=jobs.length-result.results.length;
      for(const row of jobs)if(row.label.dataset.state==='waiting')mark(row,'waiting','未実行');
      if(saved.length)firstMovie=saved[0].outputPath;
      const summary=[(result.cancelled?'中止 · ':'')+saved.length+'件保存'];
      if(warnings.length)summary.push('読み込み失敗 '+warnings.length+'件');
      if(failed)summary.push('失敗 '+failed+'件');
      if(todo)summary.push('未完了 '+todo+'件');
      feedback(summary.join(' · ')+(failed || todo?'。残りを選択中です。':''),!!(warnings.length || failed));
      const issue=jobs.find(row=>!row.detail.hidden);
      if(issue)issue.label.scrollIntoView({block:'nearest'});
    } catch(e){
      jobs.forEach((row,i)=>{if(row.label.dataset.state==='waiting')mark(row,...previous[i]);});
      feedback(e.message,true);
    } finally {lock(false);}
  });
  cancel.addEventListener('click',()=>{
    if(!busy)return;
    cancel.disabled=true;feedback('中止しています。保存済みの動画は残ります。');
    bridge.cancelRender();
  });
}());
