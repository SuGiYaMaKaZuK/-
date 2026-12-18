(function (root) {
  'use strict';
  const chart=root.CardLineChart;
  const $=id=>document.getElementById(id);

  function create(editor) {
    const rows=$('line-rows'), data=$('line-data'), settings=$('line-settings');
    const text=$('line-text'), error=$('line-error'), bulk=$('line-bulk');
    const fields=Array.from(document.querySelectorAll('[data-line]'));
    const blocked=()=>editor.busy() || editor.project().mode!=='line';
    const points=()=>editor.project().line.points;
    const rowIndex=input=>Number(input.closest('.line-row').dataset.index);
    let current,entryValue;
    function message(value) {
      error.textContent=value || '';error.hidden=!value;
    }
    function showPaste(open) {
      message('');
      bulk.setAttribute('aria-expanded',String(open));
      $('line-paste').hidden=!open;
      $('line-table').hidden=open;
      $('line-play').hidden=open;
      $('line-add').disabled=open || points().length>=chart.maximum;
      if (open) {
        const quote=s=>s.includes('"')?'"'+s.replace(/"/g,'""')+'"':s;
        text.value=points().map(row=>quote(row.label)+'\t'+row.value).join('\n');
        text.focus();text.select();
      } else text.value='';
    }
    function renderRows() {
      const list=points();
      rows.textContent='';
      $('line-count').textContent=list.length+' / '+chart.maximum;
      list.forEach((point,i)=>{
        const row=document.createElement('div');
        row.className='line-row';row.dataset.index=i;
        for (const key of ['label','value']) {
          const input=document.createElement('input');
          input.type='text';input.dataset.point=key;input.value=point[key];
          input.setAttribute('aria-label',(i+1)+'行目の'+(key==='label'?'項目名':'数値'));
          if (key==='label') input.maxLength=32;
          else {input.inputMode='decimal';input.title='小数は3桁まで。マイナスも使えます';}
          row.appendChild(input);
        }
        function action(name,glyph,title,disabled) {
          const button=document.createElement('button');
          button.type='button';button.dataset.action=name;button.textContent=glyph;
          button.title=(i+1)+'行目を'+title;button.setAttribute('aria-label',button.title);
          button.disabled=disabled;row.appendChild(button);
        }
        action('up','↑','上へ',i===0);action('down','↓','下へ',i===list.length-1);
        action('remove','×','削除',list.length<=2);
        rows.appendChild(row);
      });
      $('line-add').disabled=list.length>=chart.maximum || !$('line-paste').hidden;
    }
    function sync() {
      const p=editor.project(), s=p.line;
      if (p!==current) {current=p;showPaste(false);}
      fields.forEach(el=>{
        if(el.type==='checkbox')el.checked=s[el.dataset.line];
        else el.value=s[el.dataset.line] ?? '';
      });
      renderRows();
    }
    function updateField(event) {
      const el=event.target,key=el.dataset.line;
      if(blocked() || !key || event.isComposing)return;
      const p=editor.project(), s=p.line;
      if(el.type==='number') {
        if(event.type!=='change')return;
        const value=el.value==='' || !Number.isFinite(+el.value)?s[key]:Math.min(+el.max,Math.max(+el.min,+el.value));
        if(key==='weight')s[key]=Math.round(value);
        else {
          const duration=p.duration;
          chart.setTiming(p,key,value);
          if(p.duration!==duration)editor.status('全体の長さを'+p.duration+'秒に延ばしました。');
        }
        editor.change(true);
      } else {
        const value=el.type==='checkbox'?el.checked:el.value;
        if(s[key]===value)return;
        s[key]=value;editor.change(false);
      }
    }
    for (const box of [data,settings]) {
      box.addEventListener('input',updateField);
      box.addEventListener('change',updateField);
    }
    // Revert an unfinished minus, decimal or overlong number to the value
    // from focus-in, not the partially typed value used for the preview.
    rows.addEventListener('focusin',event=>{
      if(event.target.dataset.point==='value')entryValue=points()[rowIndex(event.target)].value;
    });
    function updatePoint(event) {
      const input=event.target,key=input.dataset.point;
      if (blocked() || !key || event.isComposing)return;
      const row=points()[rowIndex(input)];
      const value=key==='value'?chart.numberOf(input.value):input.value;
      if (value===null) {
        input.setAttribute('aria-invalid','true');
        if (event.type==='change') {
          if (entryValue!==undefined && entryValue!==row.value) {row.value=entryValue;editor.change(false);}
          input.value=String(row.value);input.removeAttribute('aria-invalid');
          message('数値を戻しました。±999999999以内、小数は3桁までです。');
        }
        return;
      }
      input.removeAttribute('aria-invalid');message('');
      if (event.type==='change'){
        input.value=String(value);
        if(key==='value')entryValue=value;
      }
      if (row[key]===value)return;
      row[key]=value;editor.change(false);
    }
    rows.addEventListener('input',updatePoint);
    rows.addEventListener('change',updatePoint);
    function focusCell(i,key) {
      const el=rows.children[i].querySelector('[data-point="'+key+'"]');
      el.focus();el.select();
    }
    rows.addEventListener('keydown',event=>{
      const key=event.target.dataset.point;
      if(blocked() || !key || event.key!=='Enter' || event.isComposing || event.keyCode===229)return;
      event.preventDefault();
      const i=rowIndex(event.target);
      if (key==='label')focusCell(i,'value');
      else if(i+1<points().length)focusCell(i+1,'value');
      else event.target.blur();
    });
    function commitRows(i) {
      message('');renderRows();editor.change(false);
      if(i!==undefined)focusCell(i,'label');
    }
    rows.addEventListener('click',event=>{
      const button=event.target.closest('[data-action]');
      if(blocked() || !button || button.disabled)return;
      const list=points(),i=rowIndex(button),action=button.dataset.action;
      if(action==='remove'){
        if(list.length<=2)return;
        list.splice(i,1);commitRows(Math.min(i,list.length-1));
      }else{
        const j=i+(action==='up'?-1:1);
        if(j<0 || j>=list.length)return;
        [list[i],list[j]]=[list[j],list[i]];commitRows(j);
      }
    });
    $('line-add').addEventListener('click',()=>{
      if(blocked() || points().length>=chart.maximum)return;
      const list=points();
      list.push({label:String(list.length+1),value:list[list.length-1].value});
      commitRows(list.length-1);
    });
    function applyPaste(str) {
      let parsed;
      try {parsed=chart.parse(str);}
      catch(e){message(e.message);return;}
      editor.project().line.points=parsed;
      showPaste(false);commitRows();bulk.focus();
      editor.status(parsed.length+'行のデータを反映しました。「戻す」で取り消せます。');
    }
    rows.addEventListener('paste',event=>{
      if(blocked() || !event.clipboardData || !event.target.dataset.point)return;
      const raw=event.clipboardData.getData('text/plain');
      if (/[\r\n]/.test(raw.trim())) {event.preventDefault();applyPaste(raw);return;}
      // Excel appends a newline even when the selection is only one row.
      const single=raw.replace(/[\r\n]+$/,'');
      if (single.includes('\t')) {
        event.preventDefault();
        const cells=single.split('\t'),value=chart.numberOf(cells[1]);
        if (cells.length!==2 || cells[0].length>32 || value===null) {
          message('項目名と数値の2列を選択してください。');return;
        }
        const i=rowIndex(event.target);
        points()[i]={label:cells[0],value};commitRows(i);
      }
    });
    bulk.addEventListener('click',()=>{if(!blocked())showPaste($('line-paste').hidden);});
    $('line-cancel').addEventListener('click',()=>{showPaste(false);bulk.focus();});
    $('line-apply').addEventListener('click',()=>{if(!blocked())applyPaste(text.value);});
    text.addEventListener('keydown',event=>{
      if (blocked() || event.isComposing || event.keyCode===229)return;
      if (event.key==='Escape'){event.preventDefault();showPaste(false);bulk.focus();}
      if (event.key==='Enter' && (event.ctrlKey || event.metaKey)){event.preventDefault();applyPaste(text.value);}
    });
    $('line-play').addEventListener('click',()=>{if(!blocked())editor.play();});
    return {sync};
  }
  root.CardLinePanel={create};
}(window));
