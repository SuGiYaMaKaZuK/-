'use strict';

// Download only on an explicit import. Neither utility is included in the panel ZIP.
const fs = require('fs'), path = require('path'), https = require('https');
const {createHash} = require('crypto'), {createInflateRaw} = require('zlib');
const {Transform} = require('stream'), {pipeline} = require('stream/promises');
const fsp = fs.promises;
const releases = [
  {key:'yt', name:'yt-dlp', version:'2026.12.12', file:'yt-dlp.exe',
    url:'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe',
    size:23676803, hash:'4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'},
  {key:'deno', name:'Deno', version:'2.9.9', file:'deno.exe',
    url:'https://github.com/denoland/deno/releases/download/v2.9.9/deno-x86_64-pc-windows-msvc.zip',
    size:44360302, hash:'efdeb5d780faba02b4af2dddaaae6b360c188f97f0e43774df56e0240b7aeade',
    binarySize:101419296, binaryHash:'0c4af03c7512cd49fb3133539a75d4df13359ea4dc60fbf0029c8303ec061b88'}
];

function fetchRelease(url, signal, redirects = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || redirects > 5 ||
      !['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(u.hostname)) {
      return reject(new Error('Unknown release URL'));
    }
    const req = https.get(u, {signal, headers:{'User-Agent':'NOLAB-kid'}}, res => {
      if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        try { resolve(fetchRelease(new URL(res.headers.location, u), signal, redirects+1)); }
        catch (err) { reject(err); }
      } else if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('Release unavailable'));
      } else resolve(res);
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Release timeout')));
  });
}

function location(dir, asset) {
  return path.join(dir, asset.key + '-' + asset.version + '-' + asset.hash.slice(0,10), asset.file);
}
async function valid(file, asset, signal) {
  const stat = await fsp.lstat(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
  if (!stat) return false;
  if (!stat.isFile() || stat.size !== (asset.binarySize || asset.size)) return false;
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, {signal})) hash.update(chunk);
  return hash.digest('hex') === (asset.binaryHash || asset.hash);
}

// This pinned ZIP contains a single deflated deno.exe. Verify the entire archive
// first, never extract a path from it, and verify the resulting executable too.
async function unpack(zip, output, asset, signal) {
  const handle = await fsp.open(zip, 'r'), header = Buffer.alloc(38);
  try { await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
  const bytes = header.readUInt32LE(18);
  if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(6) !== 0 ||
      header.readUInt16LE(8) !== 8 || header.readUInt32LE(22) !== asset.binarySize ||
      header.readUInt16LE(26) !== 8 || header.readUInt16LE(28) !== 0 ||
      header.toString('ascii',30) !== 'deno.exe' || !bytes || bytes+38 > asset.size) {
    throw new Error('Unexpected runtime archive');
  }
  await pipeline(fs.createReadStream(zip,{start:38,end:37+bytes}),createInflateRaw(),
    fs.createWriteStream(output,{flags:'wx'}),{signal});
}

async function install(dir, asset, {signal, progress, download = fetchRelease}) {
  const file = location(dir,asset);
  if (await valid(file,asset,signal)) return file;
  const folder = path.dirname(file);
  await fsp.mkdir(folder,{recursive:true});
  const tmp = await fsp.mkdtemp(path.join(folder,'setup-'));
  try {
    const exe = path.join(tmp,asset.file), out = asset.binaryHash ? path.join(tmp,'release.zip') : exe;
    const report = n => progress(asset.name + ' を準備中', n);
    report(0);
    let bytes = 0, last = 0;
    const hash = createHash('sha256');
    const check = new Transform({transform(chunk,enc,done) {
      bytes += chunk.length;
      if (bytes > asset.size) return done(new Error('Oversized release'));
      hash.update(chunk);
      const percent = Math.floor(100*bytes/asset.size);
      if (percent > last) { report(percent); last = percent; }
      done(null,chunk);
    }});
    if (signal.aborted) throw new Error('Cancelled');
    const input = await download(asset.url,signal);
    await pipeline(input,check,fs.createWriteStream(out,{flags:'wx'}),{signal});
    if (bytes !== asset.size || hash.digest('hex') !== asset.hash) throw new Error('Release checksum');
    if (asset.binaryHash) {
      await unpack(out,exe,asset,signal);
      if (!await valid(exe,asset,signal)) throw new Error('Runtime checksum');
    }
    if (signal.aborted) throw new Error('Cancelled');
    // Only replace files in our own version-specific tool directory.
    await fsp.rename(exe,file).catch(async e => { if (!await valid(file,asset,signal)) throw e; });
    return file;
  } finally { await fsp.rm(tmp,{recursive:true,force:true,maxRetries:3}).catch(()=>{}); }
}

async function ensure(dir,options) {
  const result = {};
  for (const asset of releases) {
    if (options.signal.aborted) throw new Error('Cancelled');
    try { result[asset.key] = await install(dir,asset,options); }
    catch (error) {
      if (options.signal.aborted || error.code === 'ENOSPC') throw error;
      throw new Error(asset.name + ' を準備できません。GitHubへの接続と保存先の空き容量を確認してください。');
    }
  }
  return result;
}
module.exports = {ensure};
