(function () {
  'use strict';
  var get=function (id) { return document.getElementById(id); };
  var dialog=get('font-dialog'), search=get('font-search'), list=get('font-families');
  var notice=get('font-notice'), sample=get('font-sample'), apply=get('font-apply');
  var defaults=['Yu Gothic','Yu Gothic UI','Meiryo','Yu Mincho','MS Gothic','MS Mincho','Arial','Georgia','Courier New'];
  var installed=[], pending=null, target=null, selected='';
  var sampleText=sample.textContent;

  function searchKey(value) {
    return value.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g,function (ch) {
      return String.fromCharCode(ch.charCodeAt(0)+96);
    }).replace(/\s+/g,'');
  }
  function isImpactTitle() {
    return target && target.id==='impact-font' && get('impact-scene').value==='title';
  }
  function updateSample() {
    apply.disabled=list.selectedIndex<0;
    var bundled=isImpactTitle() && list.selectedIndex>=0 && CardImpact.builtIn(list.value);
    if (bundled) CardBridge.loadImpactFont().catch(function(error){
      if (dialog.open && isImpactTitle() && CardImpact.builtIn(list.value)) notice.textContent=error.message;
    });
    sample.style.fontFamily=CardFonts.textFamily(bundled?CardImpact.fontAlias:list.value,sample.textContent,'sans-serif');
  }
  function refreshList() {
    if (!dialog.open || !target) return;
    var families=installed.length ? installed : defaults;
    var names=Array.from(new Set(families.concat(target.value ? [target.value] : [])));
    var query=searchKey(search.value);
    var results=names.filter(function (name) { return searchKey(name).includes(query); });
    var options=document.createDocumentFragment();
    if (isImpactTitle()) {
      results=results.filter(function(name){return !CardImpact.builtIn(name);});
      if (searchKey(CardImpact.titleFont+' 標準 851CHIKARA-DZUYOKU-KANA-A').includes(query)) {
        options.appendChild(new Option(CardImpact.titleFont+'（標準）',CardImpact.titleFont));
      }
    } else if (!query) options.appendChild(new Option('標準の書体',''));
    results.forEach(function (name) { options.appendChild(new Option(name,name)); });
    list.replaceChildren(options);
    list.value=isImpactTitle() && CardImpact.builtIn(selected)?CardImpact.titleFont:selected;
    if (list.selectedIndex<0 && list.options.length) list.selectedIndex=0;
    updateSample();
    notice.textContent=pending ? 'Windowsのフォントを読み込み中…' :
      !list.options.length ? '一致する書体がありません。フォント欄に直接入力することもできます。' :
      !installed.length ? '標準候補を表示中。インストール済みの書体名は直接入力できます。' :
      (isImpactTitle()?list.options.length:results.length)+' 件';
  }
  async function loadFamilies() {
    if (pending) return pending;
    var bridge=window.CardBridge;
    if (!bridge || !bridge.listFontFamilies) { refreshList(); return; }
    pending=Promise.resolve().then(function () { return bridge.listFontFamilies(); });
    refreshList();
    try {
      var names=await pending;
      if (Array.isArray(names) && names.length) installed=Array.from(new Set(names.filter(function (name) {
        return typeof name==='string' && !!name.trim() && CardFonts.valid(name);
      }))).sort(function (a,b) { return a.localeCompare(b,'ja'); });
    } catch (_) { /* Manual input and the last available list stay usable. */ }
    finally { pending=null; refreshList(); }
  }
  function choose() {
    if (!target || list.selectedIndex<0) return;
    if (target.value!==list.value) {
      target.value=list.value;
      target.dispatchEvent(new Event('input',{bubbles:true}));
      target.dispatchEvent(new Event('change',{bubbles:true}));
    }
    dialog.close();
  }
  document.querySelectorAll('[data-font-input]').forEach(function (input) {
    var label=input.closest('label'), wrapper=document.createElement('div'), button=document.createElement('button');
    wrapper.className='font-field';
    label.before(wrapper); wrapper.appendChild(label);
    button.type='button'; button.textContent='選択'; button.setAttribute('aria-label',label.textContent.trim()+'を選択');
    button.setAttribute('aria-haspopup','dialog'); wrapper.appendChild(button);
    button.addEventListener('click',function () {
      if (window.CardPanel.isBusy()) return;
      target=input; selected=input.value; search.value='';
      sample.textContent=sampleText;
      if (isImpactTitle()) {
        var title=CardPanel.getProject().impact;
        var phrase=[title.upper.trim(),title.lower.trim()].filter(Boolean).join('　');
        if (phrase) sample.textContent=Array.from(phrase).slice(0,19).join('');
      }
      dialog.showModal(); refreshList(); search.focus();
      if (!installed.length) loadFamilies();
    });
  });
  search.addEventListener('input',refreshList);
  search.addEventListener('keydown',function (event) {
    if (event.isComposing || event.keyCode===229) return;
    if (event.key==='ArrowDown') { event.preventDefault(); list.focus(); }
    if (event.key==='Enter' && list.selectedIndex>=0) { event.preventDefault(); choose(); }
  });
  list.addEventListener('change',function () { selected=list.value; updateSample(); });
  list.addEventListener('dblclick',choose);
  list.addEventListener('keydown',function (event) {
    if (event.key==='Enter' && !event.isComposing) { event.preventDefault(); choose(); }
  });
  apply.addEventListener('click',choose);
  get('font-refresh').addEventListener('click',loadFamilies);
  get('font-close').addEventListener('click',function () { dialog.close(); });
  dialog.addEventListener('close',function () { target=null; });
}());
