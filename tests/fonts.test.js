'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fonts=require('../js/fonts');

test('mixed kana titles use a Japanese family for the whole line and respect a chosen font',()=>{
  for(const title of ['H3リールガン','H3りーるがん','H3ﾘｰﾙｶﾞﾝ','かなと漢字']) {
    assert.match(fonts.textFamily('',title,'Arial'),/^"Yu Gothic"/);
    assert.match(fonts.textFamily('游明朝',title,'Arial'),/^"游明朝","Yu Gothic"/);
  }
  assert.equal(fonts.textFamily('','WEAPON','Arial'),'Arial');
});

test('long titles scale their font size proportionally instead of squeezing glyph width',()=>{
  const ctx={measureText(){return {width:200};}};
  assert.equal(fonts.fit(ctx,'テスト','bold',40,'sans-serif',150),30);
  assert.equal(ctx.font,'bold 30px sans-serif');
  assert.equal(fonts.fit(ctx,'テスト','bold',40,'sans-serif',250),40);
  assert.equal(ctx.font,'bold 40px sans-serif');
});
