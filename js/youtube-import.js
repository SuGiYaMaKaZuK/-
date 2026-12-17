'use strict';

const fs = require('fs'), path = require('path'), {spawn} = require('child_process');
const {createHash} = require('crypto');
const Link = require('./youtube-link'), Tools = require('./youtube-tools');
const fsp = fs.promises;
const maxBytes = 512*1024*1024;
const unavailable = '公開動画を取得できませんでした。リンクと接続を確認するか、PC上の動画を選んでください。';

function check(signal) {
  if (signal.aborted) throw Object.assign(new Error('取り込みを中止しました。'), {name:'AbortError'});
}
function argsFor(clip, deno, ffmpeg) {
  const end = Math.round((clip.start+clip.length)*1000)/1000;
  return [
    '--ignore-config','--no-plugin-dirs','--no-remote-components','--no-update',
    '--no-js-runtimes','--js-runtimes','deno:'+deno,'--no-cache-dir','--no-playlist',
    '--use-extractors','youtube','--socket-timeout','20','--retries','2','--extractor-retries','1',
    '--match-filters','availability=public & !is_live & !has_drm & duration>'+clip.start,
    '--quiet','--no-warnings','--no-simulate','--encoding','utf-8','--no-mtime',
    '--print','before_dl:NOLAB %(id)j %(title)j',
    '--ffmpeg-location',ffmpeg,'--downloader','ffmpeg','--fixup','never',
    // One H.264 video stream. FFmpeg copies the section without encoding frames.
    '--format','bv*[ext=mp4][vcodec^=avc1][protocol^=http]/bv*[ext=mp4][vcodec^=avc1][protocol^=m3u8]',
    '--download-sections','*'+clip.start+'-'+end,
    '--downloader-args','ffmpeg_i:-rw_timeout 25000000 -protocol_whitelist https,http,tcp,tls,crypto',
    '--downloader-args','ffmpeg_o:-an -sn -dn -map_metadata -1 -movflags +faststart -fs '+maxBytes+' -progress pipe:1 -nostats',
    '--output','clip.mp4','--',clip.url
  ];
}

// yt-dlp may have FFmpeg or Deno running. Stop only the job we started.
function stop(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const kill = path.join(process.env.SystemRoot || 'C:\\Windows','System32','taskkill.exe');
    const job = spawn(kill,['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',shell:false});
    job.once('error',()=>child.kill());
    job.once('exit',code=>{if (code) child.kill();});
  } else {
    try { process.kill(-child.pid,'SIGKILL'); } catch (_) { child.kill(); }
  }
}
function failure(message) {
  // Never display stderr. It can contain signed media URLs.
  if (/No space left|not enough space/i.test(message)) return '保存先の空き容量が足りません。';
  if (/private video|sign in|log in|membership|age.restricted|premium.only|drm/i.test(message)) {
    return 'ログインや視聴権限が必要な動画には対応していません。PC上の動画を選んでください。';
  }
  if (/requested format is not available/i.test(message)) return '対応するMP4映像がありません。PC上の動画を選んでください。';
  if (/proxy|timed out|connection failed|network is unreachable/i.test(message)) return 'YouTubeに接続できません。ネットワークを確認してください。';
  return unavailable;
}
function run(binary, args, cwd, signal, onLine, timeout) {
  check(signal);
  return new Promise((resolve,reject)=>{
    const child = spawn(binary,args,{cwd,windowsHide:true,shell:false,detached:process.platform!=='win32',
      stdio:['ignore','pipe','pipe'],env:{...process.env,DENO_NO_UPDATE_CHECK:'1',NO_COLOR:'1'}});
    let stderr = '', tail = '', reason = '';
    const cancel = () => { if (!reason) { reason = 'abort'; stop(child); } };
    const timer = setTimeout(()=>{
      if (!reason) { reason = 'timeout'; stop(child); }
    },timeout);
    signal.addEventListener('abort',cancel,{once:true});
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',s=>{stderr=(stderr+s).slice(-4096);});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',s=>{
      const lines = (tail+s).split(/\r?\n/);
      tail = lines.pop().slice(-8192);
      for (const line of lines) if (!reason) onLine(line);
    });
    child.on('error',()=>{reason = 'spawn';});
    child.once('close',code=>{
      signal.removeEventListener('abort',cancel);
      clearTimeout(timer);
      if (reason === 'timeout') return reject(new Error('処理がタイムアウトしました。短い区間でお試しください。'));
      if (reason === 'spawn') return reject(new Error('動画ツールを起動できません。インストールと実行権限を確認してください。'));
      if (code !== 0 || reason) return reject(new Error(failure(stderr)));
      if (tail) onLine(tail);
      resolve();
    });
  });
}
function cleanTitle(text) {
  return Array.from(String(text).replace(/[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g,' ').trim()).slice(0,70).join('');
}
async function downloadClip(clip, folder, settings) {
  const {yt,deno,ffmpeg,signal,progress} = settings;
  let name, last = -1;
  progress('動画を確認中');
  await run(yt,argsFor(clip,deno,ffmpeg),folder,signal,line=>{
    const prefix = 'NOLAB '+JSON.stringify(clip.id)+' ';
    if (line.startsWith(prefix)) {
      try { name = cleanTitle(JSON.parse(line.slice(prefix.length))) || clip.id; } catch (_) { return; }
      progress('映像を取得中');
    } else if (/^out_time_us=\d+$/.test(line)) {
      const percent = Math.min(99,Math.floor(Number(line.slice(12))/10000/clip.length));
      if (percent > last) {last=percent;progress('映像を取得中',percent);}
    }
  },240000);
  if (!name) throw new Error('公開範囲と開始位置を確認してください。非公開・配信中の動画は取り込めません。');
  return name;
}

async function verify(file, ffmpeg, signal) {
  let frames = 0;
  const stat = await fsp.lstat(file);
  if (!stat.isFile() || stat.size < 32 || stat.size >= maxBytes) throw new Error('映像が空か大きすぎます。区間を見直してください。');
  await run(ffmpeg,['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-f','mov',
    '-i',file,'-map','0:v:0','-frames:v','1','-an','-progress','pipe:1','-f','null','-'],
    path.dirname(file),signal,line=>{if (/^frame=\d+$/.test(line)) frames = Number(line.slice(6));},30000);
  if (!frames) throw new Error('指定した開始位置に映像がありません。開始位置を早めてください。');
  // Also read the rest of the container. This catches truncated MP4 packets
  // without decoding a second time or re-encoding any of the source frames.
  await run(ffmpeg,['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-f','mov',
    '-i',file,'-map','0:v:0','-c:v','copy','-f','null','-'],path.dirname(file),signal,()=>{},30000);
  return stat.size;
}
async function digest(file,signal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file,{signal})) hash.update(chunk);
  return hash.digest('hex');
}

async function cached(file, signal) {
  const stat = await fsp.lstat(file).catch(err=>{if (err.code!=='ENOENT') throw err;});
  if (!stat) return null;
  const meta = file+'.json';
  if (stat.isFile() && stat.size < maxBytes) {
    try {
      const info = await fsp.lstat(meta);
      if (info.isFile() && info.size < 2048) {
        const data = JSON.parse(await fsp.readFile(meta,'utf8'));
        if (data.size === stat.size && typeof data.name === 'string' && data.sha256 === await digest(file,signal)) {
          return {path:file,name:cleanTitle(data.name),reused:true};
        }
      }
    } catch (_) { check(signal); }
  }
  throw new Error('保存済みの映像が変更されています。元ファイルを確認するか、別の区間を選んでください。');
}

async function importClip(input,options) {
  const clip = Link.request(input);
  const {base, ffmpeg, signal, progress = ()=>{}, prepare = Tools.ensure, download = downloadClip} = options;
  const key = createHash('sha256').update(JSON.stringify([clip.id,clip.start,clip.length])).digest('hex').slice(0,16);
  const folder = path.join(base,'YouTube');
  const file = path.join(folder,'YT-'+clip.id+'-'+key+'.mp4');
  check(signal);
  let tmp;
  try {
    progress('保存済みの映像を確認中');
    const existing = await cached(file,signal);
    check(signal);
    if (existing) return existing;
    const tools = await prepare(path.join(base,'Tools'),{signal,progress});
    check(signal);
    await fsp.mkdir(folder,{recursive:true});
    tmp = await fsp.mkdtemp(path.join(folder,'.import-'));
    const source = path.join(tmp,'clip.mp4');
    const title = await download(clip,tmp,{...tools,ffmpeg,signal,progress});
    check(signal);
    progress('映像を確認中');
    const size = await verify(source,ffmpeg,signal);
    const name = cleanTitle(title)+' · '+clip.start+'秒';
    const sha256 = await digest(source,signal);
    const meta = path.join(tmp,'clip.json');
    await fsp.writeFile(meta,JSON.stringify({name,sha256,size}),{flag:'wx'});
    check(signal);
    // Publish only complete, decodable files. Never replace an existing clip.
    try {
      await fsp.link(source,file).catch(async e=>{
        if (!['ENOTSUP','ENOSYS','EPERM','EXDEV'].includes(e.code)) throw e;
        await fsp.copyFile(source,file,fs.constants.COPYFILE_EXCL);
      });
    } catch (error) {
      if (error.code === 'EEXIST') return await cached(file,signal);
      throw error;
    }
    try { check(signal); await fsp.rename(meta,file+'.json'); }
    catch (error) { await fsp.unlink(file).catch(()=>{}); throw error; }
    return {path:file,name,reused:false};
  } catch (error) {
    check(signal);
    if (error.code === 'ENOSPC') throw new Error('保存先の空き容量が足りません。');
    if (error.code) throw new Error('映像を保存できません。開始位置と保存先の空き容量を確認してください。');
    throw error;
  } finally {
    if (tmp) await fsp.rm(tmp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  }
}
module.exports = {importClip,argsFor};
