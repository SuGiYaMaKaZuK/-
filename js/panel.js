(function () {
  'use strict';
  var Model=window.CardModel,Batch=window.CardMediaBatch,Drop=window.CardMediaDrop,Bridge=window.CardBridge || {hasHost:false};
  var $=function(id){return document.getElementById(id);};
  var project=Model.createProject(),selected=project.cards[0].id,currentTime=0,playing=false,renderBusy=false,lastTick=0,drag=null,dirty=false,lastOutput=null;
  var playbackFrame=null, restartOnPlay=false;
  var selectedLayer=null,selectedPoint=0,polygonEditing=false,highlightCache=null,highlightTimer=null,highlightPending=false;
  var media={},pendingCard=null,canvas=$('preview'),ctx=canvas.getContext('2d');
  var palette=['#7546b8','#157d8d','#ad5c2d','#5374ad'];
  var splitPalette=palette.concat('#a14b78');
  var dimCurves = [], displayedCues = null, displayedDuration = 0;
  var history=window.CardHistory.create(60),historyReady=false,historyPending=false,historyQueued=false,historyKey=null,historyWindow=900,historyEpoch=0,editContext=null,editSession=0,ownedURLs={};
  function snapshot(){var sources={};Object.keys(media).sort().forEach(function(id){var item=media[id],c=cardByID(id);if(c)sources[id]={path:item.path,url:item.url,type:c.mediaType,objectURL:item.objectURL};});return {project:project,sources:sources};}
  function pruneURLs(){var keep={};Object.keys(media).forEach(function(id){keep[media[id].url]=true;});history.visit(function(value){Object.keys(value.sources || {}).forEach(function(id){keep[value.sources[id].url]=true;});});Object.keys(ownedURLs).forEach(function(url){if(!keep[url]){URL.revokeObjectURL(url);delete ownedURLs[url];}});}
  function syncHistory(){var info=history.info();$('undo-edit').disabled=renderBusy || !!drag || !info.undo;$('redo-edit').disabled=renderBusy || !!drag || !info.redo;}
  function flushHistory(){if(!historyReady || !historyPending || drag)return;historyPending=false;history.push(snapshot(),{key:historyKey,windowMs:historyWindow});pruneURLs();syncHistory();window.dispatchEvent(new CustomEvent('cardreveal:state'));}
  function edited(key,windowMs){dirty=true;if(!historyReady)return;historyPending=true;historyKey=key===undefined?(editContext && editContext.key):key;historyWindow=windowMs || 900;if(historyQueued || drag)return;historyQueued=true;var epoch=historyEpoch;Promise.resolve().then(function(){if(epoch!==historyEpoch)return;historyQueued=false;flushHistory();});}
  function resetHistory(){historyEpoch++;historyPending=false;historyQueued=false;history.reset(snapshot());pruneURLs();syncHistory();}
  document.addEventListener('focusin',function(){editSession++;});
  ['input','change'].forEach(function(type){document.addEventListener(type,function(event){if(!$('editor-dialog').contains(event.target))return;var t=event.target;if(!t.matches('input,select,textarea'))return;var identity=t.id || [t.dataset.card,t.dataset.field,t.dataset.highlightSetting,t.dataset.layerSetting,t.dataset.mystery,t.dataset.openSlot,t.dataset.showcase,t.dataset.showcaseRow,t.dataset.rowField].join(':');var context={key:'field:'+identity+':'+editSession};editContext=context;Promise.resolve().then(function(){if(editContext===context)editContext=null;});},true);});
  function restoreHistory(value){setPlaying(false);Object.keys(media).forEach(releaseMedia);project=value.project;if(!activeCards().some(function(c){return c.id===selected;}))selected=project.cards[0].id;selectedPoint=Math.min(selectedPoint,project.highlight.points.length-1);polygonEditing=polygonEditing && isHighlight() && project.highlight.shape==='polygon';highlightPending=false;highlightCache=null;clearTimeout(highlightTimer);Object.keys(value.sources || {}).forEach(function(id){var c=cardByID(id);if(c)loadMedia(c,value.sources[id]);});synchronizeMedia();dirty=true;syncSettings();pruneURLs();syncHistory();window.dispatchEvent(new CustomEvent('cardreveal:state'));}
  function stepHistory(forward){if(renderBusy || drag)return;flushHistory();var value=forward?history.redo():history.undo();if(!value)return;restoreHistory(value);status(forward?'設定・配置をやり直しました。':'設定・配置を元に戻しました。');}
  $('undo-edit').addEventListener('click',function(){stepHistory(false);});$('redo-edit').addEventListener('click',function(){stepHistory(true);});
  function textInput(target){return target && (target.isContentEditable || target.matches('textarea,input:not([type=range]):not([type=checkbox]):not([type=color]),select'));}
  document.addEventListener('keydown',function(event){if(event.defaultPrevented || !$('editor-dialog').open || document.querySelector('dialog[open]:not(#editor-dialog)') || textInput(event.target))return;var key=event.key.toLowerCase();if((event.ctrlKey || event.metaKey) && !event.altKey && (key==='z' || key==='y')){event.preventDefault();stepHistory(key==='y' || event.shiftKey);return;}if(event.key===' ' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('button,summary,input')){event.preventDefault();if(!renderBusy)$('play').click();}});
  window.addEventListener('beforeunload',function(){Object.keys(ownedURLs).forEach(function(url){URL.revokeObjectURL(url);});});
  function status(message,error){$('status-text').textContent=message;$('status').classList.toggle('error',!!error);if($('editor-status')){$('editor-status').textContent=message;$('editor-status').classList.toggle('error',!!error);}window.dispatchEvent(new CustomEvent('cardreveal:state'));}
  function defaultRenderNote(){return Bridge.hasHost?'プロジェクトに読み込んだら、タイムラインへドラッグして使えます。':'書き出しはPremiere Proのパネルで行えます。ここでは動きをお試しください。';}
  function reportError(error,friendly){var message=error.message || String(error);$('error-details').hidden=false;$('error-text').textContent=error.technicalDetails || message;status(message?message.slice(0,240):(friendly || '操作を完了できませんでした。「エラーの詳細」を確認してください。'),true);}
  function number(value,fallback){var n=Number(value);return Number.isFinite(n)?n:fallback;}
  function text(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function fileURL(p){if(/^(blob:|data:|https?:|file:)/i.test(p || ''))return p;return encodeURI('file:///'+String(p).replace(/\\/g,'/').replace(/^\/+/, '')).replace(/#/g,'%23').replace(/\?/g,'%3F');}
  function mediaURL(p){return Bridge.mediaURL?Bridge.mediaURL(p):fileURL(p);}
  function isSplit(){return Model.splitCount(project)>0;}
  function isSpin(){return project.mode==='spin';}
  function spinCanvas(width,height) {
    var surface=document.createElement('canvas');surface.width=width;surface.height=height;
    return surface;
  }
  var spinPreview=null;
  function releaseSpin() {
    if (spinPreview) spinPreview.dispose();
    spinPreview=null;
  }
  $('editor-dialog').addEventListener('close',releaseSpin);
  function spinSummary(){
    var seq=CardSpin.sequence(project),count=seq.indices.length;
    $('spin-summary').textContent=(seq.demo?'見本の':'')+count+'点 × '+(seq.count/count)+'セット · 計'+seq.count+'枚';
  }
  var pickup=CardSpin.pickup;
  function pickupTime() {
    var end=pickup.transition(project,project.duration,CardSpin.sequence(project));
    var time=pickup.start(project)+end.seconds+.1;
    var replay=pickup.restartFrame(project,end);
    if(Number.isFinite(replay))time=Math.max(time,replay/project.fps);
    return Math.min(project.duration,time);
  }
  function syncPickup() {
    var on=pickup.enabled(project);
    $('pickup-enabled').checked=on;
    $('pickup-fields').hidden=!on;
    if(!on)return;
    var s=project.spin.pickup,seq=CardSpin.sequence(project),list=$('pickup-slot');
    var index=project.cards.indexOf(cardByID(selected));
    var choices=spinChoices().map(function(i){
      var label=seq.demo?'見本 '+(i+1):'素材 '+(i+1)+' · '+project.cards[i].name;
      return new Option(label,String(i));
    });
    list.replaceChildren(...choices);
    list.value=String(pickup.target(project,seq));
    list.title=list.options[list.selectedIndex].textContent;
    $('pickup-restart-field').hidden=project.cards[Number(list.value)].mediaType!=='video';
    $('pickup-restart').checked=!!s.restart;
    $('pickup-current').disabled=renderBusy || !seq.indices.includes(index);
    $('pickup-start').value=pickup.start(project);
    $('pickup-duration').value=s.duration;
    $('pickup-duration').max=Number((120-pickup.start(project)).toFixed(6));
    $('pickup-start').max=Number((120-s.duration).toFixed(6));
    document.querySelectorAll('[data-pickup-text]').forEach(function(input){
      var value=s[input.dataset.pickupText] || '';
      if(input.value!==value)input.value=value;
    });
    $('pickup-limit').hidden=s.description.split(/\r\n?|\n/).length<=12;
  }
  function updatePickup() {
    setPlaying(false);
    currentTime=pickup.enabled(project)?pickupTime():0;
    restartOnPlay=true;
    edited(null);syncSettings();
  }
  $('pickup-enabled').addEventListener('change',function(){
    if(!isSpin() || renderBusy)return;
    var index=project.cards.indexOf(cardByID(selected)),seq=CardSpin.sequence(project);
    var slot=project.spin.pickup?pickup.target(project,seq):seq.indices.includes(index)?index:seq.indices[0];
    var before=pickup.start(project);
    pickup.toggle(project,this.checked,slot);
    if(this.checked) selected=project.cards[slot].id;
    updatePickup();
    if(before>pickup.start(project))status('全体が120秒に収まるよう、紹介開始を'+pickup.start(project)+'秒に調整しました。');
  });
  $('pickup-restart').addEventListener('change',function(){
    if(renderBusy || !pickup.enabled(project))return;
    project.spin.pickup.restart=this.checked;
    updatePickup();
  });
  function choosePickup(slot) {
    if (renderBusy || !pickup.enabled(project) || !spinChoices().includes(slot))return;
    project.spin.pickup.slot=slot;
    selected=project.cards[slot].id;
    updatePickup();
  }
  $('pickup-slot').addEventListener('change',function(){choosePickup(Number(this.value));});
  $('pickup-current').addEventListener('click',function(){choosePickup(project.cards.indexOf(cardByID(selected)));});
  ['pickup-start','pickup-duration'].forEach(function(id){
    $(id).addEventListener('change',function(){
      if(renderBusy || !pickup.enabled(project))return;
      if(!Number.isFinite(this.valueAsNumber)){syncPickup();return;}
      var value=Math.min(+this.max,Math.max(+this.min,this.valueAsNumber));
      pickup.setTiming(project,id==='pickup-start'?value:pickup.start(project),
        id==='pickup-duration'?value:project.spin.pickup.duration);
      updatePickup();
    });
  });
  $('pickup-fields').addEventListener('input',function(event){
    var field=event.target.dataset.pickupText;
    if(!field || renderBusy || !pickup.enabled(project))return;
    var s=project.spin.pickup;
    s[field]=event.target.value;
    $('pickup-limit').hidden=s.description.split(/\r\n?|\n/).length<=12;
    setPlaying(false);restartOnPlay=true;
    currentTime=Math.max(currentTime,pickupTime());
    edited();draw();
  });
  function previewPickup(play) {
    if(renderBusy || !pickup.enabled(project))return;
    setPlaying(false);
    restartOnPlay=!play;
    currentTime=play?Math.max(0,pickup.start(project)-.7):pickupTime();
    if(!$('editor-panes').hidden)$('tab-preview').click();
    if(play)setPlaying(true);else draw();
  }
  $('pickup-preview').addEventListener('click',function(){previewPickup(false);});
  $('pickup-play').addEventListener('click',function(){previewPickup(true);});
  // When the first real media replaces the demo, bind the selection to a
  // populated slot before committing the change to history.
  function matchPickup() {
    if (isSpin() && project.spin.pickup) project.spin.pickup.slot=pickup.target(project,CardSpin.sequence(project));
  }
  function previewRingEdits() {
    if(pickup.enabled(project) && currentTime>=pickup.start(project)) {
      setPlaying(false);currentTime=0;restartOnPlay=false;
    }
  }
  function spinPeriod(turns) {
    if(!turns)return '回転なし';
    var seconds=pickup.start(project)/turns;
    return '1周 '+Number(seconds.toFixed(seconds<.1?3:2))+'秒';
  }
  function syncSpin(){
    // One turn over the available ring time is 1×. Use the existing turns
    // value for both controls so presets, the preview and export stay in sync.
    var turns=project.spin.turns,period=spinPeriod(turns);
    $('spin-period').textContent=period;
    $('spin-speed-preview').setAttribute('aria-label','先頭から再生、'+period);
    $('spin-speeds').querySelectorAll('button').forEach(function(button){
      var speed=Number(button.dataset.spinSpeed);
      button.setAttribute('aria-pressed',String(speed===turns));
      button.title=pickup.start(project)+'秒で'+speed+'周 · '+spinPeriod(speed);
    });
    var level=project.spin.motion==='fixed' && project.spin.tilt===0;
    $('spin-level').disabled=level;
    $('spin-level').textContent=level?'✓ 真横固定':'真横に固定';
    document.querySelectorAll('[data-spin]').forEach(function(input){input.value=project.spin[input.dataset.spin];});
    spinSummary();
  }
  $('spin-settings').addEventListener('change',function(event){
    var input=event.target,key=input.dataset.spin;
    if(!key || !isSpin() || renderBusy)return;
    var value=input.value;
    if(input.type==='number'){
      if(value.trim()==='' || !Number.isFinite(input.valueAsNumber)){syncSpin();return;}
      value=Math.min(+input.max,Math.max(+input.min,input.valueAsNumber));
    }
    if(key==='density')value=Number(value);
    // A new ring is level. Give an explicitly chosen tilt animation a
    // visible arc, preserving any angle the editor already set.
    if(key==='motion' && value!=='fixed' && project.spin.tilt===0)project.spin.tilt=19;
    project.spin[key]=value;
    previewRingEdits();syncSpin();edited();draw();
  });
  function applyRingSettings(patch) {
    if(!isSpin() || renderBusy)return;
    Object.assign(project.spin,patch);
    previewRingEdits();syncSpin();edited(null);draw();
  }
  $('spin-speeds').addEventListener('click',function(event){
    var button=event.target.closest('[data-spin-speed]');
    if(button && button.getAttribute('aria-pressed')!=='true')applyRingSettings({turns:Number(button.dataset.spinSpeed)});
  });
  $('spin-speed-preview').addEventListener('click',function(){
    if(!isSpin() || renderBusy)return;
    setPlaying(false);restartOnPlay=false;currentTime=0;
    if(!$('editor-panes').hidden)$('tab-preview').click();
    setPlaying(true);
  });
  $('spin-level').addEventListener('click',function(){applyRingSettings({motion:'fixed',tilt:0});});
  $('spin-reset').addEventListener('click',function(){applyRingSettings(CardSpin.defaults());});
  function drawSpin(){
    if(!spinPreview)spinPreview=CardSpinRender.create(spinCanvas);
    var pick=pickup.enabled(project)?pickup.transition(project,currentTime,CardSpin.sequence(project)):null;
    var replayAt=pickup.restartFrame(project,pick)/project.fps;
    canvas.classList.toggle('in-pickup',!!pick);
    var inputs=project.cards.map(function(c,i){
      var item=media[c.id];if(!item)return null;
      if(pick && pick.fade===1 && i!==pick.slot) {
        if(item.el.tagName==='VIDEO' && !item.el.paused)item.el.pause();
        return null;
      }
      if(item.el.tagName==='VIDEO'){
        var localTime=pick && i===pick.slot && currentTime>=replayAt?currentTime-replayAt:currentTime;
        manageVideo(item,{front:true,visible:currentTime<project.duration,mediaTime:c.mediaOffset+localTime});
      }
      return item.ready?item.el:null;
    });
    spinPreview.draw(ctx,project,currentTime,inputs);
  }
  function isScore(){return project.mode==='score';}
  var scorePanel=CardScorePanel.create({
    project:function(){return project;},
    busy:function(){return renderBusy;},
    remaining:function(){
      if(!isScore())return 0;
      var card=project.cards[0],item=media[card.id];
      if(!item || card.mediaType!=='video')return 0;
      var seconds=item.posterDuration || item.el.duration;
      return Number.isFinite(seconds)?Math.max(0,seconds-card.mediaOffset):0;
    },
    duration:function(length){
      setPlaying(false);currentTime=0;project.duration=length;
      edited(null);syncSettings();
    },
    edit:function(key){
      setPlaying(false);
      edited(key?'score:'+key+':'+editSession:null);
      draw();
    }
  });
  var scoreText=null,scoreStamp='',scorePending=false,scoreError=null;
  function releaseScore(){
    if(scoreText)scoreText.width=scoreText.height=1;
    scoreText=null;scoreStamp='';
  }
  $('editor-dialog').addEventListener('close',function(){
    releaseScore();
    Object.keys(media).forEach(function(id){if(media[id].poster)media[id].poster.cancel();});
  });
  function drawScore(){
    var card=project.cards[0],item=media[card.id];
    if(item && item.poster){
      if(!playing && !renderBusy && $('editor-dialog').open)item.poster.seek(card.mediaOffset+currentTime);
    }else if(item && item.el.tagName==='VIDEO')manageVideo(item,{visible:currentTime<project.duration,
      front:true,mediaTime:card.mediaOffset+currentTime});
    CardScore.background(ctx,project);
    if(item && item.ready)CardScore.drawMovie(ctx,project,item.el);
    else if(!item && !card.mediaPath)CardScorePanel.guide(ctx,project,false);
    else if(item && item.failed && item.still)CardScore.drawMovie(ctx,project,item.still);
    if(CardScore.needsFont(project) && !Bridge.scoreFontReady && !scoreError && Bridge.loadScoreFont){
      if(!scorePending){
        scorePending=true;
        Bridge.loadScoreFont().catch(function(error){
          scoreError=error;
          if(isScore())status(error.message,true);
        }).then(function(){
          scorePending=false;
          if(isScore() && $('editor-dialog').open)draw();
        });
      }
      return;
    }
    // A moving clip never needs to measure or paint the text again.
    var stamp=JSON.stringify([project.score,project.width,project.height,canvas.width,canvas.height,!!Bridge.scoreFontReady]);
    if(stamp!==scoreStamp){
      releaseScore();
      scoreText=spinCanvas(canvas.width,canvas.height);
      var paint=scoreText.getContext('2d');
      paint.scale(canvas.width/project.width,canvas.width/project.width);
      CardScore.drawText(paint,project);scoreStamp=stamp;
    }
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(scoreText,0,0);ctx.restore();
  }
  function isTimeTitle(){return project.mode==='time';}
  var timePreview=null;
  function releaseTimeTitle(){
    if(timePreview)timePreview.clear();
    timePreview=null;
  }
  $('editor-dialog').addEventListener('close',releaseTimeTitle);
  function syncTimeField(input){
    var key=input.dataset.time, value=project.time[key];
    if(input.type==='checkbox')input.checked=value;
    else if(input.value!==String(value))input.value=value;
    if(input.type==='range'){
      var suffix=key==='gap' || key==='thickness'?'':'%';
      input.nextElementSibling.value=value+suffix;
      input.setAttribute('aria-valuetext',value+suffix);
    }
  }
  function syncTimeFields(){
    document.querySelectorAll('[data-time]').forEach(syncTimeField);
  }
  function showTimeEdit(key) {
    setPlaying(false);
    if(currentTime<CardTimeTitle.peek(project))currentTime=CardTimeTitle.peek(project);
    restartOnPlay=true;
    edited(key?'time:'+key+':'+editSession:null);
    draw();
  }
  document.querySelectorAll('[data-time]').forEach(function(input){
    input.addEventListener('input',function(){
      if(renderBusy || !isTimeTitle())return;
      var key=input.dataset.time;
      project.time[key]=input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value;
      if(input.type==='range')syncTimeField(input);
      showTimeEdit(key);
    });
  });
  $('time-swap').addEventListener('click',function(){
    if(renderBusy || !isTimeTitle())return;
    var s=project.time;
    ['','Font','Size','Color'].forEach(function(suffix){
      var top='upper'+suffix,bottom='lower'+suffix,temp=s[top];
      s[top]=s[bottom];s[bottom]=temp;
    });
    syncTimeFields();showTimeEdit();
  });
  $('time-reset').addEventListener('click',function(){
    if(renderBusy || !isTimeTitle())return;
    var defaults=CardTimeTitle.defaults();
    $('time-settings').querySelectorAll('[data-time]').forEach(function(input){
      var key=input.dataset.time;project.time[key]=defaults[key];
    });
    syncTimeFields();showTimeEdit();
  });
  $('time-play').addEventListener('click',function(){
    if(renderBusy || !isTimeTitle())return;
    if(!$('editor-panes').hidden)$('tab-preview').click();
    setPlaying(false);restartOnPlay=false;currentTime=0;setPlaying(true);
  });
  function setTimeBackdrop(pattern) {
    if(renderBusy || !isTimeTitle())return;
    var card=project.cards[0];
    if(!card.mediaPath && !media[card.id] && project.time.pattern===pattern)return;
    setPlaying(false);flushHistory();clearMediaSource(card);
    project.time.pattern=pattern;
    project.backgroundMode='transparent';
    edited(null);renderCards();renderEditor();draw();
    status(pattern?'時計柄の背景にしました。':'背景を透過しました。');
  }
  $('time-transparent').addEventListener('click',function(){setTimeBackdrop(false);});
  $('time-pattern').addEventListener('click',function(){setTimeBackdrop(true);});
  function drawTimeTitle(){
    if(!timePreview)timePreview=CardTimeTitle.create(spinCanvas);
    var card=project.cards[0],item=media[card.id];
    if(item && item.el.tagName==='VIDEO')manageVideo(item,{visible:currentTime<project.duration,
      front:true,mediaTime:card.mediaOffset+currentTime});
    timePreview.draw(ctx,project,currentTime,[item && item.ready?item.el:null]);
  }
  function isImpact(){return project.mode==='impact';}
  var impactPreview=null, waitingForTitle=false, titleFontError=null;
  function releaseImpact(){
    if(impactPreview)impactPreview.clear();
    impactPreview=null;
  }
  function focusImpactSlot(card) {
    const slot=project.cards.indexOf(card), id=slot===0?'title':'board';
    if(!activeCards().includes(card))return;
    setPlaying(false);
    restartOnPlay=true;
    currentTime=CardImpact.peek(project,id);
    impactPanel.sync(id);
  }
  function alignImpact(id) {
    const slot=project.cards.findIndex(c=>c.id===selected);
    if(id==='title')selected=project.cards[0].id;
    else if(id==='board' && (slot<1 || slot>4))selected=project.cards[1].id;
    else if(!activeCards().some(c=>c.id===selected))selected=(activeCards()[0] || project.cards[0]).id;
  }
  var impactPanel=CardImpactPanel.create({
    project:function(){return project;},
    busy:function(){return renderBusy;},
    status:status,
    jump:function(id,time,changed){
      setPlaying(false);currentTime=time;restartOnPlay=true;
      alignImpact(id);
      if(changed){edited(null);synchronizeMedia();syncSettings();}
      else {renderCards();renderEditor();draw();}
    },
    edit:function(key,time) {
      setPlaying(false);currentTime=time;restartOnPlay=true;
      edited('impact:'+key+':'+editSession);
      draw();
    },
    play:function(time){
      if(!$('editor-panes').hidden)$('tab-preview').click();
      setPlaying(false);restartOnPlay=false;currentTime=time;setPlaying(true);
    }
  });
  function drawImpact() {
    if(!impactPreview)impactPreview=CardImpactArt.create(spinCanvas);
    const time=playing?currentTime:Math.min(project.duration,currentTime);
    const images=[];
    for(const slot of CardImpact.slots(project)) {
      const card=project.cards[slot],item=media[card.id];
      if(!item)continue;
      const win=CardImpact.mediaWindow(project,slot);
      if(item.el.tagName==='VIDEO') {
        const visible=time>=win.from && time<win.to;
        if(visible)manageVideo(item,{visible:true,front:true,mediaTime:card.mediaOffset+time-win.from});
        else if(!item.el.paused)item.el.pause();
      }
      if(item.ready)images[slot]=item.el;
    }
    if(CardImpact.needsFont(project) && !Bridge.impactFontReady && !titleFontError){
      if(!waitingForTitle){
        waitingForTitle=true;
        Bridge.loadImpactFont().catch(function(error){
          titleFontError=error;
          if(CardImpact.needsFont(project))status(error.message,true);
        }).then(function(){
          waitingForTitle=false;
          if(CardImpact.needsFont(project) && $('editor-dialog').open)draw();
        });
      }
    }else impactPreview.draw(ctx,project,time,images);
    impactPanel.track(time);
    const id=CardImpact.at(project,time).id;
    if(id!==impactPanel.selected() && !renderBusy) {
      impactPanel.sync(id);
      alignImpact(id);renderCards();renderEditor();
    }
  }
  function isGallery(){return project.mode==='gallery';}
  function isShowcase(){return project.mode==='showcase';}
  function isSingleItem(){return isShowcase() || project.mode==='relic';}
  function isMystery(){return project.mode==='mystery';}
  function isHighlight(){return project.mode==='highlight';}
  function splitSettings(){return Model.splitSettings(project);}
  function splitLabels(){return Batch.labels(project);}
  var orderDraft=null;
  function spinChoices() {
    return CardSpin.sequence(project).indices.slice().sort(function (a,b){return a-b;});
  }
  function orderLabels() {
    if(isSpin())return spinChoices().map(function(i){return String(i+1);});
    if (isImpact()) return CardImpact.labels.slice(1);
    if (isSplit() || isGallery()) return splitLabels();
    if (project.mode==='relic') return ['画像・動画','名前','紹介文'];
    if (isShowcase()) return ['画像・動画','名前','レアリティ','説明1','説明2','説明3'];
    if (isHighlight()) return Model.layerSlots(project.highlight).map(function (id) {
      return project.highlight.layers.find(function (layer) { return layer.id===id; }).name;
    });
    var count=project.mode==='pips' ? project.pips.count : Model.activeCards(project).length;
    return Array.from({length:count},function (_,i) { return String(i+1); });
  }
  function splitOrderText() {
    var labels=splitLabels();
    return Model.motionOrder(project).map(function (i) { return labels[i]; }).join(' → ');
  }
  function syncOrder() {
    var labels=orderLabels(), current=Model.motionOrder(project);
    if(isSpin()){
      var choices=spinChoices();
      current=CardSpin.sequence(project).indices.map(function(i){return choices.indexOf(i);});
    }
    $('motion-order').hidden=current.length<2;
    if (orderDraft && (orderDraft.project!==project || orderDraft.mode!==project.mode ||
        orderDraft.labels!==JSON.stringify(labels))) orderDraft=null;
    $('motion-order-title').textContent=isImpact()?'図解の登場順':isSpin()?'手前に来る順番':isHighlight()?'枠の重なり順（奥から手前）':'動く順番';
    $('order-custom').textContent=orderDraft?'キャンセル':'自由指定';
    $('order-custom').setAttribute('aria-expanded',String(!!orderDraft));
    var slots=$('order-slots');
    slots.hidden=!orderDraft;
    slots.textContent='';
    if (orderDraft) {
      labels.forEach(function (label,i) {
        var button=document.createElement('button');
        button.type='button'; button.dataset.orderSlot=i; button.textContent=label;
        button.disabled=orderDraft.slots.includes(i); slots.appendChild(button);
      });
    }
    var display=orderDraft ? orderDraft.slots : current;
    var summary=display.map(function (i) { return labels[i]; }).join(' → ');
    $('order-summary').textContent=orderDraft ?
      (summary ? summary+' ／ ' : '')+(display.length+1)+'番目を選択' : summary;
  }
  function applyOrder(slots) {
    if(isSpin()){
      previewRingEdits();
      var choices=spinChoices();
      var empty=Model.motionOrder(project).filter(function(i){return !choices.includes(i);});
      slots=slots.map(function(i){return choices[i];}).concat(empty);
    }
    Model.applyMotionOrder(project,slots);
    if(isImpact())currentTime=CardImpact.peek(project,'board');
    orderDraft=null; setPlaying(false); restartOnPlay=true;
    edited(null); syncSettings();
    status(isHighlight()?'枠の重なり順を変更しました。':'動く順番を変更しました。');
  }
  $('motion-order').addEventListener('click',function (event) {
    var button=event.target.closest('button');
    if (!button || renderBusy) return;
    var labels=orderLabels();
    if (button.dataset.order) {
      applyOrder(CardMotionOrder.preset(button.dataset.order,labels.length));
    } else if (button.id==='order-custom') {
      orderDraft=orderDraft ? null : {project:project,mode:project.mode,labels:JSON.stringify(labels),slots:[]};
      syncOrder();
    } else if (orderDraft && button.dataset.orderSlot!==undefined) {
      var index=Number(button.dataset.orderSlot);
      if (!orderDraft.slots.includes(index)) orderDraft.slots.push(index);
      if (orderDraft.slots.length===labels.length) applyOrder(orderDraft.slots);
      else {
        syncOrder();
        var next=$('order-slots').querySelector('button:not(:disabled)');
        if (next) next.focus();
      }
    }
  });
  $('editor-dialog').addEventListener('close',function () { orderDraft=null; releaseImpact(); syncOrder(); });
  function activeCards(){return Model.activeCards(project);}
  function cardByID(id){return project.cards.find(function(c){return c.id===id;});}
  function releaseMedia(id){var item=media[id];if(!item)return;if(item.alphaController)item.alphaController.abort();if(item.poster)item.poster.cancel();if(item.cancelPoster)item.cancelPoster();if(item.el.tagName==='VIDEO'){item.el.pause();item.el.removeAttribute('src');item.el.load();}delete media[id];}
  var seekPaint=null;
  function loadMedia(card,info){
    releaseMedia(card.id);if(!info.url && !info.path)return;if(info.objectURL)ownedURLs[info.url]=true;
    var video=(info.type || card.mediaType)==='video',el=document.createElement(video?'video':'img');
    var item={el:el,cardId:card.id,url:info.url || mediaURL(info.path),path:info.path || '',objectURL:!!info.objectURL,ready:false,autoHighlight:!!info.autoHighlight};media[card.id]=item;
    function ready(){
      if(media[item.cardId]!==item)return;
      item.ready=true;
      if(isScore())scorePanel.syncDuration();
      if(video)item.still=window.CardMediaThumbs.frame(el);
      autoFitHighlight(cardByID(item.cardId),item);draw();renderThumbnails();
    }
    el.addEventListener('error',function(){
      if(media[item.cardId]!==item)return;
      if(item.cancelPoster)item.cancelPoster();
      item.ready=false;item.failed=true;
      function unavailable(){
        if(media[item.cardId]!==item)return;
        renderThumbnails();status('「'+cardByID(item.cardId).name+'」をプレビューできません。ファイルの場所や形式を確認してください。',true);
      }
      if(video && isScore() && item.path && Bridge.hasHost && Bridge.playheadInfo && Bridge.playheadFrame){
        if(item.poster)item.poster.cancel();
        item.poster=CardScorePanel.poster(Bridge,item.path,function(still,duration,first){
          if(media[item.cardId]!==item || !isScore())return;
          item.still=still;item.posterDuration=duration;scorePanel.syncDuration();
          if(first && !renderBusy)status('この形式は停止中の映像を表示します。書き出しでは動画になります。');
          renderThumbnails();draw();
        },unavailable);
        draw();
      }else unavailable();
    });
    if(video){
      el.muted=true;el.preload='auto';el.playsInline=true;
      if((project.mode==='quad' || isScore()) && card.mediaOffset>0)el.addEventListener('loadedmetadata',function(){
        if(media[item.cardId]===item && Number.isFinite(el.duration)){
          try{el.currentTime=Math.min(card.mediaOffset,Math.max(0,el.duration-.001));}catch(ignore){}
        }
      });
      item.cancelPoster=window.CardMediaThumbs.firstVideoFrame(el,ready);
      el.addEventListener('seeked',function(){
        if(media[item.cardId]!==item)return;
        item.seekVersion=(item.seekVersion || 0)+1;
        // All sources that finish a seek together need just one redraw.
        if(!playing && seekPaint===null)seekPaint=requestAnimationFrame(function(){
          seekPaint=null;
          if(!playing)draw();
        });
      });
    }else el.addEventListener('load',ready);
    el.src=item.url;
  }
  function autoFitHighlight(card,item){
    if(renderBusy || !isHighlight() || card!==project.cards[0] || !item || !item.ready || !item.autoHighlight)return;
    var sw=item.el.videoWidth || item.el.naturalWidth,sh=item.el.videoHeight || item.el.naturalHeight;if(!sw || !sh)return;
    var factor=Math.min(project.width*.8/sw,project.height*.8/sh),h=project.highlight;
    h.width=Math.max(16,Math.round(sw*factor));h.height=Math.max(16,Math.round(sh*factor));
    card.mediaScale=100;card.mediaX=0;card.mediaY=0;item.autoHighlight=false;edited('media:'+card.id+':'+item.url,30000);
    syncHighlightControls();syncMediaControls();requestHighlightDraw(false);
    status('素材のサイズに合わせました。');
  }
  function synchronizeMedia(){var active=activeCards();Object.keys(media).forEach(function(id){if(!cardByID(id))releaseMedia(id);else if(!active.some(function(c){return c.id===id;}) && media[id].el.tagName==='VIDEO')media[id].el.pause();});active.forEach(function(c){if(c.mediaPath && (!media[c.id] || media[c.id].path!==c.mediaPath))loadMedia(c,{path:c.mediaPath,type:c.mediaType});});}
  function selectCard(id){if(renderBusy)return;selected=id;if(isImpact())focusImpactSlot(cardByID(id));renderCards();renderEditor();draw();}
  function applyMedia(card,info){
    if(renderBusy || !info || cardByID(card.id)!==card)return;
    Batch.assign(card,info,project.mode==='quad' || isTimeTitle() || isScore());
    if(isScore()){setPlaying(false);currentTime=0;}matchPickup();
    if(isImpact())focusImpactSlot(card);
    if(isTimeTitle())project.time.pattern=false;
    loadMedia(card,Object.assign({},info,{autoHighlight:true}));
    edited('media:'+card.id+':'+media[card.id].url,30000);
    renderCards();renderEditor();draw();status('「'+card.name+'」を設定しました。');
  }
  function placeBatch(batch, asCopy) {
    if (renderBusy || drag) throw new Error('操作が終わってからもう一度お試しください。');
    setPlaying(false);
    flushHistory();
    project=batch.project;matchPickup();
    orderDraft=null;
    var first=project.cards[batch.slots[0]],autoFit=isHighlight() && !asCopy;
    selected=first.id;
    batch.slots.forEach(function (slot,i) {
      loadMedia(project.cards[slot],Object.assign({},batch.files[i],{autoHighlight:autoFit}));
    });
    synchronizeMedia();
    // First show the new faces. Pressing Play still starts at the entrance.
    restartOnPlay=true;
    if(isSplit())currentTime=Math.min(project.duration,Model.splitEnd(project));
    else if(project.mode==='cards')currentTime=Math.min(project.duration,Math.max.apply(null,project.cards.map(function(c){return c.flipAt+project.flipDuration;})));
    else if(isImpact())focusImpactSlot(first);
    else if(isMystery())currentTime=Math.min(project.mystery.revealAt,Model.firstShowcaseTime(project.mystery));
    else currentTime=initialPreviewTime();
    edited(autoFit?'media:'+first.id+':'+media[first.id].url:null,30000);
    syncSettings();
    status(batch.files.length+'点を配置しました。Ctrl＋Zでまとめて戻せます。');
  }
  function openBatch(card,files) {
    var original=project;
    window.CardBatchPanel.open({
      project:project, start:activeCards().indexOf(card), loaded:new Set(Object.keys(media)), files:files,
      error:function(error){status(error.message,true);},
      apply:function(batch) {
        if (original!==project || !$('editor-dialog').open) throw new Error('編集対象が変わりました。素材を選び直してください。');
        return placeBatch(batch);
      }
    });
  }
  function receiveFiles(card,files) {
    if (!files || !files.length) return;
    if (renderBusy || !card || cardByID(card.id)!==card || !$('editor-dialog').open || !activeCards().includes(card)) {
      Drop.release(files);
      return;
    }
    if(files.length>1){setPlaying(false);openBatch(card,files);return;}
    selected=card.id;
    applyMedia(card,files[0]);
  }
  function pickMedia(id){
    if(renderBusy)return;
    var card=cardByID(id);
    if(!card)return;
    selectCard(id);
    var multiple=Batch.capacity(project)>1;
    if(Bridge.hasHost && Bridge.pickMedia) {
      Bridge.pickMedia(multiple).then(function(result){
        if (result) receiveFiles(card,Array.isArray(result)?result:[result]);
      }).catch(function(e){reportError(e,'素材を選べませんでした。もう一度お試しください。');});
    } else {
      pendingCard=card;
      $('media-input').multiple=multiple;
      $('media-input').value='';
      $('media-input').click();
    }
  }
  $('media-input').addEventListener('change',function(){
    var card=pendingCard;
    pendingCard=null;
    if (!card || !this.files.length) return;
    try {receiveFiles(card,Drop.fromInput(this.files));}catch(error){status(error.message,true);}
    this.value='';
  });
  $('open-batch').addEventListener('click',function(){
    if(renderBusy || !Batch.capacity(project))return;
    setPlaying(false);
    openBatch(cardByID(selected));
  });
  function nextSpinSlot(){
    return project.cards.find(function(c){return !c.mediaPath && !media[c.id];}) || cardByID(selected);
  }
  $('spin-add').addEventListener('click',function(){
    if(renderBusy || !isSpin())return;
    setPlaying(false);pickMedia(nextSpinSlot().id);
  });
  Drop.bind($('preview-wrap'),{
    multiple:true,limit:12,
    available:function(){return (isSpin() || isTimeTitle() || isScore() || (isImpact() && activeCards().length)) && !movingSource && !drag && !renderBusy && $('editor-dialog').open && !document.querySelector('dialog[open]:not(#editor-dialog)');},
    target:function(){return $('preview-wrap');},
    receive:function(files,target,event){
      setPlaying(false);
      if(isTimeTitle() || isScore()){receiveFiles(project.cards[0],files);return;}
      if(isImpact()){
        var slot=CardImpact.hit(project,currentTime,pointerPosition(event),true);
        if(slot<0){
          Drop.release(files);
          status('「タイトル」の背景か「4分割」の枠にドロップしてください。',true);
          return;
        }
        receiveFiles(project.cards[slot],files);
        return;
      }
      var card=nextSpinSlot();
      if(card.mediaPath || media[card.id])openBatch(card,files);
      else receiveFiles(card,files);
    },
    error:function(error){status(error.message,true);}
  });
  var cardList=$('cards-list'), movingSource=null;
  Drop.bind(cardList, {
    multiple:true, limit:12,
    available:function(){return !movingSource && !renderBusy && $('editor-dialog').open && !document.querySelector('dialog[open]:not(#editor-dialog)');},
    target:function(element){return element.closest('[data-select]');},
    receive:function(files,row){receiveFiles(cardByID(row.dataset.select),files);},
    error:function(error){status(error.message,true);}
  });

  // Internal drags use only a slot ID. Keep the decoded media alive while moving it.
  function swapMedia(from,to,focus) {
    var cards=activeCards(),a=cards.find(c=>c.id===from),b=cards.find(c=>c.id===to);
    if (renderBusy || !a || !b || a===b || (!media[from] && !media[to])) return;
    setPlaying(false);flushHistory();
    var first=media[from],second=media[to];
    Batch.swap(a,b);
    if(isSpin() && project.spin.pickup) {
      var intro=project.spin.pickup, i=project.cards.indexOf(a), j=project.cards.indexOf(b);
      if(intro.slot===i)intro.slot=j;
      else if(intro.slot===j)intro.slot=i;
    }
    delete media[from];delete media[to];
    if(first){first.cardId=to;media[to]=first;}else b.name='カード '+(cards.indexOf(b)+1);
    if(second){second.cardId=from;media[from]=second;}else a.name='カード '+(cards.indexOf(a)+1);
    selected=to;
    if(isImpact())focusImpactSlot(b);
    edited(null);
    renderCards();renderEditor();draw();
    if(focus)cardList.querySelector('.selected').focus();
    status(first && second?'素材を入れ替えました。':'素材を移動しました。');
  }
  function unmarkSwap() {
    var marked=cardList.querySelector('.swap-over');
    if(marked)marked.classList.remove('swap-over');
  }
  function endSwap(){movingSource=null;unmarkSwap();}
  cardList.addEventListener('dragstart',function(e){
    var thumb=e.target.closest('[data-thumb]');
    if(!thumb || renderBusy || !media[thumb.dataset.thumb]) {e.preventDefault();return;}
    movingSource=thumb.dataset.thumb;
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-nolab-slot',movingSource);
  });
  cardList.addEventListener('dragover',function(e){
    if (!movingSource) return;
    var row=e.target.closest('[data-select]');
    if(!row || row.dataset.select===movingSource){unmarkSwap();return;}
    e.preventDefault();
    e.dataTransfer.dropEffect='move';
    if(!row.classList.contains('swap-over')){unmarkSwap();row.classList.add('swap-over');}
  });
  cardList.addEventListener('dragleave',function(e){
    if(movingSource && !cardList.contains(e.relatedTarget))unmarkSwap();
  });
  cardList.addEventListener('drop',function(e){
    if(!movingSource)return;
    e.preventDefault();
    var from=movingSource,row=e.target.closest('[data-select]');
    endSwap();
    if(row)swapMedia(from,row.dataset.select,true);
  });
  window.addEventListener('dragend',endSwap);
  window.addEventListener('blur',endSwap);
  $('editor-dialog').addEventListener('close',endSwap);
  cardList.addEventListener('keydown',function(e){
    if(!e.altKey || e.ctrlKey || e.metaKey || (e.key!=='ArrowUp' && e.key!=='ArrowDown'))return;
    var row=e.target.closest('[data-select]'),cards=activeCards();
    if(!row)return;
    var from=row.dataset.select,to=cards[cards.indexOf(cardByID(from))+(e.key==='ArrowUp'?-1:1)];
    e.preventDefault();
    if(to)swapMedia(from,to.id,true);
  });
  function field(card,key,label,step,min){return '<label>'+label+'<input type="number" data-card="'+text(card.id)+'" data-field="'+key+'" aria-label="'+text(card.name)+' '+label+'" step="'+step+'"'+(min!==undefined?' min="'+min+'"':'')+' value="'+Number(card[key].toFixed(4))+'"></label>';}
  function renderThumbnails(){
    var multiple=activeCards().length>1;
    cardList.querySelectorAll('[data-thumb]').forEach(function(thumb){
      var card=cardByID(thumb.dataset.thumb),item=media[thumb.dataset.thumb];
      var colors=isSplit()?splitPalette:palette;
      thumb.style.backgroundColor=colors[project.cards.indexOf(card)%colors.length];
      thumb.draggable=!!item && multiple;
      thumb.title=thumb.draggable?'クリックで変更 · ドラッグまたはAlt＋↑↓で素材を交換':'画像・動画をドロップ、またはクリックして選択';
      thumb.classList.remove('has-video-frame');
      if(item && item.failed && !(item.poster && item.still)){thumb.textContent='!';thumb.title='プレビューできません。クリックして差し替え';}
      else if(item && card.mediaType!=='video'){
        var image=thumb.querySelector('img');
        if(!image){image=document.createElement('img');image.alt='';image.draggable=false;thumb.replaceChildren(image);}
        if (image.getAttribute('src')!==item.url)image.src=item.url;
      }else if(item && item.still)window.CardMediaThumbs.display(thumb,item.still);
      else thumb.textContent=item && card.mediaType==='video'?'▶':'＋';
    });
  }
  var playhead=window.CardSourcePlayhead;
  function canSetStart(c){
    return (project.mode==='quad' || isScore()) && c.mediaType==='video' && !!(c.mediaPath || media[c.id]);
  }
  function startButton(c,slot,short){
    var stamp=playhead.format(c.mediaOffset);
    var compactStamp=short && stamp.length>9 ? stamp.split('.')[0] : stamp;
    return '<button type="button" class="clip-start" data-playhead="'+text(c.id)+'" aria-haspopup="dialog" '+
      'aria-label="'+text(slot)+'の再生開始位置 '+stamp+' を変更" title="再生開始位置 '+stamp+' を変更">'+
      (short?'開始':'再生開始位置')+' <span class="clip-stamp">'+compactStamp+'</span></button>';
  }
  function openPlayhead(button){
    var id=button.dataset.playhead, c=cardByID(id), item=media[id];
    if(renderBusy || drag || !c || !canSetStart(c))return;
    var index=activeCards().indexOf(c);
    if(index<0)return;
    setPlaying(false);
    flushHistory();
    var slot=isScore()?'左の動画':(index+1)+' · '+splitLabels()[index], inList=cardList.contains(button);
    var pose=isScore()?{visible:true,mediaTime:c.mediaOffset+currentTime}:Model.splitPose(project,index,currentTime,Model.splitPolygons(project)[index]);
    playhead.open({
      name:slot+'　'+c.name, url:item?item.url:mediaURL(c.mediaPath), path:c.mediaPath,
      fps:project.fps, offset:c.mediaOffset, current:pose.visible?pose.mediaTime:null,
      commit:function(time,still){
        if(renderBusy || cardByID(id)!==c || media[id]!==item || !canSetStart(c))return;
        if(time===c.mediaOffset)return;
        selected=id;
        c.mediaOffset=time;
        if(isScore())currentTime=0;
        if(still && item)item.still=still;
        restartOnPlay=true;
        edited(null);
        renderCards();renderEditor();draw();
        var parent=inList?cardList:$('selected-fields');
        var target=Array.from(parent.querySelectorAll('[data-playhead]')).find(function(el){return el.dataset.playhead===id;});
        if(target)target.focus({preventScroll:true});
        status(slot+' の動画を '+playhead.format(time)+' から再生します。');
      }
    });
  }
  $('selected-fields').addEventListener('click',function(event){
    var button=event.target.closest('[data-playhead]');
    if(button)openPlayhead(button);
  });
  function renderCards(){
    var cards=activeCards();$('card-count').value=project.cards.length;
    $('open-batch').querySelector('span').textContent=Batch.capacity(project)>1?'一括配置':'登録素材';
    $('cards-list').innerHTML=cards.map(function(c,i){
      var assigned=!!c.mediaPath || !!media[c.id], movable=project.mode==='cards';
      var slot=isSplit() || isGallery() || isSpin() || isImpact()?splitLabels()[i]:'カード '+(i+1);
      if(isSingleItem() || isHighlight())slot='素材';
      if(isTimeTitle())slot='背景';
      if(isScore())slot='左の動画';
      if(isSplit())slot=(i+1)+' · '+slot;
      var title=assigned?c.name:isTimeTitle()?'画像・動画':slot;
      var time=isMystery()?CardMystery.start(project,i):movable?c.flipAt:null;
      var meta=time!==null?Number(time.toFixed(2))+'秒':assigned?(c.mediaType==='video'?'動画':'画像'):'';
      var hasStart=canSetStart(c);
      return '<article class="card-row'+(hasStart?' has-playhead':'')+(selected===c.id?' selected':'')+'" data-select="'+text(c.id)+'" tabindex="0" aria-label="'+text(title)+'を編集">'+
        '<button type="button" class="source-thumb" data-thumb="'+text(c.id)+'" aria-label="'+text(slot)+'を選ぶ" title="画像・動画をドロップ、またはクリックして選択"></button>'+
        '<div class="card-info"><div class="card-title">'+
        (isSplit() || (assigned && !isSingleItem() && !isHighlight())?'<span class="card-order">'+text(slot)+'</span>':'')+
        (isSplit() && !assigned?'':'<span class="card-name" title="'+text(title)+'">'+text(title)+'</span>')+'</div>'+
        (hasStart?startButton(c,slot,true):meta?'<span class="source-meta">'+meta+'</span>':'')+'</div>'+
        '<button class="media-button" data-media="'+text(c.id)+'" aria-label="'+text(slot)+'を'+(assigned?'変更':'選択')+'">'+(assigned?'変更':'選択')+'</button>'+
        (movable?'<div class="reorder"><button data-move="'+i+'" data-direction="-1" aria-label="めくる順番を前に"'+(i===0?' disabled':'')+'>↑</button><button data-move="'+i+'" data-direction="1" aria-label="めくる順番を後に"'+(i===cards.length-1?' disabled':'')+'>↓</button></div>':'')+'</article>';
    }).join('');
    renderThumbnails();
    var missing=cards.filter(function(c){return !c.mediaPath && !media[c.id];}).length;
    $('missing-media-warning').hidden=!missing || isMystery() || isSingleItem() || isTimeTitle() || isScore();
    $('missing-media-warning').textContent='未設定 '+missing+'枚 · '+(isGallery()?'見本を表示':'単色で表示');
    if(isImpact()){
      $('missing-media-warning').hidden=false;
      $('missing-media-warning').textContent=cards.length?'素材なしでも再生できます。':'この場面は「設定」で文字を編集します。';
    }
    if(isSpin()){
      spinSummary();syncOrder();syncPickup();
      $('spin-add').textContent=missing?'＋ 素材':'素材を変更';
      $('missing-media-warning').textContent=missing===cards.length?'＋ またはプレビューにドロップ':'空き枠を飛ばして繰り返します';
    }
  }
  function renderEditor(){
    var c=cardByID(selected);if(!c)return;var i=project.cards.indexOf(c);
    $('detach-card-media').hidden=!c.mediaPath && !media[c.id];
    document.querySelector('.selected-editor').classList.toggle('impact-has-source',isImpact() && !$('detach-card-media').hidden &&
      activeCards().includes(c) && ['title','board'].includes(impactPanel.selected()));
    document.querySelector('.selected-editor').classList.toggle('score-has-source',isScore() && !$('detach-card-media').hidden);
    if(isScore())scorePanel.syncDuration();
    var backdrop=isTimeTitle() && !$('detach-card-media').hidden;
    document.querySelector('.selected-editor').classList.toggle('time-has-source',backdrop);
    canvas.classList.toggle('has-backdrop',backdrop);
    if(isTimeTitle()){
      var clock=!backdrop && project.time.pattern;
      $('time-transparent').setAttribute('aria-pressed',String(!backdrop && !clock));
      $('time-pattern').setAttribute('aria-pressed',String(clock));
      $('background-badge').textContent=backdrop?(c.mediaType==='video'?'背景動画':'背景画像'):clock?'時計柄':'透過';
      $('export-background-help').textContent=backdrop || clock?'選んだ背景と上下の文字を書き出します。':'透明な背景で、映像に重ねられます。';
    }
    var label=isScore()?'左の動画':isTimeTitle()?'背景':isSplit()?splitLabels()[i]+'のパネル':isImpact()?CardImpact.labels[i]:isGallery() || isSpin()?splitLabels()[i]:isSingleItem() || isHighlight()?'素材':'カード '+(i+1);
    $('selected-name').textContent=label+($('detach-card-media').hidden?'':' · '+c.name);
    $('selected-name').title=$('selected-name').textContent;
    $('selected-name').closest('.editor-top').hidden=(isSingleItem() || isHighlight()) && $('detach-card-media').hidden;
    $('selected-fields').innerHTML=project.mode==='cards'?'<div class="field-grid">'+field(c,'dropAt','登場 (秒)',.1,0)+field(c,'flipAt','めくる (秒)',.1,0)+'</div>':'';
    $('card-details').hidden=isScore() || project.mode==='quad' || (isTimeTitle() && c.mediaType!=='video');
    if(canSetStart(c))$('selected-fields').innerHTML=startButton(c,label,false);
    $('selected-details').innerHTML=$('card-details').hidden?'':(isSplit() || isHighlight() || isMystery() || isSingleItem() || isGallery() || isSpin() || isImpact() || isTimeTitle() || isScore()?'':field(c,'x','カード全体の横の位置 (px)',1)+field(c,'y','カード全体の縦の位置 (px)',1))+field(c,'mediaOffset','動画の再生開始位置 (秒)',.1,0);
    document.querySelector('#card-details summary').textContent=isSplit() || isHighlight() || isMystery() || isSingleItem() || isGallery() || isSpin() || isImpact() || isTimeTitle() || isScore()?'動画の再生開始位置を調整':'カード全体の位置・動画の詳細';
    syncMediaControls();
    syncDimSettings();
  }
  function syncDimTime() {
    var input = $('dim-time');
    if ($('dim-timing').open && document.activeElement !== input) input.value = currentTime.toFixed(2);
  }
  function syncDimSettings() {
    if (project.mode !== 'half') { dimCurves = []; displayedCues = null; return; }
    var sides = project.half.dimming, index = project.cards.findIndex(function (card) { return card.id === selected; });
    var side = sides[index], labels = splitLabels();
    dimCurves = sides.map(Model.dimCurve);
    document.querySelectorAll('[data-dim-side]').forEach(function (button, i) {
      button.textContent = labels[i];
      button.setAttribute('aria-pressed', String(i === index));
    });
    $('dim-initial').checked = side.initial;
    $('dim-amount').value = side.amount;
    $('dim-percent').value = side.amount + '%';
    $('dim-fade').value = side.fade;
    $('dim-time').max = project.duration;
    if (displayedCues !== side.cues || displayedDuration !== project.duration) {
      var list = $('dim-cues');
      list.innerHTML = side.cues.map(function (cue) {
        var label = cue.time.toFixed(2) + '秒　' + (cue.dark ? '暗く' : '戻す');
        if (cue.time >= project.duration) label += '（範囲外）';
        return '<li><button type="button" data-jump="' + cue.time + '">' + label + '</button><button type="button" data-remove="' + cue.time + '" aria-label="' + label + 'を削除">×</button></li>';
      }).join('');
      list.hidden = !side.cues.length;
      displayedCues = side.cues;
      displayedDuration = project.duration;
    }
    syncDimTime();
  }
  function selectedDimming() {
    return project.half.dimming[project.cards.findIndex(function (card) { return card.id === selected; })];
  }
  function updateDimSetting(event) {
    if (renderBusy || project.mode !== 'half') return;
    var input = event.target, side = selectedDimming();
    var key = { 'dim-initial':'initial', 'dim-amount':'amount', 'dim-fade':'fade' }[input.id];
    if (!key) return;
    var value = key === 'initial' ? input.checked : input.valueAsNumber;
    if (key !== 'initial') {
      if (!Number.isFinite(value)) { syncDimSettings(); return; }
      value = Math.max(0, Math.min(Number(input.max), value));
      if (value !== input.valueAsNumber) input.value = value;
    }
    if (side[key] === value) return;
    side[key] = value;
    edited(key === 'initial' ? null : undefined);
    syncDimSettings(); draw();
  }
  $('dim-initial').addEventListener('change', updateDimSetting);
  $('dim-amount').addEventListener('input', updateDimSetting);
  $('dim-amount').addEventListener('change', updateDimSetting);
  $('dim-fade').addEventListener('change', updateDimSetting);
  $('dim-timing').addEventListener('toggle', syncDimTime);
  function seekDimTime(time) {
    setPlaying(false);
    currentTime = Math.max(0, Math.min(project.duration, time));
    $('dim-time').value = currentTime.toFixed(2);
    draw();
  }
  $('dim-time').addEventListener('focus', function () { if (!renderBusy) setPlaying(false); });
  $('dim-time').addEventListener('change', function () {
    if (!renderBusy) seekDimTime(Number.isFinite(this.valueAsNumber) ? this.valueAsNumber : currentTime);
  });
  $('half-dim').addEventListener('click', function (event) {
    if (renderBusy || project.mode !== 'half') return;
    var button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.dimSide !== undefined) { selectCard(project.cards[Number(button.dataset.dimSide)].id); return; }
    if (button.dataset.jump !== undefined) { seekDimTime(Number(button.dataset.jump)); return; }
    var side = selectedDimming();
    if (button.dataset.remove !== undefined) {
      side.cues = side.cues.filter(function (cue) { return cue.time !== Number(button.dataset.remove); });
      edited(null); syncDimSettings(); draw(); $('dim-dark').focus(); return;
    }
    if (button.id !== 'dim-dark' && button.id !== 'dim-light') return;
    setPlaying(false);
    var time = Math.round(currentTime * 100) / 100, dark = button.id === 'dim-dark';
    if (time >= project.duration) { status('切り替えたい時刻を、終了より前に指定してください。'); $('dim-time').focus(); return; }
    side.cues = side.cues.filter(function (cue) { return cue.time !== time; }).concat({ time:time, dark:dark }).sort(function (a,b) { return a.time - b.time; });
    edited(null); syncDimSettings(); draw();
    status(time.toFixed(2) + '秒に「' + (dark ? '暗く' : '明るさを戻す') + '」を設定しました。');
  });
  function syncMediaControls(except){
    var c=cardByID(selected);if(!c)return;
    $('media-x').min=-2*project.width;$('media-x').max=2*project.width;$('media-y').min=-2*project.height;$('media-y').max=2*project.height;
    document.querySelectorAll('[data-media-adjust]').forEach(function(input){
      if(input===except)return;
      var key=input.dataset.mediaAdjust,value=c[key];
      // Keep subpixel crop precision in the project, not in the narrow field.
      input.value=(isSpin() || isTimeTitle() || isScore()) && (key==='mediaX' || key==='mediaY')?Math.round(value*100)/100:value;
    });
  }
  function adjustMedia(e){
    if(renderBusy)return;var input=e.target;if(!input.dataset.mediaAdjust)return;
    var c=cardByID(selected),key=input.dataset.mediaAdjust;
    if(input.value===''){if(e.type==='change')input.value=c[key];return;}
    var value=Number(input.value);if(!Number.isFinite(value))return;
    if(input.hasAttribute('min'))value=Math.max(Number(input.min),value);if(input.hasAttribute('max'))value=Math.min(Number(input.max),value);
    c[key]=value;edited();syncMediaControls(e.type==='input'?input:null);draw();
  }
  document.querySelector('.media-adjust').addEventListener('input',adjustMedia);
  document.querySelector('.media-adjust').addEventListener('change',adjustMedia);
  $('reset-media').addEventListener('click',function(){if(renderBusy)return;var c=cardByID(selected);c.mediaScale=100;c.mediaX=0;c.mediaY=0;edited();syncMediaControls();draw();status('選んだ素材の大きさと位置を標準に戻しました。');});
  $('center-media').addEventListener('click',function(){if(renderBusy)return;var c=cardByID(selected);c.mediaX=0;c.mediaY=0;edited();syncMediaControls();draw();status('素材の大きさを保ち、位置だけ中央に戻しました。');});
  $('cards-list').addEventListener('click',function(e){if(renderBusy)return;var button=e.target.closest('button');if(button && button.dataset.playhead){openPlayhead(button);return;}if(button && (button.dataset.media || button.dataset.thumb)){pickMedia(button.dataset.media || button.dataset.thumb);return;}if(button && button.dataset.move!==undefined){var from=Number(button.dataset.move),to=from+Number(button.dataset.direction);try{project=Model.reorder(project,from,to) || project;}catch(e){reportError(e,'この順番では演出が長くなりすぎます。めくる時刻を少し早めてください。');return;}edited();syncSettings();status('めくる順番を変更しました。');return;}var row=e.target.closest('[data-select]');if(row)selectCard(row.dataset.select);});
  $('cards-list').addEventListener('keydown',function(e){if(renderBusy)return;if((e.key==='Enter' || e.key===' ') && e.target.matches('[data-select]')){e.preventDefault();selectCard(e.target.dataset.select);}});
  function extendDuration(){if(isSpin() || isImpact() || isTimeTitle() || isScore())return;var end=isHighlight() || isMystery() || isSingleItem() || isGallery()?project.duration:(isSplit()?Model.splitEnd(project):Math.max.apply(null,project.cards.map(function(c){return Math.max(c.dropAt+project.dropDuration,c.flipAt+project.flipDuration); })));project.duration=Math.min(120,Math.max(project.duration,Math.ceil(end*10)/10));}
  document.querySelector('.selected-editor').addEventListener('change',function(e){if(renderBusy)return;var input=e.target;if(!input.dataset.field)return;var c=cardByID(input.dataset.card),value=number(input.value,c[input.dataset.field]);if(input.min!=='')value=Math.max(Number(input.min),value);c[input.dataset.field]=value;if(input.dataset.field==='dropAt')c.flipAt=Math.max(c.flipAt,c.dropAt);if(input.dataset.field==='flipAt')c.flipAt=Math.max(c.flipAt,c.dropAt);edited();extendDuration();syncSettings();});
  $('card-count').addEventListener('change',function(){if(renderBusy)return;var count=Math.max(1,Math.min(12,Math.round(number(this.value,project.cards.length))));project=Model.resizeCards(project,count) || project;if(!cardByID(selected))selected=project.cards[0].id;edited();synchronizeMedia();syncSettings();status(isSpin()?'素材枠を'+count+'個に変更しました。':'枚数を変更しました。「横一列」「グリッド」で整列できます。');});
  var linePanel=window.CardLinePanel.create({
    project:function(){return project;},
    busy:function(){return renderBusy;},
    change:function(full){
      setPlaying(false);currentTime=project.duration;restartOnPlay=true;
      edited();
      if(full)syncSettings();else draw();
    },
    play:function(){
      if(!$('editor-panes').hidden)$('tab-preview').click();
      setPlaying(false);restartOnPlay=false;currentTime=0;setPlaying(true);
    },
    status:status
  });
  function syncBackground(){
    var solid=project.backgroundMode==='solid';
    $('background-mode').value=solid?'solid':'transparent';
    $('background-color-field').hidden=!solid;
    $('background-badge').textContent=solid?'背景色あり':'透過';
    $('spin-transparent').checked=!solid;
    $('export-background-help').textContent=solid?'背景色を付けて、そのまま使える動画にします。':'背景が透明なので、映像の上に重ねられます。';
  }
  function syncMode(){
    var mode=project.mode || 'cards';document.body.dataset.mode=mode;
    document.querySelectorAll('[data-mode-only]').forEach(function(el){el.hidden=el.dataset.modeOnly.split(' ').indexOf(mode)<0;});
    document.querySelectorAll('[data-mode-value]').forEach(function(button){var active=button.dataset.modeValue===mode;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});
    var count=Model.splitCount(project),order=count?splitOrderText():'';
    if (mode==='quad') {
      $('quad-count').value=String(count);
      $('quad-layout').options[0].textContent='横'+count+'列';
      $('quad-layout').options[1].textContent=count===5 ? '上3枚・下2枚' : '田の字（2×2）';
    }
    $('split-settings-title').textContent=count+'分割の形と動き';
    $('split-angle-field').hidden=mode==='half' || (mode==='quad' && project.quad.layout==='grid');

    $('selected-label').textContent=isHighlight()?'強調する素材':(isSplit()?'選択中のパネル':'選択中のカード');
    document.querySelector('#advanced-settings summary').textContent=isSplit() || isHighlight() || isMystery() || isSingleItem() || isGallery() || isSpin() || isImpact() || isTimeTitle() || isScore()?'画面サイズ・フレームレート':'画面サイズ・カードの見た目';
    $('preview-keyboard-help').textContent=isHighlight()?'ドラッグで画像と枠を移動 · 矢印1px／Shift＋矢印10px · Space再生（頂点編集時は選んだ頂点を移動）':(isSplit()?'クリックで面を選択 · 矢印で素材を1px移動／Shiftで10px · Space再生':'クリックで選択・ドラッグで配置 · 矢印1px／Shift＋矢印10px · Space再生');
    $('mode-note').textContent=isHighlight()?'画像の外周に、色と光を重ねる':(isSplit()?count+'つの素材が上からスライド':'枚数・場所・めくる順番を自由に');
    $('welcome-title').textContent=isHighlight()?'見せたい画像を、光る外周で囲む。':(isSplit()?count+'つの画面で、一度に見せる。':'上から登場。めくった先に、主役。');
    $('welcome-copy').textContent=isHighlight()?'画像・動画を選んで、枠の形・色・光の重なりを調整できます。':(isSplit()?count+'つの枠に表示する画像・動画を選んでください。':'画像・動画を選んで、並べて、好きな時刻にめくりましょう。');
    $('guide-step-two').textContent=isHighlight()?'外周の形と光を整える':(isSplit()?'配置と登場の速さを決める':'並べて、めくる時刻を決める');
    $('preview-title').textContent=isHighlight()?'画像の外周だけを強調':(isSplit()?order+'の順に登場':'配置とめくるタイミング');

    $('source-description').textContent=isHighlight()?'素材は1つ。別モードの設定も保持します。':(isSplit()?'各パネルに画像や動画を設定。':'選択して編集。↑ ↓ で順番を変更。');
    syncBackground();
    $('card-count').setAttribute('aria-label',isSpin()?'素材枠の数':'カード枚数');
    $('card-count-text').textContent=isSpin()?'枠数':'枚数';
    $('preview').setAttribute('aria-label',isSpin()?'縦動画リング。左右にドラッグして開始角度を調整':'カードをクリックして選択、ドラッグして配置を変更できます。');
    if(isSpin()){
      syncSpin();
      $('source-description').textContent='縦動画か画像を入れてください。複数ファイルをまとめて配置できます。';
      $('preview-title').textContent='縦動画リング';
      $('preview-keyboard-help').textContent='左右にドラッグで開始角度を変更 · クリックで素材を選択 · Space再生';
      $('mode-note').textContent='縦動画を輪に並べて回転';
      $('welcome-title').textContent='縦動画リング';$('welcome-copy').textContent='動画や画像を1点から並べられます。';
      $('guide-step-two').textContent='向き・回転数と傾きを調整';
      $('selected-label').textContent='選択中の素材';
    }else releaseSpin();
    if(isImpact()){
      var section=CardImpact.at(project,currentTime).id;
      alignImpact(section);
      impactPanel.sync(section);
      $('preview-title').textContent='爆発オープニング';
      $('preview').setAttribute('aria-label','爆発オープニング。背景や4分割の枠にドロップ、ドラッグで位置調整、Spaceで再生・一時停止');
      $('preview-keyboard-help').textContent='背景や4分割の枠にドロップ · ドラッグで配置 · Spaceで再生';
      $('source-description').textContent='背景と図解に画像・動画を重ねられます。';
      $('mode-note').textContent='6場面を続けて再生、または1場面を選択';
    }else {
      releaseImpact();
      delete document.body.dataset.impactScene;
      if(document.body.classList.contains('impact-no-media')){
        document.body.classList.remove('impact-no-media');
        window.dispatchEvent(new Event('cardreveal:media-visibility'));
      }
    }
    if(isGallery()){
      document.querySelectorAll('[data-gallery-field]').forEach(function(input){input.value=galleryTarget(input)[input.dataset.galleryField] || '';});
      $('source-description').textContent='各枠の＋に画像・動画を入れてください。';
      $('preview-title').textContent='3枚の画像紹介';$('mode-note').textContent='画像と説明文を順に表示';
      $('preview-keyboard-help').textContent='枠をクリックで選択 · 矢印で素材を移動 · Space再生';
      $('welcome-title').textContent='3枚の画像紹介';$('welcome-copy').textContent='各画像の下に説明文を付けられます。';
      $('guide-step-two').textContent='設定で説明文を入力';
      if(project.backgroundMode==='solid'){
        $('background-badge').textContent='グリッド背景付き';$('export-background-help').textContent='選んだ背景色にグリッドを重ねます。';
      }
    }
    if(isShowcase()){
      document.querySelectorAll('[data-showcase]').forEach(function(input){input.value=project.showcase[input.dataset.showcase] || '';});
      document.querySelectorAll('[data-showcase-row]').forEach(function(input){
        input.value=project.showcase.details[Number(input.dataset.showcaseRow)][input.dataset.rowField] || '';
      });
      $('selected-label').textContent='紹介する素材';
      $('preview-title').textContent='アイテム紹介';$('mode-note').textContent='レアリティ・アイテム名・説明';
      $('source-description').textContent='アイテムの画像・動画を選ぶか、＋にドロップします。';
      $('preview-keyboard-help').textContent='矢印で素材を1px移動／Shiftで10px · Space再生';
      $('background-badge').textContent='登場前・退場後は透明';
    }
    if(mode==='relic'){
      syncIntroText();
      $('selected-label').textContent='紹介する素材';
      $('source-description').textContent='＋に紹介したい画像・動画をドロップします。';
      $('preview-title').textContent='ミステリー紹介シーン';
      $('mode-note').textContent='素材・名前・紹介文';
      $('preview-keyboard-help').textContent='矢印で素材を移動 · Space再生';
      $('background-badge').textContent='演出背景付き';
      $('export-background-help').textContent='紫の背景と回転する素材、名前、紹介文を書き出します。';
    }
    if(isScore()){
      scorePanel.sync();
      $('selected-label').textContent='左の動画';
      $('preview-title').textContent='動画＋テキスト';
      $('preview').setAttribute('aria-label','左に動画、右に文字。空いている枠をクリックして動画を選択、文字をクリックして編集');
      $('preview-keyboard-help').textContent='左に動画をドロップ · ドラッグで位置調整 · 右の文字を選んで編集';
      $('mode-note').textContent='左に動画、右に戦績や自由文';
      $('source-description').textContent='左枠に動画を選んでください。空の枠は書き出されません。';
    }else releaseScore();
    $('tab-settings').textContent=isScore()?'文字・設定':'設定';
    $('tab-media').textContent=isScore()?'動画':isTimeTitle()?'文字・背景':mode==='line'?'データ':'素材';
    $('pane-media').setAttribute('aria-label',isScore()?'左の動画':isTimeTitle()?'上下の文字と背景':mode==='line'?'グラフのデータ':'カードの素材');
    if(isTimeTitle()){
      syncTimeFields();
      $('selected-label').textContent='背景';
      $('preview-title').textContent='日時テロップ';
      $('preview').setAttribute('aria-label','日時テロップ。背景をドロップ、ドラッグで配置、Spaceで再生・一時停止');
      $('preview-keyboard-help').textContent='背景をドロップ · ドラッグで移動 · Spaceで再生';
      $('mode-note').textContent='中央の線から上下に文字を表示';
      $('source-description').textContent='画像・動画を選ぶと背景に使えます。透過で背景を外せます。';
    }else releaseTimeTitle();
    if(mode==='line'){
      linePanel.sync();
      $('preview-title').textContent='折れ線グラフ';
      $('preview').setAttribute('aria-label','折れ線グラフのプレビュー。Spaceで再生・一時停止');
      $('preview-keyboard-help').textContent='Spaceで再生・一時停止';
      $('mode-note').textContent='データ順に左から線を描きます';
      $('source-description').textContent='項目名と数値を入力。↑ ↓ で順番を変更。';
      document.querySelector('#advanced-settings summary').textContent='画面サイズ・フレームレート';
    }
    if(mode==='pips'){
      document.querySelectorAll('[data-pip]').forEach(function(input){input.value=project.pips[input.dataset.pip] || '';});
      syncPipLabels();
      $('preview-title').textContent='進行トラッカー';$('preview-keyboard-help').textContent='Spaceで再生・一時停止';
      document.querySelector('#advanced-settings summary').textContent='画面サイズ・フレームレート';
    }
    $('flip-now').textContent=isMystery()?'いまの位置で開く':'いまの位置でめくる';
    if (isMystery()) {
      var settings=project.mystery;
      document.querySelectorAll('[data-open-slot]').forEach(function(input){
        input.value=Number((settings.openAt[Number(input.dataset.openSlot)]-Model.mysteryArrowsEnd).toFixed(6));
        input.max=120-.5-Model.mysteryFlipDuration-Model.mysteryArrowsEnd;
      });
      document.querySelectorAll('[data-mystery]:not([data-intro])').forEach(function(input){
        input.value=settings[input.dataset.mystery];
      });
      syncIntroText();
      var revealInput=document.querySelector('[data-mystery="revealAt"]');
      revealInput.min=Number(Model.firstShowcaseTime(settings).toFixed(6));
      revealInput.max=119.5;

      $('source-description').textContent='上は1・2、中央右に3、下は5・4。設定で各カードを開く時刻を選べます。';
      $('preview-title').textContent='カードからアイテム紹介へ';
      $('mode-note').textContent='5枚のカードとアイテム紹介';
      $('welcome-title').textContent='5枚の中から主役を紹介';
      $('welcome-copy').textContent='素材を入れて、設定で紹介するカードを選びます。';
      $('guide-step-two').textContent='紹介するカードと説明を設定';
      $('export-background-help').textContent='カードの暗赤色と紹介画面の紫色の背景を含みます。';
      $('background-badge').textContent='演出背景付き';
      $('preview-keyboard-help').textContent='カードをクリックして選択 · 矢印で素材を移動 · Space再生';
    }
    $('preview').title=$('preview-keyboard-help').textContent;
    if(isSplit())document.querySelectorAll('[data-split-setting]').forEach(function(input){var value=splitSettings()[input.dataset.splitSetting];if(value!==undefined)input.value=value;});
    if(isHighlight()){syncHighlightControls();autoFitHighlight(project.cards[0],media[project.cards[0].id]);}
  }
  function setOpening(index,seconds) {
    if (!Number.isFinite(seconds)) return;
    var m=project.mystery, before=m.revealAt, length=project.duration;
    var opening=Math.max(Model.mysteryArrowsEnd,Math.min(120-.5-Model.mysteryFlipDuration,seconds));
    m.openAt[index]=Math.round(opening*100)/100;
    m.revealAt=Math.max(m.revealAt,Number(Model.firstShowcaseTime(m).toFixed(6)));
    project.duration=Math.max(length,m.revealAt+.5);
    edited(); syncSettings();
    var note=(seconds<Model.mysteryArrowsEnd?'矢印がそろう時刻に合わせました。':'')+(index+1)+'枚目は'+m.openAt[index]+'秒で開きます。';
    if (m.revealAt>before) note+='紹介開始を'+m.revealAt+'秒に合わせました。';
    status(note);
  }
  $('mystery-cues').addEventListener('change',function(e){
    if (renderBusy || !isMystery() || e.target.dataset.openSlot===undefined) return;
    var index=Number(e.target.dataset.openSlot);
    if (e.target.value==='') {e.target.value=Number((project.mystery.openAt[index]-Model.mysteryArrowsEnd).toFixed(6));return;}
    setOpening(index,Model.mysteryArrowsEnd+Number(e.target.value));
  });
  function introSettings(){
    return project.mode==='relic' ? project.relic : project.mystery.intros[project.mystery.itemIndex];
  }
  function syncIntroText(){
    var intro=introSettings();
    $('mystery-intro-label').textContent=isMystery() ? (project.mystery.itemIndex+1)+'枚目の紹介文' : '紹介文';
    document.querySelectorAll('[data-intro]').forEach(function(input){
      input.value=intro[input.dataset.mystery] || '';
    });
  }
  $('mystery-settings').addEventListener('input',function(e){
    var input=e.target,key=input.dataset.mystery;
    if (renderBusy || (!isMystery() && project.mode!=='relic') || !input.hasAttribute('data-intro')) return;
    introSettings()[key]=input.value; edited(); draw();
  });
  $('mystery-settings').addEventListener('change',function(e){
    var input=e.target,key=input.dataset.mystery;
    if (renderBusy || !isMystery()) return;
    if (key==='ratio') {
      project.mystery.ratio=input.value;
      if (currentTime>=project.mystery.revealAt) {setPlaying(false);currentTime=Model.mysteryArrowsEnd;}
      edited();draw();return;
    }
    if (key!=='itemIndex' && key!=='revealAt') return;
    var value=input.value==='' ? project.mystery[key] : Number(input.value);
    if (!Number.isFinite(value)) value=project.mystery[key];
    if (key==='itemIndex') {project.mystery.itemIndex=Math.round(Math.max(0,Math.min(4,value)));syncIntroText();edited();draw();return;}
    var min=Number(Model.firstShowcaseTime(project.mystery).toFixed(6));
    project.mystery.revealAt=Math.min(119.5,Math.max(value,min));
    project.duration=Math.max(project.duration,project.mystery.revealAt+.5);
    edited();syncSettings();
    if (value<min) status('最後のカードが開き終わる'+min+'秒に紹介開始を合わせました。');
  });
  $('preview-mystery-item').addEventListener('click',function(){
    if (renderBusy || !isMystery()) return;
    setPlaying(false); restartOnPlay=false; currentTime=Math.min(project.duration,project.mystery.revealAt+CardMystery.transitionDuration(project)+.12);
    if (!$('editor-panes').hidden) document.querySelector('[aria-controls="pane-preview"]').click();
    draw();
  });
  function galleryTarget(input){
    return input.dataset.gallerySlot===undefined ? project.gallery : project.cards[Number(input.dataset.gallerySlot)];
  }
  $('gallery-settings').addEventListener('input',function(event){
    var input=event.target;
    if(renderBusy || !isGallery() || !input.dataset.galleryField)return;
    galleryTarget(input)[input.dataset.galleryField]=input.value;edited();draw();
  });
  $('showcase-settings').addEventListener('input',function(event){
    if(renderBusy || !isShowcase())return;
    var input=event.target;
    if(input.dataset.showcase)project.showcase[input.dataset.showcase]=input.value;
    else if(input.dataset.showcaseRow!==undefined)project.showcase.details[Number(input.dataset.showcaseRow)][input.dataset.rowField]=input.value;
    else return;
    edited();draw();
  });
  function pipOption(s,i){
    var name=s.labels[i].text.trim();
    return name?(i+1)+' · '+name:(i+1)+'マス目';
  }
  function flagNeedsTime(cue){
    return cue!==null && project.duration<cue+CardPips.flagLength+1/project.fps;
  }
  function syncFlagControls(){
    var s=project.pips,cue=CardPips.flagTime(s),button=$('pip-flag-preview');
    var short=flagNeedsTime(cue);
    button.disabled=cue===null;
    button.textContent=short?'旗まで延長':'旗を確認';
    button.title=cue===null?'赤旗を出すマスを選んでください。':
      (short?'旗が止まるまで長さを延ばし、':'')+cue.toFixed(2)+'秒の赤旗を確認します。';
    $('pip-loop').checked=s.loop!==false;
    $('pip-week').disabled=s.count===7 && s.flagSlot===7 && s.loop===false &&
      Model.motionOrder(project).every(function(slot,i){return slot===i && s.labels[i].text==='Day'+(i+1);});
  }
  function syncPipLabels(){
    var slot=$('pip-label-slot'),flag=$('pip-flag-slot'),s=project.pips;
    var index=Math.min(Math.max(0,slot.selectedIndex),s.count-1);
    slot.replaceChildren();flag.replaceChildren();
    flag.add(new Option('なし','0'));
    for(var i=0;i<s.count;i++){
      var name=pipOption(s,i);
      slot.add(new Option(name,String(i)));
      flag.add(new Option(name,String(i+1)));
    }
    // Remember an out-of-range target if the count is temporarily reduced.
    if(s.flagSlot>s.count)flag.add(new Option(s.flagSlot+'マス目（非表示）',String(s.flagSlot)));
    flag.value=String(s.flagSlot || 0);
    slot.selectedIndex=index;
    var label=s.labels[index];
    document.querySelectorAll('[data-pip-label]').forEach(function(input){
      input.value=label[input.dataset.pipLabel] || '';
    });
    syncFlagControls();
  }
  $('pip-label-slot').addEventListener('change',syncPipLabels);
  $('pip-flag-slot').addEventListener('change',function(){
    if(renderBusy || project.mode!=='pips')return;
    project.pips.flagSlot=Number(this.value);
    edited(null);syncPipLabels();draw();
  });
  $('pip-loop').addEventListener('change',function(){
    if(renderBusy || project.mode!=='pips')return;
    project.pips.loop=this.checked;
    edited(null);syncFlagControls();draw();
  });
  $('pip-week').addEventListener('click',function(){
    if(renderBusy || project.mode!=='pips')return;
    setPlaying(false);flushHistory();
    CardPips.setWeek(project.pips);
    project.duration=Math.max(project.duration,CardPips.cycle(project.pips));
    $('pip-label-slot').selectedIndex=0;orderDraft=null;
    currentTime=CardPips.flagTime(project.pips)+CardPips.flagLength;restartOnPlay=true;
    edited(null);syncSettings();
    status('Day1〜Day7に設定しました。元に戻すには「元に戻す」を押します。');
  });
  $('pip-flag-preview').addEventListener('click',function(){
    if(renderBusy || project.mode!=='pips')return;
    var cue=CardPips.flagTime(project.pips);
    if(cue===null)return;
    setPlaying(false);
    if(flagNeedsTime(cue)){
      flushHistory();project.duration=Math.ceil((cue+CardPips.flagLength+.75)*100)/100;
      edited(null);syncSettings();
    }
    if(!$('editor-panes').hidden)$('tab-preview').click();
    currentTime=Math.max(0,cue-.3);restartOnPlay=false;setPlaying(true);
  });
  $('pips-settings').addEventListener('input',function(e){
    var input=e.target,key=input.dataset.pip;
    if(renderBusy || project.mode!=='pips' || input.type==='number') return;
    if(input.dataset.pipLabel){
      var index=$('pip-label-slot').selectedIndex;
      project.pips.labels[index][input.dataset.pipLabel]=input.value;
      if(input.dataset.pipLabel==='text'){
        var name=pipOption(project.pips,index);
        $('pip-label-slot').options[index].text=name;
        $('pip-flag-slot').options[index+1].text=name;
        syncFlagControls();
      }
    }
    else if(key) project.pips[key]=input.value;
    else return;
    edited();draw();
  });
  $('pips-settings').addEventListener('change',function(e){
    var input=e.target,key=input.dataset.pip;
    if(renderBusy || project.mode!=='pips' || input.type!=='number') return;
    var value=input.value==='' ? project.pips[key] : Math.min(+input.max,Math.max(+input.min,+input.value));
    project.pips[key]=key==='count'?Math.round(value):value;
    project.duration=Math.max(project.duration,Math.min(120,CardPips.cycle(project.pips)));
    edited();syncSettings();
  });
  function syncSettings(){
    syncMode();syncOrder();document.querySelectorAll('[data-setting]').forEach(function(input){var value=project[input.dataset.setting];if(input.dataset.setting==='fps' && !Array.from(input.options).some(function(o){return Number(o.value)===value;})){var option=document.createElement('option');option.value=value;option.textContent=value+' fps';input.appendChild(option);}input.value=value;});
    var sizes=$('output-preset');
    var match=Array.from(sizes.options).find(function(o){
      return !o.hidden && +o.dataset.w===project.width && +o.dataset.h===project.height;
    });
    sizes.value=match?match.value:'custom';
    document.querySelector('[data-setting="width"]').max=(isSpin() || isTimeTitle()) && project.height>2160?2160:3840;
    document.querySelector('[data-setting="height"]').max=(isSpin() || isTimeTitle()) && project.width<=2160?3840:2160;
    var durationInput=document.querySelector('[data-setting="duration"]');
    durationInput.step=isScore()?'0.001':isImpact()?'any':isTimeTitle()?'0.01':'0.1';
    durationInput.min=isImpact() && project.impact.part==='all'?3:.5;
    durationInput.max=isImpact()?CardImpact.limit(project,project.impact.part):120;
    if(isImpact())durationInput.value=+project.duration.toFixed(4);
    $('scrub').max=project.duration;currentTime=Math.min(currentTime,project.duration);$('scrub').value=currentTime;$('total-time').textContent=Number(project.duration).toFixed(2);$('canvas-size').textContent=project.width+' × '+project.height;if(!isSpin() && !isImpact() && !isTimeTitle() && !isScore()){canvas.width=Math.min(1600,project.width);canvas.height=Math.round(canvas.width*project.height/project.width);}
    renderCards();renderEditor();fitPreview(true);draw();
  }
  document.querySelectorAll('[data-setting]').forEach(function(input){input.addEventListener('change',function(){if(renderBusy)return;var key=input.dataset.setting;if(input.type==='color')project[key]=input.value;else{var value=number(input.value,project[key]);if(input.hasAttribute('min'))value=Math.max(Number(input.min),value);if(input.hasAttribute('max'))value=Math.min(Number(input.max),value);if(['width','height','fps','cardWidth','cardHeight'].indexOf(key)>=0)value=Math.round(value);if(key==='width' || key==='height'){
      value=Math.round(value/2)*2;
      if(isScore())CardScore.resize(project,key==='width'?value:project.width,key==='height'?value:project.height);
      else if(isTimeTitle())CardTimeTitle.resize(project,key==='width'?value:project.width,key==='height'?value:project.height);
      else if(isImpact())CardImpact.resize(project,key==='width'?value:project.width,key==='height'?value:project.height);
      else if(isSpin())CardSpin.resize(project,key==='width'?value:project.width,key==='height'?value:project.height);
      else project[key]=value;
    }else project[key]=value;
    if (isImpact() && key==='duration') {
      CardImpact.duration(project,value);
      currentTime=CardImpact.peek(project,impactPanel.selected());restartOnPlay=true;
    }
    if (project.mode==='line' && key==='duration') {
      CardLineChart.setTiming(project,key,value);
      currentTime=project.duration;
    }
    if (pickup.enabled(project) && key==='duration') {
      pickup.setTiming(project,value-project.spin.pickup.duration,project.spin.pickup.duration);
      if (project.duration>value+1e-6) status('紹介の長さを保つため、全体を'+project.duration+'秒にしました。');
    }
    if (isMystery() && key==='duration') {
      var minLength=Number((Model.firstShowcaseTime(project.mystery)+.5).toFixed(6));
      project.duration=Math.max(minLength,value);project.mystery.revealAt=Math.min(project.mystery.revealAt,project.duration-.5);
      if (value<minLength) status('5枚の設定時刻に合わせて、演出の長さを'+minLength+'秒にしました。');
    }
    }edited();if(key==='dropDuration' || key==='flipDuration')extendDuration();syncSettings();});});
  $('output-preset').addEventListener('change',function(){
    if(renderBusy)return;
    if(this.value==='custom'){$('advanced-settings').open=true;return;}
    var option=this.selectedOptions[0];
    if(!option || option.hidden)return;
    var w=+option.dataset.w,h=+option.dataset.h;
    if(isSpin() || isImpact() || isTimeTitle() || isScore()){
      (isScore()?CardScore:isTimeTitle()?CardTimeTitle:isImpact()?CardImpact:CardSpin).resize(project,w,h);
      edited(null);syncSettings();
      status(w+' × '+h+(Math.max(w,h)===3840?' · 4Kは書き出し時間と容量が増えます。':' に変更しました。'));
      return;
    }
    var oldW=project.width,oldH=project.height;
    project.width=w;project.height=h;
    if(project.highlight){
      project.highlight.x=Math.round(project.highlight.x/oldW*w);
      project.highlight.y=Math.round(project.highlight.y/oldH*h);
    }
    project.cards.forEach(function(c){c.x=Math.round(c.x/oldW*w);c.y=Math.round(c.y/oldH*h);});
    edited();syncSettings();
    status(project.mode==='line'?'動画の向きを変更しました。':'動画の向きを変更しました。カードの位置を確認してください。');
  });
  document.querySelectorAll('[data-layout]').forEach(function(button){button.addEventListener('click',function(){if(renderBusy)return;try{project=Model.arrange(project,button.dataset.layout,selected) || project;}catch(e){reportError(e,'この画面サイズには並べられません。画面かカードのサイズを調整してください。');return;}edited();currentTime=Math.min(project.duration,Math.max.apply(null,project.cards.map(function(c){return c.dropAt+project.dropDuration;})));setPlaying(false);syncSettings();status(button.dataset.layout==='center'?'選んだカードを画面の中央に移動しました。':'カードを並べました。ドラッグでさらに調整できます。');});});
  $('flip-now').addEventListener('click',function(){if(renderBusy)return;var c=cardByID(selected);if(isMystery()){setPlaying(false);setOpening(project.cards.indexOf(c),currentTime);return;}c.flipAt=Math.max(c.dropAt,currentTime);edited();extendDuration();syncSettings();status(c.flipAt>currentTime?'登場より前にはめくれないため、登場時刻に合わせました。':'選んだカードが'+currentTime.toFixed(2)+'秒からめくれるようにしました。');});
  $('sequence-cards').addEventListener('click',function(){if(renderBusy)return;var interval=Math.max(.1,Math.min(10,number($('sequence-interval').value,.8)));$('sequence-interval').value=interval;try{project=Model.sequence(project,currentTime,interval) || project;edited();syncSettings();status('現在の位置から、'+interval+'秒間隔でめくるようにしました。');}catch(e){reportError(e,'この時刻からは設定できません。再生位置か間隔を短くしてください。');}});
  function coverImage(el,x,y,w,h,card){var sw=el.videoWidth || el.naturalWidth,sh=el.videoHeight || el.naturalHeight;if(!sw || !sh)return;var rect=Model.mediaRect(card,sw,sh,w,h);ctx.drawImage(el,x+rect.x,y+rect.y,rect.width,rect.height);}
  function drawBack(w,h){ctx.fillStyle=project.backColor;ctx.fillRect(-w/2,-h/2,w,h);ctx.save();ctx.strokeStyle=project.borderColor;ctx.globalAlpha=.38;ctx.lineWidth=2;ctx.strokeRect(-w/2+w*.12,-h/2+h*.08,w*.76,h*.84);ctx.restore();}
  function manageVideo(item,pose){
    var video=item.el,duration=Number.isFinite(video.duration)?video.duration:0;
    var precise=project.mode==='quad' || isScore();
    if(precise && !item.ready)return;
    var target=Math.max(0,Math.min(pose.mediaTime || 0,Math.max(0,duration-(precise ? .001 : .04))));
    var tolerance=playing ? .2 : .02;
    if(precise && (!playing || !pose.visible || video.paused))tolerance=.0001;
    if(!video.seeking && Math.abs(video.currentTime-target)>tolerance){
      try{video.currentTime=target;}catch(ignore){}
    }
    if(playing && pose.visible && pose.front && target<duration-(precise ? .001 : .05)){
      if(video.paused)video.play().catch(function(){});
    }else if(!video.paused)video.pause();
  }
  function selectedLayerValue(){return project.highlight.layers.find(function(layer){return layer.id===selectedLayer;});}
  function renderLayers(except){
    syncOrder();
    if(!isHighlight())return;var layers=project.highlight.layers;
    if(!selectedLayerValue())selectedLayer=layers.length?layers[layers.length-1].id:null;
    $('layer-list').innerHTML=layers.length?layers.map(function(layer,i){return '<div class="layer-row'+(layer.id===selectedLayer?' selected':'')+'" data-layer-select="'+text(layer.id)+'" tabindex="0"><input type="checkbox" data-layer-enabled="'+text(layer.id)+'" aria-label="'+text(layer.name)+'を表示"'+(layer.enabled?' checked':'')+'><span class="layer-swatch" data-layer-swatch="'+i+'"></span><span class="layer-name">'+text(layer.name)+'</span><button data-layer-move="'+i+'" data-direction="-1" title="ひとつ奥へ" aria-label="'+text(layer.name)+'を奥へ"'+(i===0?' disabled':'')+'>↑</button><button data-layer-move="'+i+'" data-direction="1" title="ひとつ手前へ" aria-label="'+text(layer.name)+'を手前へ"'+(i===layers.length-1?' disabled':'')+'>↓</button><button data-layer-delete="'+i+'" title="枠を削除" aria-label="'+text(layer.name)+'を削除">×</button></div>';}).join(''):'<p class="empty-layers">枠はありません。「枠を追加」で重ねられます。</p>';
    document.querySelectorAll('[data-layer-swatch]').forEach(function(el){el.style.backgroundColor=layers[Number(el.dataset.layerSwatch)].color;});
    var layer=selectedLayerValue();document.querySelectorAll('[data-layer-setting]').forEach(function(input){input.disabled=renderBusy || !layer;if(input===except)return;var key=input.dataset.layerSetting;input.value=layer?(key==='opacity'?Math.round(layer[key]*100):layer[key]):(input.type==='color'?'#ffffff':'');});$('add-layer').disabled=renderBusy || layers.length>=12;
  }
  function syncPointControls(){
    if(!isHighlight())return;var h=project.highlight;selectedPoint=Math.max(0,Math.min(selectedPoint,h.points.length-1));
    $('selected-point').innerHTML=h.points.map(function(p,i){return '<option value="'+i+'">頂点 '+(i+1)+'</option>';}).join('');$('selected-point').value=selectedPoint;
    $('point-x').value=Number((h.points[selectedPoint].x*100).toFixed(2));$('point-y').value=Number((h.points[selectedPoint].y*100).toFixed(2));
    $('remove-point').disabled=renderBusy || h.points.length<=3;$('add-point').disabled=renderBusy || h.points.length>=12;
  }
  function syncHighlightControls(except,positionOnly){
    if(!isHighlight())return;var h=project.highlight;
    document.querySelectorAll('[data-highlight-setting]').forEach(function(input){var key=input.dataset.highlightSetting;if(key==='x'){input.min=-2*project.width;input.max=2*project.width;}if(key==='y'){input.min=-2*project.height;input.max=2*project.height;}if(input!==except){if(input.type==='checkbox')input.checked=h[key]!==false;else input.value=h[key];}});
    if(positionOnly)return;
    $('highlight-radius-label').hidden=h.shape!=='rounded';$('edit-polygon').hidden=h.shape!=='polygon';$('edit-polygon').setAttribute('aria-pressed',String(polygonEditing));$('edit-polygon').textContent=polygonEditing?'頂点の編集を終える':'頂点を編集';$('add-point').hidden=h.shape!=='polygon' || !polygonEditing;$('remove-point').hidden=h.shape!=='polygon' || !polygonEditing;$('point-controls').hidden=h.shape!=='polygon';
    $('polygon-hint').textContent=h.shape==='polygon'?(polygonEditing?'白い点をドラッグして形を調整。線が交差する位置には動かせません。':'「頂点を編集」で角を動かせます。画像と枠の移動はプレビューをドラッグ。'):'';
    syncPointControls();renderLayers();
  }
  function requestHighlightDraw(defer){
    clearTimeout(highlightTimer);highlightPending=!!defer;
    if(defer)highlightTimer=setTimeout(function(){highlightPending=false;draw();},55);
    draw();
  }
  function frameChanged(e){
    if(renderBusy || !isHighlight())return;var input=e.target,key=input.dataset.highlightSetting;if(!key)return;var h=project.highlight,value=input.type==='checkbox'?input.checked:input.value;
    if(input.type==='number'){if(value===''){if(e.type==='change')input.value=h[key];return;}value=Number(value);if(!Number.isFinite(value))return;if(input.hasAttribute('min'))value=Math.max(Number(input.min),value);if(input.hasAttribute('max'))value=Math.min(Number(input.max),value);if(key==='width' || key==='height')value=Math.round(value);}
    if(key==='shape' && usingSourceContour())h.followAlpha=false;
    h[key]=value;if(key==='shape' || key==='followAlpha')polygonEditing=false;edited();syncHighlightControls(e.type==='input'?input:null,true);
    if(key==='shape' || key==='followAlpha')syncHighlightControls();requestHighlightDraw(e.type==='input' && ['x','y','rotation'].indexOf(key)<0);
  }
  document.querySelectorAll('[data-highlight-setting]').forEach(function(input){input.addEventListener('input',frameChanged);input.addEventListener('change',frameChanged);});
  function layerChanged(e){
    if(renderBusy || !isHighlight())return;var input=e.target,key=input.dataset.layerSetting,layer=selectedLayerValue();if(!key || !layer)return;var value=input.value;
    if(input.type==='number'){if(value===''){if(e.type==='change')input.value=key==='opacity'?layer[key]*100:layer[key];return;}value=Number(value);if(!Number.isFinite(value))return;value=Math.max(Number(input.min),Math.min(Number(input.max),value));if(key==='opacity')value/=100;}
    if(key==='name')value=value.slice(0,40);layer[key]=value;edited();renderLayers(e.type==='input'?input:null);requestHighlightDraw(e.type==='input' && key!=='name');
  }
  document.querySelectorAll('[data-layer-setting]').forEach(function(input){input.addEventListener('input',layerChanged);input.addEventListener('change',layerChanged);});
  $('layer-list').addEventListener('click',function(e){
    if(renderBusy)return;var button=e.target.closest('button'),row=e.target.closest('[data-layer-select]');
    if(button && button.dataset.layerDelete!==undefined){project.highlight.layers.splice(Number(button.dataset.layerDelete),1);edited();renderLayers();requestHighlightDraw(false);return;}
    if(button && button.dataset.layerMove!==undefined){var index=Number(button.dataset.layerMove);Model.reorderHighlightLayer(project,index,index+Number(button.dataset.direction));edited();renderLayers();requestHighlightDraw(false);return;}
    if(row){selectedLayer=row.dataset.layerSelect;if(!e.target.dataset.layerEnabled)renderLayers();}
  });
  $('layer-list').addEventListener('keydown',function(e){if(renderBusy)return;if(e.target.matches('[data-layer-select]') && (e.key==='Enter' || e.key===' ')){e.preventDefault();selectedLayer=e.target.dataset.layerSelect;renderLayers();}});
  $('layer-list').addEventListener('change',function(e){if(renderBusy || !e.target.dataset.layerEnabled)return;var layer=project.highlight.layers.find(function(layer){return layer.id===e.target.dataset.layerEnabled;});if(layer){layer.enabled=e.target.checked;edited();renderLayers();requestHighlightDraw(false);}});
  $('add-layer').addEventListener('click',function(){if(renderBusy)return;try{selectedLayer=Model.addHighlightLayer(project);edited();renderLayers();requestHighlightDraw(false);}catch(e){reportError(e,'枠は12個まで追加できます。');}});
  $('reset-layers').addEventListener('click',function(){
    if(renderBusy)return;
    project.highlight.layers=Model.defaultHighlight(project).layers;
    project.highlight.followAlpha=true;selectedLayer=project.highlight.layers[0].id;polygonEditing=false;
    edited();syncHighlightControls();requestHighlightDraw(false);status('光る縁取りを適用しました。「外側の光」の不透明度で光の強さを調整できます。');
  });
  $('fit-highlight').addEventListener('click',function(){
    if(renderBusy)return;var c=project.cards[0],item=media[c.id],sw=item && (item.el.videoWidth || item.el.naturalWidth),sh=item && (item.el.videoHeight || item.el.naturalHeight);if(!sw || !sh){status('先に画像・動画を選び、読み込みが終わってからお試しください。',true);return;}
    var factor=Math.min(project.width*.8/sw,project.height*.8/sh),h=project.highlight;h.width=Math.max(16,Math.min(3840,Math.round(sw*factor)));h.height=Math.max(16,Math.min(2160,Math.round(sh*factor)));edited();syncHighlightControls();requestHighlightDraw(false);status('外周の枠を素材の縦横比に合わせました。');
  });
  function changePoint(index,x,y){
    var h=project.highlight,old=h.points[index];h.points[index]={x:x,y:y};if(!Model.highlightPolygonValid(h.points)){h.points[index]=old;status('線が交差しないように頂点を動かしてください。',true);syncPointControls();return false;}edited();syncPointControls();requestHighlightDraw(true);return true;
  }
  $('edit-polygon').addEventListener('click',function(){if(renderBusy)return;if(usingSourceContour()){project.highlight.followAlpha=false;edited();}polygonEditing=!polygonEditing;syncHighlightControls();draw();});
  $('selected-point').addEventListener('change',function(){if(renderBusy)return;selectedPoint=Number(this.value);syncPointControls();draw();});
  ['point-x','point-y'].forEach(function(id){$(id).addEventListener('change',function(){if(renderBusy)return;var p=project.highlight.points[selectedPoint],v=Math.max(0,Math.min(100,number(this.value,0)))/100;changePoint(selectedPoint,id==='point-x'?v:p.x,id==='point-y'?v:p.y);});});
  $('add-point').addEventListener('click',function(){if(renderBusy)return;try{selectedPoint=Model.addHighlightPoint(project.highlight,selectedPoint);edited();syncHighlightControls();requestHighlightDraw(false);}catch(e){reportError(e,'頂点は12個まで追加できます。');}});
  $('remove-point').addEventListener('click',function(){if(renderBusy)return;try{Model.removeHighlightPoint(project.highlight,selectedPoint);selectedPoint=Math.min(selectedPoint,project.highlight.points.length-1);edited();syncHighlightControls();requestHighlightDraw(false);}catch(e){reportError(e,'頂点は3個以上必要です。');}});
  function getPreviewAlpha(item,card,rect,scale){
    var el=item.el,video=el.tagName==='VIDEO';
    var w=el.videoWidth || el.naturalWidth,h=el.videoHeight || el.naturalHeight;
    var size=window.CardHighlight.sampleSize(w,h,rect,scale,1000000);
    var time=video?el.currentTime:0;
    var placementKey=[rect.x,rect.y,rect.width,rect.height,project.highlight.width,project.highlight.height,canvas.width/project.width].join('/');
    var key=[size.width,size.height,Math.floor(time*project.fps),item.seekVersion || 0].join('/');
    if(item.alphaBlocked && video)key+=':'+placementKey;
    if(item.alphaSample && (item.alphaSample.key===key || (video && el.seeking)))return item.alphaSample;
    function sample(alpha){
      var previous=item.alphaSample;
      if(video && alpha && previous && previous.alpha && previous.width===size.width && previous.height===size.height){
        var i=0;while(i<alpha.length && alpha[i]===previous.alpha[i])i++;
        if(i===alpha.length)alpha=previous.alpha;
      }
      return {key:key,alpha:alpha,width:size.width,height:size.height};
    }
    if(!item.alphaBlocked){
      try{
        var surface=item.alphaCanvas || (item.alphaCanvas=document.createElement('canvas'));
        if(surface.width!==size.width)surface.width=size.width;
        if(surface.height!==size.height)surface.height=size.height;
        var context=surface.getContext('2d',{willReadFrequently:true});
        context.clearRect(0,0,size.width,size.height);context.drawImage(el,0,0,size.width,size.height);
        item.alphaSample=sample(window.CardHighlight.alphaPlane(context.getImageData(0,0,size.width,size.height).data));
        return item.alphaSample;
      }catch(error){
        if(error.name!=='SecurityError')throw error;
        item.alphaCanvas=null;item.alphaBlocked=true;
      }
    }
    // File URLs in some CEP builds can be displayed but do not allow canvas pixel reads.
    if(!item.alphaController && !item.alphaFailed && Bridge.previewAlpha && item.path){
      var controller=new AbortController(),captured;item.alphaController=controller;
      if(video){
        // Keep the visible video and its asynchronously decoded matte on the same frame.
        key=[size.width,size.height,Math.floor(time*project.fps),item.seekVersion || 0].join('/')+':'+placementKey;
        var frame=project.highlight,displayScale=canvas.width/project.width;
        captured=document.createElement('canvas');captured.width=Math.max(1,Math.round(frame.width*displayScale));captured.height=Math.max(1,Math.round(frame.height*displayScale));
        var paint=captured.getContext('2d');paint.scale(captured.width/frame.width,captured.height/frame.height);
        paint.drawImage(el,rect.x,rect.y,rect.width,rect.height);
      }
      Bridge.previewAlpha(item.path,size,time,controller.signal).then(function(plane){
        if(media[card.id]!==item || controller.signal.aborted)return;
        item.alphaSample=sample(plane.some(function(a){return a!==255;})?plane:null);
        if(captured){item.alphaSample.frame=captured;item.alphaSample.placement=placementKey;}
      }).catch(function(){
        if(media[card.id]===item && !controller.signal.aborted){
          item.alphaFailed=true;status('プレビューで透明度を読み取れませんでした。書き出し時は元の素材から輪郭を計算します。',true);
        }
      }).finally(function(){item.alphaController=null;if(media[card.id]===item && !controller.signal.aborted)draw();});
    }
    return item.alphaSample && (!item.alphaSample.frame || item.alphaSample.placement===placementKey)?item.alphaSample:null;
  }
  function traceHighlightFrame(h,sourceContour){
    if(sourceContour){ctx.beginPath();ctx.rect(0,0,h.width,h.height);ctx.closePath();}
    else window.CardHighlight.trace(ctx,h);
  }
  function usingSourceContour(){
    var item=media[project.cards[0].id];
    return project.highlight.followAlpha!==false && item && item.alphaSample && item.alphaSample.alpha;
  }
  function highlightBitmap(raster){
    var bitmap=document.createElement('canvas');bitmap.width=raster.width;bitmap.height=raster.height;
    var paint=bitmap.getContext('2d'),data=paint.createImageData(raster.width,raster.height);
    data.data.set(raster.pixels);paint.putImageData(data,0,0);return bitmap;
  }
  function drawHighlight(){
    var h=project.highlight,c=project.cards[0],item=media[c.id],scale=Math.min(1,canvas.width/project.width,1000/h.width,1000/h.height);
    if(item && item.el.tagName==='VIDEO')manageVideo(item,{visible:true,front:true,mediaTime:c.mediaOffset+currentTime});
    var inspect=item && item.ready && h.followAlpha!==false;
    var rect,sample;
    if(inspect){
      rect=Model.mediaRect(c,item.el.videoWidth || item.el.naturalWidth,item.el.videoHeight || item.el.naturalHeight,h.width,h.height);
      sample=getPreviewAlpha(item,c,rect,scale);
    }
    var alpha=sample && sample.alpha;
    var cacheKey=JSON.stringify([h.width,h.height,h.shape,h.radius,h.points,h.layers,scale,alpha?rect:null]);
    if((!inspect || sample) && !highlightPending && (!highlightCache || highlightCache.key!==cacheKey || highlightCache.alpha!==alpha)){
      var source=alpha?{alpha:alpha,width:sample.width,height:sample.height,rect:rect}:null;
      var raster=window.CardHighlight.raster(h,scale,source);
      highlightCache={key:cacheKey,alpha:alpha,bitmap:highlightBitmap(raster),padding:raster.padding,scale:scale,width:h.width,height:h.height};
    }
    ctx.save();ctx.translate(h.x,h.y);ctx.rotate(h.rotation*Math.PI/180);ctx.save();ctx.translate(-h.width/2,-h.height/2);traceHighlightFrame(h,alpha);ctx.clip();if(sample && sample.frame)ctx.drawImage(sample.frame,0,0,h.width,h.height);else if(item && item.ready)coverImage(item.el,0,0,h.width,h.height,c);else{ctx.fillStyle=palette[0];ctx.fillRect(0,0,h.width,h.height);}ctx.restore();
    if((!inspect || sample) && highlightCache && highlightCache.width===h.width && highlightCache.height===h.height){var cache=highlightCache;ctx.drawImage(cache.bitmap,-h.width/2-cache.padding/cache.scale,-h.height/2-cache.padding/cache.scale,cache.bitmap.width/cache.scale,cache.bitmap.height/cache.scale);}
    if(polygonEditing && h.shape==='polygon' && !renderBusy){ctx.save();ctx.translate(-h.width/2,-h.height/2);ctx.lineWidth=1/scale;ctx.strokeStyle='#ddd1f5';window.CardHighlight.trace(ctx,h);ctx.stroke();h.points.forEach(function(p,i){ctx.beginPath();ctx.arc(p.x*h.width,p.y*h.height,(i===selectedPoint?6:4.5)/scale,0,Math.PI*2);ctx.fillStyle=i===selectedPoint?'#c19bff':'#ffffff';ctx.fill();ctx.strokeStyle='#49315f';ctx.stroke();});ctx.restore();}
    ctx.restore();
  }
  function drawSplit(){
    var polygons=Model.splitPolygons(project),settings=splitSettings();
    activeCards().forEach(function(c,i){var polygon=polygons[i],pose=Model.splitPose(project,i,currentTime,polygon),item=media[c.id];if(item && item.el.tagName==='VIDEO')manageVideo(item,{visible:pose.visible,front:true,mediaTime:pose.mediaTime});if(!pose.visible)return;
      var frame=Model.splitBounds(polygon),x=frame.x,y=frame.y,w=frame.width,h=frame.height;
      ctx.save();ctx.translate(0,pose.offsetY);ctx.beginPath();polygon.forEach(function(p,j){if(j)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});ctx.closePath();ctx.clip();
      var gain = dimCurves[i] ? Model.dimGain(dimCurves[i], currentTime) : 1;
      if (gain < 1) ctx.filter = 'brightness(' + gain + ')';
      if(item && item.ready)coverImage(item.el,x,y,w,h,c);else{ctx.fillStyle=splitPalette[i];ctx.fillRect(x,y,w,h);}
      if (gain < 1) ctx.filter = 'none';
      if(settings.borderWidth>0){ctx.strokeStyle=settings.borderColor;ctx.lineWidth=settings.borderWidth;ctx.beginPath();function segment(a,b){ctx.moveTo(polygon[a].x,polygon[a].y);ctx.lineTo(polygon[b].x,polygon[b].y);}
        if(polygon[0].x>0)segment(0,3);
        if(polygon[1].x<project.width)segment(1,2);
        if(y>0)segment(0,1);
        if(y+h<project.height)segment(3,2);
        ctx.stroke();}
      ctx.restore();
    });
    if (project.mode === 'half') syncDimTime();
  }
  function draw(){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);var scale=canvas.width/project.width;ctx.scale(scale,scale);
    if(isImpact() || isTimeTitle() || isScore()){
      if(isScore())drawScore();else if(isTimeTitle())drawTimeTitle();else drawImpact();
      $('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;
    }
    if(isSpin()){
      drawSpin();$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;
    }
    if(isGallery()){
      var pictures=activeCards().map(function(card,i){
        var source=media[card.id];if(!source)return null;
        var start=CardGallery.start(project,i);
        if(source.el.tagName==='VIDEO')manageVideo(source,{front:true,visible:currentTime>=start && currentTime<project.duration,mediaTime:card.mediaOffset+Math.max(0,currentTime-start)});
        return source.ready?source.el:null;
      });
      CardGallery.draw(ctx,project,currentTime,pictures);$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;
    }
    if(isSingleItem()){
      var card=project.cards[0],source=media[card.id];
      if(source && source.el.tagName==='VIDEO')manageVideo(source,{front:true,visible:currentTime<project.duration,mediaTime:card.mediaOffset+currentTime});
      var drawScene=isShowcase() ? CardShowcase.draw : CardMystery.drawRelic;
      drawScene(ctx,project,currentTime,source && source.ready ? source.el : null);
      $('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;
    }
    if(project.mode==='pips' || project.mode==='line'){(project.mode==='line'?CardLineChart:CardPips).draw(ctx,project,currentTime);$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;}
    if (isMystery()) {
      var images=activeCards().map(function(card,i) {
        var source=media[card.id]; if (!source) return null;
        if (source.el.tagName==='VIDEO') {
          var end=i===project.mystery.itemIndex ? project.duration : project.mystery.revealAt+CardMystery.transitionDuration(project);
          manageVideo(source,{front:true,visible:currentTime>=CardMystery.start(project,i) && currentTime<end,
            mediaTime:card.mediaOffset+CardMystery.mediaTime(project,Math.min(currentTime,end),i)});
        }
        return source.ready ? source.el : null;
      });
      CardMystery.draw(ctx,project,currentTime,images); $('current-time').textContent=currentTime.toFixed(2); $('scrub').value=currentTime; return;
    }
    if(project.backgroundMode==='solid'){ctx.fillStyle=project.backgroundColor || '#10131c';ctx.fillRect(0,0,project.width,project.height);}if(isHighlight()){drawHighlight();$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;}if(isSplit()){drawSplit();$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;return;}project.cards.forEach(function(c,i){var pose=Model.pose(project,c,currentTime),item=media[c.id];if(item && item.el.tagName==='VIDEO')manageVideo(item,pose);if(!pose.visible)return;var w=project.cardWidth,h=project.cardHeight,squeeze=Math.max(.003,Math.abs(pose.scaleX));ctx.save();ctx.translate(pose.x,pose.y);ctx.scale(squeeze,1);ctx.fillStyle=project.backColor;ctx.fillRect(-w/2,-h/2,w,h);ctx.save();ctx.beginPath();ctx.rect(-w/2,-h/2,w,h);ctx.clip();if(pose.front){if(item && item.ready)coverImage(item.el,-w/2,-h/2,w,h,c);else{ctx.fillStyle=palette[i%palette.length];ctx.fillRect(-w/2,-h/2,w,h);}}else drawBack(w,h);ctx.restore();ctx.strokeStyle=project.borderColor;ctx.lineWidth=3;ctx.strokeRect(-w/2+1.5,-h/2+1.5,w-3,h-3);ctx.restore();if(c.id===selected && !playing && !renderBusy){ctx.save();ctx.translate(pose.x,pose.y);ctx.strokeStyle='#d5bcff';ctx.lineWidth=1.4/scale;ctx.setLineDash([5/scale,4/scale]);ctx.strokeRect(-w*squeeze/2-7/scale,-h/2-7/scale,w*squeeze+14/scale,h+14/scale);ctx.restore();}});$('current-time').textContent=currentTime.toFixed(2);$('scrub').value=currentTime;}
  function setPlaying(value){
    if(playing===value)return;
    playing=value;lastTick=0;
    $('play').textContent=value?'Ⅱ':'▶';$('play').setAttribute('aria-label',value?'一時停止':'再生');
    if(value){
      playbackFrame=requestAnimationFrame(tick);
    }else{
      if(playbackFrame!==null)cancelAnimationFrame(playbackFrame);
      playbackFrame=null;
      Object.keys(media).forEach(function(id){if(media[id].el.tagName==='VIDEO')media[id].el.pause();});
    }
    draw();
  }
  function tick(timestamp){
    playbackFrame=null;
    if(lastTick)currentTime=Math.min(project.duration,currentTime+(timestamp-lastTick)/1000);
    lastTick=timestamp;
    if(currentTime>=project.duration){setPlaying(false);return;}
    draw();
    playbackFrame=requestAnimationFrame(tick);
  }
  $('play').addEventListener('click',function(){if(!playing && (currentTime>=project.duration || restartOnPlay))currentTime=0;restartOnPlay=false;setPlaying(!playing);});$('restart').addEventListener('click',function(){setPlaying(false);currentTime=0;draw();});$('scrub').addEventListener('input',function(){var target=Number(this.value);setPlaying(false);restartOnPlay=false;currentTime=target;draw();});
  function pointerPosition(e){var r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width*project.width,y:(e.clientY-r.top)/r.height*project.height};}
  function highlightLocal(p){var h=project.highlight,r=-h.rotation*Math.PI/180,dx=p.x-h.x,dy=p.y-h.y;return{x:dx*Math.cos(r)-dy*Math.sin(r)+h.width/2,y:dx*Math.sin(r)+dy*Math.cos(r)+h.height/2};}
  canvas.addEventListener('pointerdown',function(e){
    if(renderBusy || project.mode==='pips' || project.mode==='line' || e.button!==0)return;canvas.focus({preventScroll:true});flushHistory();var p=pointerPosition(e);
    if(isSpin()){
      setPlaying(false);
      var pick=CardSpin.hitTest(project,currentTime,p);
      if(pick>=0)selectCard(project.cards[pick].id);
      if(pickup.enabled(project) && currentTime>=pickup.start(project))return;
      drag={kind:'spin',x:p.x,y:p.y,angle:project.spin.angle};
      canvas.setPointerCapture(e.pointerId);e.preventDefault();canvas.classList.add('dragging');syncHistory();return;
    }
    if(isScore()){
      setPlaying(false);
      if(!CardScore.hit(project,p)){
        var box=CardScore.layout(project);
        if(p.x>=box.x+box.left*box.scale){
          e.preventDefault();scorePanel.focusText(CardScore.cellAt(project,p));
        }
        return;
      }
      var clip=project.cards[0];
      if(!clip.mediaPath && !media[clip.id]){pickMedia(clip.id);return;}
    }
    if(isImpact() || isTimeTitle() || isScore()){
      var mediaSlot=isImpact()?CardImpact.hit(project,currentTime,p):0;
      if(mediaSlot>=0){
        setPlaying(false);
        var source=project.cards[mediaSlot];
        selected=source.id;
        renderCards();renderEditor();draw();
        if(source.mediaPath || media[selected]){
          drag={kind:'media',id:selected,x:p.x,y:p.y,mx:source.mediaX,my:source.mediaY};
          canvas.setPointerCapture(e.pointerId);e.preventDefault();canvas.classList.add('dragging');syncHistory();
        }
      }
      return;
    }
    if(isGallery()){var hitSlot=CardGallery.hitTest(project,currentTime,p);if(hitSlot>=0){setPlaying(false);selectCard(project.cards[hitSlot].id);}return;}
    if(isSingleItem())return;
    if (isMystery()) {
      var slot=CardMystery.hitTest(project,currentTime,p);
      if (slot>=0) {setPlaying(false);selectCard(project.cards[slot].id);} return;
    }
    if(isHighlight()){
      var h=project.highlight,local=highlightLocal(p),threshold=16*project.width/canvas.getBoundingClientRect().width;
      if(polygonEditing && h.shape==='polygon'){
        var closest=-1,distance=threshold;h.points.forEach(function(point,i){var d=Math.hypot(local.x-point.x*h.width,local.y-point.y*h.height);if(d<distance){distance=d;closest=i;}});
        if(closest<0){status('枠の白い頂点をドラッグしてください。');return;}selectedPoint=closest;drag={kind:'vertex',index:closest};syncPointControls();
      }else{
        ctx.save();ctx.setTransform(1,0,0,1,0,0);traceHighlightFrame(h,usingSourceContour());var hit=ctx.isPointInPath(local.x,local.y);ctx.restore();if(!hit)return;drag={kind:'highlight',x:p.x,y:p.y,hx:h.x,hy:h.y};
      }
      setPlaying(false);e.preventDefault();canvas.setPointerCapture(e.pointerId);canvas.classList.add('dragging');syncHistory();draw();return;
    }
    if(isSplit()){var polygons=Model.splitPolygons(project);for(var panel=polygons.length-1;panel>=0;panel--){var pose=Model.splitPose(project,panel,currentTime,polygons[panel]);if(!pose.visible)continue;ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();polygons[panel].forEach(function(point,j){if(j)ctx.lineTo(point.x,point.y+pose.offsetY);else ctx.moveTo(point.x,point.y+pose.offsetY);});ctx.closePath();var hit=ctx.isPointInPath(p.x,p.y);ctx.restore();if(hit){setPlaying(false);selectCard(project.cards[panel].id);return;}}return;}
    for(var i=project.cards.length-1;i>=0;i--){var c=project.cards[i],pose=Model.pose(project,c,currentTime);if(pose.visible && Math.abs(p.x-pose.x)<project.cardWidth*Math.max(.04,Math.abs(pose.scaleX))/2 && Math.abs(p.y-pose.y)<project.cardHeight/2){setPlaying(false);selected=c.id;drag={id:c.id,x:p.x,y:p.y,cx:c.x,cy:c.y};e.preventDefault();canvas.setPointerCapture(e.pointerId);canvas.classList.add('dragging');syncHistory();renderCards();renderEditor();draw();return;}}
  });
  canvas.addEventListener('pointermove',function(e){
    if(!drag || renderBusy)return;var p=pointerPosition(e),dx=p.x-drag.x,dy=p.y-drag.y;if(e.shiftKey && drag.kind!=='vertex'){drag.axis=drag.axis || (Math.abs(dx)>=Math.abs(dy)?'x':'y');if(drag.axis==='x')dy=0;else dx=0;}
    if(drag.kind==='media'){
      var target=cardByID(drag.id);
      target.mediaX=Math.max(-2*project.width,Math.min(2*project.width,Math.round(drag.mx+dx)));
      target.mediaY=Math.max(-2*project.height,Math.min(2*project.height,Math.round(drag.my+dy)));
      syncMediaControls();draw();return;
    }
    if(drag.kind==='spin'){
      var angle=Math.round(drag.angle+dx*150/project.width);
      angle=((angle+180)%360+360)%360-180;
      if (project.spin.angle===angle)return;
      project.spin.angle=angle;
      $('spin-angle').value=project.spin.angle;draw();return;
    }
    if(drag.kind==='highlight'){var h=project.highlight;h.x=Math.max(-2*project.width,Math.min(2*project.width,Math.round(drag.hx+dx)));h.y=Math.max(-2*project.height,Math.min(2*project.height,Math.round(drag.hy+dy)));edited();syncHighlightControls(null,true);draw();return;}
    if(drag.kind==='vertex'){var local=highlightLocal(p),h=project.highlight;drag.invalid=!changePoint(drag.index,Math.max(0,Math.min(1,local.x/h.width)),Math.max(0,Math.min(1,local.y/h.height)));return;}
    var c=cardByID(drag.id);c.x=Math.max(-2*project.width,Math.min(2*project.width,Math.round(drag.cx+dx)));c.y=Math.max(-2*project.height,Math.min(2*project.height,Math.round(drag.cy+dy)));edited();var x=document.querySelector('[data-field="x"]'),y=document.querySelector('[data-field="y"]');if(x)x.value=c.x;if(y)y.value=c.y;draw();
  });
  function finishDrag(){
    if(drag && drag.kind==='media'){
      var target=cardByID(drag.id),moved=target.mediaX!==drag.mx || target.mediaY!==drag.my;
      drag=null;canvas.classList.remove('dragging');syncHistory();
      if(moved){edited(null);status('素材の位置を変更しました。');}
      return;
    }
    if(drag && drag.kind==='spin'){
      var changed=drag.angle!==project.spin.angle;
      drag=null;canvas.classList.remove('dragging');syncHistory();
      if(changed){edited(null);status('開始角度を'+project.spin.angle+'°に変更しました。');}
      return;
    }
    if(drag){var kind=drag.kind,invalid=drag.invalid;drag=null;edited(null);canvas.classList.remove('dragging');highlightPending=false;clearTimeout(highlightTimer);draw();status(invalid?'線が交差するため、最後に有効だった位置を保ちました。':(kind==='vertex'?'頂点の形を変更しました。':(kind==='highlight'?'画像と枠を移動しました。':'カードを移動しました。')),invalid);}}
  canvas.addEventListener('pointerup',finishDrag);canvas.addEventListener('pointercancel',finishDrag);
  canvas.addEventListener('keydown',function(event){if(renderBusy || project.mode==='pips' || project.mode==='line' || drag || event.ctrlKey || event.metaKey || event.altKey)return;var step=event.shiftKey?10:1,dx=0,dy=0;if(event.key==='ArrowLeft')dx=-step;else if(event.key==='ArrowRight')dx=step;else if(event.key==='ArrowUp')dy=-step;else if(event.key==='ArrowDown')dy=step;else return;event.preventDefault();setPlaying(false);
    var c=cardByID(selected),h=project.highlight;
    if((isTimeTitle() || isScore()) && (!c || (!c.mediaPath && !media[c.id])))return;
    if(isImpact() && (!c || (!c.mediaPath && !media[c.id]) || !activeCards().includes(c) ||
        CardImpact.at(project,currentTime).id!==(c===project.cards[0]?'title':'board')))return;
    if(isHighlight() && polygonEditing && h.shape==='polygon'){var p=h.points[selectedPoint];if(!changePoint(selectedPoint,Math.max(0,Math.min(1,p.x+dx/h.width)),Math.max(0,Math.min(1,p.y+dy/h.height))))return;}
    else if(isHighlight()){h.x=Math.max(-2*project.width,Math.min(2*project.width,h.x+dx));h.y=Math.max(-2*project.height,Math.min(2*project.height,h.y+dy));syncHighlightControls();}
    else if(isSplit() || isMystery() || isSingleItem() || isGallery() || isSpin() || isImpact() || isTimeTitle() || isScore()){c.mediaX=Math.max(-2*project.width,Math.min(2*project.width,c.mediaX+dx));c.mediaY=Math.max(-2*project.height,Math.min(2*project.height,c.mediaY+dy));syncMediaControls();}
    else{c.x=Math.max(-2*project.width,Math.min(2*project.width,c.x+dx));c.y=Math.max(-2*project.height,Math.min(2*project.height,c.y+dy));renderEditor();}
    edited('nudge:'+selected+':'+(polygonEditing?selectedPoint:'frame'));draw();
  });

  function initialPreviewTime(){
    if(isScore())return 0;
    if(isTimeTitle())return CardTimeTitle.peek(project);
    if(isImpact())return CardImpact.peek(project);
    if(isSpin())return 0;
    if(isGallery())return project.duration*.50;
    if(project.mode==='relic')return Math.min(1.6,project.duration*.5);
    if(isShowcase())return Math.min(2,project.duration*.5);
    if(project.mode==='line')return project.duration;
    if(project.mode==='pips')return 0;
    if(isMystery())return Math.min(2,project.mystery.revealAt*.55);
    if(isHighlight())return 0;
    // Show the full split layout while editing. At the end, Play restarts the entrance.
    if(project.mode==='half' || project.mode==='quad')return project.duration;
    var end=isSplit()?Model.splitEnd(project):Math.max.apply(null,project.cards.map(function(c){return c.dropAt+project.dropDuration;}));
    return Math.min(project.duration,end);
  }
  function replaceProject(next, deferMedia) {
    if(renderBusy || !next)return;
    next=Model.upgrade(next);
    var errors=Model.validate(next);
    if(errors.length)throw new Error(errors.join(' / '));
    setPlaying(false);
    Object.keys(media).forEach(releaseMedia);
    project=next;
    selected=next.cards[0].id;
    selectedLayer=null;
    selectedPoint=0;
    polygonEditing=false;
    highlightPending=false;
    clearTimeout(highlightTimer);
    currentTime=initialPreviewTime();
    restartOnPlay=isMystery() || isSingleItem() || isGallery() || isImpact() || isTimeTitle();
    dirty=false;
    // A template drop commits the new files immediately after this undo snapshot.
    // Unchanged slots are loaded then, so replaced originals never need decoding.
    if (deferMedia !== true) {
      synchronizeMedia();
      syncSettings();
    }
    resetHistory();
    window.dispatchEvent(new CustomEvent('cardreveal:project-loaded'));
    status(Bridge.hasHost?'設定を開きました。素材とタイミングを確認してください。':'設定を開きました。ブラウザーで選んだ素材は、選び直してください。');
  }
  $('sample-project').addEventListener('click',function(){if(renderBusy)return;if(dirty && !window.confirm('現在の設定をサンプルに置き換えます。保存していない変更は失われます。よろしいですか？'))return;var sampleMode=project.mode || 'cards',sample=Bridge.sampleProject?Bridge.sampleProject(sampleMode,Model.splitCount(project)):Promise.resolve((function(){var p=Model.createProject(sampleMode),files=['boss.png','treasure.png','quest.png','portal.png'];if(sampleMode==='quad')Model.setQuadCount(p,Model.splitCount(project));p.cards.forEach(function(card,i){card.name=['ボス','宝箱','次のクエスト','ポータル'][i%files.length];card.mediaPath=new URL('examples/media/'+files[i%files.length],window.location.href).href;card.mediaType='image';});return p;}()));Promise.resolve(sample).then(function(p){if(project.mode!==sampleMode)return;p=Model.setMode(p,sampleMode);replaceProject(p);restartOnPlay=false;currentTime=0;setPlaying(true);status('サンプルを再生しています。「素材を変更」で自分の画像・動画に替えられます。');}).catch(function(e){reportError(e,'サンプルを開けませんでした。素材を選んで作成を始められます。');});});
  $('save-project').addEventListener('click',function(){if(renderBusy)return;if(Bridge.saveProject)Promise.resolve(Bridge.saveProject(project)).then(function(result){if(result!==null){dirty=false;status('設定を保存しました。');}}).catch(function(e){reportError(e,'設定を保存できませんでした。保存先を確認してください。');});else{var blob=new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='card-reveal.json';a.click();setTimeout(function(){URL.revokeObjectURL(url);},2000);dirty=false;status('設定を保存しました。ブラウザーで選んだ素材は、開くときに選び直してください。');}});
  $('load-project').addEventListener('click',function(){if(renderBusy)return;if(Bridge.hasHost && Bridge.loadProject)Bridge.loadProject().then(replaceProject).catch(function(e){reportError(e,'設定を開けませんでした。対応するJSONファイルを選んでください。');});else{$('project-input').value='';$('project-input').click();}});$('project-input').addEventListener('change',function(e){var f=e.target.files[0];if(!f)return;var reader=new FileReader();reader.onload=function(){try{replaceProject(JSON.parse(reader.result));}catch(err){reportError(err,'設定を開けませんでした。対応するJSONファイルを選んでください。');}};reader.readAsText(f);});
  function busy(value){renderBusy=value;$('pips-settings').disabled=value;$('score-frame').disabled=value;$('score-settings').disabled=value;$('time-copy').disabled=value;$('time-settings').disabled=value;$('time-transparent').disabled=value;$('time-pattern').disabled=value;$('impact-settings').disabled=value;$('impact-parts').querySelectorAll('button').forEach(function(b){b.disabled=value;});$('line-data').disabled=value;$('line-settings').disabled=value;$('spin-settings').disabled=value;$('spin-pickup').disabled=value;$('half-dim').disabled=value;syncHistory();$('cancel-render').hidden=!value;$('render-progress').hidden=!value;document.querySelectorAll('textarea,#spin-add,#spin-reset,#preview-mystery-item,input:not([type=range]),[data-media-adjust],#reset-media,#center-media,#open-batch,#detach-card-media,[data-preset],[data-highlight-setting],[data-layer-setting],[data-layer-enabled],[data-layer-select],#layer-list button,#add-layer,#reset-layers,#fit-highlight,#edit-polygon,#add-point,#remove-point,#selected-point,#point-x,#point-y,select,[data-layout],[data-mode-value],#sample-project,#sequence-cards,#flip-now,#save-project,#load-project,.media-button,.reorder button,#open-output,#retry-import').forEach(function(el){el.disabled=value;});$('render').disabled=value || !Bridge.hasHost;$('compact-render-label').textContent=value?'作成中':'書き出し';$('render').firstElementChild.textContent=value?'動画を作成しています…':'動画を作成して読み込む';window.dispatchEvent(new CustomEvent('cardreveal:busy',{detail:{busy:value}}));if(!value){renderCards();syncMediaControls();if(isHighlight()){renderLayers();syncPointControls();}}}
  function showResult(result){lastOutput=result.outputPath;$('export-result').hidden=false;$('result-heading').textContent=result.imported?(result.reused?'前回のMOVをPremiereに読み込みました':'Premiereに読み込みました'):'動画を保存しました';$('result-message').textContent=result.imported?'プロジェクトパネルの動画を、タイムラインの上のトラックにドラッグしてください。':'動画の作成は完了しています。Premiereへの読み込みをやり直すか、保存した動画を手動で読み込めます。';$('result-path').textContent=result.outputPath || '';$('open-output').hidden=!Bridge.openOutputFolder;$('retry-import').hidden=result.imported || !Bridge.importRendered;if(result.importError){$('error-details').hidden=false;$('error-text').textContent=result.importError;}}
  function updateRenderProgress(progress){
    var value=typeof progress==='number' ? progress : (progress && progress.progress || 0);
    var percent=Math.floor(value*100);
    $('render-progress').value=percent;
    if(progress && progress.phase==='copy'){
      $('compact-render-label').textContent='コピー中';
      $('render-note').textContent='前回のMOVをコピー中…';return;
    }
    if(progress && progress.phase==='media'){
      var count=progress.current+'/'+progress.total;
      $('compact-render-label').textContent='確認 '+count;
      $('render-note').textContent='素材を確認中 '+count;return;
    }
    if(value<1){
      var label=percent?percent+'%':'準備中';
      $('compact-render-label').textContent=label;
      $('render-note').textContent=percent?'動画を作成中 '+label:'映像を準備中…';return;
    }
    $('render-note').textContent='動画が完成しました。Premiereに読み込み中…';
    $('render').firstElementChild.textContent='Premiereに読み込み中…';
    $('compact-render-label').textContent='読込中';
    $('cancel-render').hidden=true;
  }
  $('render').addEventListener('click',function(event){if(!Bridge.hasHost || renderBusy)return;var errors=Model.validate(project);if(errors.length){status(errors.join(' / '),true);return;}setPlaying(false);$('export-result').hidden=true;$('error-details').hidden=true;busy(true);$('render-progress').value=0;$('render-note').textContent='動画を作成する準備をしています…';status('保存先を選ぶと動画の作成が始まります。完了までパネルを開いておいてください。');Bridge.render(project,updateRenderProgress,event.shiftKey).then(function(result){$('render-note').textContent=defaultRenderNote();if(!result){status('動画の作成を中止しました。設定はそのまま残っています。');return;}showResult(result);status(result.imported?'動画ができました。Premiereのプロジェクトパネルから、タイムラインへドラッグしてください。':'動画は保存できました。Premiereへの読み込みを確認してください。');}).catch(function(e){$('render-note').textContent=defaultRenderNote();if(/cancel|abort|中止/i.test(e.message || ''))status('動画の作成を中止しました。設定はそのまま残っています。');else reportError(e,'動画を作成できませんでした。素材の場所とタイミングを確認してください。');}).then(function(){busy(false);draw();});});
  $('cancel-render').addEventListener('click',function(){if(Bridge.cancelRender){Bridge.cancelRender();status('動画の作成を中止しています…');}});
  $('open-output').addEventListener('click',function(){if(lastOutput && Bridge.openOutputFolder)Promise.resolve(Bridge.openOutputFolder(lastOutput)).catch(function(e){reportError(e,'保存先を開けませんでした。上の保存場所を確認してください。');});});
  $('retry-import').addEventListener('click',function(){if(!lastOutput || !Bridge.importRendered)return;this.disabled=true;Promise.resolve(Bridge.importRendered(lastOutput)).then(function(){showResult({outputPath:lastOutput,imported:true});status('Premiereに読み込みました。タイムラインへドラッグして配置してください。');}).catch(function(e){reportError(e,'動画は保存されています。Premiereのプロジェクトを開いてから、もう一度読み込んでください。');}).then(function(){$('retry-import').disabled=false;});});
  document.querySelectorAll('[data-mode-value]').forEach(function(button){button.addEventListener('click',function(){if(renderBusy || button.dataset.modeValue===(project.mode || 'cards'))return;setPlaying(false);project=Model.setMode(project,button.dataset.modeValue) || project;if(isHighlight() || (isSplit() && activeCards().every(function(c){return c.id!==selected;})))selected=project.cards[0].id;polygonEditing=false;selectedPoint=0;edited();extendDuration();synchronizeMedia();syncSettings();currentTime=initialPreviewTime();draw();status(isHighlight()?'画像の外周を強調します。枠を選んで色や光を調整できます。':(isSplit()?Model.splitCount(project)+'分割に切り替えました。各パネルの素材を選んでください。':'カードをめくる演出に切り替えました。'));});});
  document.querySelectorAll('[data-split-setting]').forEach(function(input){input.addEventListener('change',function(){if(renderBusy)return;var settings=splitSettings(),key=input.dataset.splitSetting,value=input.type==='number'?number(input.value,settings[key]):input.value;if(input.type==='number'){if(input.hasAttribute('min'))value=Math.max(Number(input.min),value);if(input.hasAttribute('max'))value=Math.min(Number(input.max),value);}settings[key]=value;settings.startAt=Math.max(0,Math.min(settings.startAt,120-settings.interval*(Model.splitCount(project)-1)-settings.slideDuration));edited();extendDuration();syncSettings();});});
  $('quad-count').addEventListener('change',function(){
    if (renderBusy || project.mode!=='quad') return;
    setPlaying(false);
    Model.setQuadCount(project,Number(this.value));
    if (!activeCards().some(function(c){return c.id===selected;})) selected=project.cards[0].id;
    restartOnPlay=true; edited(null); synchronizeMedia(); syncSettings();
  });
  function setBackground(mode){
    if(renderBusy || project.backgroundMode===mode)return;
    project.backgroundMode=mode;
    edited(null);
    // Keep playback, the current pickup frame, and decoded media intact.
    if(isSpin()){syncBackground();draw();}
    else syncSettings();
  }
  $('spin-transparent').addEventListener('change',function(){
    if(isSpin())setBackground(this.checked?'transparent':'solid');
  });
  $('background-mode').addEventListener('change',function(){setBackground(this.value);});
  document.querySelectorAll('[data-mode-value]').forEach(function(button){button.addEventListener('keydown',function(event){
    if(renderBusy)return;var modes=Array.from(document.querySelectorAll('[data-mode-value]')),index=modes.indexOf(button),next;
    if(event.key==='ArrowRight')next=(index+1)%modes.length;
    else if(event.key==='ArrowLeft')next=(index+modes.length-1)%modes.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=modes.length-1;
    else return;
    event.preventDefault();modes[next].focus();modes[next].click();
  });});
  function fitPreview(skipDraw){
    var stage=document.querySelector('.preview-stage'),wrap=$('preview-wrap');if(!stage || !wrap)return;
    var w=Math.max(40,stage.clientWidth-24),h=Math.max(40,stage.clientHeight-24),ratio=project.width/project.height;
    if(w/h>ratio)w=h*ratio;else h=w/ratio;
    wrap.style.width=w+'px';wrap.style.height=h+'px';
    if(isSpin() || isImpact() || isTimeTitle() || isScore()){
      // Match the panel's device pixels plus sampling headroom. Full-size
      // rendering is independent of the preview canvas and panel dimensions.
      var pixels=Math.max(w,h)*(window.devicePixelRatio || 1);
      var previewPixels=Math.min(Math.max(1600,pixels),Math.max(420,pixels*1.4));
      var scale=Math.min(1,previewPixels/Math.max(project.width,project.height));
      var width=Math.max(1,Math.round(project.width*scale)),height=Math.max(1,Math.round(project.height*scale));
      if(canvas.width!==width || canvas.height!==height){
        canvas.width=width;canvas.height=height;
        if(skipDraw!==true)draw();
      }
    }
  }
  function thumbnailPath(context,points){context.beginPath();points.forEach(function(p,i){if(i)context.lineTo(p[0],p[1]);else context.moveTo(p[0],p[1]);});context.closePath();}
  function drawPresetThumbnail(target,item,snapshot){
    // Settings-only artwork works with CEP file media without reading a tainted canvas.
    var c=target.getContext('2d'),w=320,h=180;target.width=w;target.height=h;c.fillStyle='#0b0b0b';c.fillRect(0,0,w,h);
    c.strokeStyle='#181818';c.lineWidth=1;for(var g=0;g<=w;g+=20){c.beginPath();c.moveTo(g,0);c.lineTo(g,h);c.stroke();}for(var gy=0;gy<=h;gy+=20){c.beginPath();c.moveTo(0,gy);c.lineTo(w,gy);c.stroke();}
    if(snapshot && snapshot.mode==='score'){
      if(CardScore.needsFont(snapshot) && !Bridge.scoreFontReady && !scoreError && Bridge.loadScoreFont){
        Bridge.loadScoreFont().catch(function(error){scoreError=error;}).then(function(){
          if(target.isConnected)drawPresetThumbnail(target,item,snapshot);
        });
        return;
      }
      var ratio=Math.min(w/snapshot.width,h/snapshot.height);
      c.save();c.translate((w-snapshot.width*ratio)/2,(h-snapshot.height*ratio)/2);c.scale(ratio,ratio);
      CardScore.background(c,snapshot);
      CardScorePanel.guide(c,snapshot,true);
      CardScore.drawText(c,snapshot);c.restore();
      return;
    }
    if(snapshot && snapshot.mode==='time'){
      // A neutral backdrop is part of the thumbnail only. Never put local
      // file pixels on a canvas that is later serialized for the library.
      var title=CardTimeTitle.create(spinCanvas);
      var gradient=c.createLinearGradient(0,0,w,h);
      gradient.addColorStop(0,'#fff9eb');gradient.addColorStop(1,'#cec9ef');
      c.fillStyle=gradient;c.fillRect(0,0,w,h);
      var factor=Math.min(w/snapshot.width,h/snapshot.height);
      c.save();c.translate((w-snapshot.width*factor)/2,(h-snapshot.height*factor)/2);c.scale(factor,factor);
      try{title.draw(c,snapshot,CardTimeTitle.peek(snapshot));}finally{c.restore();title.clear();}
      return;
    }
    if(snapshot && snapshot.mode==='impact'){
      if(CardImpact.needsFont(snapshot) && !Bridge.impactFontReady && !titleFontError){
        Bridge.loadImpactFont().catch(function(error){titleFontError=error;}).then(function(){
          if(target.isConnected)drawPresetThumbnail(target,item,snapshot);
        });
        return;
      }
      var artist=CardImpactArt.create(spinCanvas);
      c.save();c.scale(w/snapshot.width,h/snapshot.height);
      try{artist.draw(c,snapshot,CardImpact.peek(snapshot));}finally{c.restore();artist.clear();}
      return;
    }
    if(snapshot && snapshot.mode==='spin'){
      var spinArt=CardSpinRender.create(spinCanvas,{software:true,illustrate:true});
      try {spinArt.draw(c,snapshot,0);} finally {spinArt.dispose();}
      return;
    }
    if(snapshot && snapshot.mode==='gallery'){
      c.save();c.scale(w/snapshot.width,h/snapshot.height);CardGallery.draw(c,snapshot,snapshot.duration*.50,[]);c.restore();return;
    }
    if(snapshot && snapshot.mode==='relic'){
      c.save();c.scale(w/snapshot.width,h/snapshot.height);
      var source=media[snapshot.cards[0].id];
      CardMystery.drawRelic(c,snapshot,Math.min(1.6,snapshot.duration*.5),source && source.ready ? source.el : null);
      c.restore();return;
    }
    if(snapshot && snapshot.mode==='showcase'){
      c.save();c.scale(w/snapshot.width,h/snapshot.height);CardShowcase.draw(c,snapshot,snapshot.duration*.5,null);c.restore();return;
    }
    if(snapshot && snapshot.mode==='line'){
      var fit=Math.min(w/snapshot.width,h/snapshot.height);
      c.save();c.translate((w-snapshot.width*fit)/2,(h-snapshot.height*fit)/2);
      c.scale(fit,fit);CardLineChart.draw(c,snapshot,snapshot.duration);c.restore();return;
    }
    if(snapshot && snapshot.mode==='pips'){
      var pipFit=Math.min(w/snapshot.width,h/snapshot.height),cue=CardPips.flagTime(snapshot.pips);
      var time=cue===null?1.6+snapshot.pips.interval*2:cue+CardPips.flagLength+.1;
      c.save();c.translate((w-snapshot.width*pipFit)/2,(h-snapshot.height*pipFit)/2);c.scale(pipFit,pipFit);
      CardPips.draw(c,snapshot,Math.max(0,Math.min(time,snapshot.duration-1/snapshot.fps)));c.restore();return;
    }
    if (snapshot && snapshot.mode==='mystery') {
      c.save();c.scale(w/snapshot.width,h/snapshot.height);CardMystery.draw(c,snapshot,snapshot.mystery.revealAt*.66,[]);c.restore();return;
    }
    var colors=item.colors || ['#4ea1ff','#ef9b35'],kind=item.kind;
    if(kind==='split'){
      var split=Model.splitSettings(snapshot);
      Model.splitPolygons(snapshot).forEach(function(polygon,i){
        var points=polygon.map(function(pt){return [w*pt.x/snapshot.width,h*pt.y/snapshot.height];});
        c.save();thumbnailPath(c,points);c.clip();var grad=c.createLinearGradient(0,0,w,h);
        grad.addColorStop(0,colors[i]);grad.addColorStop(1,'#15191e');c.fillStyle=grad;c.fillRect(0,0,w,h);
        c.globalAlpha=.22;c.fillStyle='#fff';c.beginPath();c.arc((points[0][0]+points[1][0])/2,(points[0][1]+points[3][1])/2,28,0,Math.PI*2);c.fill();
        if(split.borderWidth>0){c.globalAlpha=1;c.strokeStyle=split.borderColor;c.lineWidth=split.borderWidth*w/snapshot.width;thumbnailPath(c,points);c.stroke();}
        c.restore();
      });
    }else if(kind==='highlight'){
      var rw=120,rh=126;c.save();c.translate(w/2,h/2);if(snapshot && snapshot.highlight)c.rotate(snapshot.highlight.rotation*Math.PI/180);
      var p=snapshot && snapshot.highlight;function path(){if(p && p.shape==='polygon')thumbnailPath(c,p.points.map(function(point){return[(point.x-.5)*rw,(point.y-.5)*rh];}));else{c.beginPath();var radius=p && p.shape==='rectangle'?0:6;c.moveTo(-rw/2+radius,-rh/2);c.arcTo(rw/2,-rh/2,rw/2,rh/2,radius);c.arcTo(rw/2,rh/2,-rw/2,rh/2,radius);c.arcTo(-rw/2,rh/2,-rw/2,-rh/2,radius);c.arcTo(-rw/2,-rh/2,rw/2,-rh/2,radius);c.closePath();}}
      c.fillStyle='#252a30';path();c.fill();c.save();path();c.clip();c.strokeStyle='#4a515c';c.lineWidth=2;c.beginPath();c.moveTo(-75,40);c.lineTo(-22,-14);c.lineTo(5,9);c.lineTo(42,-30);c.lineTo(76,15);c.stroke();c.fillStyle='#67707c';c.beginPath();c.arc(-25,-32,11,0,Math.PI*2);c.fill();c.restore();
      p=p || Model.defaultHighlight(snapshot || {});
      var ratio=Math.min(1,rw/p.width,rh/p.height);
      var scaledLayers=p.layers.map(function(layer){return Object.assign({},layer,{width:layer.width*ratio,glow:layer.glow*ratio,offset:layer.offset*ratio});});
      var border=window.CardHighlight.raster(Object.assign({},p,{width:rw,height:rh,radius:6,layers:scaledLayers}),1);
      c.drawImage(highlightBitmap(border),-rw/2-border.padding,-rh/2-border.padding);c.restore();
    }else{
      var count=kind==='grid'?6:3,cols=kind==='grid'?3:3,rows=kind==='grid'?2:1,cw=kind==='grid'?48:58,ch=kind==='grid'?59:90;
      for(var i=0;i<count;i++){var col=i%cols,row=Math.floor(i/cols),cx=w*(col+1)/(cols+1),cy=rows===1?h/2:h*(row+.5)/rows;c.save();c.translate(cx,cy);c.shadowColor='#0008';c.shadowBlur=8;c.fillStyle=snapshot?snapshot.backColor:'#202e40';c.fillRect(-cw/2,-ch/2,cw,ch);c.shadowBlur=0;c.strokeStyle=colors[i%colors.length];c.lineWidth=2;c.strokeRect(-cw/2,-ch/2,cw,ch);c.strokeStyle='#a5b9cd66';c.lineWidth=1;c.strokeRect(-cw/2+6,-ch/2+6,cw-12,ch-12);c.fillStyle=colors[i%colors.length];c.translate(0,-3);c.rotate(Math.PI/4);c.strokeRect(-7,-7,14,14);c.restore();}
    }
  }
  function clearMediaSource(c) {
    releaseMedia(c.id);
    c.mediaPath='';c.mediaType='';c.mediaOffset=0;c.name=isScore()?'左の動画':isTimeTitle()?'背景':'カード '+(project.cards.indexOf(c)+1);
    if(isTimeTitle() || isScore()){c.mediaScale=100;c.mediaX=0;c.mediaY=0;}
  }
  $('detach-card-media').addEventListener('click',function(){
    var c=cardByID(selected);
    if (renderBusy || !c || (!c.mediaPath && !media[c.id])) return;
    setPlaying(false);flushHistory();clearMediaSource(c);
    highlightCache=null;highlightPending=false;clearTimeout(highlightTimer);
    var affected=pickup.enabled(project) && project.spin.pickup.slot===project.cards.indexOf(c);
    if (affected) {pickup.toggle(project,false);currentTime=0;}
    edited(null);
    if(affected)syncSettings();
    else {renderCards();renderEditor();draw();}
    $('cards-list').querySelector('.selected [data-thumb]').focus();
    status(affected?'紹介する素材を外したため、説明文を残してピックアップをオフにしました。':'選択中の素材を外しました。「元に戻す」で戻せます。');
  });

  window.addEventListener('resize',fitPreview);if(typeof ResizeObserver!=='undefined'){var previewObserver=new ResizeObserver(fitPreview);previewObserver.observe(document.querySelector('.preview-stage'));}

  $('render').disabled=!Bridge.hasHost;$('render-note').textContent=defaultRenderNote();syncSettings();synchronizeMedia();currentTime=Math.min(project.duration,Math.max.apply(null,project.cards.map(function(c){return c.dropAt+project.dropDuration;})));draw();historyReady=true;resetHistory();window.CardPanel={placeBatch:placeBatch,getProject:function(){return project;},setProject:replaceProject,draw:draw,getTime:function(){return currentTime;},getPlacement:function(){return window.CardLibrary.placementFrom(project,selected);},applyPlacement:function(asset){
    if(renderBusy)return;var oldPath=cardByID(selected).mediaPath;
    window.CardLibrary.applyPlacement(project,selected,asset);matchPickup();var c=cardByID(selected);
    if((project.mode==='quad' || isTimeTitle() || isScore()) && oldPath!==c.mediaPath)c.mediaOffset=0;
    if(isTimeTitle())project.time.pattern=false;
    if(isImpact())focusImpactSlot(c);loadMedia(c,{path:c.mediaPath,type:c.mediaType});edited();renderCards();renderEditor();draw();status('素材と配置の素材と大きさ・X/Yを適用しました。動きと枠の設定はそのままです。');
  },isDirty:function(){return dirty;},setDirty:function(value){dirty=!!value;},isBusy:function(){return renderBusy;},isMediaPending:function(){return activeCards().some(function(c){return media[c.id] && !media[c.id].ready && !media[c.id].failed;});},pause:function(){setPlaying(false);},fit:fitPreview,thumbnail:function(snapshot){
    var target=document.createElement('canvas');target.width=320;target.height=180;
    // A save made during the first font read can regenerate its thumbnail later.
    if(CardScore.needsFont(snapshot) && !Bridge.scoreFontReady)return null;
    if(CardImpact.needsFont(snapshot) && !Bridge.impactFontReady)return null;
    if(snapshot && (snapshot.mode==='pips' || snapshot.mode==='line' || snapshot.mode==='impact' || snapshot.mode==='time' || snapshot.mode==='score')){drawPresetThumbnail(target,{},snapshot);return target.toDataURL('image/jpeg',.86);}
    var context=target.getContext('2d');
    try{context.fillStyle='#101114';context.fillRect(0,0,320,180);var factor=Math.min(320/canvas.width,180/canvas.height),w=canvas.width*factor,h=canvas.height*factor;context.drawImage(canvas,(320-w)/2,(180-h)/2,w,h);return target.toDataURL('image/jpeg',.72);}catch(error){
      target=document.createElement('canvas');var p=snapshot || project,mode=p.mode || 'cards',item={kind:mode==='highlight'?'highlight':(Model.splitCount(p)?'split':'row'),colors:['#4ea1ff','#ef9b35']};
      if(Model.splitCount(p))item.colors=['#e5b64f','#53a2af','#a084c6','#70af92','#db9771'];drawPresetThumbnail(target,item,p);return target.toDataURL('image/png');
    }
  },drawThumbnail:function(target,snapshot){var p=snapshot,mode=p.mode || 'cards',item={kind:mode==='highlight'?'highlight':(Model.splitCount(p)?'split':'row'),colors:['#4ea1ff','#ef9b35']};if(Model.splitCount(p))item.colors=['#e5b64f','#53a2af','#a084c6','#70af92','#db9771'];drawPresetThumbnail(target,item,p);} };
}());
