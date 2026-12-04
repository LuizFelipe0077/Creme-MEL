# Fotografias e marca

Os JPEGs originais ficam na pasta que contém o projeto. A aplicação serve cópias locais em `public/images`. A matriz de associação, os textos alternativos, as dimensões e os conjuntos responsivos estão em `src/data/images.ts`.

## Material da versão 2

As referências definitivas são `Modelo WEB.jpeg` e `Modelo Mobile.jpeg`. O banner aproveita sua direção de arte e os copos de campanha. O cabeçalho usa o lockup horizontal da referência fornecida. O selo fotográfico original e sua versão horizontal continuam na biblioteca. Títulos, descrições, categorias, preços, navegação e botões são componentes HTML interativos.

| Origem | Mídia do cliente |
| --- | --- |
| Modelo WEB | `campaign-wide.webp` traz a composição fotográfica dos dois copos e da calda. `marca-cabecalho.webp` isola a marca horizontal. |
| Modelo Mobile | `campaign-kitkat.webp` traz a composição do KitKat. Os cinco arquivos `atalho-*.webp` são ilustrações de categorias recortadas do modelo. |
| Modelos WEB e Mobile | Os arquivos `studio-*.webp` de KitKat, Ouro Branco, Sonho de Valsa e café são recortes conceituais para os cards. As imagens específicas do mobile preservam o enquadramento das duas primeiras sobremesas. |
| Foto real Diamante Negro | `studio-diamante.webp` isola o copo identificado na foto da loja e o apresenta sobre fundo rosado. |
| Galerias de detalhes | Abrir um produto mostra suas fotos reais, quando disponíveis. Uma imagem cadastrada pela administração tem prioridade sobre as imagens iniciais. |

Os preços e opções vêm do catálogo comercial. KitKat com Ovomaltine e Ouro Branco com Ovomaltine custam inicialmente **R$ 18,00 por 300 ml**, conforme o impresso. O café pertence à categoria Cafés Gelados e aos destaques editoriais. A coleção inicial de Copos Especiais no desktop mostra somente produtos dessa categoria. Abaixo de 741 pixels, a abertura passa a mostrar destaques de várias categorias.

## Fotos reais da loja

Nos nomes abreviados abaixo, o prefixo dos arquivos com hora é `WhatsApp Image 2026-11-21 at ` e a extensão é `.jpeg`.

| Arquivo original               | Identificação ou uso                                                                                                                           | Cópia WebP                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `Logo.jpeg`                    | Selo original com a abelha e o nome da sorveteria. O arquivo horizontal isola o desenho do mesmo original.                                     | `logo`, `logo-horizontal` e `favicon.png` |
| `KITKAT.jpeg`                  | KitKat com Ovomaltine, identificado pelo copo e pelo nome do arquivo.                                                                          | `kitkat`                                  |
| `17.33.51 (2)`                 | Ouro Branco com Ovomaltine, identificado pelo copo amarelo.                                                                                    | `ouro-branco`                             |
| `KITKAT.jpeg` e `17.33.51 (2)` | Dupla da abertura. Os recortes aproveitam as fotografias individuais para preservar os detalhes dos chocolates.                                | `hero-cutout`                             |
| `17.33.51`                     | Sonho de Valsa, copo rosa individual.                                                                                                          | `sonho-de-valsa`                          |
| `SONHO DE VALSA.jpeg`          | Dois copos Sonho de Valsa no balcão, vista complementar do produto.                                                                            | `sonho-dupla`                             |
| `KIT KAT E OURO BRANCO.jpeg`   | KitKat e Ouro Branco fotografados juntos no balcão, vista complementar dos dois produtos.                                                      | `copos-dupla`                             |
| `17.33.51 (1)`                 | Prestígio, identificado pela embalagem.                                                                                                        | `prestigio`                               |
| `17.33.51 (3)`                 | Diamante Negro, identificado pela embalagem.                                                                                                   | `diamante-negro`                          |
| `Ice café - Cappuccino.jpeg`   | Cappuccino gelado, identificado pelo rótulo da loja. O copo fotografado é o de 300 ml.                                                         | `cappuccino`                              |
| `17.28.18`                     | Duas taças com calda, confeitos, cerejas e wafer, correspondentes ao material de taças especiais indicado no briefing.                         | `tacas`                                   |
| `17.37.56`                     | Iogurtes com geleias e frutas. O formato e a montagem correspondem ao Iogurte Natural da página impressa.                                      | `hero`                                    |
| `17.36.29`                     | Copo com camadas claras e roxas e banana fatiada, disponível para uso editorial. A associação a uma receita específica depende de confirmação. | `acai-banana`                             |

As imagens de card têm 896 × 630 e 448 × 315 pixels. O sufixo `-sm` identifica a menor. O recorte principal, com canal alfa, possui versões de 1060 × 838 e 600 × 474 pixels. Os cards preservam o produto em primeiro plano. A adaptação das fotos verticais inclui recorte, ajuste leve de luz e, quando necessário, extensão suavizada das bordas do cenário. As faixas pretas dos arquivos de celular foram removidas.

## Materiais para validação

As fotos `17.30.20`, `17.30.42`, `17.35.24` e `17.35.52` mostram sobremesas com frutas, caldas e chocolate. A apresentação visual não determina a receita nem o tamanho comercial de cada copo. Esses arquivos permanecem disponíveis para o proprietário identificar. A foto original do trio de iogurtes é `17.37.56`. A cópia `666`, idêntica byte a byte, foi removida.

As cinco páginas impressas foram conferidas para identificar produtos e regras. As figuras impressas são pequenas e trazem retícula, contornos e textos próximos. Enquanto um produto aguarda uma foto identificável, o card utiliza o ícone da categoria. Para incluir uma nova foto, abra **Produtos** no painel, edite o item, selecione a imagem, ajuste o recorte e salve. A imagem cadastrada passa a aparecer no cardápio.

| Página original | Conteúdo conferido                                                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `17.21.09 (1)`  | Açaí expresso e confeitado, Energético Tribomba, Barca e adicionais. A lista de adicionais dessa página traz granola, Leite Ninho, mel, amendoim e leite condensado.                                        |
| `17.21.09`      | Seis opções de açaí na tigela. A página inclui paçoca entre os adicionais. O Açaí Zero Açúcar lista mel.                                                                                                    |
| `17.21.09 (2)`  | Casquinhas, sobremesas e sabores dos milk-shakes tradicionais e especiais.                                                                                                                                  |
| `17.21.09 (3)`  | Seis copos de chocolate, três milk-shakes em taça, café gelado e creme de açaí. A chamada de escolha de sabor aparece sob as taças Nutella com Castanha e Confeitada. A lista elegível deve ser confirmada. |
| `17.21.10`      | Dez sabores de Shake Mix, tamanhos do iogurte e sete acompanhamentos. O impresso dá direito a quatro acompanhamentos.                                                                                       |
