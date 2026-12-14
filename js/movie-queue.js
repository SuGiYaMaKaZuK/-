'use strict';
// Every run owns a new folder. Jobs share the regular single-export pipeline,
// including its in-point handling, quality settings and cancellation cleanup.
const fs=require('fs');
const path=require('path');
const Model=require('./model');

function filename(index,name) {
  const clean=Array.from(String(name || '演出').normalize('NFC')
    .replace(/[\u0000-\u001f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim()).slice(0,48).join('').replace(/^[ .]+|[ .]+$/g,'');
  // Numeric prefix prevents Windows device names and duplicate filenames.
  return String(index+1).padStart(2,'0')+' '+(clean || '演出')+'.mov';
}
async function run(items,parent,write,{signal,onUpdate,importAfter=true}={}) {
  if(!Array.isArray(items) || !items.length)throw new Error('書き出す演出を選んでください。');
  if(typeof parent!=='string' || !path.isAbsolute(parent) || parent.includes('\0'))throw new Error('保存先のフォルダーを確認できません。');
  if(signal && signal.aborted)return null;
  const folder=await fs.promises.mkdtemp(path.join(parent,'NOLAB-kid-'));
  const result={folder,results:[],cancelled:false};
  function update(index,state,progress,details={}) {
    if(onUpdate)onUpdate({index,state,progress,total:items.length,...details});
  }
  for(let i=0;i<items.length;i++){
    if(signal && signal.aborted){result.cancelled=true;break;}
    const job=items[i];
    let record, lastProgress=0;
    update(i,'processing',0);
    try {
      const project=Model.upgrade(JSON.parse(JSON.stringify(job.project)));
      const errors=Model.validate(project);
      if(errors.length)throw new Error(errors.join(' / '));
      const output=path.join(folder,filename(i,job.name));
      const movie=await write(project,output,(value)=>{
        const ratio=typeof value==='number'?value:value && value.progress;
        // Only publish changes of a full percent. A completed frame stream still
        // needs the encoder to flush, and may be waiting on Premiere import.
        const next=Math.min(99,Math.floor(ratio*100));
        if(next>lastProgress){lastProgress=next;update(i,'processing',next);}
      },false,importAfter);
      if(!movie || !movie.outputPath)throw new Error('動画を保存できませんでした。');
      record={...movie,index:i,state:movie.importError?'warning':'done'};
    } catch(e) {
      if((signal && signal.aborted) || e.code==='CANCELLED' || e.name==='AbortError'){
        result.cancelled=true;
        update(i,'cancelled',0);
        break;
      }
      record={index:i,state:'failed',error:e.message || String(e)};
    }
    result.results.push(record);
    update(i,record.state,100,record);
  }
  if(!result.results.some(row=>row.outputPath)){
    try {await fs.promises.rmdir(folder);result.folder=null;} catch(_) { /* Leave unexpected files untouched. */ }
  }
  return result;
}
module.exports={run,filename};
