'use strict';

// NOLAB1 stores the JSON at the front. NOLAB2 puts a Brotli index at the end,
// so packing needs only one pass over the originals and no temporary copy.
// The last 32 bytes of either format are the SHA-256 of all preceding bytes.
const fs = require('fs').promises;
const crypto = require('crypto');
const zlib = require('zlib');
const {promisify} = require('util');
const compress = promisify(zlib.brotliCompress);
const decompress = promisify(zlib.brotliDecompress);
const v1 = Buffer.from('NOLAB1\r\n'), v2 = Buffer.from('NOLAB2\r\n');
const digestSize = 32, chunkSize = 1024 * 1024, maxIndex = 16 * 1024 * 1024;
const maxChunks = 1024 * 1024;
const hash = () => crypto.createHash('sha256');

function check(ok) {
  if (!ok) throw new Error('共有ファイルが壊れているか、対応していない形式です。');
}
function cancelled(options) {
  if (options.signal && options.signal.aborted) throw new Error('中止しました。');
}
function sizeBuffer(n) {
  const value = Buffer.alloc(4);
  value.writeUInt32LE(n);
  return value;
}
async function readAt(input, position, count, buffer = Buffer.allocUnsafe(count)) {
  for (let offset = 0; offset < count;) {
    const {bytesRead} = await input.read(buffer, offset, count - offset, position + offset);
    check(bytesRead > 0);
    offset += bytesRead;
  }
  return buffer.subarray(0, count);
}
async function write(output, bytes) {
  for (let offset = 0; offset < bytes.length;) {
    const {bytesWritten} = await output.write(bytes, offset, bytes.length - offset, null);
    check(bytesWritten > 0);
    offset += bytesWritten;
  }
}
function meter(total, options) {
  let done = 0, last = -1;
  return n => {
    cancelled(options);
    done += n;
    const percent = Math.min(99, Math.floor(done / Math.max(total, 1) * 99));
    if (options.progress && percent !== last) options.progress(last = percent);
    cancelled(options);
  };
}
// Larger zlib output buffers reduce callbacks on video blocks. Keep small
// metadata records and thumbnails on the smaller default allocation.
function outputBufferSize(bytes) {
  return bytes >= 256 * 1024 ? 128 * 1024 : 16 * 1024;
}
function encode(bytes, isIndex) {
  const c = zlib.constants;
  return compress(bytes, {chunkSize:outputBufferSize(bytes.length), params:{
    [c.BROTLI_PARAM_QUALITY]: isIndex ? 6 : 4,
    [c.BROTLI_PARAM_LGWIN]: isIndex ? 22 : 20,
    [c.BROTLI_PARAM_SIZE_HINT]: bytes.length
  }});
}
async function decode(bytes, limit) {
  try {
    const result = await decompress(bytes, {maxOutputLength:limit, chunkSize:outputBufferSize(limit)});
    check(result.length <= limit);
    return result;
  } catch (_) { check(false); }
}
function jsonBuffer(data) {
  const bytes = Buffer.from(JSON.stringify(data));
  if (bytes.length > maxIndex) throw new Error('設定が大きすぎます。グループごとに共有してください。');
  return bytes;
}

// Each call owns one bounded read buffer. Hash-only exports and local matching
// use exactly the same bytes and stability checks as a normal embedded source.
async function readSource(source, size, buffer, options, consume) {
  cancelled(options);
  const input = await fs.open(source, 'r');
  try {
    const before = await input.stat();
    if (!before.isFile() || before.size !== size) throw new Error('元の素材が変更されました。もう一度お試しください。');
    for (let offset = 0; offset < size; offset += buffer.length) {
      cancelled(options);
      const block = await readAt(input, offset, Math.min(buffer.length, size - offset), buffer);
      await consume(block);
    }
    const after = await input.stat();
    if (before.mtimeMs !== after.mtimeMs || after.size !== size) throw new Error('素材が変更されました。もう一度お試しください。');
  } finally { await input.close(); }
}
async function fingerprint(source, size, options, buffer, progress) {
  const fileHash = hash();
  await readSource(source, size, buffer, options, block => {
    fileHash.update(block);
    progress(block.length);
  });
  return fileHash.digest('hex');
}

async function pack(destination, data, sources, total, options) {
  const legacy = !!options.legacy;
  const links = options.references ? [] : null;
  if (links && (legacy || data.all)) throw new Error('設定のみで共有する場合は、グループか演出を選んでください。');
  const metadata = jsonBuffer(data);
  const originalBytes = v1.length + 4 + metadata.length + total + digestSize;
  const archiveHash = hash(), mediaHash = hash(), seen = new Map(), chunks = [];
  const progress = meter(total, options);
  const buffer = Buffer.allocUnsafe(legacy || links || total <= chunkSize ? chunkSize : 2 * chunkSize);
  let bytes = 0, deduplicatedBytes = 0;
  cancelled(options);
  if (!legacy && !links && data.files.reduce((n,f) => n + Math.ceil(f.size / chunkSize), 0) > maxChunks) {
    throw new Error('共有するデータが大きすぎます。グループを分けてください。');
  }
  const output = await fs.open(destination, 'wx');
  async function append(block) {
    archiveHash.update(block);
    await write(output, block);
    bytes += block.length;
  }
  async function compressBatch(batch) {
    // Compress at most two 1 MiB blocks concurrently. Reserve each
    // index in source order, including duplicates within this pair.
    mediaHash.update(batch);
    const pending = [];
    for (let offset = 0; offset < batch.length; offset += chunkSize) {
      const block = batch.subarray(offset, offset + chunkSize);
      const key = block.length + ':' + hash().update(block).digest('base64');
      // Zero = stored, positive = compressed length, negative = -(prior index + 1).
      if (seen.has(key)) {
        chunks.push(-1 - seen.get(key));
        deduplicatedBytes += block.length;
      } else {
        const id = chunks.length;
        seen.set(key, id);
        chunks.push(0);
        pending.push(encode(block, false).then(encoded => {
          if (encoded.length >= block.length) return block;
          chunks[id] = encoded.length;
          return encoded;
        }));
      }
    }
    for (const encoded of await Promise.all(pending)) {
      cancelled(options);
      await append(encoded);
    }
  }
  try {
    await append(legacy ? v1 : v2);
    if (legacy) {
      await append(sizeBuffer(metadata.length));
      await append(metadata);
    }
    for (let i = 0; i < sources.length; i++) {
      const size = data.files[i].size;
      if (links) {
        links.push(await fingerprint(sources[i], size, options, buffer, progress));
        continue;
      }
      await readSource(sources[i], size, buffer, options, async batch => {
        if (legacy) await append(batch);
        else await compressBatch(batch);
        progress(batch.length);
      });
    }
    if (!legacy) {
      const directory = links ? {...data, links} : {...data, chunks, mediaHash:mediaHash.digest('hex')};
      const index = await encode(jsonBuffer(directory), true);
      if (index.length > maxIndex) throw new Error('共有データが大きすぎます。グループごとに共有してください。');
      await append(index);
      await append(sizeBuffer(index.length));
    }
    cancelled(options);
    await write(output, archiveHash.digest());
    await output.close();
    cancelled(options);
    if (options.progress) options.progress(100);
    return {file:destination, bytes:bytes + digestSize, originalBytes, deduplicatedBytes, legacy, references:!!links};
  } catch (error) {
    await output.close().catch(() => {});
    await fs.unlink(destination).catch(() => {});
    throw error;
  }
}

// Check the entire block layout before creating a folder. References are absolute
// indices into previous literal blocks, never paths, external files or chains.
function layout(data, bodyBytes) {
  const codes = data.chunks;
  check(Array.isArray(codes) && codes.length <= maxChunks);
  check(typeof data.mediaHash === 'string' && /^[0-9a-f]{64}$/.test(data.mediaHash));
  check(data.files.reduce((n,f) => n + Math.ceil(f.size / chunkSize), 0) === codes.length);
  const lengths = new Uint32Array(codes.length), positions = new Float64Array(codes.length);
  let used = 0, i = 0;
  for (const file of data.files) {
    for (let remaining = file.size; remaining > 0; remaining -= chunkSize, i++) {
      const n = codes[i], length = Math.min(remaining, chunkSize);
      check(Number.isSafeInteger(n) && n < length);
      if (n < 0) {
        const prior = -1 - n;
        check(prior < i && codes[prior] >= 0 && lengths[prior] === length);
      } else {
        lengths[i] = length;
        positions[i] = v2.length + used;
        used += n || length;
        check(used <= bodyBytes);
      }
    }
  }
  check(used === bodyBytes);
  return positions;
}

async function inspect(input, validate) {
  const size = (await input.stat()).size;
  check(Number.isSafeInteger(size) && size >= v1.length + 4 + digestSize);
  const magic = await readAt(input, 0, v1.length);
  const legacy = magic.equals(v1);
  check(legacy || magic.equals(v2));
  const end = size - digestSize;
  const field = await readAt(input, legacy ? magic.length : end - 4, 4);
  const length = field.readUInt32LE(0);
  check(length > 0 && length <= maxIndex && length <= end - magic.length - 4);
  const index = await readAt(input, legacy ? magic.length + 4 : end - 4 - length, length);
  const json = legacy ? index : await decode(index, maxIndex);
  let data;
  try {
    data = JSON.parse(json.toString('utf8'), (key,value) => {
      check(!['__proto__','prototype','constructor'].includes(key));
      return value;
    });
  } catch (_) { check(false); }
  check(data && typeof data === 'object' && !Array.isArray(data));
  const total = validate(data);
  const bodyBytes = end - magic.length - 4 - length;
  if (legacy) check(bodyBytes === total);
  if (data.links !== undefined) {
    check(!legacy && !data.all && !data.bundle.assets.length && bodyBytes === 0);
    check(data.chunks === undefined && data.mediaHash === undefined && Array.isArray(data.links));
    check(data.links.length === data.files.length && data.links.every(key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key)));
  }
  const positions = legacy || data.links ? null : layout(data, bodyBytes);
  return {data, size, end, total, legacy, magic, field, index, positions};
}

async function unpack(input, validate, createOutput, options) {
  cancelled(options);
  const {data, size, end, total, legacy, magic, field, index, positions} = await inspect(input, validate);
  const archiveHash = hash().update(magic), mediaHash = hash();
  const progress = meter(total, options);
  if (legacy) archiveHash.update(field).update(index);
  if (data.links) {
    // Never look up local originals until the settings-only archive is verified.
    check(archiveHash.update(index).update(field).digest().equals(await readAt(input, end, digestSize)));
    cancelled(options);
    return data;
  }
  // Very high expansion is unusual for camera originals. Give the receiver a
  // chance to review the required disk space before writing any material.
  if (!legacy && total > 512 * 1024 * 1024 && total > size * 128) {
    if (!options.confirmExpansion || !(await options.confirmExpansion(total))) throw new Error('大容量の展開を中止しました。');
  }
  let position = magic.length + 4 + index.length, i = 0;
  const buffer = Buffer.allocUnsafe(chunkSize);
  for (const item of data.files) {
    cancelled(options);
    const output = await createOutput(item);
    try {
      for (let remaining = item.size; remaining > 0; remaining -= chunkSize, i++) {
        cancelled(options);
        const length = Math.min(chunkSize, remaining);
        const ref = !legacy && data.chunks[i] < 0;
        const id = ref ? -1 - data.chunks[i] : i;
        const encoded = legacy ? 0 : data.chunks[id];
        const block = await readAt(input, legacy ? position : positions[id], encoded || length, buffer);
        if (!ref) archiveHash.update(block);
        if (legacy) position += length;
        const original = encoded ? await decode(block, length) : block;
        check(original.length === length);
        if (!legacy) mediaHash.update(original);
        await write(output, original);
        progress(length);
      }
    } finally { await output.close(); }
  }
  if (!legacy) {
    archiveHash.update(index).update(field);
    check(mediaHash.digest('hex') === data.mediaHash);
  }
  check(archiveHash.digest().equals(await readAt(input, end, digestSize)));
  check((await input.stat()).size === size);
  cancelled(options);
  return data;
}
module.exports = {pack, unpack, check, cancelled, fingerprint, chunkSize};
