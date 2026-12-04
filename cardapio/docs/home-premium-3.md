# Home Premium 3.0

A Home começa em **Destaques**. A faixa horizontal inclui os atalhos da marca e as categorias cadastradas. No celular, deslize a faixa com o dedo. No desktop, use o trackpad, a roda do mouse com Shift ou as setas da faixa. O ícone de grade à direita do título **Categorias** abre a lista completa. Selecionar uma categoria atualiza a grade na posição atual da página.

## Operação no painel

- Em **Categorias → Destaques**, escolha e ordene os produtos apresentados na abertura. A seleção aproveita os produtos cadastrados e usa o campo de ordem de destaque existente.
- Em **Banners da Home**, ajuste a sequência, o estado e as campanhas. O editor aceita arte principal e arte móvel opcional, recorte e posição, texto, produto de destino e prévias em três larguras. Use **Contida** para manter a imagem inteira ou **Preencher** quando a arte tiver margem para recorte. Deixe os campos de texto vazios quando a mensagem já estiver na arte.
- Em **Conteúdo**, use a contagem e o máximo recomendado ao escrever os textos. Em **Prévia**, selecione o dispositivo e arraste a imagem ou use os controles de composição, ajuste, posição e zoom. **Salvar banner** grava os enquadramentos dos três dispositivos. O botão fica ancorado na parte inferior do banner.
- O carrossel avança a cada sete segundos. O usuário também pode usar indicadores, setas e gesto. Em modo consulta, **Ver produto** abre a ficha informativa.

A primeira configuração carrega as três campanhas existentes da biblioteca local. Desativar todas remove a área de campanhas. A configuração fica no JSON de ajustes da loja. A atualização reaproveita o SQLite/D1 e o armazenamento de imagens e dispensa migração de esquema.

## Arquivos principais

| Área | Arquivos |
| --- | --- |
| Home | `src/App.tsx`, `src/features/catalog/{Products.tsx,Hero.tsx,hero.css}`, `src/styles/customer.css` |
| Contrato e campanha inicial | `src/domain/home.ts`, `src/data/home-banners.json`, `src/services/catalog.ts` |
| Administração | `src/admin/{Admin,Banners,BannerPreview,Featured,HomeContent,Catalog}.tsx`, `src/admin/{api.ts,admin.css}` |
| API | `server/{home,api,catalog,local}.mjs` |
| Testes e evidências | `tests/home-banners.spec.ts`, testes de categorias e apresentação, suites da API e capturas em `docs/visual/home3/` |

Execute **Abrir sistema.cmd** na pasta `cardapio` para usar o pacote no Windows. Para reproduzir a verificação, rode `npm test` e, com `PLAYWRIGHT_CHANNEL=chrome`, `npm run test:e2e`.

## Evidências

- [Comparação mobile com a referência e com Açaí selecionado](visual/home3/comparacao-mobile.webp)
- [Home mobile com mesa](visual/home3/home-mobile-390.png) · [Home desktop](visual/home3/home-desktop-1440.png) · [Faixa com Destaques ativo](visual/home3/categorias-mobile.png) · [Açaí ativo](visual/home3/categorias-acai.png)
- KitKat em [390 px](visual/home3/banner-1-390.png), [768 px](visual/home3/banner-1-768.png) e [1440 px](visual/home3/banner-1-1440.png)
- Ouro Branco em [390 px](visual/home3/banner-2-390.png), [768 px](visual/home3/banner-2-768.png) e [1440 px](visual/home3/banner-2-1440.png)
- Cappuccino em [390 px](visual/home3/banner-3-390.png), [768 px](visual/home3/banner-3-768.png) e [1440 px](visual/home3/banner-3-1440.png)
- [Painel de banners](visual/home3/admin-banners.png) · [Produto de destino](visual/home3/admin-produto-de-destino.png) · [Prévia no smartphone](visual/home3/admin-previa-smartphone.png) · [Curadoria de Destaques](visual/home3/admin-destaques.png)

Na comparação mobile, o banner KitKat e a grade mantêm a paleta e a hierarquia da referência. A faixa mostra parte da próxima categoria para indicar que continua lateralmente. Ouro Branco e Cappuccino usam molduras claras com a foto inteira. Os controles da segunda campanha mantêm a mesma altura e posição geral.

| Cenários verificados | Resultado e evidência |
| --- | --- |
| Destaques e catálogo | **PASS** · O navegador verificou a seleção inicial, a volta após recarregar, a seleção exclusiva e o estado vazio. Os testes da API verificaram que a curadoria mantém produto, categoria e preços canônicos. |
| Faixa horizontal e troca de categoria | **PASS** · Toque emulado, rolagem horizontal, setas, teclado, última categoria e nomes longos. O teste comparou `window.scrollY` antes e depois de cada escolha. |
| Carrossel de banners | **PASS** · Três campanhas em 11 larguras, imagens carregadas, altura estável e CTA dentro da área. Os testes cobriram loop com relógio controlado, pausa, swipe nos dois sentidos, movimento reduzido, campanha única e cobertura do quadro no meio da transição. |
| Painel e persistência | **PASS** · O roteiro `node src/admin/qa/browser.mjs --home` exercitou criação, uploads e substituição, vínculo, reordenação, ativação, exclusão, permissões e conteúdo salvo após recarregar. A auditoria axe do roteiro passou nas telas capturadas. |
| Regra de consulta e regressão | **PASS** · CTA abriu a ficha do produto certo no modo consulta. Passaram 32 testes Playwright, 13 testes Vitest e 29 testes Node. O smoke local do Worker verificou as novas gravações via D1 e imagens do R2. |
| Dispositivos físicos e impressão em papel | **SKIP** · Gestos e larguras foram testados no Chrome com emulação. A operação com pedidos usou a comanda simulada. |

As validações usaram bancos isolados. O pacote de homologação inclui a aplicação compilada e estas capturas.
