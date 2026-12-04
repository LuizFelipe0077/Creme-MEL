# Creme & Mel · Sorveteria e Açaí

Cardápio digital, pedidos por QR, administração e integração Epson. A aplicação fica em `cardapio/` e usa Node.js 24, npm, React, TypeScript e Vite.

| Componente | Função |
| --- | --- |
| Site estático | Mostra o catálogo publicado e consulta a API pela mesma origem. |
| API central | Guarda os dados da loja, autentica clientes e equipe e controla qual servidor pode operar. Em produção usa Cloudflare Worker, D1 e R2. |
| Servidor operacional | Processo Node com conexão de saída. Renova a reserva exclusiva e coordena a finalização programada dos pedidos. Roda no PC da loja ou em uma máquina remota. |
| Agente Epson | Busca comandas na API com credencial própria. Atende a Epson USB no computador da loja mesmo com o servidor operacional remoto. |

## Executar

Na pasta `cardapio`, rode `npm ci` e `npm run build`. Para uma instalação local, rode `node server/cli.mjs first-access` e `npm start`. Abra `http://127.0.0.1:8787/admin` e faça o pareamento descrito no guia. Em produção, o endereço da autoridade é o do Worker da loja.

- [Instalação, pareamento, migração, hospedagem e recuperação](cardapio/docs/release.md)
- [Inventário e validação do release](cardapio/docs/auditoria-release.md)
- [Manual de impressão Epson](cardapio/docs/impressao.md)
- [Gerador de cardápio impresso](cardapio/docs/cardapio-impresso.md)

O ZIP na raiz é uma distribuição histórica anterior ao controle de servidor. O release atual é gerado a partir do código em `cardapio/`. A licença de distribuição depende de decisão do proprietário.
