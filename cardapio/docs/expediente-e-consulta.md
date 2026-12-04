# Modo consulta e expediente

Em **Configurações → Geral**, use **Pedidos pelo QR Code** para controlar as compras. Logo abaixo estão os dois avisos do modo consulta, com prévia em tempo real. **Limpar mensagem** apaga os campos da opção escolhida. **Restaurar mensagem padrão** preenche os campos novamente. Clique em **Salvar mensagem** para aplicar ao cardápio o que está na prévia.

Em **Horários de funcionamento**, configure domingo a sábado e clique em **Salvar horários**. Os horários seguem o fuso de São Paulo. A abertura é inclusiva e o fechamento é exclusivo. Cada dia tem um período que termina no mesmo dia. **Copiar horário** aplica o período do dia escolhido aos demais dias no formulário. O horário anterior em texto livre permanece disponível como informação. Até salvar a primeira programação, vale a disponibilidade anterior.

O cardápio consulta a mesma regra aplicada pela API de pedidos. O desligamento manual tem prioridade sobre a programação. O modo consulta oculta **Carrinho** e controles de compra. **Meus pedidos** e os avisos das mesas continuam disponíveis para acompanhamento. Pesquisa, produtos, preços e detalhes continuam acessíveis. O painel mantém pedidos recebidos e a fila de comandas. O carrinho volta quando a loja reabre, sujeito à disponibilidade e ao preço atuais. A API retorna HTTP 409 com `ORDERING_DISABLED` para novos envios fora do expediente ou com o QR desligado.

## Arquivos da atualização

| Área | Arquivos |
| --- | --- |
| Disponibilidade e persistência | `server/availability.mjs`, `server/common.mjs`, `server/api.mjs`, `server/orders.mjs` |
| Cardápio | `src/App.tsx`, `src/components/Layout.tsx`, `src/components/ConsultationNotice.tsx`, `src/styles/customer.css`, `src/domain/notice-defaults.json` |
| Administração | `src/admin/Settings.tsx`, `src/admin/BusinessSettings.tsx`, `src/admin/types.ts`, `src/admin/admin.css` |
| Homologação | `server/tests/availability.test.mjs`, `server/tests/guest.test.mjs`, `tests/operacao/expediente.spec.ts`, `tests/operacao/historico.spec.ts`, `playwright.config.ts` |

A programação e as mensagens usam novos campos no JSON de configurações existente. A atualização dispensa migração de esquema. Para carregar o código atualizado, reinicie o sistema local pelo **Abrir sistema.cmd**. Para reproduzir os testes, execute `npm test` e `npm run test:e2e` na pasta `cardapio`. No Windows com Chrome instalado, defina `PLAYWRIGHT_CHANNEL=chrome` antes da suíte de navegador.

## Evidências e resultados

| Cenário | Resultado |
| --- | --- |
| Build, regressão e compatibilidade local | PASS · Build de produção e HTML offline, 13 testes Vitest, 21 testes Node, 24 testes Playwright e smoke do Worker com D1/R2 locais. |
| Consulta, categorias e responsividade | PASS · Os controles somem no modo consulta. A seleção acompanha os cinco atalhos e só Açaí permanece destacado após selecioná-lo. Revisão em desktop, tablet e celulares de 320, 360, 390 e 430 px. |
| Avisos e configuração semanal | PASS · Prévia durante a edição, salvamento, limpeza persistente após recarregar, restauração de padrão, validação de intervalo e persistência por dia. Painel verificado a 320 px. |
| Regras e integridade no servidor | PASS · Abertura e fechamento exatos, domingo, segunda, virada de dia, prioridade manual e bloqueio em uma transição. A API devolveu HTTP 409, código `ORDERING_DISABLED`, e a contagem de pedidos e comandas permaneceu igual. |
| Epson em papel e ambiente da loja | SKIP · Operação validada com dados isolados e comanda simulada. |

- [Mobile com pedidos disponíveis](visual/expediente/mobile-disponivel.png) · [Mobile com QR desligado](visual/expediente/mobile-desativado.png) · [Mobile fora do expediente](visual/expediente/mobile-fora-expediente.png)
- [Aviso ampliado](visual/expediente/aviso-premium.png) · [Açaí selecionado](visual/expediente/mobile-categoria-acai.png)
- [Configuração dos avisos e prévias](visual/expediente/admin-mensagens.png) · [Horários de domingo a sábado](visual/expediente/admin-semana.png) · [Horários a 320 px](visual/expediente/admin-semana-mobile.png)
