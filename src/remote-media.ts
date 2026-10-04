import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {BlockList, isIP} from 'node:net';
import type {CancelSignal} from '@remotion/renderer';

const denied = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) denied.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['2001::', 32], ['2001:2::', 48], ['2001:db8::', 32],
  ['2001:10::', 28], ['2001:20::', 28], ['2002::', 16], ['3fff::', 20],
] as const) denied.addSubnet(address, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export const isPublicMediaAddress = (address: string) => {
  const family = isIP(address);
  return family === 4 ? !denied.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !denied.check(address, 'ipv6');
};

export const isRemoteMediaUrl = (raw: string) => {
  try {
    const url = new URL(raw);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const allowed = (process.env.TDDR_VIDEO_ALLOWED_MEDIA_HOSTS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== '80' && url.port !== '443') || hostname === 'localhost' || hostname.endsWith('.localhost') ||
      (isIP(hostname) && !isPublicMediaAddress(hostname))) return false;
    return allowed.length === 0 || allowed.some((host) => host.startsWith('*.')
      ? hostname.endsWith(host.slice(1)) && hostname.length > host.length - 1
      : hostname === host);
  } catch {
    return false;
  }
};

export const resolveMediaAddress = async (hostname: string) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{address: host, family: isIP(host)}] : await dns.lookup(host, {all: true});
  if (addresses.length === 0 || addresses.some(({address}) => !isPublicMediaAddress(address))) {
    throw new Error('remote_media_private_address');
  }
  return addresses[0];
};

const downloadMedia = async (raw: string, signal: AbortSignal, redirects = 0): Promise<{body: Buffer; type: string}> => {
  signal.throwIfAborted();
  if (!isRemoteMediaUrl(raw) || redirects > 5) throw new Error('remote_media_url_not_allowed');
  const url = new URL(raw);
  const address = await resolveMediaAddress(url.hostname);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.get(url, {
      signal,
      // Pin the validated DNS result; the connection must not resolve it again.
      lookup: (_host, options, callback) => {
        if (typeof options === 'object' && options.all) callback(null, [address] as any);
        else callback(null, address.address, address.family);
      },
      headers: {'Accept-Encoding': 'identity'},
    }, (response) => {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy();
        void downloadMedia(new URL(response.headers.location, url).href, signal, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.destroy();
        reject(new Error(`remote_media_http_${status}`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64 * 1024 * 1024) request.destroy(new Error('remote_media_too_large'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({body: Buffer.concat(chunks), type: String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase()}));
    });
    request.setTimeout(30_000, () => request.destroy(new Error('remote_media_download_timeout')));
    request.on('error', reject);
  });
};

const rasterType = (body: Buffer) => {
  if (body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (body[0] === 255 && body[1] === 216 && body[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(body.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (body.subarray(4, 8).toString('ascii') === 'ftyp' && /avif|avis/.test(body.subarray(8, 32).toString('ascii'))) return 'image/avif';
  return '';
};

const audioType = (body: Buffer) => {
  if (body.subarray(0, 3).toString('ascii') === 'ID3' || (body[0] === 255 && (body[1] & 224) === 224)) return 'audio/mpeg';
  if (body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (body.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (body.subarray(0, 4).toString('ascii') === 'fLaC') return 'audio/flac';
  if (body.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  if (body.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))) return 'audio/webm';
  return '';
};

// Only downloaded, validated bytes reach Chromium/FFmpeg, never the original URLs.
export const prepareMediaUrls = async (sources: Array<{url: string; kind: 'image' | 'audio'}>, cancelSignal?: CancelSignal) => {
  const controller = new AbortController();
  cancelSignal?.(() => controller.abort(new Error('render_cancelled')));
  const files = new Map<string, {body: Buffer; type: string}>();
  const paths = new Map<string, string>();
  let total = 0;
  for (const source of sources) {
    if (!source.url || paths.has(source.url)) continue;
    const file = await downloadMedia(source.url, controller.signal);
    const type = source.kind === 'image' ? rasterType(file.body) : audioType(file.body);
    if (!type) {
      throw new Error('remote_media_unsupported_type');
    }
    total += file.body.length;
    if (total > 128 * 1024 * 1024) throw new Error('remote_media_job_too_large');
    const key = `/${crypto.randomUUID()}`;
    files.set(key, {...file, type});
    paths.set(source.url, key);
  }
  controller.signal.throwIfAborted();
  const server = http.createServer((request, response) => {
    const file = files.get(request.url || '');
    if (!file || !['GET', 'HEAD'].includes(request.method || '')) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', file.type);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d+)-(\d*)$/.exec(String(request.headers.range || ''));
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), file.body.length - 1) : file.body.length - 1;
    if (start > end || start >= file.body.length) {
      response.writeHead(416, {'Content-Range': `bytes */${file.body.length}`}).end();
      return;
    }
    response.statusCode = range ? 206 : 200;
    if (range) response.setHeader('Content-Range', `bytes ${start}-${end}/${file.body.length}`);
    response.setHeader('Content-Length', end - start + 1);
    response.end(request.method === 'HEAD' ? undefined : file.body.subarray(start, end + 1));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('remote_media_server_failed');
  return {
    url: (original: string) => original ? `http://127.0.0.1:${address.port}${paths.get(original)}` : '',
    close: () => new Promise<void>((resolve) => {
      server.close(() => {files.clear(); resolve();});
      server.closeAllConnections();
    }),
  };
};
