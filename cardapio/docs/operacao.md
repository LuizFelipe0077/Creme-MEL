# Guia da loja

## Primeiro acesso

Em Windows com Node.js 24, abra **Abrir sistema.cmd** na pasta `cardapio`. Na primeira execução, escolha o usuário proprietário (por exemplo, `luiz`), digite uma senha de 12 a 128 caracteres e repita a senha. A digitação aparece como asteriscos. Se aparecer uma mensagem sobre o tamanho ou a confirmação, digite novamente na mesma janela. Após **Cadastro concluído**, o iniciador abre o painel no navegador. Entre com o mesmo usuário e senha. O banco local e os uploads ficam em `.creme-data/`.

O iniciador abre a API local em `http://127.0.0.1:8787` e o painel em `/admin`. Para aceitar pedidos nesse ambiente, entre como proprietário, gere o código de pareamento e inicie o processo operacional em outro terminal com `npm run server:start`. Use o [procedimento de pareamento](release.md#ativar-o-primeiro-servidor). Na implantação Cloudflare, o Worker conduz a operação. A estação Epson usa o domínio público e possui credencial própria.

### Testar o QR em celulares na rede da loja

Use um nome que os celulares resolvam para o computador do caixa. O certificado HTTPS deve cobrir esse nome e ser confiável nos aparelhos. No exemplo, substitua o IP e os caminhos pelos da instalação. Com o proprietário já cadastrado e com o servidor anterior encerrado, execute na pasta `cardapio`:

```powershell
$env:CREME_HOST = "192.168.1.20"
$env:CREME_PORT = "8787"
$env:CREME_TLS_CERT = "C:\certificados\loja-cadeia.pem"
$env:CREME_TLS_KEY = "C:\certificados\loja-chave.pem"
npm start
```

Configure a origem HTTPS da API também em `CREME_AUTHORITY_URL` e faça o pareamento do processo operacional para essa origem. Abra o painel usando o nome do certificado. Por exemplo, se o nome configurado for `cardapio.sualoja.com.br`, entre em `https://cardapio.sualoja.com.br:8787/admin` e salve `https://cardapio.sualoja.com.br:8787` como origem pública dos QRs. Libere a porta no firewall para a rede do salão e verifique a conexão em um celular no Wi-Fi dos clientes. Se a rede isolar os dispositivos, configure acesso ao servidor nessa rede ou use a hospedagem HTTPS. Guarde a chave privada com o responsável pela instalação.

## Preparar o salão

1. Em **Configurações**, revise nome, logo, informações institucionais, recebimento, mensagem de pausa e limites. Os horários só devem ser preenchidos com os dados da loja.
2. Em **Categorias** e **Produtos**, confirme fotos, nomes, tamanhos, sabores e preços. O cadastro inicial tem 44 produtos em 11 categorias. Os seis copos especiais começam a R$ 18,00 por 300 ml.
3. Em **Mesas e QR Codes**, crie mesas individuais ou um lote com número inicial e quantidade. A numeração precisa estar livre. O token de cada mesa é gerado pelo servidor.
4. Veja o QR, confira o nome da mesa e a URL. Baixe a arte individual ou o lote. Faça uma leitura com os celulares reais da loja antes da tiragem gráfica. Regerar o token invalida a arte anterior.
5. Em **Impressão**, configure a estação e teste primeiro o simulador. [Manual de impressão](impressao.md)
6. Cadastre usuários operadores com as permissões de atendimento. Reserve o perfil proprietário para quem gerencia o catálogo, configurações e indicadores da loja.

## Pedidos pelo QR Code e histórico do cliente

Em **Configurações → Geral → Pedidos pelo QR Code**, altere a chave e confirme. A mudança entra em vigor quando o painel confirma o salvamento. Desativar deixa produtos, preços e histórico disponíveis para consulta. A produção continua atendendo as comandas existentes. A opção **Recebimento de pedidos** na aba **Pedidos** continua controlando pausas e fechamento da loja.

No cardápio de uma mesa validada por QR Code, **Meus pedidos** fica no cabeçalho, identificado pelo ícone de recibo no celular. O cliente vê mesa, itens, opções, observações, valor e situação de cada pedido aceito por este navegador. Celulares diferentes e navegadores diferentes no mesmo celular têm acessos independentes. Pessoas que compartilham o navegador podem ver os mesmos pedidos. Limpar os cookies ou fechar uma janela anônima pode encerrar o acesso.

O acesso usa um cookie funcional da própria loja. O prazo inicial é de quatro horas e recomeça quando um novo pedido é registrado. A simples consulta mantém o vencimento existente. Para escolher outro prazo, abra **Configurações → Pedidos → Validade de Meus pedidos (horas)**. O painel aceita valores inteiros de 1 a 24. Pedidos históricos da loja continuam disponíveis na administração após o vencimento.

## Atender

O cliente abre o QR, escolhe os produtos, revisa a mesa e confirma o envio. A tela só informa aceitação depois de o servidor salvar o pedido. Cada novo envio cria um número e uma comanda próprios. O carrinho local e o identificador de confirmação ajudam a retomar uma tentativa interrompida.

Ao receber o pedido, o sistema inicia o preparo e cria a comanda na mesma transação. A central **Pedidos** abre em **Em preparação**, do pedido mais recente ao mais antigo. O card mostra todos os itens, escolhas e observações gravados na compra. A descrição e os rótulos dos grupos aparecem quando foram registrados no pedido. Abra **Ver pedido** para finalizar ou cancelar. O cancelamento exige confirmação e pode incluir uma mensagem pública de até 180 caracteres. Motivos internos registrados anteriormente continuam restritos ao painel. Para uma segunda via, confira o estado da fila e o papel na estação de produção.

Em **Configurações → Pedidos → Forma de entrega dos pedidos**, escolha **Retirada no balcão** ou **Entrega na mesa**. O sistema grava a escolha quando cada pedido é criado. A migração atribui retirada no balcão a pedidos anteriores e recupera, do histórico, os horários de finalização e cancelamento que estiverem disponíveis.

A barra da mesa avisa sobre preparo, finalização ou cancelamento. Toque no X do aviso para dispensá-lo. **Meus pedidos** mantém o histórico e exibe o motivo público de cancelamento e a orientação de retirada ou entrega. Quando a loja pausa pedidos ou está fora do expediente, clientes com pedidos anteriores ainda podem acompanhar o status, enquanto a API operacional responde. Na edição local com reserva, o acompanhamento volta quando o processo operacional se reconectar, dentro do prazo da sessão. Com a página aberta, a consulta de atualizações acontece a cada 20 segundos enquanto há pedidos em preparo ou avisos pendentes. Com **Meus pedidos** aberto, o histórico é consultado a cada 15 segundos enquanto acompanha pedidos em preparo.

Se o preço mudar, o servidor pede revisão do carrinho. Para suspender novos pedidos durante um imprevisto, use a pausa de recebimento. Quando um QR for extraviado, revogue ou regenere o token e substitua a arte na mesa. Uma foto do QR continua legível enquanto seu token estiver ativo.

## Acompanhar

A **Visão geral** mostra o dia civil de São Paulo. **Valor registrado** soma os pedidos finalizados e **Valor dos cancelados** soma os pedidos cancelados. Pedidos cancelados entram na contagem de pedidos recebidos e no contador de cancelamentos. As unidades e o ranking consideram os pedidos em preparação e finalizados. **Últimas 24 horas** conta os pedidos recebidos na janela móvel. O painel atual oferece o indicador do dia civil e o da janela móvel. Consulte o relatório de retenção para o histórico persistido.

A central **Pedidos** abre em **Em preparação**. O histórico do cliente segue a janela de 24 horas e a validade da sessão. A central da equipe e a fila de impressão incluem também pedidos ainda em preparação. Trabalhos de impressão sem pedido, como testes, expiram 24 horas após a própria criação. O painel calcula a janela no servidor e exibe os horários de São Paulo.

Os pedidos resolvidos saem da visualização após a janela. O banco conserva os pedidos, itens, adicionais, eventos e registros de impressão. A manutenção trata sessões vencidas e libera a numeração visual de pedidos resolvidos fora da janela.

A numeração visível circula de **01 a 99** e usa apenas números livres. Com os 99 ocupados, os pedidos recebem números a partir de **100**. Um número pode voltar a ser usado após a liberação da numeração do pedido anterior pela manutenção. O banco mantém uma sequência interna contínua.

Na aba **Em preparação**, use os atalhos ao lado de **Ver pedido** para finalizar ou cancelar com confirmação. Em **Configurações → Pedidos**, o temporizador opcional finaliza pedidos que ainda estiverem em preparação quando atingirem o prazo definido. O prazo conta do envio, inclusive para pedidos que já estavam em preparação. O Worker verifica os prazos pelo Cron. Na edição local, o processo com reserva ativa verifica os prazos aproximadamente uma vez por minuto e registra a finalização no histórico do pedido.

A URL raiz permite consultar o cardápio. Use o QR de uma mesa ativa para fazer pedidos ou consultar histórico e avisos. O histórico do cliente depende da mesa e da sessão do navegador. A pausa no recebimento mantém o acompanhamento para a mesa validada enquanto a API operacional estiver acessível.

As artes conceituais foram usadas na composição do cardápio. Fotos e associações de produtos que exigem confirmação estão registradas no [inventário de imagens](imagens.md). A receita do **Açaí Zero Açúcar** inclui mel. As opções de sabor de algumas taças e as combinações da frase original do Creme de Açaí continuam dependendo do proprietário.

## Backup e recuperação local

Execute `npm run backup` dentro de `cardapio`. O comando cria uma pasta nova em `backups/` com uma cópia consistente do SQLite, os objetos referenciados e um manifesto SHA-256. Copie a pasta concluída para outro dispositivo protegido. O banco contém hashes de acesso, tokens de QR, observações e histórico operacional. As cópias devem ter acesso restrito.

Para testar uma restauração:

```powershell
npm run restaurar -- "backups/PASTA-DO-BACKUP" ".creme-recuperado"
$env:CREME_DATA_DIR = (Resolve-Path ".creme-recuperado").Path
$env:CREME_PORT = "8790"
npm start
```

A restauração verifica checksums, integridade e vínculos das imagens e exige um diretório novo. Ela encerra as sessões restauradas, revoga o servidor operacional, desativa credenciais antigas de agentes e coloca trabalhos potencialmente já emitidos em conferência. Revise as comandas em papel antes de emitir novas vias. Para recuperar uma instalação local, encerre a API antiga, aponte `CREME_DATA_DIR` para a pasta validada e inicie a API. Faça novo pareamento do processo operacional. A transferência entre máquinas na instalação central usa o painel e mantém o mesmo D1. Preserve a cópia anterior até concluir a conferência.

A configuração local do agente e sua credencial DPAPI ficam no computador de impressão. Após restauração, cadastre ou faça rotação de uma credencial de estação. Para recuperar o acesso do proprietário no servidor local, execute `npm run owner -- SEU_USUARIO` no mesmo diretório de dados e digite uma nova senha. As sessões desse usuário são revogadas.

## Se a operação ficar indisponível

O site mantém a consulta do catálogo pelo Worker e pelo D1. Se a API também falhar, o site serve o catálogo e as imagens incluídos no último build publicado. Na implantação Cloudflare, a Epson desligada deixa comandas pendentes e a loja continua recebendo pedidos. Na edição local com lease, o encerramento abrupto deixa a reserva vigente pelo tempo restante, até 60 segundos na configuração padrão. Depois do vencimento, a API local com lease rejeita novos pedidos. Se o Worker ficar indisponível durante um envio, confira o resultado na fila e no papel antes de reimprimir.

Para trocar a estação Epson, configure sua credencial e a mesma origem pública. Na edição com lease, use **Transferir servidor** para substituir a máquina operacional e pareie a máquina de destino. O mesmo domínio e os tokens preservados mantêm as artes válidas. [Guia de publicação e transferência](release.md)

## Implantação e custo

O projeto pode executar na infraestrutura local. O caminho de produção usa Worker, D1 e Static Assets no mesmo domínio. O R2 Standard atende as fotos enviadas quando habilitado. Veja [CLOUDFLARE_DEPLOY.md](../../CLOUDFLARE_DEPLOY.md). A ativação requer uma conta, os IDs de recursos e a definição da URL HTTPS utilizada nos QRs. A configuração de implantação e a migração do catálogo acompanham o código da API.

Em 22/11/2026 a documentação do plano Workers Free informava 100 mil requisições por dia e 10 ms de CPU por invocação. O D1 Free informava 5 milhões de linhas lidas e 100 mil escritas por dia, com até 500 MB por banco. Consulte os painéis de uso de Workers e D1 durante o piloto. Os filtros de período, os índices e os intervalos de consulta reduzem leituras repetidas. [Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Preços do D1](https://developers.cloudflare.com/d1/platform/pricing/) · [Limites do D1](https://developers.cloudflare.com/d1/platform/limits/)

O R2 Standard inclui uma faixa mensal de 10 GB-mês, 1 milhão de operações classe A e 10 milhões classe B. Excedentes podem gerar cobrança. Antes da ativação, revise os limites, as condições de habilitação do R2 e a quantidade de acessos e uploads esperada para a loja. O funcionamento em uma faixa gratuita depende do volume real e das condições do provedor. [R2](https://developers.cloudflare.com/r2/pricing/)

O D1 Free informa uma janela de Time Travel de sete dias. Para recuperação fora dessa janela ou em outra infraestrutura, exporte o D1 e mantenha uma cópia dos objetos R2 referenciados. Uma restauração da base deve preceder a revisão da fila com o agente desligado para evitar a emissão automática de comandas antigas. [Backup do D1](https://developers.cloudflare.com/d1/reference/time-travel/) · [Exportação e importação](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

