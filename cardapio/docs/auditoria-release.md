# Auditoria do release

A implementação mantém o projeto em `cardapio/`. O React/Vite gera o site estático e a apresentação portátil. O Worker e o adaptador Node compartilham o manipulador da API. O processo operacional Node e a estação Epson são executáveis independentes. O npm e o lockfile continuam sendo a base da instalação.

## Inventário

| Classe | Componente | Uso verificado |
| --- | --- | --- |
| A · Produção | `src/`, `index.html`, `public/images/`, `public/catalog/` | Vite, catálogo, detalhes, carrinho, histórico, painel administrativo e QR. Fotos de categoria, hero, galerias e logotipo também são resolvidas por caminhos dinâmicos. |
| A · Produção | `src/features/print-menu/`, fontes Fraunces e Manrope, `pdf-lib`, `pdf.worker.ts` | Prévia, layout, imagens, exportação A4/A5 e geração em Web Worker. |
| A · Produção | `server/`, migrações e `server/wrangler.jsonc` | API pública e protegida, catálogo, sessões, preços, mesas, pedidos e impressão. D1 guarda registros, R2 guarda objetos e SQLite é o adaptador local. |
| A · Produção | `operational-server/`, `print-agent/` e PowerShell | Processo operacional Node, spooler Windows, ESC/POS via rede, codificação da comanda, simulador, credencial privada da estação e recuperação de tentativas. |
| B · Desenvolvimento e operação | `tests/`, `server/tests/`, `src/tests/`, `scripts/`, iniciadores CMD e configurações TS/Vite/Playwright | Testes de contrato e concorrência, navegador, build portátil, QA, backup, staging e publicação da cópia estática. |
| B · Referência e manutenção | `docs/visual/`, PDF de exemplo, 22 JPEG originais e ZIP da distribuição v2 | Evidência vinculada aos manuais, material original de marca e distribuição anterior. O build usa as versões em `public/`. |
| C · Regeneráveis | `dist/`, `node_modules/`, caches, cobertura e saídas de testes | Artefatos gerados por build e testes, excluídos do versionamento. |
| D · Removíveis | 57 diretórios locais `test-results*` anteriores e 60 PNG intermediários da exportação | As pastas continham capturas, relatórios, traces ou PDFs de QA. Os PNG foram substituídos por WebP sem perdas e o manifesto final deixou de referenciá-los. |

Os arquivos de dados em `.creme-data/`, objetos comerciais e material original ficaram fora da limpeza. O inventário considerou imports estáticos e dinâmicos, caminhos de mídia, comandos, testes, configuração, migrações, PDF e os adaptadores de impressão. A revisão das dependências encontrou uso em código, tipos, configuração ou validação. O Prettier passou a verificar a formatação dos módulos novos. O Sharp, que já estava no lockfile via Miniflare, foi declarado como dependência de desenvolvimento para a exportação sem perdas. Nenhuma versão foi atualizada em bloco.

## Mapa das alterações

| Área | Arquivos |
| --- | --- |
| Autoridade de conexão | `server/authority.mjs`, `0015_operational_authority.sql`, `server/api.mjs`, `server/local.mjs`, `server/wrangler.jsonc`, `operational-server/start.mjs` |
| Pedidos, retenção e comanda | `server/orders.mjs`, `server/retention.mjs`, `server/printing.mjs`, `0016_order_archive.sql`, `src/services/checkout.ts` |
| Consulta pública e HTTP | `src/App.tsx`, `src/services/catalog.ts`, `src/services/http.ts`, `src/data/published-catalog.json`, `public/catalog/`, `scripts/publish-catalog.mjs` |
| Administração | `src/admin/Admin.tsx`, `Settings.tsx`, `ServerControl.tsx`, `api.ts`, `qa/browser.mjs` |
| Backup e migração | `scripts/backup.mjs`, `scripts/prepare-cloud.mjs` |
| Validação | Playwright e seus servidores de teste, testes da API, suíte de autoridade, smoke workerd, captura comparativa e lint |
| Publicação e manuais | Workflow GitHub, `package.json`, lockfile, `vercel.json`, `.vercelignore`, `.env.example`, `.gitignore`, READMEs e guias de release e operação |

## Catálogo publicado

A carga de fábrica contém 44 produtos e 11 categorias. O SQLite da loja tinha 53 produtos e 10 categorias com status público na revisão exportada. A cópia de contingência foi extraída da projeção pública dessa base em modo somente leitura e inclui 60 arquivos de foto deduplicados. O D1 de produção deve receber a cópia da loja para que catálogo, QR e preços correspondam ao cadastro operacional.

Com a autoridade funcionando, o site recebe a revisão atual do D1. Quando a API está fora, o build mostra a revisão estática e serve as fotos a partir da hospedagem do site. Os controles de pedido continuam condicionados à checagem da API. O build portátil conserva seu fluxo de demonstração.

## Verificações de segurança e dados

- A busca por chaves privadas, credenciais conhecidas de provedores e URLs com senha abrangeu o commit existente, o ZIP histórico e o build. A verificação por padrões não retornou correspondências. Não havia arquivos de chave, SQLite ou ambiente rastreados.
- Autorização de proprietário, origem do navegador, uso único, expiração, revogação, corrida, processo duplicado e reabertura da autoridade são exercitados por testes. A gravação de pedidos valida a versão e o tempo da reserva na transação.
- A Epson usa identidade própria. Após transferência, uma comanda que aguardava início é reservada de novo. Um envio iniciado pode entregar seu resultado à API sem repetir a impressão.
- O script de migração validou uma cópia privada do cadastro da loja e uma importação sintética no D1 local. O teste de staging conferiu integridade, chaves estrangeiras e contagens sem gravar no cadastro de origem.

## Verificações de regressão

- Linha de base com build e 62 testes. O teste TCP da Epson exigiu loopback habilitado e passou na repetição.
- Instalação limpa com `npm ci`, verificação TypeScript, lint, build Vite e apresentação portátil.
- 73 testes Vitest e Node, incluindo os 10 cenários de exclusividade, e 55 cenários Playwright no Edge.
- Empacotamento do Worker com `--dry-run` e exercício de D1 e R2 no workerd local.
- Capturas do antes e depois em 10 larguras de 320 a 1600 px, em `test-results-release/referencia` e `test-results-release/depois`. Cabeçalho, dimensões do banner e do card permaneceram iguais e não houve transbordamento horizontal. O aviso de modo consulta desloca os elementos abaixo dele.
- O build conclui com avisos de anotações do Zod e tamanho do chunk principal. As provas Epson incluem simulador, receptor TCP local e recuperação de tentativas.

## Homologação externa

A publicação depende da conta Cloudflare, do domínio, das credenciais de implantação e, se escolhida, da configuração de proxy da Vercel. A promoção dos dados reais para D1/R2, a validação do domínio público e a emissão em papel na Epson ficam para homologação de loja. A implantação e o envio ao GitHub são manuais. Siga o [guia de release](release.md).

## Release Cloudflare

- A configuração cloud-native usa Static Assets e a API do mesmo Worker, com D1 e binding R2 opcional. O modo com reserva continua disponível para a edição local.
- O arquivo `WhatsApp Image 2026-11-21 at 666.jpeg` tinha o mesmo SHA-256 de `WhatsApp Image 2026-11-21 at 17.37.56.jpeg`. O inventário indicava a duplicação e o original continua sendo a referência. Fotos publicadas, layouts, fontes, código de PDF, migrações e bancos foram preservados.
- Removidos seis marcadores de dry-run em `.wrangler` (`auto-finalizacao-build`, `compatibilidade-pedidos-build`, `order-sync-build`, `product-images-build`, `product-order-build` e `retention-build`) e cinco logs históricos (`auto-finalizacao.log`, `compatibilidade-pedidos.log`, `order-sync.log`, `wrangler-2026-11-23_00-33-45_408.log` e `wrangler-2026-11-23_00-33-45_407.log`). Os três primeiros logs ficavam diretamente em `.wrangler` e os outros dois em diretórios de log. Backups e evidências referenciadas foram preservados.
- A auditoria por padrões examinou os dois commits alcançáveis, o ZIP histórico, os arquivos do checkout e o build. Nenhum padrão de chave privada ou token conhecido foi encontrado. O JavaScript compilado não referencia um endpoint HTTP de loopback.
- O workerd confirmou pedido e notificação sem lease, pausa, idempotência, numeração concorrente, retomada do agente, falha de armazenamento sem confirmação, cron, mídia R2 e retorno explícito sem o binding. Os resultados de CPU no Node local orientam a homologação, sem equivaler à medição em produção.

O [guia de publicação Cloudflare](../../CLOUDFLARE_DEPLOY.md) documenta configuração do GitHub e Wrangler, migração, Epson e homologação do plano Free.
