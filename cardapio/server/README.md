# API de pedidos Creme & Mel

O [guia Cloudflare](../../CLOUDFLARE_DEPLOY.md) documenta a implantação cloud-native, o D1, o R2 opcional e os limites do plano. O fluxo de pareamento deste manual atende a variante que usa reserva operacional.

A ativação por instalação, o servidor operacional e o procedimento para migrar a loja existente estão no [guia de release](../docs/release.md).

O mesmo manipulador Fetch atende o Node local e o Worker. O adaptador de desenvolvimento usa SQLite em arquivo, chaves estrangeiras e transações. O Worker usa D1 para os registros, R2 para os arquivos de imagem e Static Assets para a aplicação. O catálogo inicial contém 44 produtos em 11 categorias.

## Operação local

Na pasta `cardapio`, com Node 24 e as dependências instaladas:

```powershell
npm run build
node server/cli.mjs migrate
node server/cli.mjs owner proprietario
node server/local.mjs
```

No primeiro acesso pelo iniciador, `first-access` solicita o usuário, mascara a senha com asteriscos e pede confirmação. A senha deve ter de 12 a 128 caracteres. O cadastro pode ser corrigido na mesma janela. Em uma automação local com `owner` ou `cloud-owner`, `CREME_PASSWORD` pode ser fornecida somente ao processo de provisionamento. O comando `owner` também recupera o acesso de um usuário local e revoga suas sessões. `node server/cli.mjs has-owner` termina com código 0 para proprietário ativo, 3 para configuração inicial necessária e 1 para erro.

O endereço padrão é `http://127.0.0.1:8787`. A administração fica em `/admin`. O diretório de dados padrão é `.creme-data`, com o banco `store.sqlite` e os arquivos imutáveis em `objects`. `CREME_DATA_DIR`, `CREME_PORT` e `CREME_HOST` ajustam o diretório, a porta e a interface de escuta. A migração usa um registro de versões e inicializa o seed uma vez, preservando alterações administrativas.

Para um piloto no Wi-Fi da loja, configure um nome alcançável pelos celulares e um certificado já confiável nesses aparelhos. `CREME_TLS_CERT` e `CREME_TLS_KEY` apontam para os arquivos PEM do certificado e da chave no computador da loja. Com os dois definidos, o servidor usa HTTPS e o cookie de sessão usa `Secure`. Autorize a interface de rede com `CREME_HOST` e configure `publicUrl` com essa origem HTTPS para gerar os QR Codes. Guarde a chave fora da pasta servida.

O comando `node server/cli.mjs agent NOME` provisiona uma credencial do serviço de impressão. A resposta inclui o segredo de uso inicial. Armazene-o no gerenciador local do agente. A rotação e a revogação podem ser feitas em Impressão no painel.

## Contratos

O cardápio inicializa o cookie funcional com `POST /api/guest-session` antes do envio. Os endpoints `GET /api/me/orders` e `GET /api/me/orders/:id` autorizam a leitura pelo cookie válido, pelo QR da mesa no cabeçalho `X-Table-Token` e pelo prazo da sessão. O [relatório do histórico individual](../docs/atualizacao-cardapio.md) descreve a migração, o vencimento e o bloqueio transacional dos pedidos pelo QR Code.

As rotas `/api/v1/...` e `/api/...` têm os mesmos contratos. Valores monetários usam centavos inteiros. Datas da API são ISO 8601 em UTC. A Visão Geral usa o calendário de São Paulo. A lista operacional compara o horário UTC do servidor com uma janela móvel de 24 horas.

| Recurso                                                              | Operação                                                                                                                                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/catalog`                                                   | Produtos e categorias publicados, configurações públicas e revisão. O ETag permite receber 304.                                                                                             |
| `GET /api/tables/:token`                                             | Consulta uma mesa ativa pelo identificador aleatório impresso.                                                                                                                              |
| `POST /api/orders`                                                   | Recebe `tableToken`, `idempotencyKey`, `lines` e `note`. Cada linha inclui `productId`, `variant`, `quantity`, `choices`, `note` e `expectedUnitCents`. Retorna `{ order, trackingToken }`. |
| `GET /api/track/:token`                                              | Exige o token de acompanhamento, a sessão anônima válida do pedido e o acompanhamento habilitado.                                                                                                           |
| `POST /api/admin/login`                                              | Recebe `username` e `password`. Define cookie HttpOnly com duração de oito horas. `me` consulta o perfil e `logout` encerra a sessão.                                                       |
| `/api/admin/products`, `categories`, `tables`, `users`               | Lista, cria, altera e exclui/arquiva conforme os vínculos. Um produto usado em pedidos mantém seu histórico.                                                                                |
| `POST /api/admin/uploads`                                            | Multipart com campo `file`. O servidor confere e decodifica PNG/JPEG, remove metadados, limita a resolução e devolve uma URL de objeto imutável.                                            |
| `POST /api/admin/tables/batch`                                       | `{ start, count }` registra até 100 mesas em uma transação. Conflito de numeração impede o lote inteiro.                                                                                    |
| `POST /api/admin/tables/:id/rotate`                                  | Emite outro token e invalida o anterior.                                                                                                                                                    |
| `GET /api/admin/tables/:id`                                          | Mesa e agregado de pedidos não cancelados em `summary.total`, `orders` e `open`.                                                                                                            |
| `GET /api/admin/orders` | Lista até 100 pedidos das últimas 24 horas ou ainda em preparação, do mais recente ao mais antigo em todos os filtros. O cursor `before` usa a sequência interna, disponível em `sequence`. O campo `number` contém o número exibido ao cliente. Operações usam `id`. Os itens incluem a descrição e os rótulos dos grupos gravados na compra, quando disponíveis. |
| `GET /api/admin/orders/latest` | Sequência interna do último pedido para o alerta sonoro opcional. |
| `GET /api/me/order-updates` e `POST /api/me/order-updates` | Contador e aviso contextual da sessão. O POST reconhece pares `id`, `version` sem ampliar o vencimento. |
| `PATCH /api/admin/orders/:id` | Finaliza ou cancela um pedido em preparação. Registra histórico, horário e auditoria. `cancellationReasonPublic` é opcional e aceita até 180 caracteres. |
| `POST /api/admin/orders/:id/reprint`                                 | Exige motivo e cria um novo trabalho. O estado do pedido e o histórico da primeira via ficam disponíveis.                                                                                   |
| `GET /api/admin/dashboard` | Indicadores diários, ranking do dia e total recebido na semana civil. |
| `GET /api/admin/printing`                                            | Configuração, agentes, últimos trabalhos e tentativas. `PATCH /api/admin/printer` altera a configuração. `POST /api/admin/printing/test` admite `connection`, `test` e `sample`.            |
| `/api/admin/agents`                                                  | Credenciais individuais com geração, rotação e revogação. O painel mostra o segredo no provisionamento ou rotação.                                                                          |
| `/api/agent/heartbeat`, `claim`, `jobs/:id/start`, `jobs/:id/result` | POST com credencial Bearer do agente. A reserva inclui token individual de lease e identificador de tentativa.                                                                              |
| `/api/admin/settings`, `audit`, `export/products`, `export/tables`   | Configurações, auditoria e exportações administrativas. O export de mesas inclui tokens e exige guarda privada.                                                                             |

Operadores têm acesso aos pedidos e estados da produção. O proprietário gerencia catálogo, usuários, credenciais, equipamentos e configurações. A API valida o papel em cada requisição. As gravações do navegador exigem a mesma origem. Senhas recebem sal aleatório e derivação scrypt com N=16.384, r=8 e p=5. Sessões e credenciais de agente ficam no banco como digests. Um QR de mesa pode ser compartilhado e não comprova presença física.

## Concorrência e impressão

A soma dos itens é refeita no servidor com dados das variantes e opções atuais. O valor esperado pelo cliente serve para detectar troca de preço. Um pedido confirmado grava o cabeçalho, itens, opções, estado inicial e trabalho de produção no mesmo lote transacional. A gravação verifica novamente a revisão comercial e a validade da mesa. A chave única por mesa e tentativa permite recuperar a resposta original quando a conexão cai depois da gravação.

Trabalhos aguardam em `pending`. A reserva os leva para `reserved`, e o agente sinaliza `sending` antes de iniciar o envio. Uma reserva expirada antes do envio volta à fila. Uma reserva expirada durante o envio passa a `uncertain`. O operador confere a produção e pode pedir reimpressão. Os resultados `simulated`, `sent`, `confirmed`, `failed` e `uncertain` são distintos. `confirmed` é reservado a mecanismos que comprovem o resultado. O modo físico depende da validação do modelo Epson, interface, driver, papel e corte.

## Cloudflare em homologação

`server/wrangler.jsonc` contém um identificador D1 reservado para o emulador. Os comandos deste bloco atuam localmente e podem ser executados sem conta:

```powershell
npx wrangler d1 migrations apply creme-mel --local --config server/wrangler.jsonc --persist-to .wrangler/loja
npx wrangler dev --local --config server/wrangler.jsonc --persist-to .wrangler/loja
```

Para cadastrar um proprietário também no D1 de homologação, gere um SQL privado com `node server/cli.mjs cloud-owner USUARIO CAMINHO_SQL_PRIVADO`. A senha é lida com entrada oculta. O arquivo contém o hash do usuário e deve ficar fora do projeto e dos assets. Importe com `wrangler d1 execute creme-mel --local --config server/wrangler.jsonc --persist-to .wrangler/loja --file CAMINHO_SQL_PRIVADO`. O arquivo deve ter acesso restrito e pode ser removido após o provisionamento. Use o CLI `owner` diretamente ao operar com o banco Node.

Para um futuro ambiente remoto autorizado:

1. Na conta escolhida, revise o plano e as quotas aplicáveis. Crie o D1 e um bucket R2 Standard dedicado à loja. Registre o ID real do D1 e o nome do bucket em uma cópia da configuração Wrangler. O SQL e os objetos ficam privados.
2. Gere a versão de produção com `npm run build`. Confira que o diretório de Static Assets contém somente arquivos públicos.
3. Execute as migrações com o Wrangler, apontando explicitamente para a configuração da conta e para o banco remoto. Importe o SQL privado de provisionamento do primeiro proprietário. Use os mecanismos de recuperação administrativa da conta também para proteger esse acesso.
4. Publique o Worker junto com os Static Assets apenas quando a implantação tiver sido aprovada. As rotas de API têm prioridade no Worker. O fallback de SPA atende as telas do cliente e da administração. [Static Assets e roteamento](https://developers.cloudflare.com/workers/static-assets/)
5. Abra o subdomínio HTTPS atribuído, entre no painel, configure a origem pública, cadastre uma mesa e valide o percurso com o simulador antes de ativar a Epson. Em produção, mensure CPU especialmente em login e conversão de imagens.

A API limita cada requisição a 48 comandos D1 e cada comando a 100 parâmetros. O preenchimento dos itens e opções usa `json_each`, com tamanho de lote independente da quantidade de linhas do pedido. Catálogo em memória por revisão e ETag reduzem leituras repetidas. Com ETag atual uma revalidação executa somente a consulta da revisão. `METRICS_SAMPLE_RATE` controla a amostragem de contagens de consultas, linhas lidas e escritas nos logs do Worker. Em homologação, acompanhe o consumo total nos painéis D1, Workers e R2. O limite publicado para uma invocação gratuita é de 50 consultas D1 e 100 parâmetros por consulta. [Limites D1](https://developers.cloudflare.com/d1/platform/limits/)

O plano gratuito tem limites diários de linhas D1 lidas e escritas. Ao atingi-los, o serviço pode recusar consultas até a renovação da cota. A janela documentada de Time Travel do D1 gratuito é de sete dias. Mantenha também exportações SQL privadas e cópias independentes dos objetos R2. O SQLite local e o diretório `objects` formam um conjunto no backup. [Aplicação das cotas D1](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/) · [Retenção do D1](https://developers.cloudflare.com/d1/platform/limits/)

O R2 Standard oferece uma franquia mensal de armazenamento e operações. A ultrapassagem pode gerar cobrança, dependendo da conta e do produto. Reavalie os limites e alertas da conta antes de habilitar o serviço. [Tarifas e franquia R2](https://developers.cloudflare.com/r2/pricing/)

## Verificação

```powershell
node server/seed.mjs --check
node --test server/tests/api.test.mjs
npx wrangler deploy --dry-run --config server/wrangler.jsonc --outdir .wrangler/server-build
node server/tests/workerd.mjs
```

O teste SQLite usa um diretório temporário independente e exercita permissões, upload, lote de mesas, idempotência concorrente, atualização comercial, falhas e reimpressão, métricas e persistência após reabertura. O smoke do workerd usa D1 e R2 temporários, gera credenciais de teste em memória e verifica o percurso até a recuperação dos bytes da foto. O empacotamento com `--dry-run` termina antes da publicação.
