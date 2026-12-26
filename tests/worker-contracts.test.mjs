import assert from 'node:assert/strict';
import {test, mock} from 'node:test';
import fs from 'node:fs/promises';
import dns from 'node:dns/promises';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import vm from 'node:vm';
import path from 'node:path';
import ts from 'typescript';
import {makeCancelSignal} from '@remotion/renderer';
import {isPublicMediaAddress, isRemoteMediaUrl, resolveMediaAddress, prepareMediaUrls} from '../src/remote-media.ts';
import {writeJob, updateJob, jobPath} from '../src/storage.ts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const extract = async (file, names) => {
  const source = await fs.readFile(new URL(file, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const statements = ast.statements.filter((node) => ts.isVariableStatement(node) && node.declarationList.declarations.some((declaration) => names.includes(declaration.name.getText(ast))));
  return ts.transpileModule(statements.map((node) => node.getText(ast).replace(/^export /, '')).join('\n'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
};

test('URLs privadas, reservadas e credenciais são bloqueadas', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '100.64.0.1', '192.168.1.1', '::1', '::ffff:127.0.0.1', 'fc00::1', '2001:db8::1']) {
    assert.equal(isPublicMediaAddress(address), false, address);
  }
  assert.equal(isPublicMediaAddress('8.8.8.8'), true);
  assert.equal(isPublicMediaAddress('2001:4860:4860::8888'), true);
  for (const url of ['http://127.1/a', 'http://2130706433/a', 'http://169.254.169.254/a', 'http://localhost/a', 'https://user:pass@example.com/a', 'file:///etc/passwd']) assert.equal(isRemoteMediaUrl(url), false, url);
  assert.equal(isRemoteMediaUrl('https://example.com/image.jpg'), true);
  process.env.TDDR_VIDEO_ALLOWED_MEDIA_HOSTS = 'example.com,*.example.com';
  assert.equal(isRemoteMediaUrl('https://cdn.example.com/image.jpg'), true);
  assert.equal(isRemoteMediaUrl('https://example.com.attacker.test/image.jpg'), false);
  delete process.env.TDDR_VIDEO_ALLOWED_MEDIA_HOSTS;
});

test('DNS misto público/privado é rejeitado', async () => {
  const lookup = mock.method(dns, 'lookup', async () => [{address: '8.8.8.8', family: 4}, {address: '127.0.0.1', family: 4}]);
  try {await assert.rejects(resolveMediaAddress('media.example.com'), /private_address/);} finally {lookup.mock.restore();}
});

test('download fixa o IP e só serve bytes locais; redirect privado e SVG são rejeitados', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XcAAAAASUVORK5CYII=', 'base64');
  const lookup = mock.method(dns, 'lookup', async () => [{address: '8.8.8.8', family: 4}]);
  let mode = 'png';
  const get = mock.method(https, 'get', (url, options, callback) => {
    options.lookup('media.example.com', {}, (error, address) => {assert.equal(error, null); assert.equal(address, '8.8.8.8');});
    const request = new EventEmitter();
    request.setTimeout = () => request;
    request.destroy = (error) => {if (error) request.emit('error', error);};
    setImmediate(() => {
      const response = new EventEmitter();
      response.statusCode = mode === 'redirect' ? 302 : 200;
      response.headers = mode === 'redirect' ? {location: 'http://169.254.169.254/metadata'} : {'content-type': 'image/png'};
      response.destroy = () => {};
      callback(response);
      if (mode !== 'redirect') {response.emit('data', mode === 'svg' ? Buffer.from('<svg/>') : png); response.emit('end');}
    });
    return request;
  });
  try {
    const media = await prepareMediaUrls([{url: 'https://media.example.com/a.png', kind: 'image'}]);
    try {
      assert.match(media.url('https://media.example.com/a.png'), /^http:\/\/127\.0\.0\.1:/);
      const response = await fetch(media.url('https://media.example.com/a.png'), {headers: {Range: 'bytes=0-7'}});
      assert.equal(response.status, 206);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), png.subarray(0, 8));
    } finally {await media.close();}
    mode = 'redirect';
    await assert.rejects(prepareMediaUrls([{url: 'https://media.example.com/a.png', kind: 'image'}]), /not_allowed/);
    mode = 'svg';
    await assert.rejects(prepareMediaUrls([{url: 'https://media.example.com/a.png', kind: 'image'}]), /unsupported_type/);
    const {cancelSignal, cancel} = makeCancelSignal();
    cancel();
    await assert.rejects(prepareMediaUrls([{url: 'https://media.example.com/a.png', kind: 'image'}], cancelSignal), /cancelled/);
  } finally {get.mock.restore(); lookup.mock.restore();}
});

test('estados terminais não são sobrescritos por progresso ou conclusão tardia', async () => {
  const id = `test-contract-${process.pid}-${Date.now()}`;
  const input = {title: 'Céu, ação e consciência', scenes: [{title: 'Lua', body: 'Emoções'}]};
  try {
    await writeJob({id, input, status: 'rendering', progress: 0.1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()});
    await updateJob(id, {status: 'failed', progress: 1, error: 'timeout'});
    assert.equal((await updateJob(id, {status: 'completed', progress: 1})).status, 'failed');
    assert.equal((await updateJob(id, {progress: 0.2})).progress, 1);
    assert.equal((await updateJob(id, {progress: 0.2})).input.title, input.title);
  } finally {await fs.unlink(jobPath(id)).catch(() => undefined);}
});

test('timeout marca falha imediatamente, mas a fila aguarda o encerramento', async () => {
  const names = ['withTimeout', 'renderQueue', 'activeRenders', 'drainRenderQueue', 'enqueueRender', 'executeRenderJob'];
  const source = await extract('../src/server.ts', names);
  const jobs = new Map([['first', {status: 'rendering'}], ['second', {status: 'queued'}]]);
  const context = vm.createContext({setTimeout, clearTimeout, console, makeCancelSignal, maxConcurrentRenders: 1, renderTimeoutMs: 20,
    updateJob: async (id, patch) => {const job = jobs.get(id); if (job.status !== 'failed' && job.status !== 'completed') Object.assign(job, patch); return job;},
  });
  vm.runInContext(source + '\nglobalThis.enqueue = enqueueRender; globalThis.execute = executeRenderJob;', context);
  let firstStopped = false;
  let overlapped = false;
  context.enqueue(() => context.execute('first', 'timeout', async () => {await sleep(80); firstStopped = true; await context.updateJob('first', {status: 'completed'});}));
  context.enqueue(() => context.execute('second', 'timeout', async () => {overlapped = !firstStopped;}));
  await sleep(40);
  assert.equal(jobs.get('first').status, 'failed');
  assert.equal(firstStopped, false);
  await sleep(80);
  assert.equal(overlapped, false);
  assert.equal(jobs.get('first').status, 'failed');
});

test('a capa automática pede JPEG ao Remotion e mantém a URL .jpg', async () => {
  const names = ['compositionId', 'normalizeInput', 'cancellationCheck', 'renderPreparedVideo'];
  let cover;
  let result;
  const context = vm.createContext({
    path, mediaDir: 'media',
    ensureStorage: async () => {},
    getServeUrl: async () => 'http://localhost',
    selectComposition: async () => ({}),
    renderStill: async (options) => {cover = options;},
    renderMedia: async () => {},
    readJob: async () => ({status: 'rendering'}),
    updateJob: async (_, patch) => {result = patch;},
  });
  vm.runInContext(await extract('../src/render.ts', names) + '\nglobalThis.video = renderPreparedVideo;', context);
  await context.video('test-cover', {title: 'Lua cheia'}, 'https://worker.example.com/');
  assert.equal(cover.imageFormat, 'jpeg');
  assert.equal(cover.jpegQuality, 90);
  assert.equal(cover.output, path.join('media', 'test-cover.jpg'));
  assert.equal(result.coverUrl, 'https://worker.example.com/media/test-cover.jpg');
});

test('carrossel aguarda os renders em andamento quando um slide falha', async () => {
  const context = vm.createContext({});
  vm.runInContext(await extract('../src/render.ts', ['mapWithConcurrency']) + '\nglobalThis.map = mapWithConcurrency;', context);
  let stopped = false;
  await assert.rejects(context.map([1, 2, 3], 2, async (item) => {if (item === 1) throw new Error('slide_failed'); await sleep(30); stopped = true;}), /slide_failed/);
  assert.equal(stopped, true);
});

test('contrato mantém acentos, hook e escopos covers/carousel', async () => {
  const context = vm.createContext({isRemoteMediaUrl});
  vm.runInContext(await extract('../src/server.ts', ['sanitizeRemoteUrl', 'sanitizeInput', 'sanitizeSocialArtInput']) + '\nglobalThis.video = sanitizeInput; globalThis.art = sanitizeSocialArtInput;', context);
  const input = context.video({title: 'Céu e ação', tiktokHookOverlay: 'Você sente essas emoções?', scenes: [{title: 'Lua', body: 'Consciência'}]});
  assert.equal(input.tiktokHookOverlay, 'Você sente essas emoções?');
  assert.equal(input.title, 'Céu e ação');
  const base = {title: 'Áries', baseImageUrl: 'https://example.com/a.jpg', slides: [{title: 'Intenção', body: 'Recomeços'}]};
  const covers = context.art({...base, assetScope: 'covers'});
  assert.deepEqual(Array.from(covers.formats), ['square', 'vertical']);
  assert.equal(covers.slides.length, 0);
  const carousel = context.art({...base, assetScope: 'carousel'});
  assert.equal(carousel.formats.length, 0);
  assert.equal(carousel.slides.length, 1);
});
