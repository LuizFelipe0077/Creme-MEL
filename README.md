# Creme & Mel · Sorveteria e Açaí

Cardápio digital, pedidos por QR, administração e integração Epson. A aplicação fica em `cardapio/` e usa Node.js 24, npm, React, TypeScript e Vite.

| Componente | Função |
| --- | --- |
| Site estático | Mostra o catálogo publicado e consulta a API pela mesma origem. |
| API central | O Cloudflare Worker autentica, recebe pedidos, mantém os registros no D1 e executa a finalização programada. Fotos enviadas usam R2 Standard. |
| Operação local | A edição Node e SQLite mantém o pareamento e a reserva para operar fora da implantação Cloudflare. |
| Agente Epson | Busca comandas na API com credencial própria no computador que alcança a impressora. Pode ser desligado enquanto a loja segue recebendo pedidos. |

## Executar

Na pasta `cardapio`, rode `npm ci` e `npm run build`. Para uma instalação local, rode `node server/cli.mjs first-access` e `npm start`. Abra `http://127.0.0.1:8787/admin` e faça o pareamento descrito no guia. Na Cloudflare, o Worker opera diretamente e o agente Epson usa o endereço HTTPS da loja.

- [Publicação na Cloudflare e importação pelo GitHub](CLOUDFLARE_DEPLOY.md)
- [Instalação, pareamento local, migração e recuperação](cardapio/docs/release.md)
- [Inventário e validação do release](cardapio/docs/auditoria-release.md)
- [Manual de impressão Epson](cardapio/docs/impressao.md)
- [Gerador de cardápio impresso](cardapio/docs/cardapio-impresso.md)

O ZIP na raiz é uma distribuição histórica anterior ao controle de servidor. O release atual é gerado a partir do código em `cardapio/`. A licença de distribuição depende de decisão do proprietário.
