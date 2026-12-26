// Real Chromium/FFmpeg smoke with controlled remote bytes, no external service.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {mock} from 'node:test';
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import {renderSocialArt, renderVideo} from '../src/render.ts';
import {jobPath, readJob, writeJob} from '../src/storage.ts';
import {mediaDir, remotionEntry} from '../src/paths.ts';

const id = `test-smoke-${crypto.randomUUID()}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XcAAAAASUVORK5CYII=', 'base64');
const wav = Buffer.alloc(44 + 16000 * 2);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
const lookup = mock.method(dns, 'lookup', async () => [{address: '8.8.8.8', family: 4}]);
const get = mock.method(https, 'get', (url, options, callback) => {
  const request = new EventEmitter();
  request.setTimeout = () => request;
  request.destroy = (error) => {if (error) request.emit('error', error);};
  setImmediate(() => {
    const response = new EventEmitter(); response.statusCode = 200;
    response.headers = {'content-type': url.pathname.endsWith('.wav') ? 'audio/wav' : 'image/png'};
    response.destroy = () => {};
    callback(response); response.emit('data', url.pathname.endsWith('.wav') ? wav : png); response.emit('end');
  });
  return request;
});
const assertJpeg = async (filename) => {
  const bytes = await fs.readFile(path.join(mediaDir, filename));
  assert.ok(bytes.length > 10000, filename);
  assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff', filename);
  assert.equal(bytes.subarray(-2).toString('hex'), 'ffd9', filename);
};
try {
  const art = await renderSocialArt(id, {
    baseImageUrl: 'https://media.example.com/image.png', title: 'Lua Nova em Áries', subtitle: 'Intenção, ação e consciência',
    formats: ['square', 'vertical'], assetScope: 'all', slides: [{title: 'Emoções', body: 'Presença e conexão'}, {title: 'Recomeços', body: 'Uma nova intenção'}],
  }, 'https://worker.example.com');
  assert.equal(art.carouselUrls.length, 2);
  for (const suffix of ['square', 'vertical', 'carousel-1', 'carousel-2']) {
    await assertJpeg(`${id}-${suffix}.jpg`);
  }
  const serveUrl = await bundle({entryPoint: remotionEntry, webpackOverride: (config) => ({...config, resolve: {...config.resolve, extensionAlias: {'.js': ['.js', '.ts', '.tsx']}}})});
  const input = {title: 'Céu e ação', tiktokHookOverlay: 'Você sente essas emoções?', durationSeconds: 15, scenes: [{title: 'Lua em Áries', body: 'Consciência e recomeços'}, {title: 'Aprofunde', body: 'Escuta e conexão'}]};
  const composition = await selectComposition({serveUrl, id: 'AstroSocialVideo', inputProps: input});
  await renderStill({serveUrl, composition, inputProps: input, frame: 0, output: path.join(mediaDir, `${id}-hook.jpg`), imageFormat: 'jpeg', scale: 0.5});
  await renderStill({serveUrl, composition, inputProps: input, frame: 100, output: path.join(mediaDir, `${id}-after-hook.jpg`), imageFormat: 'jpeg', scale: 0.5});
  const video = {...input, audioUrl: 'https://media.example.com/voice.wav', musicUrl: 'https://media.example.com/music.wav'};
  const now = new Date().toISOString();
  await writeJob({id, input: video, status: 'queued', progress: 0, createdAt: now, updatedAt: now});
  await renderVideo(id, video, 'https://worker.example.com');
  const job = await readJob(id);
  assert.equal(job.status, 'completed');
  assert.equal(job.coverUrl, `https://worker.example.com/media/${id}.jpg`);
  await assertJpeg(`${id}.jpg`);
  assert.ok((await fs.stat(path.join(mediaDir, `${id}.mp4`))).size > 10000);
  console.log('Real render OK: square, vertical, two carousel slides, hook frames, MP4 with voice/music and JPEG video cover.');
} finally {
  get.mock.restore(); lookup.mock.restore();
  await fs.rm(jobPath(id), {force: true});
  for (const suffix of ['-square.jpg', '-vertical.jpg', '-carousel-1.jpg', '-carousel-2.jpg', '-hook.jpg', '-after-hook.jpg', '.jpg', '.mp4']) await fs.rm(path.join(mediaDir, id + suffix), {force: true});
}
