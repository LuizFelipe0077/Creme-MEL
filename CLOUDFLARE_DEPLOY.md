# Publicar a Creme & Mel na Cloudflare

O Worker serve a aplicação React e a API na mesma origem. O D1 guarda o catálogo, mesas, sessões, configurações, pedidos e a fila de impressão. O R2 Standard guarda as fotos enviadas pelo painel. O processo local da Epson usa sua própria credencial e pode ser ligado depois. O Worker recebe pedidos enquanto a loja permitir, inclusive com a estação desligada. A API só confirma depois da gravação.

## 1. Preparar a conta e o projeto

Use Node.js 24, npm, uma conta Cloudflare e um repositório GitHub privado. Execute todos os comandos na pasta `cardapio`. Para a publicação manual, autentique o Wrangler com `npx wrangler login` e confira a conta com `npx wrangler whoami`. Na automação, configure o token de deploy pelo painel da Cloudflare ou em segredo de CI, com acesso somente aos recursos necessários. O cliente React usa `/api` no próprio domínio.

No painel Cloudflare, crie um D1 novo na conta da loja e copie seu nome e seu **Database ID**. O comando equivalente é `npx wrangler d1 create creme-mel`. Para fotos gerenciadas, habilite R2 após revisar as condições da conta e crie um bucket **Standard** privado, pelo painel ou com `npx wrangler r2 bucket create creme-mel-imagens --storage-class Standard`. Deixe o acesso público do bucket desativado. O Worker acessa o objeto pelo binding. [Criar D1](https://developers.cloudflare.com/d1/get-started/) · [R2 com Workers](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)

## 2. Gerar o Wrangler de produção

No PowerShell, use os nomes e o ID da conta. `CREME_CUSTOM_DOMAIN` é opcional e espera apenas o hostname de uma zona controlada na mesma conta Cloudflare. Sem ele, use o endereço HTTPS `workers.dev` atribuído ao Worker. Mantenha o hostname estável depois de imprimir os QR Codes.

```powershell
$env:CREME_WORKER_NAME = 'creme-e-mel-pedidos'
$env:CREME_D1_NAME = 'creme-mel'
$env:CREME_D1_ID = Read-Host 'Database ID do D1 criado na Cloudflare'
$env:CREME_R2_BUCKET = 'creme-mel-imagens'
npm ci
npm run cloud:config
npm run build:cloud
```

Omita `CREME_R2_BUCKET` para uma instalação com fotos estáticas. O gerador recusa o ID de emulação e escreve `server/wrangler.production.json`, ignorado pelo Git. A configuração usa `server/api.mjs`, o build `dist`, o binding `DB`, o binding opcional `IMAGES`, Static Assets `ASSETS`, `OPERATION_MODE=cloud` e um Cron por minuto para manutenção e finalização automática. O fallback de SPA atende `/`, `/mesa/:token` e `/admin`. `/api` e `/api/*` vão primeiro ao Worker.

O arquivo versionado `server/wrangler.jsonc` é a base de configuração do emulador. Ele preserva o fluxo de pareamento local. O build de nuvem gera apenas a distribuição web. `npm run build` também gera o HTML portátil para teste e uso local.

## 3. Preparar dados e credenciais

Escolha uma das opções para o D1 novo. Confira a conta e o nome do banco antes de usar `--remote`.

**Loja com cadastro existente.** Suspenda as escritas durante o corte, guarde um backup em mídia privada e prepare a cópia. Com `CREME_DATA_DIR` apontando para a base da loja, execute:

```powershell
npm run backup -- CAMINHO_PRIVADO_DE_BACKUP_NOVO
npm run cloud:prepare -- CAMINHO_PRIVADO_DE_STAGING_NOVO
npx wrangler d1 execute creme-mel --config server/wrangler.production.json --remote --file CAMINHO_PRIVADO_DE_STAGING_NOVO/cloud-import.sql
```

A preparação verifica integridade e contagens antes de gerar o SQL. O arquivo importa a base e registra as migrações já aplicadas. A cópia preserva os registros da loja, os tokens das mesas e a sequência interna. Por segurança, encerra sessões administrativas e revoga credenciais de dispositivos. Conserva sessões anônimas e trabalhos pendentes. Reservas ainda sem envio voltam à fila, e envios em curso ficam para conferência. O cookie de uma sessão anônima vigente só continua disponível se a origem pública e as condições HTTPS forem preservadas. Use a cópia e o bucket novo para homologar antes do corte. Os SQLs e backups contêm dados comerciais e ficam fora do repositório.

Copie os objetos da pasta `CAMINHO_PRIVADO_DE_STAGING_NOVO/staging/objects` para o bucket com o nome do arquivo como chave. Exemplo por objeto, a repetir para todos os IDs do manifesto:

```powershell
npx wrangler r2 object put creme-mel-imagens/ID_DO_OBJETO --remote --config server/wrangler.production.json --file CAMINHO_DO_OBJETO
```

Compare contagens e hashes antes de liberar o domínio. Se a cópia tem referências a `/api/media/`, configure o R2 e importe os objetos para preservar essas imagens no catálogo operacional. A exportação de contingência em `public/catalog` permanece no build.

**Instalação vazia.** Use as migrações versionadas. Elas instalam o catálogo de fábrica. Para uma base migrada, liste as migrações pendentes e aplique somente as versões novas aprovadas.

```powershell
npx wrangler d1 migrations list creme-mel --config server/wrangler.production.json --remote
npx wrangler d1 migrations apply creme-mel --config server/wrangler.production.json --remote
```

**Primeiro proprietário e acesso no Free.** Para criar o primeiro proprietário, ou trocar a credencial de um usuário importado mantendo seu papel e estado, gere uma chave aleatória de 256 bits:

```powershell
node server/cli.mjs cloud-key proprietario CAMINHO_PRIVADO/cloud-key-owner.sql CAMINHO_PRIVADO/cloud-access-owner.json
npx wrangler d1 execute creme-mel --config server/wrangler.production.json --remote --file CAMINHO_PRIVADO/cloud-key-owner.sql
```

O JSON contém o usuário e a chave. Restrinja o diretório à conta responsável, importe a chave no gerenciador de senhas e use-a no campo **Senha** em `/admin`. O SQL revoga as sessões anteriores do usuário atualizado. Para um novo operador, acrescente `operator` ao comando. Para senhas escolhidas, o comando histórico `node server/cli.mjs cloud-owner USUARIO SQL_PRIVADO` continua disponível. Use esse caminho após homologar o custo do scrypt no ambiente de destino.

## 4. Publicar manualmente ou pelo GitHub

Com dados e bindings conferidos, empacote e revise as saídas antes de publicar:

```powershell
npx wrangler deploy --config server/wrangler.production.json --dry-run
npx wrangler deploy --config server/wrangler.production.json
```

Use o primeiro comando para verificar o bundle. Execute o segundo somente quando estiver pronto para publicar. `cloud:config` e `build:cloud` podem ser executados de novo quando mudar a configuração ou o código.

Para usar **Workers Builds**, conecte o repositório privado pelo painel Cloudflare ao Worker com o mesmo nome configurado. Use a configuração abaixo. A conexão da branch de produção pode acionar publicações em pushes futuros. Deixe o vínculo desativado até autorizar essa automação e desabilite previews que usariam as mesmas variáveis de produção. A CI existente em GitHub Actions faz testes em recursos emulados.

| Campo | Valor |
| --- | --- |
| Root directory | `cardapio` |
| Runtime de build | Node 24, com `NODE_VERSION=24.13.0` nas variáveis do build se necessário |
| Build command | `npm run build:cloud && npm run cloud:config` |
| Deploy command | `npx wrangler deploy --config server/wrangler.production.json` |
| Output directory dos assets | `dist`, já referenciado no Wrangler |
| Variáveis de build | `CREME_WORKER_NAME`, `CREME_D1_NAME`, `CREME_D1_ID`, `CREME_R2_BUCKET` e `CREME_CUSTOM_DOMAIN` se usados |
| Runtime | `OPERATION_MODE=cloud` e bindings gerados por `cloud:config` |
| Migrações e carga comercial | Execução manual antes da publicação |

O build do provedor instala as dependências a partir do lockfile. Em execução manual, use `npm ci` antes do build. O token da Cloudflare fica na configuração segura do provedor; a aplicação não precisa dele para ler D1 ou R2. [Configuração de Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

## 5. Homologar o site, os pedidos e a Epson

1. Abra o endereço público. Verifique `/api/catalog`, fotos e preços. Recarregue `/admin/configuracoes` e um QR real `/mesa/:token`. Uma URL inexistente sob `/api` deve devolver JSON de erro.
2. Confira login e sessão HTTPS. No painel, configure o domínio em **Configurações → Artes de mesa**, revise as mesas já migradas e valide pelo QR a partir de outro celular.
3. Com o agente Epson desligado, envie um pedido de teste em uma mesa válida. Confira o status **Em preparação**, o total, a comanda **Pendente** e o histórico do navegador que enviou o pedido. Teste a chave de pausa já existente e depois retorne o expediente à configuração da loja.
4. Em **Impressão**, cadastre uma credencial de estação. Configure `backend` com a origem HTTPS publicada no arquivo do agente. Guarde o token na estação, usando DPAPI no Windows ou outro meio privado previsto no manual da impressão. Comece com `npm run agent -- --once --config CAMINHO_DO_AGENT_JSON` em modo simulador. Confira a fila e a ausência de segunda via indevida em nova execução.
5. No equipamento da loja, valide conexão USB ou TCP, acentuação, papel, corte, desligamento e recuperação. Uma tentativa que chegou a começar pode ficar **Incerta** e precisa de conferência física antes de reimprimir. Trabalhos ainda pendentes de envio continuam recuperáveis depois da janela de 24 horas dos pedidos. [Manual da Epson](cardapio/docs/impressao.md)

Se faltar o binding R2, o painel recebe um erro explícito em uploads, e referências existentes a objetos R2 exigem o bucket. Fotos de `/images/` e da contingência estática continuam disponíveis. A substituição da referência de uma foto não apaga o objeto antigo, pois ele pode aparecer em outra parte do catálogo.

Se o processamento de um JPEG ou PNG atingir o limite de CPU do Worker, prepare a foto na máquina local com `npm run cloud:photo -- FOTO DIRETORIO_NOVO`. O script usa o sanitizador existente e gera o objeto e `cloud-image.sql`. Envie primeiro o objeto com o ID exibido ao R2 usando `wrangler r2 object put`, depois aplique o SQL com `wrangler d1 execute ... --file`. Confira a URL pública `/api/media/ID` e salve a referência no cadastro autorizado. Para um produto, a API autenticada aceita `PATCH /api/admin/products/ID_DO_PRODUTO` com `{"imageUrl":"/api/media/ID"}`. A ferramenta de contingência não envia arquivos nem altera catálogo automaticamente.

## 6. Confirmar o orçamento do Free e recuperar versões

O limite publicado é **100 mil requisições por dia e 10 ms de CPU por invocação** no Workers Free. As consultas de catálogo armazenam a revisão em memória e usam ETag. No modo nuvem, a raiz e o painel verificam o estado a cada minuto em condição normal. Uma mesa valida mudanças de disponibilidade a cada oito segundos. Histórico e notificações usam intervalos próprios. O PDF é produzido no navegador em um Web Worker e não ocupa CPU do Worker hospedado. A API mantém um teto interno de 48 instruções D1 e 100 parâmetros por instrução. O D1 Free limita o banco a 500 MB e aplica cotas diárias de linhas. [Limites do Worker](https://developers.cloudflare.com/workers/platform/limits/) · [Limites D1](https://developers.cloudflare.com/d1/platform/limits/) · [Preços D1](https://developers.cloudflare.com/d1/platform/pricing/)

O emulador confirma comportamento, sem impor as cotas da Cloudflare. Em um ensaio de CPU do processo Node local, a mediana de cinco amostras foi 109 ms para scrypt e 266 ms para o JPEG sintético de 1200 × 850. São sinais de risco, não medições da conta de produção. Para o piloto Free, use as chaves geradas para a equipe e a preparação local de fotos quando necessário. Meça login, maior pedido permitido, notificações, Cron e upload no painel **Workers → Observability**. Acompanhe erros por CPU, requisições diárias, leituras/escritas e o tamanho do D1. Acompanhe armazenamento e operações R2. O R2 Standard tem franquia mensal de 10 GB-mês, 1 milhão de operações Classe A e 10 milhões Classe B, com cobrança acima da franquia. [Medição no Workers](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/) · [Franquia R2](https://developers.cloudflare.com/r2/pricing/)

Para reverter código, use Deployments no painel ou `npx wrangler rollback VERSION_ID --config server/wrangler.production.json`. Escolha uma versão compatível com o esquema D1 e com os bindings de produção. O rollback do Worker não reverte mudanças em dados. Para corrupção ou restauração de dados, pause as escritas e a impressão, preserve uma cópia atual, recupere D1 e R2 em recursos separados e reconcilie pedidos, QR e comandas antes de trocar os bindings. Prefira restaurar a partir de backup com manifesto de objetos ou das ferramentas de Time Travel na janela do plano. [Rollback](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/) · [Time Travel do D1](https://developers.cloudflare.com/d1/reference/time-travel/)

## Validação local reproduzível

```powershell
npm run typecheck
npm run lint
npm test
npm run build:cloud
npm run test:worker
npm run test:e2e
```

`test:worker` empacota com `--dry-run` e testa o Worker emulado com lease e em modo cloud-native. No Windows, use `$env:PLAYWRIGHT_CHANNEL='msedge'` se o Edge estiver instalado. As verificações na conta Free e a impressão física são etapas da homologação externa.
