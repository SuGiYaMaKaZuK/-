'use strict';
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');

function worthwhile(project, saved, total) {
  // A second FFmpeg process is worthwhile only when the saved encoding work
  // exceeds its startup and the I/O for the temporary compressed movie.
  return saved >= 12 && saved >= total / 5 && saved * project.width * project.height >= 16000000;
}

// A short encoded block for each hold trades a handful of cheap identical
// encodes for far fewer container opens when the final MOV is assembled.
function blockSize(length) {
  return Math.min(16,Math.ceil(Math.sqrt(length)));
}

function framePlan(project,stateAt) {
  const count = Math.ceil(project.duration * project.fps - 1e-8);
  const draw = [], timeline = [];
  let repeats=0;
  let frame = 0;
  while (frame < count) {
    const first = frame++;
    const state = stateAt(first / project.fps);
    if (state >= 0) {
      while (frame < count && stateAt(frame / project.fps) === state) frame++;
    }
    const length = frame-first, copies = blockSize(length), start = draw.length;
    repeats+=length-1;
    for (let i=0;i<copies;i++) draw.push(first);
    for (let i=0;i<length;i++) timeline.push(start+i%copies);
  }
  return {draw, timeline, repeats};
}

function concatScript(timeline, fps) {
  const lines = ['ffconcat version 1.0'];
  for (let i = 0; i < timeline.length;) {
    const start = timeline[i++];
    let end = start + 1;
    while (i < timeline.length && timeline[i] === end) { i++; end++; }
    // All ProRes pictures are independently seekable. Use points strictly
    // inside the boundary pictures so microsecond rounding never drops one.
    lines.push('file compact.mov', 'inpoint ' + ((start + .2) / fps).toFixed(8),
      'outpoint ' + ((end - .2) / fps).toFixed(8));
  }
  return lines.join('\n') + '\n';
}

// FFmpeg 6.1 and some 7.0 builds omit "frame=" for a stream copy. After
// a successful single-track mux, check the MOV sample tables in that case.
// Seek over the (potentially multi-GB) mdat. Only read fixed-size headers.
function matchesMovie(file,count,timebase) {
  let fd;
  try {
    fd=fs.openSync(file,'r');
    const header=Buffer.alloc(32);
    function read(pos,size) {
      if(fs.readSync(fd,header,0,size,pos)!==size)throw new Error('Incomplete MOV');
      return header;
    }
    function child(box,name) {
      let pos=box.start;
      for(let i=0;i<128 && pos+8<=box.end;i++){
        read(pos,8);
        let size=header.readUInt32BE(0),prefix=8;
        const type=header.toString('ascii',4,8);
        if(size===1){size=Number(read(pos+8,8).readBigUInt64BE(0));prefix=16;}
        if(size<prefix || size>box.end-pos)break;
        if(type===name)return {start:pos+prefix,end:pos+size};
        pos+=size;
      }
      throw new Error('Missing MOV table');
    }
    const movie=child({start:0,end:fs.fstatSync(fd).size},'moov');
    const media=child(child(movie,'trak'),'mdia');
    const mdhd=child(media,'mdhd');
    const version=read(mdhd.start,1)[0];
    const offset=version===1?20:12;
    if(version>1 || mdhd.end-mdhd.start<offset+4 || read(mdhd.start+offset,4).readUInt32BE(0)!==timebase)return false;
    const samples=child(child(media,'minf'),'stbl');
    const sizes=child(samples,'stsz'),times=child(samples,'stts');
    if(sizes.end-sizes.start<12 || times.end-times.start!==16)return false;
    read(sizes.start,12);
    if(header.readUInt32BE(8)!==count || (!header.readUInt32BE(4) && sizes.end-sizes.start!==12+4*count))return false;
    read(times.start,16);
    return header.readUInt32BE(4)===1 && header.readUInt32BE(8)===count && header.readUInt32BE(12)===1000;
  } catch (_) { return false; }
  finally { if(fd!==undefined)fs.closeSync(fd); }
}

function create(directory, project, options, timeline, uniqueCount) {
  const compactPath = path.join(directory, 'compact.mov');
  const manifest = path.join(directory, 'timeline.ffconcat');
  fs.writeFileSync(manifest, concatScript(timeline, project.fps));
  async function expand(destination) {
    const signal = options.signal;
    const cancelled = () => Object.assign(new Error('書き出しを中止しました。'), {code:'CANCELLED'});
    if (signal && signal.aborted) throw cancelled();
    // Rebuild constant frame timestamps after packet selection. No decoding,
    // resizing, color conversion, or second encoding pass takes place.
    const timebase = project.fps * 1000;
    const args = ['-hide_banner','-y','-nostdin','-loglevel','error','-f','concat','-safe','1','-i',manifest,
      '-map','0:v:0','-c:v','copy','-bsf:v','setts=pts=N*1000:dts=N*1000:duration=1000:time_base=1/'+timebase,
      '-video_track_timescale',String(timebase),'-progress','pipe:1','-nostats',destination];
    await new Promise((resolve,reject) => {
      const child = spawn(options.ffmpegPath || 'ffmpeg',args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
      let log = '', tail = '', launchError, frameCount = null;
      function abort() { child.kill(); }
      if (signal) signal.addEventListener('abort',abort,{once:true});
      child.once('error',error => { launchError = error; });
      child.stderr.on('data',chunk => { log = (log + chunk).slice(-6000); });
      child.stdout.on('data',chunk => {
        const lines = (tail + chunk).split(/\r?\n/);
        tail = lines.pop();
        for (const line of lines) {
          let done;
          if (/^frame=\s*\d+$/.test(line)) done=frameCount=Number(line.slice(6));
          else if (frameCount===null && /^out_time_us=\d+$/.test(line)) done=Number(line.slice(12))*project.fps/1000000;
          else continue;
          if (options.onProgress) options.onProgress(Math.min(.999,.9+.099*done/timeline.length));
        }
      });
      child.once('close',code => {
        if (signal) signal.removeEventListener('abort',abort);
        if (signal && signal.aborted) return reject(cancelled());
        if (launchError) return reject(launchError);
        if (code === 0 && (frameCount === timeline.length ||
          (frameCount===null && matchesMovie(destination,timeline.length,timebase)))) return resolve();
        const error = new Error('静止区間をMOVに書き込めませんでした。');
        error.technicalDetails = log || 'Expected '+timeline.length+' frames, got '+frameCount;
        if (code === 0 || /bitstream filter|unknown (?:input )?format|unknown demuxer|unrecognized option|option .*not found/i.test(log)) error.code = 'HELD_FRAMES_UNSUPPORTED';
        reject(error);
      });
    });
  }
  return {compactPath, expand, encodedDuration:uniqueCount / project.fps, uniqueCount};
}

module.exports = {worthwhile, blockSize, framePlan, create};
