(function (root, factory) {
  var api = factory(root.CardPips || (typeof require==='function' ? require('./pips') : null), root.CardFonts || (typeof require==='function' ? require('./fonts') : null), root.CardMotionOrder || require('./motion-order'), root.CardSpin || require('./spin'), root.CardLineChart || require('./line-chart'), root.CardImpact || require('./impact'), root.CardTimeTitle || require('./time-title'), root.CardScore || require('./scoreboard'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardModel = api;
}(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this), function (pips, fonts, order, spin, chart, impact, title, score) {
  'use strict';
  var serial = 0;
  var mysteryFlipDuration = 0.7;
  var mysteryArrowsEnd = 2.5;
  function mysteryOpenTimes(settings) {
    // v0.21 opened all five cards together, 0.7 s before the showcase.
    return settings.openAt === undefined ? Array(5).fill(settings.revealAt - mysteryFlipDuration) : settings.openAt;
  }
  function firstShowcaseTime(settings) {
    return Math.max(1.5, Math.max.apply(null, mysteryOpenTimes(settings)) + mysteryFlipDuration);
  }
  function extractRelic(project) {
    var result=createProject('relic'), index=project.mystery.itemIndex;
    result.width=project.width; result.height=project.height; result.fps=project.fps;
    result.duration=Math.max(.5,project.duration-project.mystery.revealAt);
    result.cards=[Object.assign({},project.cards[index])];
    result.relic=Object.assign({artIndex:index},project.mystery.intros[index]);
    return result;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function card(index) {
    return { id: 'card-' + Date.now().toString(36) + '-' + (++serial), name: 'カード ' + (index + 1), mediaPath: '', mediaType: '', x: 480 + index * 480, y: 570, dropAt: index * 0.18, flipAt: 1.8 + index * 0.8, mediaOffset: 0, mediaScale:100, mediaX:0, mediaY:0 };
  }
  function createProject(mode) {
    var cards = [card(0)];
    if (mode==='score') cards[0].name='左の動画';
    else if (mode==='time') cards[0].name='背景';
    else if (mode==='showcase' || mode==='relic') cards[0].name='アイテム';
    else { cards.push(card(1)); if (mode !== 'half') cards.push(card(2)); }
    var project = upgrade({ version: 4, width: 1920, height: 1080, fps: ['mystery','relic','pips','showcase','gallery','spin','line','impact','time','score'].includes(mode) ? 60 : 30, duration: mode === 'line' ? 6 : mode === 'spin' ? 10 : mode === 'gallery' ? 6 : (mode === 'showcase' || mode === 'relic') ? 5 : mode === 'pips' ? 10.96 : 7, cardWidth: 320, cardHeight: 448, dropDuration: 0.8, flipDuration: 0.6, backColor: '#251b4d', borderColor: '#b9a0ff', cards: cards });
    if (mode==='line') {
      project.backgroundMode='solid'; project.backgroundColor='#101827';
    }
    if (mode==='spin') {
      // New rings overlay footage. A saved ring keeps its own mode and color.
      cards.push(card(3)); project.backgroundMode='transparent'; project.backgroundColor='#ac5f34';
    }
    if (mode==='gallery') {
      project.backgroundMode='solid'; project.backgroundColor='#101112';
    }
    return mode ? setMode(project, mode) : project;
  }
  function highlightLayer(name,color,width,glow,offset,opacity) {
    return {id:'outline-'+Date.now().toString(36)+'-'+(++serial),name:name,color:color,width:width,glow:glow,offset:offset,opacity:opacity,enabled:true};
  }
  function defaultHighlight(project) {
    var w=Number.isFinite(project.width)?project.width:1920,h=Number.isFinite(project.height)?project.height:1080;
    return {x:w/2,y:h/2,width:Math.max(16,Math.round(w*.44)),height:Math.max(16,Math.round(h*.72)),rotation:0,shape:'rounded',radius:28,followAlpha:true,
      points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],layers:[
        highlightLayer('外側の光','#ffd642',0,6,2,.87),
        highlightLayer('金色の縁','#ffda3f',3,2,2,.95),
        highlightLayer('細い光の線','#fff3a6',2,0,1,.95)
      ]};
  }
  function upgrade(project) {
    if (!project || typeof project !== 'object' || Array.isArray(project)) return project;
    if (project.mode === undefined) project.mode = 'cards';
    if (project.backgroundMode === undefined) project.backgroundMode = 'transparent';
    if (project.backgroundColor === undefined) project.backgroundColor = '#10131c';
    if (project.trapezoid === undefined) project.trapezoid = { angle: 8, borderWidth: 4, borderColor: '#ffffff', slideDuration: 0.8, interval: 0.25, startAt: 0 };
    if (project.mode==='score' && project.score===undefined) project.score=score.defaults();
    if (project.mode==='time' && project.time===undefined) project.time=title.defaults();
    if (project.mode==='impact' && project.impact===undefined) project.impact=impact.defaults();
    if (project.mode==='spin' && project.spin===undefined) project.spin=spin.defaults();
    if (project.mode==='gallery') {
      if (project.gallery===undefined) project.gallery={footer:''};
      if (Array.isArray(project.cards)) project.cards.slice(0,3).forEach(function(c,i){
        if(c && typeof c==='object' && c.description===undefined) c.description=['左の説明文','中央の説明文','右の説明文'][i];
      });
    }
    if (project.mode==='showcase' && project.showcase===undefined) {
      project.showcase={rarity:'RARITY', name:'ITEM\nNAME', details:[1,2,3].map(function(i){return {text:'Description '+i};})};
    }
    if (project.mode==='line' && project.line===undefined) project.line=chart.defaults();
    if (project.mode==='pips' && project.pips===undefined) project.pips=pips.defaults();
    if (project.mode==='pips' && project.pips && typeof project.pips==='object' && project.pips.labels===undefined) project.pips.labels=pips.defaultLabels('P');
    if (project.mode==='relic' && project.relic===undefined) {
      project.relic={artIndex:2,title:'星鉄のメイス',description:'星鉄を鍛えて作ったメイス。\n銀色の穂先に、淡い星明かりを宿す。'};
    }
    if (project.mode === 'mystery' && project.mystery === undefined) {
      project.mystery = {revealAt:7.5, openAt:[2.5,3.5,4.5,5.5,6.5], itemIndex:2, title:'星鉄のメイス', description:'星鉄を鍛えて作ったメイス。\n銀色の穂先に、淡い星明かりを宿す。'};
    }
    if (project.mode==='mystery' && project.mystery && typeof project.mystery==='object' && project.mystery.intros===undefined) {
      var legacy=project.mystery;
      legacy.intros=Array.from({length:5},function(_,i){
        return i===legacy.itemIndex ? {title:legacy.title,description:legacy.description} : {title:'',description:''};
      });
      delete legacy.title; delete legacy.description;
    }
    if (project.mode === 'mystery' && project.mystery && typeof project.mystery === 'object' && project.mystery.openAt === undefined) {
      project.mystery.openAt = mysteryOpenTimes(project.mystery);
    }
    // Earlier presets stored absolute cues, some during the arrow animation.
    if (project.mode === 'mystery' && project.mystery && Array.isArray(project.mystery.openAt)) {
      var m=project.mystery;
      if (m.openAt.length===5 && m.openAt.every(function(t){return Number.isFinite(t) && t>=0;}) &&
          m.openAt.some(function(t){return t<mysteryArrowsEnd;})) {
        m.openAt=m.openAt.map(function(t){return Math.max(t,mysteryArrowsEnd);});
        m.revealAt=Math.max(m.revealAt,firstShowcaseTime(m));
        project.duration=Math.max(project.duration,m.revealAt+.5);
      }
    }
    if (project.mode==='mystery' && project.mystery && typeof project.mystery==='object' && project.mystery.ratio===undefined) {
      project.mystery.ratio='5:7';
    }
    if (project.mode === 'quad' && project.quad === undefined) project.quad = { layout:'columns', angle:0, borderWidth:4, borderColor:'#ffffff', slideDuration:0.8, interval:0.25, startAt:0 };
    if (project.mode === 'half' && project.half === undefined) {
      project.half = { layout:'columns', borderWidth:4, borderColor:'#ffffff', slideDuration:0.8, interval:0.25, startAt:0 };
    }
    if (project.mode === 'half' && project.half && typeof project.half === 'object' && project.half.dimming === undefined) {
      project.half.dimming = [defaultDimming(), defaultDimming()];
    }
    if (project.highlight === undefined) project.highlight=defaultHighlight(project);
    if (Array.isArray(project.cards)) project.cards.forEach(function(c) {
      if (!c || typeof c !== 'object') return;
      if (c.mediaScale === undefined) c.mediaScale=100;
      if (c.mediaX === undefined) c.mediaX=0;
      if (c.mediaY === undefined) c.mediaY=0;
    });
    project.version = 4;
    return project;
  }
  function highlightPolygonValid(points) {
    if (!Array.isArray(points) || points.length<3 || points.length>12) return false;
    for(var i=0;i<points.length;i++) {
      var p=points[i],q=points[(i+1)%points.length];
      if(!p || !q || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x<0 || p.x>1 || p.y<0 || p.y>1) return false;
      if(Math.hypot(p.x-q.x,p.y-q.y)<.00001) return false;
    }
    var area=0;
    for(var a=0;a<points.length;a++) {var b=points[(a+1)%points.length];area+=points[a].x*b.y-b.x*points[a].y;}
    if(Math.abs(area)/2<.002) return false;
    function cross(p,q,r) {return (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);}
    function on(p,q,r) {return Math.abs(cross(p,q,r))<1e-10 && r.x>=Math.min(p.x,q.x)-1e-10 && r.x<=Math.max(p.x,q.x)+1e-10 && r.y>=Math.min(p.y,q.y)-1e-10 && r.y<=Math.max(p.y,q.y)+1e-10;}
    for(var j=0;j<points.length;j++) for(var k=j+1;k<points.length;k++) {
      if(k===j+1 || (j===0 && k===points.length-1)) continue;
      var p1=points[j],q1=points[(j+1)%points.length],p2=points[k],q2=points[(k+1)%points.length];
      if((cross(p1,q1,p2)*cross(p1,q1,q2)<0 && cross(p2,q2,p1)*cross(p2,q2,q1)<0) || on(p1,q1,p2) || on(p1,q1,q2) || on(p2,q2,p1) || on(p2,q2,q1)) return false;
    }
    return true;
  }
  function addHighlightLayer(project) {
    upgrade(project);
    if(project.highlight.layers.length>=12) throw new Error('強調レイヤーは12枚まで追加できます。');
    var layer=highlightLayer('レイヤー '+(project.highlight.layers.length+1),'#ffffff',4,8,0,1);
    project.highlight.layers.push(layer);return layer.id;
  }
  function reorderHighlightLayer(project,from,to) {
    var layers=project.highlight.layers;
    if(from<0 || to<0 || from>=layers.length || to>=layers.length) return project;
    layers.splice(to,0,layers.splice(from,1)[0]);return project;
  }
  function addHighlightPoint(settings,afterIndex) {
    if(settings.points.length>=12) throw new Error('頂点は12個まで追加できます。');
    if(!Number.isInteger(afterIndex) || afterIndex<0 || afterIndex>=settings.points.length) {
      var longest=-1;afterIndex=0;
      settings.points.forEach(function(p,i) {var q=settings.points[(i+1)%settings.points.length],d=Math.hypot((p.x-q.x)*settings.width,(p.y-q.y)*settings.height);if(d>longest){longest=d;afterIndex=i;}});
    }
    var a=settings.points[afterIndex],b=settings.points[(afterIndex+1)%settings.points.length];
    settings.points.splice(afterIndex+1,0,{x:(a.x+b.x)/2,y:(a.y+b.y)/2});return afterIndex+1;
  }
  function removeHighlightPoint(settings,index) {
    if(settings.points.length<=3) throw new Error('形を作るには3個以上の頂点が必要です。');
    if(!Number.isInteger(index) || index<0 || index>=settings.points.length) return settings;
    var proposed=settings.points.filter(function(_,i){return i!==index;});
    if(!highlightPolygonValid(proposed)) throw new Error('この頂点を消すと形が交差します。別の頂点を選んでください。');
    settings.points=proposed;return settings;
  }
  function mediaRect(c, sourceWidth, sourceHeight, frameWidth, frameHeight) {
    if (!(sourceWidth>0 && sourceHeight>0 && frameWidth>0 && frameHeight>0)) return {x:0,y:0,width:0,height:0};
    var zoom = c.mediaScale === undefined ? 100 : c.mediaScale;
    var factor = Math.max(frameWidth/sourceWidth,frameHeight/sourceHeight)*zoom/100;
    var width=Math.max(1,Math.round(sourceWidth*factor)), height=Math.max(1,Math.round(sourceHeight*factor));
    return {x:Math.round((frameWidth-width)/2+(c.mediaX===undefined?0:c.mediaX)), y:Math.round((frameHeight-height)/2+(c.mediaY===undefined?0:c.mediaY)), width:width,height:height};
  }
  function layout(project) {
    var count = project.cards.length;
    var cols = Math.min(4, count), rows = Math.ceil(count / cols);
    var factor = Math.min(1, project.width / (cols * project.cardWidth * 1.35), project.height / (rows * project.cardHeight * 1.2));
    project.cardWidth = Math.max(16, Math.round(project.cardWidth * factor));
    project.cardHeight = Math.max(16, Math.round(project.cardHeight * factor));
    project.cards.forEach(function (c, i) {
      var row = Math.floor(i / cols), inRow = Math.min(cols, count - row * cols);
      c.x = Math.round(project.width * ((i % cols) + 1) / (inRow + 1));
      c.y = Math.round(project.height * (row + 0.5) / rows);
    });
    return project;
  }
  function resizeCards(project, count) {
    count = clamp(Math.round(Number(count) || 1), 1, 12);
    while (project.cards.length < count) {
      var c = card(project.cards.length);
      c.flipAt = project.cards.reduce(function (max, item) { return Math.max(max, item.flipAt); }, 1) + 0.8;
      var cols = Math.min(4, Math.ceil(Math.sqrt(count))), rows = Math.ceil(count / cols);
      c.x = clamp(Math.round(project.width * ((project.cards.length % cols) + 0.5) / cols), Math.min(project.width / 2, project.cardWidth / 2 + 16), Math.max(project.width / 2, project.width - project.cardWidth / 2 - 16));
      c.y = clamp(Math.round(project.height * (Math.floor(project.cards.length / cols) + 0.5) / rows), Math.min(project.height / 2, project.cardHeight / 2 + 16), Math.max(project.height / 2, project.height - project.cardHeight / 2 - 16));
      project.cards.push(c);
    }
    project.cards.length = count;
    if (project.mode==='spin') {
      const intro=project.spin.pickup;
      if (intro && intro.slot>=count) spin.pickup.toggle(project,false,0);
      if (Array.isArray(project.spin.motionOrder)) project.spin.motionOrder=order.indices(project.spin,count);
      return project;
    }
    project.duration = Math.max(project.duration, Math.ceil(Math.max.apply(null, project.cards.map(function (c) { return c.flipAt; })) + project.flipDuration + 1));
    return project;
  }
  function arrange(project, preset, selectedId) {
    if (preset === 'center') {
      project.cards.forEach(function(c) { if (!selectedId || c.id === selectedId) { c.x = project.width / 2; c.y = project.height / 2; } });
      return project;
    }
    var count = project.cards.length;
    var cols = preset === 'row' ? count : Math.min(4, Math.ceil(Math.sqrt(count)));
    var rows = Math.ceil(count / cols);
    var factor = Math.min(project.width / (cols * project.cardWidth * 1.25), project.height / (rows * project.cardHeight * 1.2));
    if (project.cardWidth * factor < 16 || project.cardHeight * factor < 16) throw new Error('この枚数を並べるには映像サイズを大きくしてください。');
    project.cardWidth = Math.round(project.cardWidth * factor);
    project.cardHeight = Math.round(project.cardHeight * factor);
    project.cards.forEach(function(c, i) {
      var row = Math.floor(i / cols), inRow = Math.min(cols, count - row * cols);
      c.x = Math.round(project.width * ((i % cols) + 0.5) / inRow);
      c.y = Math.round(project.height * (row + 0.5) / rows);
    });
    return project;
  }
  function sequence(project, start, interval) {
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(interval) || interval < 0.05 || interval > 10) throw new Error('開始時刻は0秒以上、めくる間隔は0.05〜10秒で指定してください。');
    start = Math.max(start, Math.max.apply(null, project.cards.map(function(c) { return c.dropAt; })));
    var end = Math.max(start + (project.cards.length - 1) * interval + project.flipDuration + 1, Math.max.apply(null,project.cards.map(function(c) { return c.dropAt + project.dropDuration; })));
    if (end > 120) throw new Error('演出が120秒以内に収まるよう、開始時刻や間隔を短くしてください。');
    var slots = project.sequenceByCue ? motionOrder(project) : order.preset('forward', project.cards.length);
    slots.forEach(function(slot, i) { project.cards[slot].flipAt = start + i * interval; });
    project.duration = Math.max(project.duration, Math.ceil(end));
    return project;
  }
  function splitCount(project) {
    switch (project.mode) {
      case 'half': return 2;
      case 'trapezoid': return 3;
      case 'quad': return project.quad && project.quad.count===5 ? 5 : 4;
      default: return 0;
    }
  }
  function setQuadCount(project,count) {
    if (project.mode!=='quad' || (count!==4 && count!==5)) throw new Error('4分割か5分割を選んでください。');
    var settings=project.quad;
    if (project.cards.length<count) {
      var extra=card(project.cards.length);
      extra.x=project.width/2; extra.y=project.height/2;
      project.cards.push(extra);
    }
    settings.count=count;
    settings.startAt=Math.min(settings.startAt,120-settings.slideDuration-(count-1)*settings.interval);
    project.duration=Math.max(project.duration,splitEnd(project));
    return project;
  }
  function splitSettings(project) {
    if (project.mode === 'half') return project.half;
    return project.mode === 'quad' ? project.quad : project.trapezoid;
  }
  function validSplitLayout(project) {
    if (project.mode === 'half') return ['columns','rows'].includes(project.half.layout);
    if (project.mode === 'quad') return ['columns','grid'].includes(project.quad.layout) && (project.quad.count===undefined || [4,5].includes(project.quad.count));
    return true;
  }
  function defaultDimming() {
    return { initial:false, amount:60, fade:0.25, cues:[] };
  }
  function validHalfDimming(dimming) {
    if (dimming === undefined) return true;
    if (!Array.isArray(dimming) || dimming.length !== 2) return false;
    return Array.from(dimming).every(function (side) {
      if (!side || typeof side.initial !== 'boolean' || !Number.isFinite(side.amount) ||
          side.amount < 0 || side.amount > 100 || !Number.isFinite(side.fade) ||
          side.fade < 0 || side.fade > 120 || !Array.isArray(side.cues)) return false;
      var previous = -1;
      return Array.from(side.cues).every(function (cue) {
        if (!cue || typeof cue.dark !== 'boolean' || !Number.isFinite(cue.time) ||
            cue.time < 0 || cue.time > 120 || cue.time <= previous) return false;
        previous = cue.time;
        return true;
      });
    });
  }
  function dimValue(segment, time, fade) {
    if (fade === 0 || time >= segment.time + fade) return segment.to;
    return segment.from + (segment.to - segment.from) * ((time - segment.time) / fade);
  }
  function dimCurve(side) {
    var dark = 1 - side.amount / 100;
    var initial = side.initial ? dark : 1;
    var segments = [], target = initial;
    side.cues.forEach(function (cue) {
      var next = cue.dark ? dark : 1;
      if (next === target) return;
      var previous = segments[segments.length - 1];
      var from = previous ? dimValue(previous, cue.time, side.fade) : initial;
      segments.push({ time:cue.time, from:from, to:next });
      target = next;
    });
    return { initial:initial, fade:side.fade, segments:segments };
  }
  function dimGain(curve, time) {
    var lo = 0, hi = curve.segments.length;
    while (lo < hi) {
      var mid = Math.floor((lo + hi) / 2);
      if (curve.segments[mid].time <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo ? dimValue(curve.segments[lo - 1], time, curve.fade) : curve.initial;
  }
  function activeCards(project) {
    if (project.mode==='pips' || project.mode==='line') return [];
    if (project.mode==='impact' && project.impact) return impact.slots(project).map(i=>project.cards[i]).filter(Boolean);
    var cards = project.cards || [], count = (project.mode === 'score' || project.mode === 'time' || project.mode === 'highlight' || project.mode === 'showcase' || project.mode === 'relic') ? 1 : project.mode === 'mystery' ? 5 : project.mode === 'gallery' ? 3 : splitCount(project);
    return count ? cards.slice(0,count) : cards;
  }
  function splitEnd(project) {
    var settings = splitSettings(project);
    return settings.startAt + (splitCount(project)-1) * settings.interval + settings.slideDuration;
  }
  function setMode(project, mode) {
    if (['cards','half','trapezoid','quad','highlight','mystery','relic','pips','showcase','gallery','spin','line','impact','time','score'].indexOf(mode)<0) throw new Error('演出の種類が正しくありません。');
    if (mode==='score' && !project.score) {
      project.duration=5;
      project.backgroundMode='solid';
      project.backgroundColor='#000000';
    }
    if (mode==='time' && !project.time) {
      project.duration=1.15;
      project.backgroundMode='transparent';
    }
    if (mode==='impact') {
      if (project.cards.length<5) resizeCards(project,5);
      if (!project.impact) {
        project.duration=impact.seconds;
        project.backgroundMode='solid';
        project.backgroundColor='#848485';
      }
    }
    if (mode==='gallery' && project.cards.length<3) resizeCards(project,3);
    project.mode = mode;
    upgrade(project);
    if (mode === 'mystery') {
      if (project.cards.length < 5) resizeCards(project, 5);
      project.duration = Math.max(project.duration, project.mystery.revealAt + 3.5);
    }
    var count=splitCount(project);
    if (project.cards.length < count) resizeCards(project, count);
    if (count) project.duration = Math.max(project.duration, Math.min(120,splitEnd(project)+1));
    return project;
  }
  function splitPolygons(project) {
    var w = project.width, h = project.height;
    if (project.mode === 'half' || project.mode === 'quad') {
      var count = splitCount(project), settings = splitSettings(project);
      var rows=settings.layout==='columns' ? 1 : 2;
      var polygons=[];
      for (var row=0; row<rows; row++) {
        var cols=row===0 ? Math.ceil(count/rows) : Math.floor(count/rows);
        var top=Math.round(h*row/rows), bottom=Math.round(h*(row+1)/rows);
        // Keep neighboring tilted edges apart even in narrow five-column layouts.
        var limit=w*.4/cols;
        var tilt=project.mode==='quad' && rows===1 ? clamp(Math.tan(settings.angle*Math.PI/180)*h,-limit,limit) : 0;
        var left=0, lowerLeft=0;
        for (var col=1; col<=cols; col++) {
          var right=Math.round(w*col/cols);
          var lowerRight=right+(col===cols ? 0 : (col%2 ? -tilt : tilt));
          polygons.push([{x:left,y:top},{x:right,y:top},{x:lowerRight,y:bottom},{x:lowerLeft,y:bottom}]);
          left=right; lowerLeft=lowerRight;
        }
      }
      return polygons;
    }
    var angle = project.trapezoid ? project.trapezoid.angle : 8;
    var delta = clamp(Math.tan(angle * Math.PI / 180) * h, -w * 0.15, w * 0.24);
    var a = w / 3, b = 2 * w / 3;
    return [
      [{x:0,y:0},{x:a,y:0},{x:a-delta,y:h},{x:0,y:h}],
      [{x:a,y:0},{x:b,y:0},{x:b+delta,y:h},{x:a-delta,y:h}],
      [{x:b,y:0},{x:w,y:0},{x:w,y:h},{x:b+delta,y:h}]
    ];
  }
  function splitBounds(points) {
    var left=Math.floor(Math.min(points[0].x,points[3].x)),right=Math.ceil(Math.max(points[1].x,points[2].x));
    return {x:left,y:points[0].y,width:right-left,height:points[3].y-points[0].y};
  }
  function splitStart(project, index) {
    var settings = splitSettings(project);
    return settings.startAt + order.rank(settings, index, splitCount(project)) * settings.interval;
  }
  function layerSlots(settings) {
    var ids=settings.layers.map(function (layer) { return layer.id; });
    var saved=Array.isArray(settings.layerSlotIds) ? settings.layerSlotIds : [];
    var existing=saved.filter(function (id,i) { return ids.includes(id) && saved.indexOf(id)===i; });
    return existing.concat(ids.filter(function (id) { return !existing.includes(id); }));
  }
  function motionCount(project) {
    if (project.mode === 'highlight') return project.highlight.layers.length;
    if (project.mode === 'cards' || project.mode === 'spin') return project.cards.length;
    if (project.mode === 'pips') return project.pips.count;
    if (project.mode === 'impact') return impact.slots(project).length>1?4:0;
    if (project.mode === 'gallery') return 3;
    if (project.mode === 'relic') return 3;
    if (project.mode === 'mystery') return 5;
    if (project.mode === 'showcase') return 6;
    return splitCount(project);
  }
  function motionOrder(project) {
    if (project.mode==='highlight') {
      var ids=layerSlots(project.highlight);
      return project.highlight.layers.map(function (layer) { return ids.indexOf(layer.id); });
    }
    var slots = order.indices(project[project.mode], motionCount(project));
    if (project.mode === 'cards') {
      slots.sort(function (a,b) { return project.cards[a].flipAt - project.cards[b].flipAt || a-b; });
    }
    return slots;
  }
  // Preserve manually spaced cues. Separate ties by at least a frame on explicit reordering.
  function orderedCues(cues, fps, limit) {
    var times = cues.slice().sort(function (a,b) { return a-b; });
    for (var i=1; i<times.length; i++) times[i]=Math.max(times[i], times[i-1]+1/fps);
    times[times.length-1]=Math.min(times[times.length-1], limit);
    for (var j=times.length-2; j>=0; j--) times[j]=Math.min(times[j],times[j+1]-1/fps);
    return times.map(function (t) { return Math.max(0, Number(t.toFixed(8))); });
  }
  function applyMotionOrder(project, slots) {
    var count=motionCount(project), settings=project[project.mode];
    if (!count || !Array.isArray(slots) || slots.length!==count ||
        order.indices({motionOrder:slots},count).some(function (n,i) { return n!==slots[i]; }))
      throw new Error('すべての項目を一度ずつ選んでください。');
    if (project.mode==='highlight') {
      var ids=layerSlots(settings), layers=settings.layers.slice();
      settings.layerSlotIds=ids;
      settings.layers=slots.map(function (slot) { return layers.find(function (layer) { return layer.id===ids[slot]; }); });
      return;
    }
    if (project.mode==='cards') {
      var drops=orderedCues(project.cards.map(function (c) { return c.dropAt; }),project.fps,120-project.dropDuration);
      var flips=orderedCues(project.cards.map(function (c) { return c.flipAt; }),project.fps,120-project.flipDuration);
      slots.forEach(function (slot,i) {
        project.cards[slot].dropAt=Math.min(drops[i],flips[i]);
        project.cards[slot].flipAt=flips[i];
      });
      project.duration=Math.max(project.duration,Math.min(120,Math.max(drops[count-1]+project.dropDuration,flips[count-1]+project.flipDuration)));
      project.sequenceByCue=true;
      return;
    }
    settings.motionOrder=slots.slice();
    if (project.mode==='mystery') {
      var times=orderedCues(mysteryOpenTimes(settings), project.fps,120-.5-mysteryFlipDuration);
      slots.forEach(function (slot,i) { settings.openAt[slot]=times[i]; });
      settings.revealAt=Math.max(settings.revealAt,firstShowcaseTime(settings));
      project.duration=Math.max(project.duration,settings.revealAt+.5);
    }
    if (splitCount(project) && settings.interval===0) {
      settings.interval=.25;
      settings.startAt=Math.min(settings.startAt,120-settings.slideDuration-(count-1)*settings.interval);
      project.duration=Math.max(project.duration,splitEnd(project));
    }
  }
  function splitPose(project, index, t, polygon) {
    var options = splitSettings(project) || { slideDuration:0.8, interval:0.25, startAt:0 };
    var dropAt = splitStart(project, index);
    var p = clamp((t - dropAt) / options.slideDuration, 0, 1);
    var item = project.cards[index];
    var panel = polygon || splitPolygons(project)[index];
    var travel = panel ? panel[2].y : project.height;
    return { offsetY: p >= 1 ? 0 : -travel * Math.pow(1 - p, 3), visible: t >= dropAt, front:true, mediaTime: (item ? item.mediaOffset : 0) + Math.max(0, t - dropAt), dropAt:dropAt };
  }
  function reorder(project, from, to) {
    if (from < 0 || to < 0 || from >= project.cards.length || to >= project.cards.length) return project;
    var times = project.cards.map(function (c) { return c.flipAt; }).sort(function (a,b) { return a-b; });
    var shift = Math.max(0, Math.max.apply(null, project.cards.map(function (c) { return c.dropAt; })) - times[0]);
    if (times[times.length - 1] + shift + project.flipDuration > 120) throw new Error('この順番では演出が120秒を超えます。登場時刻を早めるか、めくる間隔を短くしてから並べ替えてください。');
    project.cards.splice(to, 0, project.cards.splice(from, 1)[0]);
    project.cards.forEach(function (c, i) { c.flipAt = times[i] + shift; });
    project.duration = Math.max(project.duration, Math.ceil(times[times.length - 1] + shift + project.flipDuration));
    return project;
  }
  function pose(project, c, t) {
    var drop = clamp((t - c.dropAt) / project.dropDuration, 0, 1);
    var startY = -project.cardHeight / 2 - 40;
    var flip = clamp((t - c.flipAt) / project.flipDuration, 0, 1);
    var eased = flip * flip * (3 - 2 * flip);
    var scaleX = Math.max(2 / project.cardWidth, Math.abs(Math.cos(Math.PI * eased)));
    return { x: c.x, y: startY + (c.y - startY) * (1 - Math.pow(1 - drop, 3)), width: project.cardWidth * scaleX, height: project.cardHeight, scaleX: scaleX, front: t >= c.flipAt + project.flipDuration / 2, visible: t >= c.dropAt, mediaTime: c.mediaOffset + Math.max(0, t - c.flipAt - project.flipDuration / 2) };
  }
  function validate(p) {
    var errors = [];
    if (!p || typeof p !== 'object' || Array.isArray(p)) return ['設定ファイルの形式が正しくありません。'];
    function range(obj, key, min, max, label, integer) {
      if (typeof obj[key] !== 'number' || !Number.isFinite(obj[key]) || obj[key] < min || obj[key] > max || (integer && !Number.isInteger(obj[key]))) errors.push(label + 'は' + min + '〜' + max + (integer ? 'の整数' : '') + 'で指定してください。');
    }
    range(p,'width',64,3840,'映像の幅',true); range(p,'height',64,(p.mode==='spin' || p.mode==='time') && p.width<=2160?3840:2160,'映像の高さ',true);
    if (p.width % 2 || p.height % 2) errors.push('映像の幅・高さは偶数にしてください。');
    range(p,'fps',1,120,'フレームレート',true); range(p,'duration',0.5,120,'演出の長さ');
    range(p,'cardWidth',16,3840,'カードの幅',true); range(p,'cardHeight',16,2160,'カードの高さ',true);
    range(p,'dropDuration',0.05,10,'降下時間'); range(p,'flipDuration',0.05,10,'めくり時間');
    ['backColor','borderColor'].forEach(function (key) { if (!/^#[0-9a-f]{6}$/i.test(p[key] || '')) errors.push('カードの色は6桁のカラーコードで指定してください。'); });
    var count=splitCount(p), cardTiming=p.mode!=='score' && p.mode!=='time' && p.mode!=='impact' && p.mode!=='spin' && p.mode!=='relic' && p.mode!=='gallery' && p.mode!=='showcase' && p.mode!=='pips' && p.mode!=='line' && !count && p.mode!=='highlight' && p.mode!=='mystery';
    if (p.mode !== undefined && ['cards','half','trapezoid','quad','highlight','mystery','relic','pips','showcase','gallery','spin','line','impact','time','score'].indexOf(p.mode)<0) errors.push('演出の種類が正しくありません。');
    if (p.backgroundMode !== undefined && p.backgroundMode !== 'transparent' && p.backgroundMode !== 'solid') errors.push('背景の種類が正しくありません。');
    if (p.backgroundColor !== undefined && !/^#[0-9a-f]{6}$/i.test(p.backgroundColor)) errors.push('背景の色は6桁のカラーコードで指定してください。');
    if (count) {
      var settings=splitSettings(p);
      if (!settings || typeof settings !== 'object') errors.push(count+'分割の設定がありません。');
      else {
        if (!validSplitLayout(p)) errors.push(count+'分割の配置を選び直してください。');
        if (p.mode === 'half' && !validHalfDimming(settings.dimming)) errors.push('2分割の暗転の強さ・フェード・切り替え時刻を確認してください。');
        if (p.mode !== 'half') range(settings,'angle',-20,20,'斜めの角度');
        range(settings,'borderWidth',0,40,'境界線の太さ');
        range(settings,'slideDuration',0.05,10,'登場にかける時間'); range(settings,'interval',0,10,'登場の間隔'); range(settings,'startAt',0,p.duration,'登場開始時刻');
        if (!/^#[0-9a-f]{6}$/i.test(settings.borderColor || '')) errors.push('境界線の色は6桁のカラーコードで指定してください。');
        if (splitEnd(p) > p.duration + 1e-8) errors.push(count+'つの映像が登場し終わるよう、演出の長さを延ばしてください。');
      }
    }
    if (p.mode==='score') errors.push(...score.validate(p.score));
    if (p.mode==='time') errors.push(...title.validate(p.time));
    if (p.mode==='impact') errors.push(...impact.validate(p.impact,p));
    if (p.mode==='line') errors.push(...chart.validate(p.line,p));
    if (p.mode==='spin') errors.push(...spin.validate(p.spin,p));
    if (p.mode==='gallery') {
      if (!p.gallery || typeof p.gallery.footer!=='string' || p.gallery.footer.length>100 || /[\r\n]/.test(p.gallery.footer) || !fonts.valid(p.gallery.footerFont)) errors.push('画面左下の説明文は1行・100文字以内で入力してください。');
      if (!Array.isArray(p.cards) || p.cards.length<3 || !Array.from(p.cards.slice(0,3)).every(function(c){
        return c && typeof c.description==='string' && c.description.length<=160 && c.description.split(/\r?\n/).length<=4 && fonts.valid(c.descriptionFont);
      })) errors.push('3枚の画像枠と各説明文を確認してください。説明文は4行・160文字以内です。');
    }
    if (p.mode==='relic') {
      var intro=p.relic;
      if (!intro || !Number.isInteger(intro.artIndex) || intro.artIndex<0 || intro.artIndex>4 ||
          typeof intro.title!=='string' || intro.title.length>80 || typeof intro.description!=='string' ||
          intro.description.length>240 || !fonts.valid(intro.titleFont) || !fonts.valid(intro.descriptionFont))
        errors.push('紹介名は80文字、紹介文は240文字以内で入力し、フォントを確認してください。');
    }
    if (p.mode==='showcase') {
      var item=p.showcase;
      if (!item || typeof item.rarity!=='string' || item.rarity.length>40 || typeof item.name!=='string' || item.name.length>80 ||
          item.name.split(/\r?\n/).length>3 || !fonts.valid(item.nameFont) || !fonts.valid(item.rarityFont) ||
          !Array.isArray(item.details) || item.details.length!==3 || !Array.from(item.details).every(function(row){
            return row && typeof row.text==='string' && row.text.length<=120 && fonts.valid(row.font);
          })) errors.push('アイテム名は3行・80文字以内、説明は各120文字以内で、文字とフォントを確認してください。');
    }
    if(p.mode==='pips'){
      var s=p.pips;
      if(!s || typeof s!=='object') errors.push('進行トラッカーの設定がありません。');
      else {
        range(s,'count',2,12,'マス数',true);range(s,'interval',.2,10,'点灯間隔');
        if(s.flagSlot!==undefined)range(s,'flagSlot',0,12,'赤旗のマス',true);
        if(s.loop!==undefined && typeof s.loop!=='boolean')errors.push('繰り返しの設定を確認してください。');
        if (!fonts.valid(s.titleFont) || !fonts.valid(s.subtitleFont)) errors.push('フォント名は128文字以内で入力してください。');
        if (s.labels!==undefined && (!Array.isArray(s.labels) || s.labels.length!==12 || !Array.from(s.labels).every(function(label){
          return label && typeof label.text==='string' && label.text.length<=40 && fonts.valid(label.font);
        }))) errors.push('各マスの文字とフォントを確認してください。');
        if(!/^#[0-9a-f]{6}$/i.test(s.color) || typeof s.title!=='string' || s.title.length>80 || typeof s.subtitle!=='string' || s.subtitle.length>120) errors.push('トラッカーの色とテキストを確認してください。');
      }
    }
    if (p.mode==='mystery') {
      var m=p.mystery;
      if (!m || typeof m!=='object') errors.push('アイテム紹介の設定がありません。');
      else {
        range(m,'revealAt',1.5,p.duration-0.5,'紹介に切り替える時刻');
        var times = mysteryOpenTimes(m);
        if (!Array.isArray(times) || times.length!==5 || !Array.from(times).every(function(time) {
          return Number.isFinite(time) && time>=mysteryArrowsEnd && time+mysteryFlipDuration<=m.revealAt+1e-8;
        })) errors.push('5枚の開く時刻を、めくり終わってから紹介に切り替わるように指定してください。');
        if (m.ratio!==undefined && ['5:7','2:3','3:4'].indexOf(m.ratio)<0) errors.push('カードの縦横比を選び直してください。');
        range(m,'itemIndex',0,4,'紹介カードの番号（内部値）',true);
        var intros=m.intros===undefined ? [m] : m.intros;
        if (!Array.isArray(intros) || (m.intros!==undefined && intros.length!==5) || !Array.from(intros).every(function(intro){
          return intro && typeof intro.title==='string' && intro.title.length<=80 && typeof intro.description==='string' && intro.description.length<=240 && fonts.valid(intro.titleFont) && fonts.valid(intro.descriptionFont);
        })) errors.push('各カードの名前は80文字、紹介文は240文字以内で入力してください。');
      }
      if (!Array.isArray(p.cards) || p.cards.length<5) errors.push('紹介には5枚のカードが必要です。');
    }
    if (p.mode==='highlight') {
      var h=p.highlight;
      if(!h || typeof h!=='object' || Array.isArray(h)) errors.push('画像の強調設定がありません。');
      else {
        range(h,'width',16,3840,'強調する画像の幅',true);range(h,'height',16,2160,'強調する画像の高さ',true);
        range(h,'x',-2*p.width,2*p.width,'強調画像のX位置');range(h,'y',-2*p.height,2*p.height,'強調画像のY位置');
        range(h,'rotation',-180,180,'画像の回転');range(h,'radius',0,500,'角の丸み');
        if(h.followAlpha!==undefined && typeof h.followAlpha!=='boolean') errors.push('透過素材の輪郭設定を確認してください。');
        if(['rounded','rectangle','polygon'].indexOf(h.shape)<0) errors.push('強調する形を選んでください。');
        if(!highlightPolygonValid(h.points)) errors.push('頂点は3〜12個で、線が交差しない形にしてください。');
        if(!Array.isArray(h.layers) || h.layers.length>12) errors.push('強調レイヤーは0〜12枚にしてください。');
        else {
          var layerIds=Object.create(null);
          h.layers.forEach(function(l,i) {
            var label='強調レイヤー'+(i+1)+'：';
            if(!l || typeof l!=='object') {errors.push(label+'設定が正しくありません。');return;}
            if(typeof l.id!=='string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(l.id) || layerIds[l.id]) errors.push(label+'IDが空か重複しています。');
            layerIds[l.id]=true;
            if(typeof l.name!=='string' || l.name.length>100) errors.push(label+'名前は100文字以内にしてください。');
            if(typeof l.enabled!=='boolean') errors.push(label+'表示・非表示を選んでください。');
            if(!/^#[0-9a-f]{6}$/i.test(l.color || '')) errors.push(label+'色は6桁のカラーコードで指定してください。');
            range(l,'width',0,80,label+'線の太さ');range(l,'glow',0,80,label+'光の広がり');
            range(l,'offset',-80,120,label+'枠からの距離');range(l,'opacity',0,1,label+'不透明度');
          });
        }
      }
    }
    if (!Array.isArray(p.cards) || p.cards.length < 1 || p.cards.length > 12) { errors.push('カードは1〜12枚で指定してください。'); return errors; }
    if (p.cards.length < count) errors.push(count+'分割には'+count+'つの素材枠が必要です。');
    var ids = Object.create(null);
    p.cards.forEach(function(c, i) {
      var label = 'カード' + (i + 1) + '：';
      if (!c || typeof c !== 'object') { errors.push(label + '形式が正しくありません。'); return; }
      if (typeof c.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(c.id) || Object.prototype.hasOwnProperty.call(ids, c.id)) errors.push(label + 'IDが空か重複しています。');
      ids[c.id] = true;
      if (typeof c.name !== 'string' || c.name.length > 100) errors.push(label + '名前は100文字以内にしてください。');
      if (p.mode!=='score' && p.mode!=='time' && p.mode!=='impact' && p.mode!=='spin' && p.mode!=='relic' && p.mode!=='gallery' && p.mode!=='showcase' && p.mode!=='mystery' && p.mode!=='pips' && p.mode!=='line') {
        range(c,'x',-p.width,2*p.width,label+'X位置'); range(c,'y',-p.height,2*p.height,label+'Y位置');
      }
      range(c,'dropAt',0,cardTiming ? p.duration : 120,label+'登場時刻'); range(c,'flipAt',0,cardTiming ? p.duration : 120,label+'めくる時刻');
      range(c,'mediaOffset',0,86400,label+'素材の開始位置');
      if (c.mediaScale !== undefined) range(c,'mediaScale',10,400,label+'素材の大きさ');
      if (c.mediaX !== undefined) range(c,'mediaX',-2*p.width,2*p.width,label+'素材のX位置');
      if (c.mediaY !== undefined) range(c,'mediaY',-2*p.height,2*p.height,label+'素材のY位置');
      if (cardTiming && c.flipAt < c.dropAt) errors.push(label + 'めくる時刻は登場時刻以降にしてください。');
      if (cardTiming && (c.dropAt + p.dropDuration > p.duration + 1e-8 || c.flipAt + p.flipDuration > p.duration + 1e-8)) errors.push(label + '演出の長さ内に降下・めくりが終わるようにしてください。');
      if (typeof c.mediaPath !== 'string' || c.mediaPath.indexOf('\u0000') !== -1) errors.push(label + '素材のパスが正しくありません。');
      if (['','image','video'].indexOf(c.mediaType) < 0 || (!!c.mediaPath && !c.mediaType)) errors.push(label + '素材の種類が正しくありません。');
    });
    return errors;
  }
  return { extractRelic:extractRelic, layerSlots:layerSlots, motionOrder:motionOrder, applyMotionOrder:applyMotionOrder, splitStart:splitStart, mysteryArrowsEnd:mysteryArrowsEnd, mysteryFlipDuration:mysteryFlipDuration, mysteryOpenTimes:mysteryOpenTimes, firstShowcaseTime:firstShowcaseTime, createProject:createProject, upgrade:upgrade, validate:validate, pose:pose, mediaRect:mediaRect, resizeCards:resizeCards, reorder:reorder, layout:layout, arrange:arrange, sequence:sequence, setMode:setMode, splitCount:splitCount, setQuadCount:setQuadCount, splitSettings:splitSettings, validSplitLayout:validSplitLayout, splitEnd:splitEnd, activeCards:activeCards, splitBounds:splitBounds, splitPolygons:splitPolygons, splitPose:splitPose, validHalfDimming:validHalfDimming, dimCurve:dimCurve, dimGain:dimGain, defaultHighlight:defaultHighlight, highlightLayer:highlightLayer, highlightPolygonValid:highlightPolygonValid, addHighlightLayer:addHighlightLayer, reorderHighlightLayer:reorderHighlightLayer, addHighlightPoint:addHighlightPoint, removeHighlightPoint:removeHighlightPoint };
}));
