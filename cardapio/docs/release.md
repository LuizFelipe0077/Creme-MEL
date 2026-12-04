# Publicação e operação

A implantação oficial é descrita em [Publicação na Cloudflare](../../CLOUDFLARE_DEPLOY.md). No modo Cloudflare, o Worker executa a operação e a finalização programada. As instruções de pareamento e lease deste guia se aplicam à edição local ou às instalações que ainda usam o modo com reserva.

## Instalação local

Use Node.js 24 LTS, preferencialmente a partir de 24.13. Na pasta `cardapio`, execute:

```powershell
npm ci
npm run build
node server/cli.mjs first-access
npm start
```

Para experimentar com uma base separada, defina `CREME_DATA_DIR` antes do primeiro comando de servidor. Para atualizar a loja existente, faça um backup verificado antes da janela de manutenção. O adaptador local aplica as migrações na inicialização. Ele atende em loopback. A administração fica em `http://127.0.0.1:8787/admin`. Para desenvolvimento da interface, `npm run dev` abre Vite com proxy para a API local.

Cada loja em produção usa um D1 dedicado. O Worker atende o domínio público e os agentes de impressão. O SQLite serve para a edição local, desenvolvimento, homologação e migração. Na edição com reserva, mover o processo operacional mantém a mesma autoridade e os dados centrais.

## Ativar o primeiro servidor

1. Entre como proprietário. Sem servidor ativo, o painel oferece **Gerar código de pareamento**. Quando a operação estiver ativa, o controle fica em **Configurações → Segurança**.
2. No computador que assumirá a operação, configure `CREME_AUTHORITY_URL` com a origem HTTPS do Worker. Para teste local o padrão é `http://127.0.0.1:8787`. Use o perfil privado da conta de serviço para guardar a identidade. O padrão é `.creme-mel/operational.json` no diretório pessoal. `CREME_IDENTITY_FILE` permite outro arquivo privado externo ao projeto.
3. No PowerShell, leia o código com entrada oculta e execute o pareamento. O código dura cinco minutos e só admite um registro.

```powershell
$codigo = Read-Host 'Código de pareamento' -AsSecureString
$env:CREME_PAIR_CODE = [Net.NetworkCredential]::new('', $codigo).Password
try { npm run server:pair } finally { Remove-Item Env:CREME_PAIR_CODE }
npm run server:start
```

No Linux, execute o pareamento na conta que roda o serviço. Em Bash, use `read -r -s -p 'Código de pareamento: ' codigo`, depois `CREME_PAIR_CODE="$codigo" npm run server:pair` e `unset codigo`. Restrinja o diretório da identidade a essa conta.

Se uma tentativa de pareamento for interrompida, repita `npm run server:pair` com a mesma origem e o mesmo arquivo de identidade. O arquivo privado com sufixo `.pairing` preserva a credencial gerada. O processo consulta se a autoridade já a aceitou antes de tentar usar um código. Quando a autoridade ainda exige pareamento, informe um código válido. Após o sucesso, o arquivo é promovido à identidade definitiva.

O processo usa uma identidade individual, um segredo aleatório de 256 bits e um identificador novo para cada execução. A API armazena os digests. A instalação recebe um ID aleatório e persistente. A reserva vence em 60 segundos e o processo envia heartbeat a cada 15 segundos por padrão. `LEASE_SECONDS` na autoridade aceita 15 a 300 segundos. A consulta pública usa apenas disponibilidade, aviso e duração restante.

O banco serializa a aquisição. O contador cresce quando uma nova execução assume ou quando a reserva anterior já venceu. Repetir a aquisição pelo mesmo identificador de execução durante a vigência preserva o contador. A criação do pedido confere esse contador e a validade da reserva no lote que grava itens, total e trabalho de impressão. Uma troca ou expiração interrompe o lote inteiro. A API também confere QR, sessão, expediente, revisão, disponibilidade, limites, preço e idempotência. Um reenvio da mesma tentativa confirmada usa o mesmo ID. [Transações em lote no D1](https://developers.cloudflare.com/d1/worker-api/d1-database/)

## Executar no Windows ou em servidor remoto

No Windows, use o Agendador de Tarefas, gatilho na inicialização, conta dedicada, ação `node.exe` com argumento `operational-server/start.mjs` e diretório de trabalho `cardapio`. Configure reinício após falha, uma única instância e execução mesmo sem sessão interativa. Restrinja a ACL do diretório de identidade à conta de serviço e aos administradores. Teste a reinicialização com essa conta.

Em Linux, instale as dependências com `npm ci --omit=dev` na cópia do serviço. Configure uma unidade systemd com `User` dedicado, `WorkingDirectory` apontando para `cardapio`, `ExecStart` com caminho de Node 24 seguido de `operational-server/start.mjs`, `Restart=on-failure`, `RestartSec=10` e `UMask=0077`. Defina a origem e o caminho da identidade em ambiente privado e faça o pareamento como essa conta. Apenas tráfego de saída HTTPS é necessário. A máquina remota dispensa acesso USB e banco comercial em disco.

`npm run server:health` consulta a autoridade para verificar a identidade configurada e a reserva ativa. Os logs JSON mostram mudanças de estado. `Ctrl+C` ou SIGTERM encerra o laço, aguarda o trabalho em curso e libera a reserva. Em encerramento forçado ou perda de energia, a reserva permanece válida pelo tempo restante. Ao expirar, novos pedidos são bloqueados. Uma reinicialização do Worker preserva a reserva e as identidades no D1. Ao perder a rede, o cliente tenta novamente com intervalo limitado. Uma credencial revogada exige novo pareamento.

## Transferir, revogar ou recuperar

Em **Configurações → Segurança**, selecione **Transferir servidor** e confirme. A autoridade invalida o segredo anterior, encerra imediatamente a reserva e emite um código novo. No destino, repita o pareamento e inicie o processo. O cliente volta a oferecer pedidos no QR após validar a conexão. O domínio, os QR e o build são os mesmos. O proprietário pode realizar a transferência mesmo com a máquina antiga desligada. Em caso de comprometimento, use **Revogar servidor**, desative o supervisor antigo e faça novo pareamento em uma conta protegida. A nova emissão gera outra credencial.

## Catálogo e falhas

Na implantação Cloudflare, o Worker lê produtos e configurações do D1 e imagens do R2 quando configurado. As edições administrativas confirmadas atualizam a revisão usada pela API. Em falha da própria API, o site dispõe do snapshot do build, inclusive fotografias estáticas. Uma alteração posterior ao build chega pela API. Na edição com reserva, pedidos e acompanhamento exigem servidor ativo. A pausa comercial mantém o acompanhamento quando a API operacional está disponível. Para atualizar a cópia de contingência, execute `npm run snapshot:publish`, revise as alterações e gere o próximo build. O comando lê o SQLite local em modo somente leitura ou a projeção pública da origem HTTPS indicada em `CREME_CATALOG_ORIGIN`. A exportação usa WebP sem perdas quando reduz o tamanho da foto. As fotos são endereçadas pelo hash dos bytes e o manifesto é substituído por último. A apresentação portátil em arquivo continua com seu catálogo demonstrativo próprio.

Quando o site mostra **Cardápio disponível para consulta**, verifique `npm run server:health`, os logs do processo e o estado no painel. **ACTIVE** com pedidos desativados também pode indicar expediente fechado, bloqueio manual ou QR inválido. Confira **Meus pedidos** quando a conexão retornar antes de iniciar outra tentativa de um envio incerto.

## Preparar o D1 e os objetos da loja

Para primeira migração comercial, reserve uma janela, interrompa as escritas na instalação antiga e guarde uma cópia independente de `store.sqlite` e dos objetos pelo comando de backup. Em mídia privada com espaço para duas cópias, execute:

```powershell
npm run backup -- CAMINHO_DE_BACKUP_NOVO
npm run cloud:prepare -- CAMINHO_PRIVADO_NOVO
```

O segundo comando gera backup com verificações de integridade e hashes, restaura em staging privado, aplica migrações apenas à cópia e gera `cloud-import.sql`. Ele ensaia a importação em outro SQLite e compara contagens. O SQL contém dados comerciais e hashes de autenticação. Mantenha-o fora do Git e da hospedagem. No corte planejado, a cópia preserva sessões anônimas e trabalhos pendentes, invalida sessões administrativas e dispositivos e sinaliza envios em curso para conferência. A sequência interna de pedidos é preservada.

1. Crie um D1 **novo e vazio** e um bucket R2 privado na conta escolhida. Em uma cópia de `server/wrangler.jsonc` no mesmo diretório, configure o ID real, o bucket e o nome do Worker. O ID do arquivo versionado é do emulador.
2. Importe `cloud-import.sql` no D1 vazio com `wrangler d1 execute NOME --remote --config CONFIG --file ARQUIVO`. O SQL inclui o controle de migrações. Para uma instalação nova apenas com o catálogo de fábrica, use as migrações Wrangler e o provisionamento `cloud-owner` do manual da API. A carga de fábrica difere do cadastro local da loja. Para os comandos exatos de configuração, credenciais adequadas ao plano Free e migração, use o [guia Cloudflare](../../CLOUDFLARE_DEPLOY.md).
3. Copie cada arquivo de `staging/objects` para o bucket com **o nome do arquivo como chave**, por exemplo `wrangler r2 object put BUCKET/ID --file CAMINHO --remote --config CONFIG`. Confira quantidade e hashes com o manifesto do backup. Revise as permissões e os limites de plano antes da criação de recursos.
4. Valide a origem de homologação, login, produtos, preços, fotos, mesas, sequência interna e a fila de impressão. Compare `/api/catalog` com o cadastro de origem. Faça o pareamento do servidor e do agente Epson. Só então promova a autoridade e aponte o domínio para ela. Guarde a origem antiga desligada e o backup verificável.
5. Para recuperar, restaure em **outro** banco e bucket, com agentes desligados. Revogue credenciais e reservas na cópia, confira a fila e o último ID antes de cortar o tráfego. Para SQLite, `npm run restaurar -- BACKUP DIRETORIO_NOVO` aplica essas proteções. Para D1, use exportação privada ou Time Travel, rotacione sessões/dispositivos e confronte R2 com o backup. Após novos pedidos na autoridade promovida, reconcilie-os antes de qualquer retorno à base anterior.

A janela de visualização é de 24 horas. A equipe continua vendo pedidos em preparação até resolvê-los. O histórico comercial permanece no banco. A manutenção libera a numeração visual dos pedidos já resolvidos e fora da janela. Depois de 99 números ocupados, permanece a regra histórica de usar números maiores para evitar colisões.

## Publicar a interface e configurar o GitHub

Recomenda-se repositório privado para a distribuição comercial. Revise o diff, os arquivos ignorados e o snapshot comercial. Defina a licença com o proprietário. A CI usa Node 24, npm ci, tipos, lint, testes, build, Worker emulado e um fluxo de navegador. O workflow executa em pushes e pull requests sem credenciais de produção.

Na Vercel, configure Root Directory `cardapio`, framework Vite, Node 24, instalação `npm ci`, build `npm run build` e saída `dist`. Substitua a origem reservada `api.example.invalid` nos dois rewrites de API em `vercel.json` pela origem HTTPS do Worker da loja. Configure `PUBLIC_WEB_ORIGIN` no Worker com a origem HTTPS exata do front-end, sem barra final. Mantenha `VITE_PUBLIC_API_URL=/api`. O proxy conserva os cookies na origem da loja e permite que as fotos em `/api/media` usem os mesmos caminhos. Os rewrites de SPA atendem `/admin` e `/mesa/:token`. Encaminhe somente `/api` e `/api/*` ao Worker por HTTPS. Preserve método, caminho, corpo, `Origin`, cookies, `Authorization` e `Set-Cookie`. As sessões usam cookies de host com `Secure` e `HttpOnly`; o Worker valida a origem nas escritas. Mantenha o cache do CDN desativado para sessão, pedidos, status e agentes, respeitando os cabeçalhos da API. A integração Git está configurada para publicação manual. Para uso comercial, escolha um plano compatível. [Rewrites na Vercel](https://vercel.com/docs/routing/rewrites) · [Condições do plano Hobby](https://vercel.com/docs/plans/hobby)

Como alternativa, publique o mesmo `dist` nos Static Assets do próprio Worker. O Wrangler já encaminha `/api` e `/api/*` primeiro ao Worker e usa fallback de SPA para as telas. O front-end e o serviço de controle compartilham a origem. Configure no painel da loja a URL pública HTTPS usada para os QR. Antes de liberar, recarregue uma URL de mesa e uma rota administrativa e confirme cookie, foto e pedido na origem definitiva.

## Impressão e verificação final

Na tela de impressão, cadastre ou rotacione a credencial individual do agente. Configure o endpoint central e o driver, fila ou destino TCP no computador da loja. A estação aponta para a origem HTTPS do Worker e pode processar comandas já gravadas enquanto o servidor operacional estiver desconectado. Sua credencial independe da transferência. Se a versão da autoridade mudar antes do envio, uma reserva de impressão antiga precisa ser refeita. Na Cloudflare, pedidos dependem das configurações de atendimento e da persistência no D1. O lease continua condicionando pedidos apenas na edição com reserva. Comece pelo simulador. Valide a largura, acentuação, corte, falta de papel, retomada e a primeira via **na Epson real**. Trabalhos têm ID interno e tentativa reservada. Um resultado incerto exige conferência da via física antes da reimpressão. [Manual da estação Epson](impressao.md)

Para repetir as verificações locais, rode `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:worker` e `npm run test:e2e`. No Windows com Edge instalado, defina `PLAYWRIGHT_CHANNEL=msedge` para a suíte de navegador. O projeto Playwright `release` usa um lease de 15 segundos para medir expiração real, recarrega o mesmo QR, concorre com dois processos Node e roda o agente em modo simulador. O teste do Worker confirma Static Assets, origem HTTPS autorizada, cookies de host, corrida de aquisição e persistência no D1 e no R2 após reinicialização.

Na homologação externa, confira a origem definitiva, o encaminhamento da Vercel caso adotado, o início do serviço sob a conta de Windows ou Linux usada em produção e a recuperação da Epson real. O teste do fluxo em loopback usa processos distintos e um endpoint central simulado.
