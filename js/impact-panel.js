(function() {
  'use strict';
  const $=id=>document.getElementById(id), api=window.CardImpact;
  const names=['タイトル','質問','4分割','ひと言','縦書き','締め'];
  const namesInk={title:'文字',ask:'光',board:'光',aside:'縁',columns:'文字',end:'強調'};
  const jumpFrames={lead:236,question:320,summary:717,boardColor:717,glitch:671,tag:1145,tail:1145,tagColor:1145};

  function create(host) {
    const editor=$('impact-settings'),bar=$('impact-parts'),select=$('impact-scene'),only=$('impact-only');
    const font=$('impact-font'),color=$('impact-color'),duration=$('impact-duration');
    const hold=$('impact-hold');
    const inputs=Array.from(editor.querySelectorAll('[data-impact]'));
    let selected='title', active='';
    const tabs=api.scenes.map((s,i)=>{
      const button=document.createElement('button');
      button.type='button';button.textContent=names[i];button.title=s.name;
      button.dataset.impactJump=s.id;button.addEventListener('click',()=>show(s.id));
      bar.append(button);
      select.append(new Option((i+1)+'　'+s.name,s.id));
      return button;
    });
    function allowed(){return host.project().mode==='impact' && !host.busy();}
    function show(id) {
      if(!allowed())return;
      const p=host.project(), separate=p.impact.part!=='all' && p.impact.part!==id;
      if(separate)api.choose(p,id);
      selected=id;
      host.jump(id,api.peek(p,id),separate);
      sync();
    }
    function track(time) {
      const p=host.project(), clock=api.at(p,time);
      if(clock.id!==active){
        active=clock.id;
        tabs.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.impactJump===active)));
      }
    }
    function sync(id) {
      const p=host.project(), s=p.impact;
      if(!s || p.mode!=='impact')return;
      selected=s.part!=='all'?s.part:(id || selected);
      const index=api.scenes.findIndex(v=>v.id===selected);
      select.value=selected;only.checked=s.part!=='all';
      duration.max=api.limit(p,selected);
      duration.value=+(s.lengths[index]/60).toFixed(4);
      hold.max=api.limit(p,'end')-(s.lengths[5]-s.tailHold)/60;
      hold.value=+(s.tailHold/60).toFixed(4);
      editor.querySelectorAll('[data-impact-section]').forEach(el=>{el.hidden=el.dataset.impactSection!==selected;});
      for(const field of inputs) {
        const value=s[field.dataset.impact];
        if(field.type==='checkbox')field.checked=value;
        else if(field!==document.activeElement || field.value!==String(value))field.value=value;
        if(field.type==='range')field.nextElementSibling.value=value+'%';
      }
      font.value=s[selected+'Font'] || '';
      font.placeholder=selected==='title'?api.titleFont:'標準';
      color.value=s[selected+'Color'];
      $('impact-color-name').textContent=namesInk[selected];
      editor.querySelector('.impact-grid').hidden=selected==='title' || p.backgroundMode!=='solid';
      editor.querySelector('[data-impact="checks"]').closest('label').hidden=p.backgroundMode!=='solid';
      document.body.dataset.impactScene=selected;
      const hide=!api.slots(p).length;
      if(document.body.classList.contains('impact-no-media')!==hide){
        document.body.classList.toggle('impact-no-media',hide);
        window.dispatchEvent(new Event('cardreveal:media-visibility'));
      }
      bar.classList.toggle('impact-single',only.checked);
      for(const [i,button] of tabs.entries()){
        const t=api.time(p,api.scenes[i].start);
        button.title=api.scenes[i].name+(t===null?'だけ書き出す':'　'+t.toFixed(2)+'秒');
      }
    }
    select.addEventListener('change',()=>show(select.value));
    only.addEventListener('change',()=>{
      if(!allowed())return;
      const p=host.project();
      api.choose(p,only.checked?selected:'all');
      host.jump(selected,api.peek(p,selected),true);
      host.status(only.checked?api.parts(selected)[0].name+'だけを書き出します。':'6場面すべてを書き出します。');
    });
    duration.addEventListener('change',()=>{
      if(!allowed())return;
      const p=host.project(), v=Number(duration.value);
      if(!Number.isFinite(v) || v<=0){sync();return;}
      api.duration(p,Math.max(.5,Math.min(120,v)),selected);
      host.jump(selected,api.peek(p,selected),true);
    });
    hold.addEventListener('change',()=>{
      if(!allowed())return;
      const p=host.project();
      api.hold(p,Number(hold.value));
      host.jump('end',api.time(p,1145),true);
    });
    $('impact-play').addEventListener('click',()=>{
      if(allowed())host.play(api.time(host.project(),api.parts(selected)[0].start));
    });
    editor.addEventListener('input',function(e) {
      const field=e.target;
      if(!allowed())return;
      const key=field===font?selected+'Font':field===color?selected+'Color':field.dataset.impact;
      if(!key)return;
      const p=host.project();
      if(key==='columns' && field.value.split('\n').length>6) {
        field.value=field.value.split('\n').slice(0,6).join('\n');
        host.status('縦書きは改行で6列まで設定できます。');
      }
      let value=field.type==='checkbox'?field.checked:field.value;
      if(field.type==='range'){value=Number(value);field.nextElementSibling.value=value+'%';}
      p.impact[key]=value;
      const target=jumpFrames[key]===undefined?api.peek(p,selected):api.time(p,jumpFrames[key]);
      host.edit(key,target===null?api.peek(p,selected):target);
    });
    return {sync,track,selected:()=>selected};
  }
  window.CardImpactPanel={create};
}());
