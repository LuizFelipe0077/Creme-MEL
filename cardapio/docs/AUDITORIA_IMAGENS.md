# Auditoria de imagens

## Inventário somente leitura

Em 05/12/2026, o Worker publicado apontava para `creme-mel-migrado` e `creme-mel-imagens`. A consulta comparou chaves R2 e IDs do D1. Para classificar referências, usou todas as posições de `product_images`, imagens de categorias, chaves da galeria em `products.imageFrames` e valores de texto de `settings.data` com caminho `/api/media/`. Incluiu configurações e cadastros inativos, arquivados e campanhas desativadas.

| Evidência | Quantidade |
| --- | ---: |
| Objetos no R2 e registros em `assets` | 140 |
| Tamanho listado no R2 | 163.991.572 bytes |
| Objetos referenciados por pelo menos um cadastro | 66 |
| Objetos aparentemente órfãos / possíveis uploads abandonados | 74 |
| Espaço potencialmente recuperável | 68.875.507 bytes, cerca de 65,7 MiB |
| Objetos sem metadados em D1 | 0 |
| IDs de mídia no cadastro ausentes em D1 ou em R2 | 0 |

A comparação verifica presença por chave. O inventário não decodificou todos os binários. Sem histórico de referências, a causa de cada ausência de vínculo é indeterminada. Nenhum objeto foi removido ou alterado em produção durante a auditoria.

## Referências e atualização

| Caminho persistido | Origem |
| --- | --- |
| `product_images.url`, posição 0 e posições seguintes | `ImageField`, `ProductImages` e cadastro de produtos, incluindo capas, galerias e ativos arquivados |
| `categories.imageUrl` | `CategoryAppearance` e cadastro da categoria |
| `settings.data` | `Banners`, `HomeContent`, `homeBanners[].image/mobileImage`, `featuredAppearance.imageUrl`, `logoUrl` e demais valores com caminho próprio de mídia |
| Chaves de `products.imageFrames.gallery` | Enquadramentos da galeria. Enquadramentos de lista/detalhe guardam parâmetros e seguem a foto principal |

`POST /api/admin/uploads` valida extensão, MIME, assinatura, dimensões e tamanho. Sanitiza o arquivo antes de iniciar o upload. Registra a operação no D1, grava o binário sob UUID exclusivo e confirma metadados. Somente então retorna a URL. A atualização do cadastro segue uma transação independente. Em falha ou cancelamento, a referência anterior continua válida e o upload abandonado permanece rastreável. As URLs já publicadas permanecem imutáveis e usam cache de até um ano. A edição de cadastro incrementa a revisão do catálogo e o cliente revalida a projeção pública.

## Limpeza de uploads futuros

- A migração aditiva `0018_asset_lifecycle.sql` cria a visão de referências e o diário. A aplicação só inscreve uploads novos feitos pela API. O acervo anterior, uploads importados manualmente, arquivos versionados em `/images/` e cópias de contingência em `/catalog/` ficam fora desse diário.
- O relógio de carência recomeça quando a última referência some. Anexar novamente suspende a carência. Na limpeza, o D1 revalida a visão e reserva a remoção na mesma atualização. Triggers do banco bloqueiam novos vínculos enquanto a remoção estiver reservada e rejeitam referências a objetos já removidos. Em caso de corrida, o cadastro falha de forma controlada e pode receber outro upload. A mídia sempre usa a chave completa da instalação, e o Worker só exclui objetos que possuem a marca de origem gravada no upload e no D1.
- O Cron existente pode verificar até quatro candidatos a cada 15 minutos. A carência padrão é de 72 horas, configurável com `MEDIA_GRACE_HOURS` a partir de 24 horas. Uma falha no head, delete ou confirmação D1 é repetida após uma hora. Objetos com marca divergente ficam protegidos para revisão. O controle `MEDIA_CLEANUP=1` habilita a exclusão de uploads futuros. Está desabilitado por padrão. SQLite local mantém o diário para testes e edição, sem coletar arquivos por conta própria.
- A migração precisa estar presente no D1 oficial antes de publicar o Worker. O processo GitHub/Cloudflare deve publicar os arquivos estáticos do mesmo commit. Nenhum binding precisa mudar. Confirme por leitura o ambiente e a migração, teste upload e substituição com foto de QA, confirme a janela do Cron e só então avalie habilitar a coleta de uploads novos. Para interromper a coleta, desative `MEDIA_CLEANUP`. Mantenha o diário de remoções em andamento para a retomada.

## Acervo anterior

A aprovação específica deve identificar o lote. Antes de solicitá-la, gere um manifesto privado com chaves, tamanhos, hashes e referências atuais. Compare novamente com D1 e R2 após uma janela de carência, exporte cópias verificadas e registre o caminho de restauração. Execute um lote pequeno após a aprovação, com a edição do catálogo temporariamente coordenada, e confronte o resultado com o catálogo e os backups antes de seguir. A rotina desta atualização não inscreve as 74 chaves inventariadas.

Referências da plataforma: [listagem de objetos](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/objects/methods/list/) · [API R2 de Workers](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) · [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
