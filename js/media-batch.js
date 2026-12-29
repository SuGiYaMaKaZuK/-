(function (root, factory) {
  'use strict';
  const api = factory(root.CardModel || require('./model'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardMediaBatch = api;
}(typeof window !== 'undefined' ? window : this, function (Model) {
  'use strict';

  // A review never edits the source project. It can start in the editor or on a library tile.
  function capacity(project) {
    if (project.mode === 'cards' || project.mode === 'spin') return 12;
    if (project.mode === 'quad') return 5;
    return Model.activeCards(project).length;
  }
  function labels(project) {
    const count = Model.activeCards(project).length;
    if (project.mode === 'score') return ['左の動画'];
    if (project.mode === 'time') return ['背景'];
    if (project.mode === 'impact') {
      const names=['タイトル背景','左上','右上','左下','右下'];
      return Model.activeCards(project).map(card=>names[project.cards.indexOf(card)]);
    }
    if (project.mode === 'spin') return Array.from({length:count}, (_, i) => '素材 ' + (i + 1));
    if (project.mode === 'half') return project.half.layout === 'rows' ? ['上', '下'] : ['左', '右'];
    if (project.mode === 'gallery' || project.mode === 'trapezoid') return ['左', '中央', '右'];
    if (project.mode === 'quad') {
      const grid = project.quad.layout === 'grid';
      if (count === 5) return grid ? ['左上', '上中央', '右上', '左下', '右下'] : ['左端', '中央左', '中央', '中央右', '右端'];
      return grid ? ['左上', '右上', '左下', '右下'] : ['左端', '中央左', '中央右', '右端'];
    }
    if (count === 1 && project.mode !== 'cards') return ['素材'];
    return Array.from({length:count}, (_, i) => 'カード ' + (i + 1));
  }
  function checkCount(project, count) {
    const limit = capacity(project);
    if (!limit) throw new Error('この演出には画像や動画を配置できません。');
    if (!Number.isInteger(count) || count < 1 || count > limit) {
      throw new Error('この演出は' + limit + '点までです。1〜' + limit + '点を選んでください。');
    }
  }
  function copy(project) { return JSON.parse(JSON.stringify(project)); }
  function canAppend(project, count) {
    return (project.mode === 'cards' || project.mode === 'spin') && project.cards.length + count <= capacity(project);
  }
  function plan(project, count, start, loaded, append) {
    checkCount(project, count);
    const draft = Model.upgrade(copy(project));
    const previous = Model.activeCards(draft).length;
    if (append && !canAppend(project, count)) throw new Error('カードは合計12枚まで追加できます。');
    const total = append ? previous + count : count;
    if (total > previous) {
      if (draft.mode === 'quad') Model.setQuadCount(draft, 5);
      else if (draft.mode === 'spin') Model.resizeCards(draft,total);
      else {
        Model.resizeCards(draft, total);
        const end = Math.max(...draft.cards.map(c => Math.max(c.dropAt + draft.dropDuration, c.flipAt + draft.flipDuration)));
        if (end > 120 + 1e-8) throw new Error('追加すると演出が120秒を超えます。めくる時刻を早めてください。');
        // resizeCards allows a second of hold after the last flip. Trim only that hold near the limit.
        draft.duration = Math.min(120, Math.max(draft.duration, Math.ceil(end)));
      }
    }
    const cards = Model.activeCards(draft);
    const occupied = cards.map(c => !!c.mediaPath || !!(loaded && loaded.has(c.id)));
    return {
      project:draft, count, previous, occupied, append:!!append, labels:labels(draft),
      start:Number.isInteger(start) && start >= 0 && start < cards.length ? start : 0
    };
  }
  function targets(plan, rule) {
    const slots = plan.labels.map((_, i) => i);
    let ordered = slots.slice(plan.start).concat(slots.slice(0, plan.start));
    if (rule === 'append' && plan.append) {
      ordered = slots.slice(plan.previous);
    } else if (rule === 'empty') {
      ordered = ordered.filter(i => !plan.occupied[i]).concat(ordered.filter(i => plan.occupied[i]));
    } else if (rule === 'motion' && slots.length > 1) {
      // Mystery cards can also be retimed individually, independently from their entry sequence.
      const p = plan.project;
      ordered = Model.motionOrder(p);
      if (p.mode === 'impact' && slots.length===5) ordered=[0].concat(ordered.map(i=>i+1));
      if (p.mode === 'mystery') {
        const times = Model.mysteryOpenTimes(p.mystery);
        ordered.sort((a, b) => times[a] - times[b]);
      }
    }
    return ordered.slice(0, plan.count);
  }
  function retarget(slots, index, nextSlot) {
    const result = slots.slice(), other = result.indexOf(nextSlot);
    if (other >= 0) result[other] = slots[index];
    result[index] = nextSlot;
    return result;
  }
  function orderFiles(files, byName, reverse) {
    const result = files.slice();
    if (byName) {
      const collator = new Intl.Collator('ja', {numeric:true, sensitivity:'base'});
      result.sort((a, b) => collator.compare(a.name, b.name));
    }
    return reverse ? result.reverse() : result;
  }
  function assign(card, source, resetOnChange) {
    if (!source || !['image', 'video'].includes(source.type) || !(source.path || source.url) ||
        (source.path && (typeof source.path !== 'string' || source.path.includes('\0')))) {
      throw new Error('素材を読み取れません。ファイルを選び直してください。');
    }
    if (resetOnChange && (!source.path || source.path !== card.mediaPath)) card.mediaOffset = 0;
    card.mediaPath = source.path || '';
    card.mediaType = source.type;
    card.name = (source.name || card.mediaPath.split(/[\\/]/).pop() || card.name).slice(0, 100);
  }
  function stage(plan, files, slots, grid) {
    const project = copy(plan.project);
    if (slots.length !== plan.count || files.length !== slots.length || new Set(slots).size !== slots.length ||
        !slots.every(i => Number.isInteger(i) && i >= 0 && i < plan.labels.length)) {
      throw new Error('各素材の配置先を選び直してください。');
    }
    if (project.mode === 'time') project.time.pattern=false;
    if (grid && project.mode === 'cards') Model.arrange(project, 'grid');
    // The board can also be used on its own. Translate the visible slots
    // back to their stable project indices before assigning the sources.
    if (project.mode==='impact') {
      const active=Model.activeCards(project);
      slots=slots.map(slot=>project.cards.indexOf(active[slot]));
    }
    slots.forEach((slot, i) => assign(project.cards[slot], files[i], project.mode === 'quad' || project.mode === 'time' || project.mode === 'score'));
    if (plan.previous < plan.labels.length) {
      const errors = Model.validate(project);
      if (errors.length) throw new Error(errors[0]);
    }
    return {project, slots:slots.slice(), files:files.slice()};
  }
  function swap(a, b) {
    // Keep timing, crop, position, captions and slot identity. The source's in-point follows the clip.
    for (const field of ['name', 'mediaPath', 'mediaType', 'mediaOffset']) {
      const value = a[field]; a[field] = b[field]; b[field] = value;
    }
  }
  return {capacity, labels, checkCount, canAppend, plan, targets, retarget, orderFiles, assign, stage, swap};
}));
