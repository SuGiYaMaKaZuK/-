(function () {
  'use strict';
  const $=id=>document.getElementById(id), studio=window.CardStudio;
  const panel=$('template-panel'),grid=panel.querySelector('.base-templates');
  const search=$('tool-search'), category=$('tool-category'), starred=$('tool-favorites');
  const storeKey='nolab.template-stars.v1', entries=[];
  const older={
    cards:['画面','カード めくり flip'],half:['画面','左右 2分割'],trapezoid:['画面','台形 3分割'],
    quad:['画面','4分割 5分割 スライド'],highlight:['解説','光 縁取り 透過'],mystery:['画面','カード'],
    pips:['解説','進行状況 progress'],gallery:['比較','3枚 ギャラリー'],showcase:['解説','紹介'],relic:['解説','アイテム']
  };
  function normalize(s) {
    return s.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)+96));
  }
  function readStars() {
    try {
      const list=JSON.parse(localStorage.getItem(storeKey));
      if(Array.isArray(list))return new Set(list.filter(x=>typeof x==='string'));
    } catch (_) { /* The panel also works without storage access. */ }
    return new Set();
  }
  let stars=readStars(), selected=null, playing=null, animation=0;
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
  function paint(item,seconds) {
    if(!item.canvas)return;
    if(!item.demo)item.demo=window.CardModel.createProject(item.mode);
    window.CardStudioScenes.thumbnail(item.canvas,item.demo,seconds);
    item.painted=true;
  }
  function stop() {
    cancelAnimationFrame(animation);
    if(playing)paint(playing);
    playing=null;
  }
  function animate(item) {
    stop();
    if(!item.canvas || reduce.matches || document.hidden || document.querySelector('dialog[open]'))return;
    if(!item.painted)paint(item);
    playing=item;
    const start=performance.now(), length=Math.min(4,item.demo.duration);
    let last=0;
    function tick(now) {
      if(!playing || item!==playing || document.hidden || $('template-panel-slot').hidden ||
          item.cell.hidden || document.querySelector('dialog[open]')) {stop();return;}
      const fraction=(now-start)/(length*1000);
      if(fraction>=1){stop();return;}
      if(now-last>=1000/25){paint(item,fraction*item.demo.duration);last=now;}
      animation=requestAnimationFrame(tick);
    }
    animation=requestAnimationFrame(tick);
  }
  function mark(item) {
    const active=stars.has(item.mode);
    item.star.setAttribute('aria-pressed',String(active));
    item.star.title=item.title+(active?'をお気に入りから外す':'をお気に入りに追加');
    item.star.setAttribute('aria-label',item.star.title);
    item.star.textContent=active?'★':'☆';
  }
  function toggle(item) {
    if(stars.has(item.mode))stars.delete(item.mode);else stars.add(item.mode);
    try {localStorage.setItem(storeKey,JSON.stringify(Array.from(stars)));} catch (_) {}
    mark(item);
    if(starred.getAttribute('aria-pressed')==='true')filter();
  }
  const observer=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(list=>{
    for(const hit of list) if(hit.isIntersecting){
      const item=entries.find(e=>e.canvas===hit.target);
      if(item && !item.painted)paint(item);
      observer.unobserve(hit.target);
    }
  },{root:panel,rootMargin:'60px'}):null;
  for(const mode of studio.modes) {
    const spec=studio.tools[mode],button=document.createElement('button');
    button.type='button';button.id='template-'+mode;button.className='base-template';
    button.dataset.templateMode=mode;button.setAttribute('aria-label',spec.name);button.title=spec.help;
    const canvas=document.createElement('canvas');
    canvas.width=400;canvas.height=225;canvas.className='mode-thumbnail';canvas.setAttribute('aria-hidden','true');
    const title=document.createElement('span');title.className='mode-title';title.textContent=spec.name;
    button.append(canvas,title);grid.appendChild(button);
  }
  for (const button of grid.querySelectorAll('[data-template-mode]')) {
    const mode=button.dataset.templateMode, spec=studio.tools[mode];
    const cell=document.createElement('div'),star=document.createElement('button');
    star.type='button';star.className='tool-star';cell.className='tool-cell';
    button.before(cell);cell.append(button,star);
    const title=button.getAttribute('aria-label');
    const item={mode,button,cell,star,title,group:spec?spec.group:older[mode][0],
      keywords:normalize([title,mode,button.title,spec?spec.tags:older[mode][1]].join(' ')),
      canvas:spec && button.querySelector('canvas')};
    entries.push(item);
    mark(item);
    star.addEventListener('click',()=>toggle(item));
    if(item.canvas) {
      if(observer)observer.observe(item.canvas);else paint(item);
      button.addEventListener('pointerenter',()=>animate(item));
      button.addEventListener('pointerleave',stop);
      button.addEventListener('focus',()=>{if(button.matches(':focus-visible'))animate(item);});
      button.addEventListener('blur',stop);
      button.addEventListener('click',stop);
    }
  }
  function filter() {
    stop();
    const terms=normalize(search.value).trim().split(/\s+/), type=category.value;
    const only=starred.getAttribute('aria-pressed')==='true';
    const found=[];
    for(const item of entries) {
      item.cell.hidden=(only && !stars.has(item.mode)) ||
        (type==='new'?!item.canvas:type!=='all' && item.group!==type) ||
        !terms.every(term=>item.keywords.includes(term));
      if(!item.cell.hidden)found.push(item);
    }
    selected=found[0] || null;
    $('tool-empty').hidden=!!selected;
    $('tool-empty-text').textContent=only && !stars.size?'☆ でお気に入りに追加できます':'一致する演出がありません';
    $('tool-results').textContent=found.length+'件';
    panel.scrollTop=0;
  }
  function reset() {
    category.value='all';starred.setAttribute('aria-pressed','false');search.value='';filter();search.focus();
  }
  search.addEventListener('input',filter);
  category.addEventListener('change',filter);
  starred.addEventListener('click',()=>{
    starred.setAttribute('aria-pressed',String(starred.getAttribute('aria-pressed')!=='true'));filter();
  });
  $('tool-clear').addEventListener('click',reset);
  search.addEventListener('keydown',e=>{
    if(e.isComposing || e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();reset();}
    if(!selected)return;
    if(e.key==='Enter'){e.preventDefault();selected.button.click();}
    if(e.key==='ArrowDown'){e.preventDefault();selected.button.focus();}
  });
  grid.addEventListener('keydown',e=>{
    if(!e.target.matches('[data-template-mode]') || e.altKey || e.ctrlKey || e.metaKey)return;
    const list=entries.filter(item=>!item.cell.hidden),n=list.findIndex(item=>item.button===e.target);
    const cols=list.filter(item=>item.cell.offsetTop===list[0].cell.offsetTop).length;
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols}[e.key];
    if(!step)return;
    e.preventDefault();
    if(n+step<0)search.focus();
    else if(list[n+step])list[n+step].button.focus();
  });
  document.addEventListener('keydown',e=>{
    if(!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || document.querySelector('dialog[open]'))return;
    const key=e.key.toLowerCase();
    if(key!=='k' && (key!=='f' || window.CardDiscordUI.getView()!=='templates'))return;
    e.preventDefault();e.stopImmediatePropagation();
    window.CardDiscordUI.openTemplates();
    if(key==='k')reset();
    search.focus();search.select();
  },true);
  window.addEventListener('storage',e=>{if(e.key===storeKey){stars=readStars();entries.forEach(mark);filter();}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  filter();
}());
