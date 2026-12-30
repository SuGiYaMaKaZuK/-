'use strict';

// This module is loaded only by CEP's Node context. Media paths are always
// separate spawn arguments: no shell, command concatenation, or filter escaping.
const fs = require('fs');
const path = require('path');
const os = require('os');
const childProcess = require('child_process');
const model = require('./model');
const highlight = require('./highlight');
const alphaSource = require('./alpha-source');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const activeCards = model.activeCards;
const canvasModes = new Set(['mystery','relic','pips','line','showcase','gallery','impact','spin','time','score']);
// Fixed QP 1 keeps the finest quantization instead of searching for a
// bitrate-constrained quantizer for every slice. Preserve profile and alpha.
const proRes4444 = ['-c:v', 'prores_ks', '-profile:v', '4', '-qscale:v', '1', '-pix_fmt', 'yuva444p10le'];

function failure(code, message, details) {
  const error = new Error(message);
  error.code = code;
  if (details) error.technicalDetails = String(details).slice(-6000);
  return error;
}

function cardLabel(card, index) {
  const name = typeof card.name === 'string' ? card.name.replace(/[\r\n]/g, ' ').trim().slice(0, 100) : '';
  return 'カード' + (index + 1) + (name ? '「' + name + '」' : '');
}

function cancelled() { return failure('CANCELLED', '書き出しを中止しました。'); }

function launchFailure(error) {
  if (error.code === 'ENOENT') return failure('FFMPEG_NOT_FOUND', 'FFmpegが見つかりません。FFmpegの場所を設定するか、インストールし直してください。', error.message);
  if (error.code === 'EACCES' || error.code === 'EPERM') return failure('FFMPEG_PERMISSION', 'FFmpegを起動する権限がありません。FFmpegの場所とWindowsのセキュリティ設定を確認してください。', error.message);
  return failure('FFMPEG_START_FAILED', 'FFmpegを起動できません。FFmpegの場所を確認して、もう一度お試しください。', error.message);
}

function renderFailure(project, details, outputPath, sourceOverride) {
  const inputs = activeCards(project).map(function (card, index) { return { card: card, index: index }; }).filter(function (item) { return item.card.mediaPath; });
  let source = sourceOverride || inputs.find(function (item) { return details.indexOf(item.card.mediaPath) !== -1; });
  if (!source) {
    const match = /(?:stream\s+#|input\s+#|\[in#)(\d+)/i.exec(details);
    if (match) source = inputs[Number(match[1])];
  }
  const label = source ? cardLabel(source.card, source.index) : '画像・動画の素材';
  if (source && /No such file or directory|File not found/i.test(details)) return failure('MEDIA_NOT_FOUND', label + 'の素材ファイルが見つかりません。移動・削除されていないか確認し、素材を選び直してください。', details);
  if (source && /Permission denied|Access is denied|Operation not permitted/i.test(details) && (!outputPath || details.indexOf(outputPath) === -1)) return failure('MEDIA_PERMISSION', label + 'の素材ファイルを開けません。ファイルの読み取り権限を確認するか、別の場所にコピーして選び直してください。', details);
  if (/Invalid data found|Error opening input|Decoder.*not found|Error while decoding|Invalid.*header|could not find codec parameters|does not contain any stream|matches no streams|Cannot determine format of input stream|Could not find.*codec|unsupported.*codec|Unknown decoder|Error.*demux/i.test(details)) {
    return failure('MEDIA_DECODE_FAILED', label + 'を読み込めません。素材を選び直すか、PNG・JPEG画像やMP4動画に変換してお試しください。', details);
  }
  if (/No space left on device|Disk quota exceeded/i.test(details)) return failure('OUTPUT_DISK_FULL', '書き出し先の空き容量が足りません。空き容量を増やすか、別の保存先を選んでください。', details);
  // A missing filter also emits "Error opening output file". Identify the
  // actual cause before suggesting the user change a working destination.
  const missingFilter = /No such filter:\s*['"]?([a-z_0-9]+)/i.exec(details);
  if (missingFilter) return failure('FFMPEG_FILTER_MISSING',
    'FFmpegに必要なフィルター「'+missingFilter[1]+'」がありません。対応するFFmpegをパネルのbinフォルダーに入れてください。',details);
  if (/Permission denied|Access is denied|Read-only file system|Error opening output|Failed to open.*output|Could not open.*output/i.test(details)) return failure('OUTPUT_WRITE_FAILED', '動画を保存できません。保存先の権限を確認し、別のフォルダーを選んでください。', details);
  return failure('RENDER_FAILED', '動画を書き出せませんでした。素材と保存先を確認して、もう一度お試しください。', details);
}

function number(value, label, min, max, integer) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(label + ' の値が不正です。');
  }
  return value;
}

function color(value, label) {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error(label + ' は #RRGGBB で指定してください。');
  return '0x' + value.slice(1);
}

function validate(project, outputPath) {
  if (!project || typeof project !== 'object') throw new Error('演出設定がありません。');
  number(project.width, '幅', 64, 7680, true);
  number(project.height, '高さ', 64, 4320, true);
  if (project.width % 2 || project.height % 2) throw new Error('出力サイズは偶数にしてください。');
  number(project.fps, 'フレームレート', 1, 120);
  number(project.duration, '全体の長さ', 0.1, 600);
  number(project.cardWidth, 'カード幅', 8, 4096, true);
  number(project.cardHeight, 'カード高さ', 8, 4096, true);
  number(project.dropDuration, '降下時間', 0.01, 60);
  number(project.flipDuration, 'めくり時間', 0.01, 60);
  color(project.backColor, '裏面の色');
  color(project.borderColor, '枠の色');
  if (!Array.isArray(project.cards) || project.cards.length < 1 || project.cards.length > 12) throw new Error('カードは1〜12枚にしてください。');
  if (project.backgroundMode && ['transparent', 'solid'].indexOf(project.backgroundMode) === -1) throw new Error('背景は透過または単色にしてください。');
  if (project.backgroundMode === 'solid') color(project.backgroundColor, '背景の色');
  if (canvasModes.has(project.mode)) {
    const errors = model.validate(project);
    if (errors.length) throw new Error(errors.join(' / '));
  }
  const splitCount = model.splitCount(project);
  if (splitCount) {
    if (project.cards.length < splitCount) throw new Error(splitCount+'分割には素材を'+splitCount+'つ用意してください。');
    const split = model.splitSettings(project);
    if (!split || typeof split !== 'object') throw new Error(splitCount+'分割の設定がありません。');
    if (!model.validSplitLayout(project)) throw new Error(splitCount+'分割の配置を選び直してください。');
    if (project.mode === 'half' && !model.validHalfDimming(split.dimming)) throw new Error('2分割の暗転設定を確認してください。');
    if (project.mode !== 'half') number(split.angle, '傾きの角度', -20, 20);
    number(split.borderWidth, '境界線の太さ', 0, 64);
    color(split.borderColor, '境界線の色');
    number(split.slideDuration, 'スライド時間', 0.05, 10);
    number(split.interval, '登場の間隔', 0, 30);
    number(split.startAt, '登場開始時刻', 0, project.duration);
    if (model.splitEnd(project) > project.duration + 0.000001) throw new Error(splitCount+'枚目のスライドが終わるように演出の長さを延ばしてください。');
  }
  if (project.mode === 'highlight') {
    const highlight = project.highlight;
    if (!highlight || typeof highlight !== 'object') throw new Error('画像の縁取りの設定がありません。');
    number(highlight.x, '縁取り画像のX位置', -2 * project.width, 2 * project.width);
    number(highlight.y, '縁取り画像のY位置', -2 * project.height, 2 * project.height);
    number(highlight.width, '縁取り画像の幅', 16, 3840, true);
    number(highlight.height, '縁取り画像の高さ', 16, 2160, true);
    number(highlight.rotation, '縁取り画像の回転', -180, 180);
    number(highlight.radius, '縁取り画像の角丸', 0, 500);
    if (highlight.followAlpha !== undefined && typeof highlight.followAlpha !== 'boolean') throw new Error('透過素材の輪郭設定を確認してください。');
    if (['rounded', 'rectangle', 'polygon'].indexOf(highlight.shape) === -1) throw new Error('縁取りの形を選び直してください。');
    if (highlight.shape === 'polygon') {
      if (!Array.isArray(highlight.points) || highlight.points.length < 3 || highlight.points.length > 12) throw new Error('多角形の頂点は3〜12個にしてください。');
      highlight.points.forEach(function (point, index) {
        if (!point || typeof point !== 'object') throw new Error('多角形の頂点' + (index + 1) + 'の位置が不正です。');
        number(point.x, '多角形の頂点' + (index + 1) + 'のX位置', 0, 1);
        number(point.y, '多角形の頂点' + (index + 1) + 'のY位置', 0, 1);
      });
    }
    if (!Array.isArray(highlight.layers) || highlight.layers.length > 12) throw new Error('線のレイヤーは0〜12枚にしてください。');
    highlight.layers.forEach(function (layer, index) {
      const label = '線のレイヤー' + (index + 1);
      if (!layer || typeof layer !== 'object') throw new Error(label + 'の設定が不正です。');
      color(layer.color, label + 'の色');
      number(layer.width, label + 'の太さ', 0, 80);
      number(layer.glow, label + 'の光の広がり', 0, 80);
      number(layer.opacity, label + 'の不透明度', 0, 1);
      number(layer.offset, label + 'の位置', -80, 120);
      if (typeof layer.enabled !== 'boolean') throw new Error(label + 'の表示設定が不正です。');
    });
  }
  if (typeof outputPath !== 'string' || !path.isAbsolute(outputPath) || path.extname(outputPath).toLowerCase() !== '.mov') throw new Error('書き出し先は絶対パスの .mov ファイルにしてください。');
  activeCards(project).forEach(function (card, index) {
    const label = cardLabel(card, index);
    if (!splitCount && project.mode !== 'highlight' && !canvasModes.has(project.mode)) {
      number(card.x, label + 'のX位置', -7680, 15360);
      number(card.y, label + 'のY位置', -4320, 8640);
      number(card.dropAt, label + 'の登場時刻', 0, project.duration);
      number(card.flipAt, label + 'のめくり時刻', 0, project.duration);
      if (card.flipAt < card.dropAt) throw new Error(label + 'は登場後にめくってください。');
      if (card.flipAt + project.flipDuration > project.duration + 0.000001) throw new Error(label + 'のめくりが演出の長さを超えています。');
    }
    number(card.mediaOffset || 0, label + 'の素材開始位置', 0, 86400);
    number(card.mediaScale === undefined ? 100 : card.mediaScale, label + 'の素材の拡大率', 10, 400);
    number(card.mediaX === undefined ? 0 : card.mediaX, label + 'の素材のX位置', -2 * project.width, 2 * project.width);
    number(card.mediaY === undefined ? 0 : card.mediaY, label + 'の素材のY位置', -2 * project.height, 2 * project.height);
    if (card.mediaPath) {
      if (typeof card.mediaPath !== 'string' || !path.isAbsolute(card.mediaPath)) throw failure('MEDIA_PATH_INVALID', label + 'の素材ファイルを選び直してください。ファイルの場所が正しくありません。');
      let info;
      try { info = fs.statSync(card.mediaPath); } catch (error) {
        if (error.code === 'EACCES' || error.code === 'EPERM') throw failure('MEDIA_PERMISSION', label + 'の素材ファイルを開けません。読み取り権限を確認するか、別の場所にコピーして選び直してください。', error.message);
        throw failure('MEDIA_NOT_FOUND', label + 'の素材ファイルが見つかりません。移動・削除されていないか確認し、素材を選び直してください。', error.message);
      }
      if (!info.isFile()) throw failure('MEDIA_PATH_INVALID', label + 'の素材はフォルダーになっています。画像または動画のファイルを選んでください。');
      if (info.size === 0) throw failure('MEDIA_EMPTY', label + 'の素材ファイルは空です。画像・動画が正常に保存されているか確認し、素材を選び直してください。');
      if (card.mediaType !== 'image' && card.mediaType !== 'video') throw new Error(label + 'の素材の種類が不正です。');
      if (path.resolve(card.mediaPath).toLowerCase() === path.resolve(outputPath).toLowerCase()) throw new Error('素材ファイル自身へは上書きできません。');
    }
  });
}

function sourceSeek(args, offset, precise) {
  if (offset > 0) {
    args.push('-ss', String(offset));
    if (precise) args.push('-noaccurate_seek');
  }
}

// A seek past EOF can silently draw no front media; a damaged image used with
// an infinite image loop can repeatedly fail decoding. Read without looping;
// a second frame distinguishes animated sources from a single still.
async function checkMedia(project, options) {
  const cards = activeCards(project);
  const sources = [];
  const checked = new Map();
  const total = cards.filter(card=>card.mediaPath).length;
  let current=0;
  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index];
    if (!card.mediaPath) continue;
    if (options.signal && options.signal.aborted) throw cancelled();
    if (options.onStage) options.onStage({phase:'media',current:++current,total});
    if (options.signal && options.signal.aborted) throw cancelled();
    const offset = card.mediaType === 'video' ? card.mediaOffset || 0 : 0;
    const key = JSON.stringify([card.mediaPath, card.mediaType, offset]);
    if (checked.has(key)) {
      sources[index] = checked.get(key);
      continue;
    }
    const inspect = tail => new Promise(function (resolve, reject) {
      let child;
      // Probing only one or two pictures does not need a full set of
      // frame threads or the corresponding decode-ahead buffers.
      const args = ['-hide_banner', '-nostdin', '-loglevel', 'info', '-filter_threads','1',
        '-threads',card.mediaType==='video'?'2':'1'];
      const precise = (project.mode === 'quad' || project.mode === 'score') && offset > 0;
      sourceSeek(args, offset, precise);
      const inspection = (precise ? alphaSource.playheadFilter(project.fps, tail) + ',' : '') + 'showinfo=checksum=0';
      args.push('-i', card.mediaPath, '-map', '0:v:0', '-vf', inspection);
      if (card.mediaType === 'image') args.push('-vsync', '0');
      args.push('-frames:v', card.mediaType === 'image' ? '2' : '1', '-an', '-sn', '-dn', '-progress', 'pipe:1', '-nostats', '-f', 'null', '-');
      try { child = childProcess.spawn(options.ffmpegPath || 'ffmpeg', args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (error) { reject(launchFailure(error)); return; }
      let stdout = '';
      let details = '';
      let dimensionBuffer = '';
      let dimensions = null, pixelFormat, frameRate, header = '';
      let aborted = false;
      const abort = function () { aborted = true; child.kill(); };
      if (options.signal) options.signal.addEventListener('abort', abort, { once: true });
      child.stdout.on('data', function (chunk) { stdout = (stdout + chunk.toString()).slice(-2000); });
      child.stderr.on('data', function (chunk) {
        const text = chunk.toString();
        // showinfo's frame line can precede large HDR/SEI side data. Remember
        // dimensions as they arrive, independently of the truncated error log.
        if (!dimensions && header.length < 32768) header += text.slice(0, 32768 - header.length);
        dimensionBuffer += text;
        if (!frameRate) {
          const rate = /config in time_base: [\d/]+,\s*frame_rate:\s*(\d+)\/(\d+)\s/.exec(dimensionBuffer);
          if (rate && Number(rate[2])>0) frameRate=Number(rate[1])/Number(rate[2]);
        }
        const format = /\bfmt:(\w+)\s/.exec(dimensionBuffer);
        if (format) pixelFormat = format[1];
        const size = /\bs:(\d+)x(\d+)\b/.exec(dimensionBuffer);
        if (size) dimensions = { width: Number(size[1]), height: Number(size[2]) };
        dimensionBuffer = dimensionBuffer.slice(-512);
        details = (details + text).slice(-6000);
      });
      child.on('error', function (error) {
        if (options.signal) options.signal.removeEventListener('abort', abort);
        reject(launchFailure(error));
      });
      child.on('close', function (code) {
        if (options.signal) options.signal.removeEventListener('abort', abort);
        if (aborted) { reject(cancelled()); return; }
        if (code !== 0) { reject(renderFailure(project, details, '', { card: card, index: index })); return; }
        const counts = stdout.match(/^frame=[ \t]*\d+\r?$/gm);
        const frames = counts ? Number(counts[counts.length - 1].slice(6)) : 0;
        const clock = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(header);
        const duration = clock ? Number(clock[1])*3600 + Number(clock[2])*60 + Number(clock[3]) : 0;
        // Retry only an empty seek inside the container. In particular,
        // keep rejecting an in point beyond the end of the file.
        if (!frames && precise && !tail && offset < duration) {
          resolve(inspect(offset));
          return;
        }
        if (!frames) {
          reject(card.mediaType === 'video' && card.mediaOffset > 0
            ? failure('MEDIA_OFFSET_OUT_OF_RANGE', cardLabel(card, index) + 'の素材の開始位置（' + card.mediaOffset + '秒）から再生できる映像がありません。開始位置を短くするか、素材を選び直してください。', details || stdout)
            : failure('MEDIA_DECODE_FAILED', cardLabel(card, index) + 'から画像・映像を読み取れません。正常に再生できる素材を選び直してください。', details || stdout));
          return;
        }
        if (!dimensions || !(dimensions.width > 0 && dimensions.height > 0)) {
          reject(failure('MEDIA_DIMENSIONS_UNKNOWN', cardLabel(card, index) + 'の画像サイズを確認できません。素材を選び直すか、別の画像・動画形式に変換してお試しください。', details));
          return;
        }
        resolve(Object.assign(dimensions, { duration, tail, pixelFormat, frameRate, decoder: alphaSource.webmDecoder(header), singleImage: card.mediaType === 'image' && frames === 1 }));
      });
    });
    sources[index] = await inspect(0);
    checked.set(key, sources[index]);
  }
  return sources;
}

// A single-frame inspection for clips unsupported by the CEP video decoder.
// The full-resolution render still reads the original file.
async function playheadInfo(mediaPath, options) {
  const card = {mediaPath, mediaType:'video', mediaOffset:0};
  const [source] = await checkMedia({mode:'cards', cards:[card]}, options);
  const scale = Math.min(1, 960 / source.width, 540 / source.height);
  return {width:Math.max(1, Math.round(source.width * scale)), height:Math.max(1, Math.round(source.height * scale)),
    duration:source.duration, decoder:source.decoder};
}

// Place the original source in a fixed, transparent frame. Cropping the source
// viewport first avoids a 400% 4K intermediate while preserving cover-fit zoom.
function mediaFrame(graph, input, prefix, width, height, project, card, startsAt, source, fill) {
  const fps = project.fps;
  const duration = project.duration;
  const zoom = (card.mediaScale === undefined ? 100 : card.mediaScale) / 100;
  const panX = card.mediaX === undefined ? 0 : card.mediaX;
  const panY = card.mediaY === undefined ? 0 : card.mediaY;
  let transform;
  let x;
  let y;
  if (source && source.width > 0 && source.height > 0) {
    const rect = project.mode==='score' ? require('./scoreboard').mediaRect(project,source.width,source.height)
      : model.mediaRect(card, source.width, source.height, width, height);
    const visibleX = Math.max(0, rect.x), visibleY = Math.max(0, rect.y);
    const visibleRight = Math.min(width, rect.x + rect.width), visibleBottom = Math.min(height, rect.y + rect.height);
    if (visibleRight <= visibleX || visibleBottom <= visibleY) {
      const blankTimeline = card.mediaType === 'video' ? ',tpad=start_mode=clone:start_duration=' + startsAt + ':stop_mode=clone:stop_duration=' + duration : '';
      // Keep the source connected to a finite output. An infinite image input
      // attached only to nullsink can otherwise keep the graph alive forever.
      graph.push('[' + input + ':v]setpts=PTS-STARTPTS,format=rgba,scale=1:1,setsar=1,colorchannelmixer=aa=0,pad=' + width + ':' + height + ':0:0:color=black@0,fps=' + fps + blankTimeline + ',trim=duration=' + duration + '[' + prefix + 'blank]');
      graph.push('color=c=' + (fill || 'black@0') + ':s=' + width + 'x' + height + ':r=' + fps + ':d=' + duration + ',format=rgba[' + prefix + 'canvas]');
      graph.push('[' + prefix + 'canvas][' + prefix + 'blank]overlay=0:0:format=auto[' + prefix + 'frame]');
      return prefix + 'frame';
    }
    // Keep two neighboring source pixels for the scaler's interpolation kernel.
    const sourceX = Math.max(0, Math.floor((visibleX - rect.x) * source.width / rect.width) - 2);
    const sourceY = Math.max(0, Math.floor((visibleY - rect.y) * source.height / rect.height) - 2);
    const sourceRight = Math.min(source.width, Math.ceil((visibleRight - rect.x) * source.width / rect.width) + 2);
    const sourceBottom = Math.min(source.height, Math.ceil((visibleBottom - rect.y) * source.height / rect.height) + 2);
    const sourceWidth = sourceRight - sourceX, sourceHeight = sourceBottom - sourceY;
    let scaledWidth = Math.max(1, Math.round(sourceWidth * rect.width / source.width));
    let scaledHeight = Math.max(1, Math.round(sourceHeight * rect.height / source.height));
    x = String(rect.x + Math.round(sourceX * rect.width / source.width));
    y = String(rect.y + Math.round(sourceY * rect.height / source.height));
    // A one-pixel source is constant along that axis; omit any invisible
    // overscan rather than expanding one pixel to many thousands of pixels.
    if (sourceWidth === 1) { scaledWidth = visibleRight - visibleX; x = String(visibleX); }
    if (sourceHeight === 1) { scaledHeight = visibleBottom - visibleY; y = String(visibleY); }
    if (scaledWidth * scaledHeight > 64000000) throw failure('MEDIA_TRANSFORM_TOO_LARGE', '素材を拡大するための画像サイズが大きすぎます。拡大率を下げるか、解像度の高い素材を選んでください。');
    transform = 'crop=w=' + sourceWidth + ':h=' + sourceHeight + ':x=' + sourceX + ':y=' + sourceY + ':exact=1,scale=' + scaledWidth + ':' + scaledHeight;
  } else {
    const factor = (project.mode==='score' && project.score.fit==='contain'?'min(':'max(') + width + '/iw,' + height + '/ih)*' + zoom;
    transform = 'scale=w=\'max(1,round(iw*' + factor + '))\':h=\'max(1,round(ih*' + factor + '))\'';
    x = '\'floor((' + width + '-overlay_w)/2+' + panX + '+0.5)\'';
    y = '\'floor((' + height + '-overlay_h)/2+' + panY + '+0.5)\'';
  }
  if (project.mode==='score') transform += ':flags=lanczos+accurate_rnd';
  const precise = (project.mode === 'quad' || project.mode === 'score') && card.mediaType === 'video';
  // Split entrances may fall between output frames. Carry that fraction
  // through the source clock and pad only whole frames after sampling.
  const ticks = Math.round(startsAt * fps * 1000000);
  const fraction = ticks % 1000000;
  const phase = fraction ? 'settb=1/' + (fps * 1000000) + ',setpts=PTS+' + fraction + ',' : '';
  const clock = precise ? phase + alphaSource.playheadFilter(fps, source && source.tail) : 'setpts=PTS-STARTPTS';
  const delay = precise ? 'start=' + Math.floor(ticks / 1000000) : 'start_duration=' + startsAt;
  const timeline = card.mediaType === 'video' ? ',tpad=start_mode=clone:' + delay + ':stop_mode=clone:stop_duration=' + duration : '';
  // The same timestamp selection can run before expensive conversion and
  // scaling on high-rate inputs. Keep it after scaling for lower-rate video.
  const early = card.mediaType==='video' && source && source.frameRate>fps;
  const rate = precise ? '' : ',fps=' + fps;
  graph.push('[' + input + ':v]' + clock + (early ? rate : '') + ',format=rgba,' + transform + ',setsar=1' + (early ? '' : rate) + timeline + ',trim=duration=' + duration + '[' + prefix + 'scaled]');
  graph.push('color=c=' + (fill || 'black@0') + ':s=' + width + 'x' + height + ':r=' + fps + ':d=' + duration + ',format=rgba[' + prefix + 'canvas]');
  graph.push('[' + prefix + 'canvas][' + prefix + 'scaled]overlay=x=' + x + ':y=' + y + ':format=auto[' + prefix + 'frame]');
  return prefix + 'frame';
}

// Produce a finite stream from a prepared, stationary layer. Place this after
// all static operations but before any time-varying dimming or motion.
function repeatStill(project) {
  return 'trim=end_frame=1,loop=loop=-1:size=1:start=0,settb=1/' + project.fps +
    ',setpts=N,trim=duration=' + project.duration;
}

function isStationaryImage(card, source) {
  return !card.mediaPath || (card.mediaType === 'image' && source && source.singleImage);
}

// A verified still is repeated after compositing. Looping its input too can
// queue multiple full-resolution decodes before the first frame is ready.
function mediaInput(args,card,source,fps,precise) {
  if (card.mediaType==='image') {
    if (isStationaryImage(card,source)) args.push('-threads','1');
    else args.push('-loop','1');
    args.push('-framerate',String(fps));
  } else sourceSeek(args, card.mediaOffset, precise);
  if (source && source.decoder) args.push('-c:v',source.decoder);
  args.push('-i',card.mediaPath);
}

// Compose the movie directly in FFmpeg. Only one frame of Japanese text
// crosses the CEP pipe, independent of the clip's duration and frame rate.
function buildScoreArgs(p,outputPath,source) {
  const card=p.cards[0],r=require('./scoreboard').layout(p).video,graph=[];
  const args=['-hide_banner','-y','-nostdin','-loglevel','warning','-filter_complex_threads','2'];
  if(card.mediaPath) mediaInput(args,card,source,p.fps,true);
  args.push('-f','rawvideo','-pixel_format','rgba','-video_size',p.width+'x'+p.height,
    '-framerate',String(p.fps),'-threads','1','-i','pipe:0');
  const count=Math.ceil(p.fps*p.duration-1e-8);
  graph.push('['+(card.mediaPath?1:0)+':v]loop=loop=-1:size=1:start=0,settb=1/'+p.fps+
    ',setpts=N,fps='+p.fps+',trim=end_frame='+count+'[score]');
  if(card.mediaPath){
    const clip=mediaFrame(graph,0,'left',r.width,r.height,p,card,0,source);
    graph.push('[score]['+clip+']overlay=x='+r.x+':y='+r.y+':format=auto:eof_action=repeat[combined]');
  }
  graph.push((card.mediaPath?'[combined]':'[score]')+'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,'+
    'format=yuva444p10le,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[out]');
  args.push('-filter_complex',graph.join(';'),'-map','[out]','-an','-colorspace','bt709','-color_primaries','bt709',
    '-color_trc','bt709','-color_range','tv','-alpha_bits','16','-threads','2',...proRes4444,
    '-vendor','apl0','-progress','pipe:1','-nostats',outputPath);
  return args;
}
async function* scoreLayer(p,make,signal) {
  const canvas=make(p.width,p.height),score=require('./scoreboard');
  try{
    if(signal.aborted)throw cancelled();
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    score.background(ctx,p);score.drawText(ctx,p);
    const pixels=ctx.getImageData(0,0,p.width,p.height).data;
    yield Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength);
  } finally {canvas.width=canvas.height=1;}
}

function buildArgs(project, outputPath, sources, assets) {
  validate(project, outputPath);
  if (project.mode==='score') return buildScoreArgs(project,outputPath,sources && sources[0]);
  if (canvasModes.has(project.mode)) {
    return ['-hide_banner','-y','-nostdin','-loglevel','warning','-f','rawvideo','-pixel_format','rgba',
      '-video_size',project.width+'x'+project.height,'-framerate',String(project.fps),'-i','pipe:0',
      // A tagged Rec.709 matrix and the corresponding RGB conversion must
      // travel together, including through the packet-copy hold optimization.
      '-an',...(project.mode==='spin' || project.mode==='impact' || project.mode==='time' || project.mode==='pips'?[
        '-vf','scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
        '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv',
        '-alpha_bits','16'
      ]:[]),'-threads','2',...proRes4444,
      '-vendor','apl0','-progress','pipe:1','-nostats',outputPath];
  }
  if (model.splitCount(project)) return buildSplitArgs(project, outputPath, sources, assets);
  if (project.mode === 'highlight') return buildHighlightArgs(project, outputPath, sources, assets);
  const args = ['-hide_banner', '-y', '-nostdin', '-loglevel', 'warning', '-filter_complex_threads', '1'];
  const graph = [];
  const width = project.cardWidth;
  const height = project.cardHeight;
  const duration = project.duration;
  const fps = project.fps;
  const back = color(project.backColor, '裏面の色');
  const border = color(project.borderColor, '枠の色');
  const thickness = Math.max(1, Math.round(Math.min(width, height) / 80));
  const source = function (fill, w, h) { return 'color=c=' + fill + ':s=' + w + 'x' + h + ':r=' + fps + ':d=' + duration + ',format=rgba'; };
  const background = project.backgroundMode === 'solid' ? color(project.backgroundColor, '背景の色') : 'black@0.0';
  graph.push(source(background, project.width, project.height) + '[base]');
  let input = 0;
  project.cards.forEach(function (card, index) {
    const prefix = 'c' + index;
    const reveal = card.flipAt + project.flipDuration / 2;
    // Front is prepared from timeline zero so that the flip does not jump its
    // media stream. tpad freezes the first frame until the visible reveal.
    if (card.mediaPath) {
      mediaInput(args,card,sources && sources[index],fps);
      const frame = mediaFrame(graph, input, prefix, width, height, project, card, reveal, sources && sources[index], back);
      const hold = isStationaryImage(card, sources && sources[index]) ? ',' + repeatStill(project) : '';
      graph.push('[' + frame + ']drawbox=x=0:y=0:w=iw:h=ih:color=' + border + ':t=' + thickness + hold + '[' + prefix + 'front]');
      input += 1;
    } else {
      const palette = ['0x7546b8', '0x157d8d', '0xad5c2d', '0x5374ad'];
      graph.push(source(palette[index % palette.length], width, height) + ',drawbox=x=0:y=0:w=iw:h=ih:color=' + border + ':t=' + thickness + '[' + prefix + 'front]');
    }
    graph.push(source(back, width, height) + ',drawbox=x=0:y=0:w=iw:h=ih:color=' + border + ':t=' + thickness + ',drawbox=x=iw*0.12:y=ih*0.08:w=iw*0.76:h=ih*0.84:color=' + border + '@0.38:t=' + thickness + '[' + prefix + 'back]');
    graph.push('[' + prefix + 'back][' + prefix + 'front]overlay=0:0:enable=\'gte(t,' + reveal + ')\':format=auto[' + prefix + 'face]');
    const p = 'clip((t-' + card.flipAt + ')/' + project.flipDuration + ',0,1)';
    const smooth = '(' + p + '*' + p + '*(3-2*' + p + '))';
    // Keep a two-pixel edge at the midpoint to avoid zero-sized filter frames.
    graph.push('[' + prefix + 'face]scale=w=\'max(2,round(' + width + '*abs(cos(PI*' + smooth + '))))\':h=' + height + ':eval=frame,setsar=1[' + prefix + 'flip]');
    const dropP = 'clip((t-' + card.dropAt + ')/' + project.dropDuration + ',0,1)';
    const start = -height / 2 - 40;
    const centerY = '(' + start + '+(' + card.y + '-(' + start + '))*(1-pow(1-' + dropP + ',3)))';
    const previous = index === 0 ? 'base' : 'out' + (index - 1);
    graph.push('[' + previous + '][' + prefix + 'flip]overlay=x=\'' + card.x + '-overlay_w/2\':y=\'' + centerY + '-overlay_h/2\':enable=\'gte(t,' + card.dropAt + ')\':eval=frame:format=auto[out' + index + ']');
  });
  args.push('-filter_complex', graph.join(';'), '-map', '[out' + (project.cards.length - 1) + ']', '-an', '-t', String(duration), '-r', String(fps), ...proRes4444, '-alpha_bits', '16', '-vendor', 'apl0', '-metadata:s:v:0', 'alpha_mode=1', '-progress', 'pipe:1', '-nostats', outputPath);
  return args;
}

function halfDimCurves(project) {
  return project.mode === 'half' && project.half.dimming ? project.half.dimming.map(model.dimCurve) : [];
}

// Two RGB pixels per output frame drive both panels. Source alpha and the divider
// stay separate from these gains, even when one panel overlaps the other.
function dimGainFrames(project, curves) {
  const frames = Math.ceil(project.duration * project.fps);
  const bytes = Buffer.alloc(frames * 6);
  for (let frame = 0; frame < frames; frame++) {
    curves.forEach(function (curve, side) {
      const offset = 6 * frame + 3 * side;
      bytes.fill(Math.round(255 * model.dimGain(curve, frame / project.fps)), offset, offset + 3);
    });
  }
  return bytes;
}

function buildSplitArgs(project, outputPath, sources, assets) {
  const args = ['-hide_banner', '-y', '-nostdin', '-loglevel', 'warning', '-filter_complex_threads', '1'];
  const graph = [];
  const fps = project.fps;
  const duration = project.duration;
  const settings = model.splitSettings(project);
  const polygons = model.splitPolygons(project);
  const background = project.backgroundMode === 'solid' ? color(project.backgroundColor, '背景の色') : 'black@0.0';
  graph.push('color=c=' + background + ':s=' + project.width + 'x' + project.height + ':r=' + fps + ':d=' + duration + ',format=rgba[base]');
  let input = 0;
  const curves = assets && assets.curves || halfDimCurves(project);
  if (curves.some(curve => curve.segments.length)) {
    // render() supplies a local file so Windows command length is independent of the timeline.
    const gainSource = assets && assets.gainPath || 'data:application/octet-stream;base64,' + dimGainFrames(project, curves).toString('base64');
    args.push('-f','rawvideo','-pixel_format','rgb24','-video_size','2x1','-framerate',String(fps),'-i',gainSource);
    input++;
  }
  activeCards(project).forEach(function (card, index) {
    const prefix = 's' + index;
    const points = polygons[index];
    const {x:left, y:top, width, height} = model.splitBounds(points);
    const dropAt = model.splitStart(project, index);
    const planes = assets && assets.splitPlanes && assets.splitPlanes[index];
    function plane(name) {
      args.push('-f','rawvideo','-pixel_format','gray','-video_size',width+'x'+height,
        '-framerate',String(fps),'-i',planes[name]);
      return '['+(input++)+':v]';
    }
    const leftSlope = (points[3].x - points[0].x) / height;
    const rightSlope = (points[2].x - points[1].x) / height;
    const leftEdge = '(' + (points[0].x - left) + '+(' + leftSlope + ')*Y)';
    const rightEdge = '(' + (points[1].x - left) + '+(' + rightSlope + ')*Y)';
    const inside = '(gte(X,' + leftEdge + ')*lt(X,' + rightEdge + '))';
    // Compute static masks once, then repeat the single frame. No per-pixel
    // polygon expression is evaluated during each 60/90/120fps media frame.
    const repeat = ',' + repeatStill(project);
    const still = isStationaryImage(card, sources && sources[index]);
    const curve = curves[index];
    const changingDim = curve && curve.segments.length;
    if (card.mediaPath) {
      mediaInput(args,card,sources && sources[index],fps,project.mode === 'quad');
      const frame = mediaFrame(graph, input, prefix, width, height, project, card, dropAt, sources && sources[index]);
      graph.push('[' + frame + ']' + (still && changingDim ? repeatStill(project) : 'null') + '[' + prefix + 'media]');
      input += 1;
    } else {
      const palette = ['0x7546b8', '0x157d8d', '0xad5c2d', '0x5374ad', '0xa14b78'];
      graph.push('color=c=' + palette[index] + ':s=' + width + 'x' + height + ':r=' + fps + ':d=' + duration + ',format=rgba[' + prefix + 'media]');
    }
    let layer = prefix + 'media';
    if (changingDim) {
      graph.push('[0:v]crop=1:1:' + index + ':0:exact=1,scale=' + width + ':' + height + ':flags=neighbor,format=gbrp[' + prefix + 'gain]');
      graph.push('[' + layer + ']split[' + prefix + 'rgbSource][' + prefix + 'dimAlphaSource]');
      graph.push('[' + prefix + 'dimAlphaSource]alphaextract[' + prefix + 'dimAlpha]');
      graph.push('[' + prefix + 'rgbSource]format=gbrp[' + prefix + 'color]');
      graph.push('[' + prefix + 'color][' + prefix + 'gain]blend=all_mode=multiply:shortest=1,format=rgba[' + prefix + 'dimRGB]');
      graph.push('[' + prefix + 'dimRGB][' + prefix + 'dimAlpha]alphamerge,format=rgba[' + prefix + 'dim]');
      layer = prefix + 'dim';
    } else if (curve && curve.initial < 1) {
      const gain = curve.initial;
      graph.push('[' + layer + ']colorchannelmixer=rr=' + gain + ':gg=' + gain + ':bb=' + gain + '[' + prefix + 'dim]');
      layer = prefix + 'dim';
    }
    if (leftSlope || rightSlope || points[0].x !== left || points[1].x !== left+width) {
      if (planes) graph.push(plane('mask') + repeatStill(project) + '[' + prefix + 'mask]');
      else graph.push('color=white:s=' + width + 'x' + height + ':r=' + fps + ':d=' + (1 / fps) + ',format=gray,geq=lum=\'255*' + inside + '\'' + repeat + '[' + prefix + 'mask]');
      graph.push('[' + layer + ']split[' + prefix + 'rgb][' + prefix + 'alphaSource]');
      graph.push('[' + prefix + 'alphaSource]alphaextract[' + prefix + 'alpha]');
      graph.push('[' + prefix + 'alpha][' + prefix + 'mask]blend=all_mode=multiply[' + prefix + 'maskedAlpha]');
      graph.push('[' + prefix + 'rgb][' + prefix + 'maskedAlpha]alphamerge[' + prefix + 'clipped]');
      layer = prefix + 'clipped';
    }
    if (settings.borderWidth > 0) {
      if (planes) {
        graph.push('color=c=' + color(settings.borderColor, '境界線の色') + ':s=' + width + 'x' + height + ':r=' + fps +
          ':d=' + (1 / fps) + ',format=rgba[' + prefix + 'ink]');
        graph.push('[' + prefix + 'ink]' + plane('border') + 'alphamerge' + repeat + '[' + prefix + 'border]');
      } else {
        const edges = [];
        if (points[0].x > 0) edges.push('lte(abs(X-' + leftEdge + ')/' + Math.sqrt(1 + leftSlope * leftSlope) + ',' + settings.borderWidth / 2 + ')');
        if (points[1].x < project.width) edges.push('lte(abs(X-' + rightEdge + ')/' + Math.sqrt(1 + rightSlope * rightSlope) + ',' + settings.borderWidth / 2 + ')');
        if (top > 0) edges.push('lte(Y,' + settings.borderWidth / 2 + ')');
        if (top+height < project.height) edges.push('lte(' + height + '-Y,' + settings.borderWidth / 2 + ')');
        const boundary = 'min(1,' + edges.join('+') + ')*' + inside;
        graph.push('color=c=' + color(settings.borderColor, '境界線の色') + ':s=' + width + 'x' + height + ':r=' + fps + ':d=' + (1 / fps) + ',format=rgba,geq=r=\'r(X,Y)\':g=\'g(X,Y)\':b=\'b(X,Y)\':a=\'255*(' + boundary + ')\'' + repeat + '[' + prefix + 'border]');
      }
      graph.push('[' + layer + '][' + prefix + 'border]overlay=0:0:format=auto[' + prefix + 'layer]');
      layer = prefix + 'layer';
    }
    if (still && !changingDim) {
      graph.push('[' + layer + ']' + repeatStill(project) + '[' + prefix + 'held]');
      layer = prefix + 'held';
    }
    const previous = index === 0 ? 'base' : 'out' + (index - 1);
    const progress = 'clip((t-' + dropAt + ')/' + settings.slideDuration + ',0,1)';
    graph.push('[' + previous + '][' + layer + ']overlay=x=' + left + ':y=\'' + top + '-' + (top+height) + '*pow(1-' + progress + ',3)\':enable=\'gte(t,' + dropAt + ')\':eval=frame:format=auto[out' + index + ']');
  });
  args.push('-filter_complex', graph.join(';'), '-map', '[out'+(polygons.length-1)+']', '-an', '-t', String(duration), '-r', String(fps), ...proRes4444, '-alpha_bits', '16', '-vendor', 'apl0', '-metadata:s:v:0', 'alpha_mode=1', '-progress', 'pipe:1', '-nostats', outputPath);
  return args;
}

function buildHighlightArgs(project, outputPath, sources, assets) {
  if (!assets || (!assets.frameStream && !(assets.borderPath && fs.existsSync(assets.borderPath))) || !assets.maskPath || !fs.existsSync(assets.maskPath)) {
    throw failure('HIGHLIGHT_ASSETS_REQUIRED', '縁取りの描画データがありません。書き出し処理から実行してください。');
  }
  number(assets.width, '縁取りの描画幅', 16, 8192, true);
  number(assets.height, '縁取りの描画高さ', 16, 8192, true);
  number(assets.padding, '縁取りの描画余白', 0, 2048, true);
  const settings = project.highlight;
  if (assets.width !== settings.width + 2 * assets.padding || assets.height !== settings.height + 2 * assets.padding) throw failure('HIGHLIGHT_ASSETS_INVALID', '縁取りの描画サイズが合いません。書き出しをやり直してください。');
  const args = ['-hide_banner', '-y', '-nostdin', '-loglevel', 'warning', '-filter_complex_threads', '1'];
  const graph = [];
  const fps = project.fps, duration = project.duration;
  const card = project.cards[0];
  let input = 0;
  let frame;
  if (card.mediaPath) {
    mediaInput(args,card,sources && sources[0],fps);
    frame = mediaFrame(graph, input, 'highlight', settings.width, settings.height, project, card, 0, sources && sources[0]);
    input += 1;
  } else {
    graph.push('color=c=0x7546b8:s=' + settings.width + 'x' + settings.height + ':r=' + fps + ':d=' + duration + ',format=rgba[highlightFrame]');
    frame = 'highlightFrame';
  }
  const borderInput = input++;
  const maskInput = input;
  let borderStream = borderInput + ':v', maskStream = 'highlightMask';
  if (assets.frameStream) {
    // The extra scanline carries one flag for this frame: keep the source's full
    // alpha (255), or use the selected geometric crop on an opaque source (0).
    args.push('-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', assets.width + 'x' + (assets.height + 1), '-framerate', String(fps), '-i', 'pipe:0');
    graph.push('[' + borderStream + ']split[borderRows][modeRow]');
    graph.push('[borderRows]crop=' + assets.width + ':' + assets.height + ':0:0:exact=1[subjectBorder]');
    graph.push('[modeRow]crop=1:1:0:' + assets.height + ':exact=1,alphaextract,scale=' + settings.width + ':' + settings.height + ':flags=neighbor[subjectMode]');
    borderStream = 'subjectBorder';
  } else {
    args.push('-framerate', String(fps), '-i', assets.borderPath);
    graph.push('[' + borderStream + ']' + repeatStill(project) + '[staticBorder]');
    borderStream = 'staticBorder';
  }
  args.push('-framerate', String(fps), '-i', assets.maskPath);
  graph.push('[' + maskInput + ':v]format=rgba,alphaextract,' + repeatStill(project) + '[highlightMask]');
  if (assets.frameStream) {
    graph.push('[highlightMask][subjectMode]blend=all_mode=lighten[activeShapeMask]');
    maskStream = 'activeShapeMask';
  }
  graph.push('[' + frame + ']split[highlightRGB][highlightAlphaSource]');
  graph.push('[highlightAlphaSource]alphaextract[highlightAlpha]');
  graph.push('[highlightAlpha][' + maskStream + ']blend=all_mode=multiply[highlightMaskedAlpha]');
  graph.push('[highlightRGB][highlightMaskedAlpha]alphamerge[highlightClipped]');
  graph.push('[highlightClipped]pad=' + assets.width + ':' + assets.height + ':' + assets.padding + ':' + assets.padding + ':color=black@0[highlightPadded]');
  graph.push('[highlightPadded][' + borderStream + ']overlay=0:0:format=auto[highlightDecorated]');
  let rotated = 'highlightDecorated';
  if (settings.rotation === 90 || settings.rotation === -90) {
    graph.push('[highlightDecorated]transpose=' + (settings.rotation === 90 ? 'clock' : 'cclock') + '[highlightRotated]');
    rotated = 'highlightRotated';
  } else if (Math.abs(settings.rotation) === 180) {
    graph.push('[highlightDecorated]hflip,vflip[highlightRotated]');
    rotated = 'highlightRotated';
  } else if (settings.rotation !== 0) {
    const radians = settings.rotation * Math.PI / 180;
    const cosine = Math.abs(Math.cos(radians)), sine = Math.abs(Math.sin(radians));
    const outputWidth = Math.max(1, Math.ceil(assets.width * cosine + assets.height * sine - 1e-9));
    const outputHeight = Math.max(1, Math.ceil(assets.height * cosine + assets.width * sine - 1e-9));
    graph.push('[highlightDecorated]rotate=a=' + radians + ':ow=' + outputWidth + ':oh=' + outputHeight + ':c=black@0[highlightRotated]');
    rotated = 'highlightRotated';
  }
  const background = project.backgroundMode === 'solid' ? color(project.backgroundColor, '背景の色') : 'black@0';
  graph.push('color=c=' + background + ':s=' + project.width + 'x' + project.height + ':r=' + fps + ':d=' + duration + ',format=rgba[highlightBackground]');
  const hold = isStationaryImage(card, sources && sources[0]) ? ',' + repeatStill(project) : '';
  graph.push('[highlightBackground][' + rotated + ']overlay=x=\'' + settings.x + '-overlay_w/2\':y=\'' + settings.y + '-overlay_h/2\':format=auto' + hold + '[highlightOutput]');
  args.push('-filter_complex', graph.join(';'), '-map', '[highlightOutput]', '-an', '-t', String(duration), '-r', String(fps), ...proRes4444, '-alpha_bits', '16', '-vendor', 'apl0', '-metadata:s:v:0', 'alpha_mode=1', '-progress', 'pipe:1', '-nostats', outputPath);
  return args;
}

async function writeHighlightAssets(project, directory, source, options) {
  const settings = project.highlight, card = project.cards[0];
  const assets = Object.assign(highlight.frameSize(settings, 1), {
    borderPath: path.join(directory, 'border.png'), maskPath: path.join(directory, 'mask.png')
  });
  let maskSettings = settings;
  const follow = settings.followAlpha !== false && source && (source.decoder || alphaSource.canCarryAlpha(source.pixelFormat));
  if (follow) {
    const rect = model.mediaRect(card, source.width, source.height, settings.width, settings.height);
    const size = highlight.sampleSize(source.width, source.height, rect, 1, 16000000);
    const decode = { size, path: card.mediaPath, offset: card.mediaType === 'video' ? card.mediaOffset : 0,
      decoder: source.decoder, ffmpegPath: options.ffmpegPath || 'ffmpeg', fps: project.fps, duration: project.duration };
    let opaqueBorder;
    function border(alpha, transparent) {
      if (transparent) return highlight.raster(settings, 1, { alpha, width: size.width, height: size.height, rect });
      if (!opaqueBorder) opaqueBorder = highlight.raster(settings, 1);
      return opaqueBorder;
    }
    if (card.mediaType === 'video') {
      assets.frameStream = async function* (signal) {
        let lastPlane, pixels, transparent;
        const shapeRow = Buffer.alloc(4 * assets.width), subjectRow = Buffer.alloc(shapeRow.length);
        subjectRow[3] = 255;
        for await (const plane of alphaSource.readFrames(Object.assign({}, decode, { signal }))) {
          if (!lastPlane || !lastPlane.equals(plane)) {
            transparent = plane.some(value => value !== 255);
            const rgba = border(plane, transparent).pixels;
            pixels = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
            lastPlane = plane;
          }
          yield pixels; yield transparent ? subjectRow : shapeRow;
        }
      };
    } else {
      const alpha = await alphaSource.firstFrame(Object.assign({}, decode, { signal: options.signal }));
      const transparent = alpha.some(value => value !== 255);
      if (transparent) maskSettings = Object.assign({}, settings, { shape: 'rectangle' });
      fs.writeFileSync(assets.borderPath, highlight.encodePNG(border(alpha, transparent)));
    }
  } else fs.writeFileSync(assets.borderPath, highlight.encodePNG(highlight.raster(settings, 1)));
  fs.writeFileSync(assets.maskPath, highlight.encodePNG(highlight.mask(maskSettings, 1)));
  return assets;
}

// With still media, the final card arrangement stops changing after the last
// drop/flip or slide. The compact encoder needs only the prefix and a short
// block of settled pictures. Keep time-varying dimming on its normal path.
function staticTail(project,sources) {
  const split=model.splitCount(project);
  const count=project.duration*project.fps;
  if ((!split && project.mode!=='cards') || !Number.isInteger(count)) return null;
  const cards=activeCards(project);
  if(!cards.every((card,i)=>isStationaryImage(card,sources[i])))return null;
  const end=split ? model.splitEnd(project) : Math.max(...cards.map(card=>
    Math.max(card.dropAt+project.dropDuration,card.flipAt+project.flipDuration)));
  const first=Math.ceil(end*project.fps)+1;
  const held=require('./held-frames');
  const length=count-first;
  if(length<=0 || !held.worthwhile(project,length-held.blockSize(length),count))return null;
  const copies=held.blockSize(length);
  return {timeline:Array.from({length:count},(_,i)=>i<first ? i : first+(i-first)%copies),
    uniqueCount:first+copies};
}

async function render(project, options) {
  options = options || {};
  validate(project, options.outputPath);
  if (options.signal && options.signal.aborted) throw cancelled();
  const sources = await checkMedia(project, options);
  if (options.onStage) options.onStage({phase:'prepare'});
  if (options.signal && options.signal.aborted) throw cancelled();
  let assetDirectory;
  try {
    let assets;
    if (project.mode==='score') {
      assets={frameStream:signal=>scoreLayer(project,options.createCanvas,signal)};
      const count=Math.ceil(project.duration*project.fps-1e-8),held=require('./held-frames');
      if (!options.disableHeldFrames && isStationaryImage(project.cards[0],sources[0]) && held.worthwhile(project,count-1,count)) {
        assetDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-score-'));
        const copies=held.blockSize(count);
        Object.assign(assets,held.create(assetDirectory,project,options,Array.from({length:count},(_,i)=>i%copies),copies));
      }
    } else if (project.mode==='pips' || project.mode==='line' || project.mode==='gallery') {
      const held=require('./held-frames');
      let plan, stream;
      if(project.mode==='gallery'){
        const frames=require('./gallery-export'), scene=require('./gallery');
        if(activeCards(project).every((card,i)=>isStationaryImage(card,sources[i]))) {
          plan=held.framePlan(project,time=>scene.stillState(project,time));
        }
        stream=(signal,compact)=>frames(project,sources,options,signal,plan,compact);
      } else {
        const painter=project.mode==='line' ? require('./line-export') : require('./pips-export');
        plan=painter.framePlan(project);
        stream=(signal,compact)=>painter.frames(project,options,signal,plan,compact);
      }
      const compact=plan && !options.disableHeldFrames && held.worthwhile(project,
        project.mode==='gallery' ? plan.repeats : plan.timeline.length-plan.draw.length, plan.timeline.length);
      assets={frameStream:signal=>stream(signal,compact)};
      if (compact) {
        assetDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reveal-'+project.mode+'-'));
        Object.assign(assets, held.create(assetDirectory,project,options,plan.timeline,plan.draw.length));
      }
    } else if (project.mode === 'spin' || project.mode === 'impact' || project.mode === 'time') {
      let frames;
      if (project.mode === 'time') {
        const time = require('./time-title');
        frames = require('./scene-export')(time,time);
      } else frames = project.mode === 'impact' ? require('./impact-export') : require('./spin-export');
      const plan = frames.framePlan(project,sources);
      const compact = !!plan && !options.disableHeldFrames;
      assets = {frameStream: signal => frames(project,sources,options,signal,plan,compact)};
      if (compact) {
        assetDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reveal-'+project.mode+'-'));
        Object.assign(assets,require('./held-frames').create(assetDirectory,project,options,plan.timeline,plan.draw.length));
      }
    } else if (project.mode === 'showcase' || project.mode === 'relic') {
      const frames = require('./showcase-export');
      assets = {frameStream: signal => frames(project, sources, options, signal)};
    } else if (project.mode === 'mystery') {
      const frames = require('./mystery-export');
      assets = {frameStream: signal => frames(project, sources, options, signal)};
    } else if (project.mode === 'highlight') {
      assetDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reveal-highlight-'));
      assets = await writeHighlightAssets(project, assetDirectory, sources[0], options);
      const count = project.duration * project.fps;
      const held = require('./held-frames');
      if (!options.disableHeldFrames && !assets.frameStream && Number.isInteger(count) &&
          isStationaryImage(project.cards[0],sources[0]) && held.worthwhile(project,count-1,count)) {
        const copies=held.blockSize(count);
        const map=Array.from({length:count},(_,i)=>i%copies);
        Object.assign(assets,held.create(assetDirectory,project,options,map,copies));
      }
    } else if (project.mode === 'half') {
      const curves = halfDimCurves(project);
      if (curves.some(curve => curve.segments.length)) {
        assetDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reveal-dim-'));
        const gainPath = path.join(assetDirectory, 'gain.rgb');
        fs.writeFileSync(gainPath, dimGainFrames(project, curves));
        assets = { curves, gainPath };
      }
    }
    if(!assets && !options.disableHeldFrames){
      const tail=staticTail(project,sources);
      if(tail){
        assetDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'card-reveal-tail-'));
        assets=require('./held-frames').create(assetDirectory,project,options,tail.timeline,tail.uniqueCount);
      }
    }
    if (model.splitCount(project) && !options.disableSplitMasks &&
        (model.splitSettings(project).borderWidth || model.splitSettings(project).angle || project.mode==='trapezoid')) {
      try {
        if (!assetDirectory) assetDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reveal-split-'));
        if (!assets) assets = {};
        assets.splitPlanes = await require('./split-masks').prepare(project,assetDirectory,options.signal);
      } catch (error) {
        if (options.signal && options.signal.aborted) throw cancelled();
        // Low disk space or an unwritable temp directory: use the original expressions.
        if (!['ENOSPC','EACCES','EPERM','EROFS'].includes(error.code)) throw error;
      }
    }
    return await new Promise(function (resolve, reject) {
    let args;
    let temporaryPath;
    try {
      validate(project, options.outputPath);
      temporaryPath = path.join(path.dirname(options.outputPath), '.' + path.basename(options.outputPath) + '.' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '.mov');
      args = buildArgs(project, assets && assets.compactPath || temporaryPath, sources, assets);
      if (assets && assets.compactPath) args.splice(-1,0,'-frames:v',String(assets.uniqueCount));
    } catch (error) { reject(error); return; }
    const ffmpegPath = options.ffmpegPath || 'ffmpeg';
    if (options.signal && options.signal.aborted) { reject(cancelled()); return; }
    let process, feedError, encoderError, encoderClosed = false;
    const feed = assets && assets.frameStream ? new AbortController() : null;
    try { process = childProcess.spawn(ffmpegPath, args, { shell: false, windowsHide: true, stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); } catch (error) { reject(launchFailure(error)); return; }
    let errors = '';
    let progressBuffer = '';
    let aborted = false;
    const abort = function () { aborted = true; if (feed) feed.abort(); process.kill(); };
    const supplied = feed ? pipeline(Readable.from(assets.frameStream(feed.signal), { objectMode: false }), process.stdin).catch(function (error) {
      if (!encoderClosed && !aborted && error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
        feedError = error; process.kill();
      }
      feed.abort();
    }) : Promise.resolve();
    if (options.signal) options.signal.addEventListener('abort', abort, { once: true });
    process.stderr.on('data', function (chunk) { errors = (errors + chunk.toString()).slice(-6000); });
    process.stdout.on('data', function (chunk) {
      progressBuffer += chunk.toString();
      const lines = progressBuffer.split(/\r?\n/);
      progressBuffer = lines.pop();
      lines.forEach(function (line) {
        const match = /^out_time_us=(\d+)$/.exec(line);
        if (match && typeof options.onProgress === 'function') {
          const compact = assets && assets.compactPath;
          const duration = compact ? assets.encodedDuration : project.duration;
          options.onProgress(Math.min(compact ? .9 : .999, Number(match[1])/1000000/duration*(compact ? .9 : 1)));
        }
      });
    });
    process.on('error', function (error) {
      encoderError = launchFailure(error);
      if (feed) feed.abort();
    });
    process.on('close', async function (code) {
      encoderClosed = true;
      if (feed) feed.abort();
      await supplied;
      if (options.signal) options.signal.removeEventListener('abort', abort);
      if (aborted || encoderError || feedError || code !== 0) {
        // A failed movie must not be mistaken for a complete render.
        try { fs.unlinkSync(temporaryPath); } catch (_) { /* no partial output */ }
        reject(aborted ? cancelled() : (encoderError || feedError || renderFailure(project, errors, temporaryPath)));
        return;
      }
      if (assets && assets.expand) {
        try { await assets.expand(temporaryPath); }
        catch (error) {
          try { fs.unlinkSync(temporaryPath); } catch (_) {}
          reject(error);
          return;
        }
      }
      try { fs.renameSync(temporaryPath, options.outputPath); } catch (error) {
        try { fs.unlinkSync(temporaryPath); } catch (_) { /* no partial output */ }
        reject(failure('OUTPUT_SAVE_FAILED', '完成した動画を保存できません。保存先が他のアプリで開かれていないか確認するか、別の保存先を選んでください。', error.message));
        return;
      }
      if (typeof options.onProgress === 'function') options.onProgress(1);
      resolve({ outputPath: options.outputPath });
    });
    });
  } catch (error) {
    if (error.code !== 'HELD_FRAMES_UNSUPPORTED' || options.disableHeldFrames) throw error;
    if (options.signal && options.signal.aborted) throw cancelled();
  } finally {
    if (assetDirectory) fs.rmSync(assetDirectory, { recursive: true, force: true });
  }
  // Older FFmpeg builds may lack the packet timestamp filter. Retry after
  // releasing the compact movie and assets from the first attempt.
  if (options.onProgress) options.onProgress(0);
  return render(project,Object.assign({},options,{disableHeldFrames:true}));
}

module.exports = { buildArgs, render, playheadInfo };
