# Validação visual do cardápio

As imagens lado a lado alinham a referência fornecida, à esquerda, e a aplicação local com o catálogo SQLite inicial, à direita. Ambas usam a mesma resolução e escala de pixels.

- [Desktop · 1600 × 897](comparacao-desktop.webp)
- [Mobile · 603 × 992](comparacao-mobile.webp)
- [Medidas da aplicação nas dez resoluções](medidas.json)

## Comparação de geometria

As coordenadas da referência são aproximadas, obtidas pela leitura visual das bordas. As da aplicação foram medidas no DOM por Playwright e arredondadas para o pixel mais próximo. A ordem das medidas é x, y, largura e altura, em pixels CSS.

| Elemento | Referência | Aplicação |
| --- | --- | --- |
| Banner desktop | 30, 108, 1533, 313 | 32, 108, 1536, 313 |
| Primeiro card desktop | 393, 531, 271, 347 | 395, 532, 277, 353 |
| Banner mobile | 9, 84, 581, 294 | 9, 84, 586, 295 |
| Primeiro card mobile | 19, 656, 273, 318 | 17, 656, 276, 332 |

Na primeira rodada, a reserva de espaço da barra de rolagem reduziu em 15 px a área do conteúdo e estreitou o enquadramento dos copos. A rodada seguinte corrigiu essa largura, o recorte das fotos dos cards mobile, a quebra dos títulos e o banner de 320 px. A auditoria de acessibilidade também levou ao aumento da área clicável dos indicadores de campanha. Os PNGs são capturas da compilação final. As dez larguras medidas ficaram sem transbordamento horizontal.

A navegação e os preços usam o cadastro comercial. O quarto card de Copos Especiais é Diamante Negro com Lacta. O Cappuccino Gelado pertence à sua categoria e à seleção de destaques mobile. As variações em textos, botões, quantidades de categorias e fotografias são visíveis nas comparações. A origem de cada conjunto de imagens está em [Fotografias e marca](../imagens.md).

## Reproduzir

Inicie o servidor local seguindo o README do projeto. Com o catálogo inicial e o carrinho vazio, execute no diretório do projeto:

```sh
node scripts/validar-visual.mjs http://127.0.0.1:8787/ docs/visual
```

O script aguarda as fontes e as imagens visíveis antes da captura. Registra banner e primeiro card, verifica a largura da página e salva um PNG por resolução. O Playwright adicional cobre 13 larguras, tela horizontal de baixa altura, diálogos, busca, carrinho e apresentação offline. A análise axe de WCAG 2.2 AA abrange a abertura e a personalização em desktop e mobile.
