# Desempenho do cardápio

## Gargalo e intervenção

A API `/api/catalog` já entrega produtos, categorias e configurações de uma vez. A troca de categoria reutiliza a mesma lista em memória. Os componentes de listagem não dependem de um chunk por categoria. O modal de produto mantém seu carregamento separado. Na investigação do D1 de produção, a primeira foto de Açaí Expresso tinha 523.832 bytes. A primeira de Sorvetes e Sobremesas tinha 1.097.411 bytes e a primeira de Shake Mix tinha 1.177.483 bytes. O custo de mostrar uma categoria é influenciado pelo download e pela decodificação dessas fotos enquanto outras imagens ainda usam a conexão.

- O prefetch espera as imagens visíveis priorizadas no início. Depois escolhe até a primeira foto das duas categorias iniciais ou antecipa uma categoria com foco, hover ou toque. O navegador mantém apenas um download especulativo de produto por vez. Quando o cliente abre a categoria, a primeira foto visível recebe prioridade alta e continua sob lazy loading.
- O mesmo descritor de foto e as mesmas variantes responsivas são usados pelo prefetch e pelos cards. O armazenamento fica no cache HTTP do navegador. A execução limita a cinco URLs e 2 MiB estimados por montagem do cardápio, com até 550 KiB no aquecimento sem interação. O D1 fornece o tamanho das mídias da loja junto com a consulta já existente de imagens. Sem tamanho conhecido, uploads ficam fora da antecipação.
- Economia de dados, conexão 2G, desconexão e aba em segundo plano suspendem novos downloads especulativos. Em 3G, só o sinal de intenção pode adiantar uma foto pequena. Sem API para identificar a rede, o prefetch aguarda a intenção e usa um limite menor. Os testes de navegador verificam o download em 4G, a ausência de prefetch em economia de dados e 2G e a navegação quando o dispositivo sinaliza desconexão.

## Método de medição

`scripts/measure-menu.mjs` compara dois diretórios de build. Reproduz o caminho de um QR em Edge/Chromium, emulação Pixel 7, CPU com redução de 4× e rede móvel simulada de 5 Mbps de download, 1 Mbps de upload e latência de 100 ms. As visitas frias começam em contextos separados. As visitas quentes repetem o percurso no mesmo contexto. O roteiro passa pela home, Açaí Expresso, Sorvetes e Sobremesas, Shake Mix, abertura do modal e retorno a Sorvetes. A primeira abertura de Açaí é por toque. Em Sorvetes e Shake Mix, o botão recebe foco por 1,6 s antes do toque. A medição de abertura vai do toque à primeira foto com dimensões decodificadas e visível na área de rolagem.

O servidor local usa a projeção pública e as fotos WebP do snapshot do repositório. Rotas simuladas `/api/media` correspondem a potenciais leituras de R2. PNGs e JPEGs originais no R2 podem ter tamanhos diferentes. Os totais de Worker e R2 estimam requisições transferidas pela rede no cenário. Não há telemetria de cache do edge, execução física de leitura em R2 nem medidas de campo nesta comparação. CLS usa a soma dos deslocamentos registrados sem entrada recente. A duração máxima de Event Timing é uma aproximação laboratorial de interatividade. O heap da sessão CDP mede JavaScript e não inclui memória nativa de imagem.

Reprodução no diretório `cardapio`, com builds já prontos.

```powershell
$env:PLAYWRIGHT_CHANNEL='msedge'
node scripts/measure-menu.mjs CAMINHO_DIST_ANTERIOR dist 3
```

## Resultados medidos

Medianas de três repetições por combinação. A referência é o build do commit `fed1f65`. A medição encerra na última categoria, com as requisições concluídas até esse ponto.

| Métrica | Frio antes | Frio depois | Aquecido antes | Aquecido depois |
| --- | ---: | ---: | ---: | ---: |
| Primeira renderização útil | 1.043 ms | 977 ms | 739 ms | 833 ms |
| LCP da home | 1.124 ms | 972 ms | 664 ms | 708 ms |
| CLS do percurso | 0,00008 | 0,00008 | 0,00000 | 0,00007 |
| Interação máxima observada (proxy de INP) | 136 ms | 104 ms | 144 ms | 104 ms |
| Açaí Expresso | 9.847 ms | 9.745 ms | 151 ms | 106 ms |
| Sorvetes e Sobremesas | 9.713 ms | 8.215 ms | 1.562 ms | 140 ms |
| Shake Mix | 13.882 ms | 7.111 ms | 1.095 ms | 226 ms |
| Abertura do modal | 1.405 ms | 1.907 ms | 493 ms | 424 ms |
| Retorno para Sorvetes | 4.621 ms | 131 ms | 4.028 ms | 83 ms |
| Requisições da home, incluindo cache local | 14 | 14 | 35 | 30 |
| Transferência na home | 2,15 MiB | 2,14 MiB | 0,01 MiB | 2,89 MiB |
| Requisições do percurso, incluindo cache local | 66 | 53 | 75 | 54 |
| Transferência no percurso | 28,11 MiB | 20,78 MiB | 8,11 MiB | 4,57 MiB |
| Requisições de rede ao Worker na home | 3 | 3 | 3 | 3 |
| Potenciais leituras R2 na home | 0 | 0 | 0 | 0 |
| Requisições de rede ao Worker no percurso | 34 | 25 | 15 | 4 |
| Potenciais leituras R2 no percurso | 27 | 20 | 11 | 1 |
| Heap JavaScript ao final | 5,84 MiB | 6,76 MiB | 7,24 MiB | 7,99 MiB |

Com cache frio, a home manteve 14 requisições e reduziu ligeiramente os bytes. A primeira foto de Shake Mix e o retorno a Sorvetes tiveram as maiores reduções. Açaí mudou pouco. O modal em cache frio ficou mais lento neste ensaio. Com cache aquecido, a maioria das interações ficou mais rápida. A home aquecida transferiu mais estáticos, embora o percurso completo tenha transferido menos. A captura inicial não registrou leituras adicionais das rotas simuladas de R2 em nenhum build. O heap do processo aumentou nas duas condições. As medições são de laboratório e o intervalo observado varia entre as três passagens.
