# Epson e estação de produção

## O que a foto permite identificar

A foto mostra uma impressora térmica Epson na loja. A etiqueta de modelo, as portas, a largura da bobina e os comandos suportados precisam ser verificados no equipamento. O sistema inicia com **Simulador**. Esse modo grava a comanda em um arquivo de texto e registra o resultado como **Simulação concluída**.

## Identificação e teste de bancada

1. Fotografe a etiqueta inferior ou traseira e anote o modelo completo e a variante de interface. Verifique se a conexão instalada é USB ou Ethernet.
2. Confirme a versão do Windows, o driver específico do modelo, a largura de papel e a presença de guilhotina. Registre o nome exato da fila no Windows ou o endereço local da impressora.
3. Faça o autoteste conforme o manual do modelo. Consulte a tabela ESC/POS desse modelo para confirmar conjunto de caracteres, índice da tabela, corte e impressão de bitmap. Um modelo com ePOS requer confirmação específica antes da integração por SDK. [Referência técnica Epson](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/esc_lt.html)
4. No painel, abra **Impressão**, mantenha o modo **Simulador** e emita uma credencial de estação. Copie o segredo no momento da emissão.
5. Envie um teste e uma comanda de exemplo. Verifique nome da mesa, número do pedido, quantidade, tamanho, opções, observações, hora de São Paulo e total.
6. Para ativar hardware, configure a mesma fila ou o mesmo IP, porta e largura no painel e no arquivo local. Execute **Testar conexão** e **Imprimir teste**. Confira presencialmente “Ç Ã Á É Í Ó Ú”, o símbolo de real, margem útil, avanço de papel, vias e corte.
7. Faça um pedido de bancada, confira o papel, desconecte o agente e verifique a recuperação da fila. Registre quem conferiu o equipamento e as configurações aprovadas.

## Iniciar o simulador

A impressora lógica de produção atende cada pedido gravado pelo backend. Na Cloudflare, o Worker grava pedidos e comandas com a Epson ligada ou desligada. A estação recupera os trabalhos pendentes quando volta a conectar. Quando a API estiver inacessível, a estação retoma trabalhos e confirmações ao reconectar conforme o estado de cada tentativa. Em **Impressão**, crie uma credencial de agente. Na pasta do projeto, copie `print-agent/agent.example.json` para um arquivo de configuração da estação. O campo `backend` recebe a origem HTTPS publicada, ou `http://127.0.0.1:8787` no computador que executa o servidor local.

Para uso continuado no Windows, execute na conta que tem acesso à fila instalada:

```powershell
.\print-agent\instalar-windows.ps1
```

O instalador cria a configuração em `%LOCALAPPDATA%\CremeMel\PrintAgent\agent.json`, solicita o segredo com entrada oculta e guarda a credencial cifrada pelo Windows para aquela conta. Registra a tarefa **CremeMelPrintAgent** no logon e inicia a estação. A conta precisa permanecer conectada ao Windows e o computador precisa estar ligado. Em instalações que exigem scripts assinados, use a política de assinatura da organização. A instalação da tarefa é uma ação explícita do operador.

Para uma execução supervisionada usando a credencial protegida:

```powershell
node print-agent/agent.ts --config "$env:LOCALAPPDATA\CremeMel\PrintAgent\agent.json" --once
```

O modo contínuo usa o mesmo comando sem `--once`. Em testes automatizados é possível injetar `CREME_AGENT_TOKEN` somente no ambiente do processo. A API aceita HTTPS e permite HTTP em loopback. O diretório de estado é relativo ao arquivo de configuração. Proteja-o com as permissões de acesso da conta da estação.

## Adaptadores físicos

**Rede ESC/POS.** Preencha `physical` no arquivo da estação com os valores efetivamente homologados. O exemplo abaixo descreve a forma dos campos e usa um endereço privado ilustrativo.

```json
{
  "backend": "http://127.0.0.1:8787",
  "pollSeconds": 12,
  "stateDirectory": "./estado-impressao",
  "physical": {
    "mode": "network",
    "verifiedModel": "MODELO CONFIRMADO NA ETIQUETA",
    "host": "192.168.1.50",
    "port": 9100,
    "paperWidth": 80,
    "allowCut": false,
    "printLogo": false,
    "codePage": "ascii"
  }
}
```

O modo ASCII translitera acentos de forma previsível. Para preservar os acentos, selecione `cp850`, `cp860` ou `cp858` e informe `codeTable` conforme o manual e o autoteste. O agente só envia o comando de corte quando a estação o autoriza e o painel o solicita. O logo em bitmap é opcional. Confira a compatibilidade do modelo antes de habilitá-lo. A transmissão utiliza uma conexão TCP de saída na rede da loja. [Comandos ESC/POS da Epson](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/)

**Driver do Windows.** Use `"mode": "windows"`, informe `"queueName"` exatamente como aparece no Windows, o modelo confirmado e a largura do papel. O agente desenha a comanda em Unicode com a API de impressão e usa o spooler. Configure corte, margens e alimentação no perfil do driver utilizado. A opção de corte da estação representa a autorização para usar esse perfil. Fontes, avanço e corte devem ser conferidos na página de teste da fila. [PrintDocument da Microsoft](https://learn.microsoft.com/dotnet/api/system.drawing.printing.printdocument)

## Estados, falhas e reimpressão

| Painel | Procedimento |
| --- | --- |
| Pendente | O pedido já está salvo. Confira se a estação exibe comunicação recente. |
| Reservado | Um agente obteve a reserva temporária. Se a reserva expirar antes do envio, a fila pode redistribuí-la. |
| Enviando | A tentativa foi iniciada e recebeu um identificador. |
| Enviado ao dispositivo | O socket ou driver aceitou o envio. Confira fisicamente quando a saída for duvidosa. |
| Simulação concluída | O texto está em `estado-impressao/simulacoes/<trabalho>.txt`. |
| Falhou | Confira conexão, fila, configuração e papel. O motivo fica nos detalhes. |
| Resultado incerto | Consulte a fila do Windows, confira o papel e o número do pedido com a produção. Só então decida se precisa de outra via. |

Se a rede cair após o envio, a estação repete a comunicação do resultado. Uma tentativa interrompida entre a saída física e a confirmação fica para conferência. A reimpressão autorizada gera outro trabalho, exige um motivo e imprime o rótulo **REIMPRESSÃO**.

O indicador de agente cobre a comunicação com o backend. A detecção de falta de papel depende da telemetria suportada pelo equipamento. Os adaptadores entregues registram aceitação pelo driver ou socket. A confirmação de emissão em papel e a leitura de sensores dependem de homologação específica.

## Manutenção

Ajuste a sincronização no painel. O agente aplica o intervalo recebido no heartbeat, espera mais entre tentativas após falhas e preserva confirmações pendentes em disco. Consulte `estado-impressao/agent.log`, `conferencia/` e o histórico do painel. Os logs do agente trazem IDs e estados; os arquivos simulados contêm a comanda e devem seguir a política de retenção da loja.

Para trocar a credencial, faça a rotação em **Impressão**, execute `print-agent/credential.ps1` na conta da estação e reinicie a tarefa. Para desativá-la, revogue a credencial no painel e interrompa a tarefa no Agendador do Windows. A tarefa e os drivers devem ser instalados somente no computador escolhido para a produção.

