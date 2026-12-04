# Cardápio impresso

Entre no painel com o perfil de proprietário e abra **Configurações → Cardápio impresso**.

1. Em **Modelo**, escolha Editorial Premium para combinar texto e fotos, Clássico Elegante para uma impressão econômica ou Fotográfico Premium para dar mais espaço às imagens.
2. Em **Conteúdo**, abra uma categoria para escolher produtos, marcar destaques ou mudar a ordem pelas setas. O gerador começa com os produtos ativos e disponíveis das categorias ativas. Marque a opção de indisponíveis se quiser incluí-los na tiragem.
3. Em **Apresentação**, escolha o papel e a orientação. Ajuste a capa, a fotografia, as descrições, o tamanho das letras e o espaçamento. A opção de capa tipográfica é adequada quando a foto possui poucos pixels. Use as setas, o zoom e a vista de páginas duplas para conferir a composição.
4. Em **Exportar**, confira os avisos e baixe o **PDF de revisão** para compartilhar ou o **PDF para gráfica** para imprimir. Se o cadastro mudar durante a edição, revise o documento atualizado antes de baixar.

### Envio à gráfica

Em **Preparação para impressão**, configure os valores pedidos pela gráfica. A sangria, inicialmente de 3 mm por lado, prolonga o fundo além da linha de corte. A margem segura protege os textos e preços. As marcas, quando ativadas, ficam do lado de fora da arte.

Uma foto abaixo de 300 ppi pode perder nitidez no tamanho escolhido. Use uma foto de maior resolução, reduza sua área pelo modelo ou escolha a capa tipográfica. A geração preserva o arquivo original.

Envie as páginas individuais em ordem de leitura, no tamanho real. Use **Impor livreto para dobrar ao meio** apenas se a gráfica solicitar folhas já montadas. Nesse caso o PDF para gráfica organiza duas páginas por face e completa o último caderno com espaços em branco. A prévia e o PDF de revisão permitem conferir a sequência de leitura.

Os arquivos usam RGB e fontes padrão de PDF. Combine com a gráfica a conversão de cor, as fontes e a prova no papel escolhido quando ela exigir um perfil ICC, fontes incorporadas ou PDF/X.

### Manutenção

O módulo fica em `src/features/print-menu`. A aba em `src/admin/Settings.tsx` o carrega sob demanda. A rota protegida `GET /api/admin/print-menu` lê a mesma revisão de categorias, produtos e identidade usada pela loja. Seleção, reordenação e enquadramento editorial pertencem à sessão do gerador. Nenhuma migração é necessária.

`layout.ts` compõe páginas em pontos físicos (72 por polegada) usando métricas de fonte compartilhadas. A prévia SVG e a exportação por `pdf-lib` consomem as mesmas páginas. `assets.ts` lê imagens da própria loja e calcula a resolução pelo tamanho final. `sheet.ts` define corte, sangria e imposição. O navegador prepara as fotografias e um Web Worker escreve o PDF.

Execute `npm test` para validar dados, diagramação e exportação. Após `npm run build`, execute `npx playwright test tests/print-menu.spec.ts --project=cardapio` para gerar arquivos reais pelo painel em um banco temporário. Cada cenário guarda seus PDFs e uma imagem da prévia na pasta de resultados do Playwright.
