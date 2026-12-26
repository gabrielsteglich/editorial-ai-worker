# TDDR Video Renderer

Worker Node para renderizar vídeos verticais e artes sociais do Estúdio Editorial IA com Remotion e FFmpeg.

Este serviço não precisa rodar dentro do plugin WordPress. Em produção, especialmente quando o WordPress está em hospedagem compartilhada, rode este worker em um VPS ou serviço Node separado e configure a URL no admin do plugin.

## Requisitos

- Node.js 20 ou superior.
- Dependências instaladas com `npm install`.
- Chrome/Chromium disponível para o Remotion.
- FFmpeg disponível no ambiente de execução.
- AstroReports 3.9.145 ou superior para preservar vídeos e capas na biblioteca do WordPress antes da revisão.

## Execução local

```bash
npm install
npm run dev
```

Por padrão, o servidor escuta apenas em `127.0.0.1:4788`.

Para instalar exatamente as dependências do lockfile, preparar o navegador, compilar e iniciar a versão compilada:

```bash
npm ci
node scripts/ensure-browser.mjs
npm run build
npm start
```

`ensure-browser.mjs` baixa o Chrome Headless Shell compatível com o Remotion quando necessário. O Dockerfile já executa a preparação do navegador e o build.

Validações locais disponíveis:

```bash
npm test
node --import tsx tests/render-smoke.mjs
```

`npm test` verifica contratos e casos de segurança com dependências controladas. O teste de renderização usa Chromium e FFmpeg para gerar artes quadrada e vertical, dois slides de carrossel e um MP4 de 15 segundos com faixas de áudio sintéticas. Ele verifica a assinatura JPEG da capa automática e das artes e remove os arquivos de teste ao terminar. Prepare o navegador antes de executar o teste e valide a integração com o WordPress em staging.

Variáveis úteis:

```bash
PORT=4788
TDDR_VIDEO_HOST=127.0.0.1
TDDR_VIDEO_API_KEY=uma-chave-interna
TDDR_VIDEO_PUBLIC_BASE_URL=http://127.0.0.1:4788
```

## Produção

Em produção, configure:

```bash
PORT=4788
TDDR_VIDEO_HOST=0.0.0.0
TDDR_VIDEO_API_KEY=uma-chave-longa-e-secreta
TDDR_VIDEO_PUBLIC_BASE_URL=https://worker.seudominio.com
```

Ao escutar fora de `localhost`, o worker exige uma chave interna diferente dos valores de exemplo. Em produção, configure `TDDR_VIDEO_ALLOWED_MEDIA_HOSTS` com os hosts de mídia autorizados, separados por vírgula, por exemplo `toquededespertar.com.br,*.toquededespertar.com.br`. O download valida DNS e cada redirecionamento, bloqueia endereços privados/reservados e fixa o IP validado. Chromium e FFmpeg recebem somente os bytes baixados, servidos localmente. SVG e playlists remotas não são aceitos; use imagens raster e arquivos de áudio.

Por padrão, apenas um job é renderizado por vez. Ajuste `TDDR_VIDEO_MAX_CONCURRENT_RENDERS` somente se o servidor tiver CPU e memória suficientes.

### Timeout, retenção e concorrência

Defina estas variáveis no ambiente do processo ou em `environment` no Compose. Os exemplos de configuração deste README não são carregados automaticamente de um arquivo `.env` pelo servidor.

| Variável | Padrão | Comportamento |
| --- | --- | --- |
| `TDDR_VIDEO_RENDER_TIMEOUT_MS` | `600000` (10 minutos) | Timeout por job em execução; não inclui a espera na fila. O job é marcado como falho e cancelado, mas a vaga permanece ocupada até o trabalho encerrar. |
| `TDDR_VIDEO_MEDIA_TTL_HOURS` | `48` | Idade mínima da mídia para remoção, calculada pela data de modificação do arquivo. Não remove os metadados dos jobs. |
| `TDDR_VIDEO_MEDIA_CLEANUP_INTERVAL_MS` | `86400000` (24 horas) | Intervalo entre limpezas; também há uma limpeza inicial cerca de 5 segundos após iniciar. |
| `TDDR_VIDEO_MAX_CONCURRENT_RENDERS` | `1` | Jobs simultâneos, limitado a inteiros de 1 a 4. |
| `TDDR_SOCIAL_ART_CAROUSEL_CONCURRENCY` | `2` | Slides simultâneos dentro de cada job de carrossel, limitado a inteiros de 1 a 4. |

Timeout, TTL e intervalo de limpeza precisam ser números finitos positivos; valores inválidos retornam ao padrão. A remoção ocorre na próxima limpeza após o TTL, não necessariamente no instante em que o arquivo completa 48 horas. A concorrência dos slides é adicional à concorrência dos jobs: aumentá-las juntas pode multiplicar o consumo de CPU e memória.

### Limites dos downloads remotos

- Somente HTTP/HTTPS, sem credenciais na URL e nas portas 80 ou 443.
- Até 5 redirecionamentos; cada destino passa novamente pela validação de host, DNS e IP público.
- Até 64 MiB por arquivo e 128 MiB de mídia baixada por job; URLs repetidas são reutilizadas dentro do job.
- Timeout de inatividade de 30 segundos na conexão de download, além do timeout geral do job.
- A allowlist `TDDR_VIDEO_ALLOWED_MEDIA_HOSTS` aceita hosts exatos e subdomínios com `*.`. Um padrão como `*.exemplo.com` não inclui `exemplo.com`; liste ambos se necessário. Sem lista, hosts públicos são aceitos, mas endereços privados/reservados continuam bloqueados.

As imagens aceitas são PNG, JPEG, GIF, WebP e AVIF, identificadas pelos bytes do arquivo. SVG e playlists remotas são rejeitados. Se uma mídia usa CDN ou redireciona para outro domínio, inclua todos os hosts necessários na allowlist de produção.

No WordPress, use os mesmos valores em:

- `URL do worker de vídeo`;
- `Chave interna do worker de vídeo`.

O endpoint `/health` é usado pelo diagnóstico do admin. Se `TDDR_VIDEO_API_KEY` estiver configurada, o diagnóstico precisa enviar o header `X-TDDR-Video-Key`.

## API

`GET /health`

Retorna status, versão, URL pública, capabilities e disponibilidade do storage.

`POST /render`

Cria um job assíncrono. Quando `TDDR_VIDEO_API_KEY` estiver configurada, envie o header `X-TDDR-Video-Key`.

```json
{
  "postId": 123,
  "title": "Lua cheia em Escorpião",
  "caption": "Legenda social aprovada.",
  "cta": "Calcule seu mapa astral gratuito",
  "brand": "Toque de Despertar",
  "durationSeconds": 30,
  "audioUrl": "https://toquededespertar.com.br/wp-content/uploads/tddr-ai-audio/post-123.mp3",
  "hashtags": ["#astrologia", "#autoconhecimento"],
  "scenes": [
    {
      "title": "Observe o ciclo",
      "body": "A Lua ilumina emoções e padrões que pedem consciência."
    }
  ]
}
```

`POST /social-art`

Cria um job assíncrono para gerar arte social quadrada e vertical. As duas artes saem como JPG; a vertical pode ser usada como capa de Reels.

O campo `assetScope` seleciona `covers` (somente capas), `carousel` (somente slides) ou `all` (capas e slides, padrão). `formats` aceita `square` e `vertical` para as capas; quando omitido, gera ambas. Em `carousel`, `formats` é ignorado e os slides usam internamente o formato `portrait` de 1080 × 1350; não envie `portrait` como formato de capa.

`element` é opcional e seleciona a paleta: `fire`, `earth`, `air` ou `water`. `slides` aceita até 10 itens com `title` e `body`; `imageUrl` é opcional por slide e, quando omitido, usa `baseImageUrl`. O escopo `covers` ignora os slides, e `carousel` exige ao menos um slide. Para consumo pelo plugin, envie ao menos dois slides, pois ele exige no mínimo duas imagens para o carrossel.

```json
{
  "postId": 123,
  "baseImageUrl": "https://toquededespertar.com.br/wp-content/uploads/imagem.jpg",
  "title": "Lua Nova em Áries",
  "subtitle": "intenção, recomeços e escuta interna",
  "badge": "Astrologia",
  "brand": "Toque de Despertar",
  "assetScope": "covers",
  "formats": ["square", "vertical"],
  "template": "editorial-cover-v1"
}
```

Exemplo de solicitação exclusiva de carrossel:

```json
{
  "postId": 123,
  "baseImageUrl": "https://toquededespertar.com.br/wp-content/uploads/imagem.jpg",
  "title": "Lua Nova em Áries",
  "assetScope": "carousel",
  "element": "fire",
  "slides": [
    {"title": "Uma nova intenção", "body": "Observe o que pede ação e consciência."},
    {"title": "Escuta e recomeços", "body": "Dê espaço às emoções antes do próximo passo."}
  ]
}
```

`GET /jobs/{id}`

Consulta status e progresso de vídeo ou arte social. Os estados são `queued`, `rendering`, `completed` e `failed`; `progress` varia de 0 a 1, e falhas incluem `error`. Para vídeo, retorna `outputUrl` e `coverUrl`. Para arte social, retorna `squareUrl` e/ou `verticalUrl` conforme as capas solicitadas, além de `carouselUrls` na ordem dos slides e `template`, quando concluído. No escopo `carousel`, não há URLs de capas.

Trecho de resposta de um job de carrossel concluído:

```json
{
  "status": "completed",
  "progress": 1,
  "carouselUrls": [
    "https://worker.seudominio.com/media/ID-DO-JOB-carousel-1.jpg",
    "https://worker.seudominio.com/media/ID-DO-JOB-carousel-2.jpg"
  ],
  "template": "editorial-cover-v1"
}
```

Os endpoints de criação retornam HTTP 202 com o job inicial. Consulte `GET /jobs/{id}` para acompanhar o resultado; um HTTP 202 não indica que a mídia já está pronta.

Os arquivos finais ficam em `public/media/` e os metadados dos jobs em `data/jobs/`.

A mídia do worker é temporária (TTL padrão: 48 horas). O plugin copia o MP4 e sua capa para a biblioteca do WordPress antes de disponibilizá-los para revisão/publicação, com retentativas por WP-Cron mesmo sem o admin aberto. Mantenha o cron do WordPress ativo. Falhas no download permitem nova tentativa; a mesma renderização não deve gerar anexos duplicados. `tiktokHookOverlay`, quando enviado, aparece nos primeiros três segundos.

As URLs definitivas dos vídeos passam a pertencer ao WordPress (ou ao CDN da biblioteca). Para TikTok `PULL_FROM_URL`, o prefixo configurado no plugin precisa corresponder a essa origem e estar verificado no app TikTok. Não reutilize um prefixo que autorize somente o domínio do worker.

## Deploy com Dockge e Cloudflare Tunnel

Use `compose.dockge.yml` como base para criar um stack no Dockge. Antes de subir:

- Copie o checkout completo para o diretório do stack: o build usa `context: .`, incluindo `public/fonts/`. Não basta copiar apenas o Compose.

- Troque `TDDR_VIDEO_API_KEY` por uma chave forte e copie o mesmo valor para o admin do WordPress.
- Mantenha `TDDR_VIDEO_PUBLIC_BASE_URL=https://worker.vazin.com.br` se esse for o hostname público do worker.
- Depois que o container estiver ativo, crie no Cloudflare Tunnel uma rota HTTP para `worker.vazin.com.br` apontando para `http://192.168.0.83:4788`.
- Deixe o campo `Path` vazio na rota do Tunnel, para publicar todos os endpoints do worker.

O stack usa volumes locais `./data` e `./public/media` para preservar jobs e arquivos gerados entre reinícios sem ocultar as fontes incluídas na imagem.

## 1.0.3

- A capa automática dos novos vídeos é gerada em JPEG com qualidade 90. O conteúdo passa a corresponder à extensão `.jpg` de `coverUrl` e ao tipo HTTP `image/jpeg`. As mídias existentes são preservadas.
- O teste de renderização usa o mesmo fluxo dos vídeos do serviço e verifica a assinatura do arquivo de capa.

## 1.0.2

- O worker usa Remotion 4.0.551 e versões corrigidas das dependências indiretas. Valide o lockfile com `npm ci`, `npm audit --omit=dev`, `npm test`, `npm run build` e a renderização de teste antes de atualizar o serviço.
- O diagnóstico autenticado em `/health` informa a versão 1.0.2. A atualização preserva o armazenamento de trabalhos e mídia.

## 1.0.1

- Mantém a fila ocupada até o encerramento real do render e protege estados terminais.
- Valida downloads remotos, preserva o gancho do TikTok e alinha animações à duração das cenas.
- Atualiza dependências e usa o checkout local no build do Compose.
