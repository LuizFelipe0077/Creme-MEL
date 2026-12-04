# Creme & Mel · Sistema de pedidos

Para instalar esta versão, parear um servidor ou preparar a publicação, siga o [guia de release](docs/release.md). A operação da loja exige uma reserva válida.

A versão 2 integra o cardápio público, o painel da loja e a estação de impressão. O catálogo inicial contém 44 produtos em 11 categorias. A mesa vem do token do QR e o servidor recalcula os preços antes de registrar o pedido e criar a comanda na mesma transação.

A atualização do cardápio inclui **Meus pedidos**, o modo de consulta e o crédito da desenvolvedora. Consulte o [relatório da atualização](docs/atualizacao-cardapio.md) para os contratos, a migração, os testes e a instalação em uma loja existente.

O [guia de expediente e modo consulta](docs/expediente-e-consulta.md) reúne as instruções para configurar os avisos, a programação semanal e as evidências da revisão visual.

## Abrir no Windows

A [Home Premium 3.0](docs/home-premium-3.md) inclui o carrossel de categorias, a curadoria de Destaques e a gestão dos banners. O guia reúne as instruções do painel e as capturas da homologação.

Se recebeu o arquivo `Creme-e-Mel-v2.zip`, extraia-o por completo e abra a pasta `cardapio`. A distribuição inclui a aplicação compilada, os fontes, os testes e os manuais. A instalação inicial das dependências do sistema completo usa a internet.

**[Iniciar o sistema completo](Abrir%20sistema.cmd)** abre a instalação local. Use Node.js 24.13 ou superior da série 24 e npm. Na primeira execução, escolha o usuário, digite uma senha de 12 a 128 caracteres e repita a senha. O terminal exibe asteriscos e permite corrigir a entrada na mesma janela. Após a confirmação do cadastro, use essas credenciais no painel que se abre no navegador. Após a primeira instalação, o funcionamento local independe de acesso à internet.

| Endereço na instalação padrão | Uso |
| --- | --- |
| `http://127.0.0.1:8787/` | Navegação pelo catálogo e carrinho |
| `http://127.0.0.1:8787/admin` | Login, produtos, mesas, impressão e Visão Geral |
| `/mesa/<token>` | Identificação validada da mesa, revisão e envio do pedido |

Para mostrar apenas o design em outro computador, abra a **[apresentação offline](dist/Creme-e-Mel.html)** em um navegador moderno. Esse arquivo incorpora fontes, fotos e regras do catálogo e identifica a revisão como simulação. O envio à produção requer o sistema completo e um QR válido.

## Roteiro de teste na loja

1. Abra o painel e confira os produtos da categoria **Copos Especiais**. Os copos de 300 ml começam em R$ 18,00.
2. Em **Mesas e QR Codes**, cadastre uma mesa e abra o cardápio pelo link da arte. Para usar outro aparelho, configure uma origem HTTPS que ele consiga acessar.
3. Em **Impressão**, escolha o simulador, emita a credencial da estação e inicie o agente. O [manual da Epson](docs/impressao.md) explica a primeira configuração.
4. No cardápio da mesa, escolha duas unidades de KitKat com Ovomaltine. Com os preços iniciais, a revisão mostra R$ 36,00. Confirme o envio e confira o mesmo número de pedido no painel e na comanda.
5. Avance o status na central, consulte o histórico da mesa e verifique a quantidade no ranking. Os indicadores representam valores de pedidos registrados, e a loja controla o pagamento fora desta versão.

## Instalar e executar pelo terminal

Execute os comandos na pasta `cardapio`. A instalação inicial usa o registro npm.

```powershell
npm ci
npm run build
npm run owner -- SEU_USUARIO
npm start
```

O comando de dono lê a senha sem eco no terminal. A aplicação vincula o servidor ao loopback por padrão. `CREME_DATA_DIR` escolhe o diretório do SQLite e dos objetos de imagem. `CREME_PORT` escolhe a porta. O banco recebe migrações versionadas e o catálogo inicial uma única vez. O script de carga preserva edições administrativas posteriores.

Para desenvolver com atualização ao salvar, use `npm run dev`. Ele inicia a API local e o Vite com proxy de mesma origem para `/api`. Para refazer a distribuição estática e a apresentação HTML, use `npm run build`.

## Módulos

| Pasta | Conteúdo |
| --- | --- |
| `src/features/`, `src/components/`, `src/styles/` | Navegação responsiva, busca, personalização, revisão, envio e acompanhamento |
| `src/admin/` | Painel, autorização de perfil na interface, administração do catálogo, QR, atendimento e exportações |
| `server/` | Handler HTTP comum ao Node e ao Worker, autenticação, autorização no servidor, cálculo de preços, janela de pedidos e fila |
| `server/migrations/` | Estrutura relacional, índices, regras de integridade e importação inicial |
| `print-agent/` | Estação Node/TypeScript, simulador, TCP ESC/POS, spooler Windows e reconciliação de resultados |
| `src/data/`, `public/images/` | Fonte do catálogo inicial, fotos originais otimizadas e arte de apresentação |
| `scripts/` | Iniciadores, empacotamento, backup e restauração |
| `tests/`, `src/tests/`, `server/tests/` | Testes de preço, domínio, API, operação integrada e navegador |

O cliente usa React, TypeScript, Vite, Tailwind CSS, componentes Radix, React Hook Form, Zod, Zustand e TanStack Query. A API local usa SQLite com WAL e objetos em disco. A configuração Cloudflare usa Worker, D1, R2 e Static Assets. O agente consulta a API com credenciais próprias e comunica os resultados da fila.

## Alterar catálogo e imagens

Na operação diária, faça alterações em **Produtos** e **Categorias** no painel. Os preços usam centavos inteiros no armazenamento. Cada variante e cada adicional possui seu próprio valor. O registro do pedido preserva o nome, os preços e as escolhas aceitos naquele momento. Fotos de cadastro podem ser enquadradas e substituídas por upload.

Para manter a origem da carga inicial, consulte `src/data/catalog.ts` e `server/seed.mjs`. As regras do iogurte permitem até quatro acompanhamentos. Os adicionais do açaí variam conforme o produto. O cadastro preserva as descrições comerciais que ainda precisam de confirmação pelo proprietário.

## Verificar

```powershell
npm run test:catalogo
node --test server/tests/api.test.mjs
npm test
$env:PLAYWRIGHT_CHANNEL = "chrome"
npm run test:e2e
```

A suíte de navegador inicia a distribuição e os bancos de homologação de forma isolada. Ela inclui exportação e decodificação do QR, envio pelo cardápio, passagem da comanda pelo processo do agente, consulta de indicadores e preservação do histórico após mudanças no catálogo. Para usar o Chromium do Playwright, instale-o com `npx playwright install chromium` e deixe `PLAYWRIGHT_CHANNEL` sem valor. O teste de comunicação TCP cria um receptor de bancada somente em loopback.

### Resultados da homologação local

| Cenário | Resultado observado |
| --- | --- |
| Cadastro, preço e exclusão | O produto criado com foto e variante apareceu na busca pública. O preço foi alterado de R$ 18,00 para R$ 24,50. Após a exclusão confirmada no painel, ele saiu do cardápio e o pedido anterior conservou os R$ 18,00 por unidade. |
| QR e pedido da Mesa 05 | O PNG exportado foi decodificado e o endereço abriu a mesa correta. O cliente enviou duas unidades e o painel exibiu R$ 36,00. O teste de concorrência confirmou que repetir a mesma tentativa preserva um único pedido. |
| Produção e indicadores | O processo do agente recuperou a comanda, gravou mesa e total em arquivo e registrou a simulação no painel. A confirmação do pedido apareceu no histórico e o ranking exibiu duas unidades. |
| Desktop e celular | As capturas nas dez resoluções solicitadas estão no [relatório visual](docs/visual/README.md), com as referências e o resultado lado a lado. |
| Administração | [Visão geral](docs/visual/admin/07-visao-geral.png) e [QR de homologação](docs/visual/admin/03-qr.png), capturados com dados de teste isolados. |
| Rede segura | Em loopback, um cliente que confiava no certificado temporário conectou-se ao servidor por HTTPS e consultou os 44 produtos em 11 categorias. Para o acesso pelo celular da loja, siga o [guia de rede](docs/operacao.md#usar-o-qr-em-celulares-na-rede-da-loja). |
| Recuperação e nuvem | O teste de backup restaurou banco e imagem em uma pasta nova. O Worker executou com D1 e R2 no simulador local da Cloudflare. O [manual do backend](server/README.md) inclui os comandos para reproduzir a verificação. |

## Manuais e dependências externas

- [Operação, backup, recuperação e infraestrutura](docs/operacao.md)
- [Estação de impressão e identificação da Epson](docs/impressao.md)
- [Inventário das fotografias e materiais comerciais](docs/imagens.md)
- [Captura desktop](docs/visual/cardapio-1600.png) e [captura mobile](docs/visual/cardapio-603.png)

Para ativar em produção, identifique a Epson, sua conexão, o driver, o papel e a guilhotina e confira a emissão em papel. Teste a leitura do QR nos aparelhos da loja com a URL HTTPS escolhida. A publicação em nuvem requer autorização e configuração dos recursos da conta. A entrega opera localmente.
