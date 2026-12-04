# Atualização do cardápio · 28 de novembro de 2026

## Operação local

Na instalação existente, mantenha o diretório de dados e execute **Abrir sistema.cmd** na pasta `cardapio`. Se o servidor estiver aberto, reinicie-o para carregar a API atualizada. A migração se aplica automaticamente uma vez na inicialização. Para atualizar outro computador, faça primeiro o [backup da operação](operacao.md), encerre o servidor, extraia o pacote e mantenha o banco e a pasta de uploads no diretório de dados usado pelo caixa. A prévia HTML offline permite consultar o design com um histórico demonstrativo vazio.

## Alterações

| Área | Arquivos da atualização | Comportamento |
| --- | --- | --- |
| Layout público | `src/App.tsx`, `src/components/Layout.tsx`, `src/styles/{customer,app}.css` | Acesso a Meus pedidos e crédito à LCM Enterprise LTDA no rodapé. |
| Catálogo e compra | `src/features/catalog/{Hero,Products}.tsx`, `src/features/product/ProductSheet.tsx`, `src/features/cart/Cart.tsx`, `src/services/{catalog,checkout}.ts` | Em modo consulta, a ficha mostra tamanhos, preços e opções de forma informativa. O carrinho anterior fica guardado. Ao reativar, o cliente e o servidor revalidam o catálogo. |
| Histórico | `src/features/cart/MyOrders.tsx`, `server/guests.mjs` | Acompanhamento por navegador com paginação. Substitui a antiga tela `Tracking.tsx`, baseada no último recibo da aba. |
| Administração | `src/admin/{Settings.tsx,types.ts,admin.css}` | Chave de pedidos com confirmação, prazo do histórico e registro de auditoria. |
| API e dados | `server/{api,orders,catalog,common,local}.mjs`, `server/wrangler.jsonc`, `scripts/backup.mjs` | Validação de sessão, autorização por pedido, bloqueio transacional, limpeza e invalidação dos acessos temporários na restauração. |
| Homologação | `tests/operacao/historico.spec.ts`, `server/tests/{guest.test,api.test,workerd}.mjs`, `src/admin/qa/browser.mjs`, `playwright.config.ts`, `package.json` | Casos de privacidade, bloqueio e apresentação, com isolamento entre filas de teste. |

## Dados e contratos

A migração [0003_guest_sessions.sql](../server/migrations/0003_guest_sessions.sql) adiciona sessões temporárias e o vínculo opcional `orders.guestId`. As configurações existentes recebem as novas chaves somente quando ausentes. O estado anterior de pausa ou fechamento continua valendo. Pedidos anteriores à migração seguem no histórico operacional. Como não havia um vínculo verificável com o navegador, eles não são atribuídos retroativamente a clientes.

- `POST /api/guest-session` inicia o acesso anônimo. O cookie HTTPS `__Host-cm_guest` tem 256 bits aleatórios, escopo na raiz, HttpOnly, Secure e SameSite=Lax. Em HTTP de loopback usa-se `cm_guest`. O banco guarda SHA-256 do segredo. O endereço IP é usado para limitar requisições. A consulta do histórico é autorizada pelo cookie.
- `GET /api/me/orders` retorna os pedidos recentes em páginas de 20. `before` continua a listagem. `GET /api/me/orders/:id` exige o mesmo cookie e verifica o vínculo. As respostas privadas usam `Cache-Control: no-store`. O navegador guarda apenas um sinal de que houve pedido para explicar o histórico expirado quando o cookie já desapareceu.
- `POST /api/orders` valida mesa e sessão e grava pedido, itens, atualização do vencimento e comanda na mesma transação. Uma repetição idempotente só pode consultar o pedido da própria sessão. O acompanhamento pela rota antiga também exige o cookie correspondente.
- `PATCH /api/admin/settings/table-ordering` aceita `enabled` booleano e motivo opcional, exige proprietário e registra responsável, horário, estado anterior e novo na auditoria. A API devolve HTTP 409 e código `ORDERING_DISABLED` quando o modo consulta impede a criação.
- `GET /api/ordering` informa a disponibilidade. O cliente conectado e em primeiro plano verifica a cada oito segundos, ao recuperar foco e antes de revisar ou confirmar. O histórico aberto atualiza a cada quinze segundos quando o acompanhamento está habilitado.
- O backend verifica o vencimento em cada acesso. O serviço local e o Cron Trigger configurado para o Worker fazem a limpeza a cada quinze minutos em lotes de até mil sessões. A chave estrangeira usa `ON DELETE SET NULL`, preservando pedidos e comandas.

## Resultado da homologação

O build de produção e a apresentação offline foram gerados. O Vitest informou 13 aprovações, o executor Node informou 20 e o Playwright informou 23. A verificação de layout passou nas sete larguras solicitadas, de 320 a 1440 px, incluindo 768 px com o carrinho ativo. O endereço institucional respondeu HTTP 200. O teste do navegador confirmou a abertura de uma nova aba para a URL oficial.

O Worker foi empacotado em dry-run e executado no workerd com D1 e R2 locais. O acionamento do evento agendado no emulador excluiu a sessão vencida e o pedido permaneceu acessível ao administrador. O teste de produção da Mesa 05 conferiu os itens e o valor na comanda simulada. A emissão em papel na Epson continua dependendo do equipamento da loja.

[Histórico com pedido](visual/atualizacao/meus-pedidos.png) · [Histórico vazio](visual/atualizacao/historico-vazio.png) · [Histórico expirado](visual/atualizacao/expirado.png) · [Rodapé no celular](visual/atualizacao/rodape-375.png) · [Consulta em 320 px](visual/atualizacao/consulta-320.png) · [Consulta em desktop](visual/atualizacao/consulta-1440.png) · [Configurações](visual/atualizacao/configuracoes.png) · [Desativação](visual/atualizacao/desativar.png) · [Reativação](visual/atualizacao/reativar.png)

## Reproduzir os testes

Em `cardapio`, execute `npm test` para validar domínio, API, sessões, impressão simulada e backup. Execute `npm run build` para gerar o pacote compilado. Com Chrome instalado no Windows, use:

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"
npm run test:e2e
```

A suíte cria bancos temporários. Os testes cobrem dez sessões na mesma mesa e IP, repetição idempotente, renovação, expiração e persistência administrativa, além da corrida entre envio e desativação. O Playwright testa confirmação e cancelamento do controle, abertura do link por teclado, preservação do carrinho e estados do histórico. As capturas de cada execução ficam em `test-results/`. Para testar D1 e R2 no runtime local, consulte o [manual do backend](../server/README.md).
