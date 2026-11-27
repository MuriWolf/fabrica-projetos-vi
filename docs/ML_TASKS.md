# Tasks — integração de remanejamento por ML

## Escopo e referência

Integração do front-end Nuxt com a API ASP.NET do repositório `KaikeRenan/FabricaProjetosAgeisVI`, commit `524a48239a0c9c3060da781a532610c293a4c11a`. Os contratos de remanejamento são iguais aos do arquivo `FabricaProjetosAgeisVI-integrado.zip`; autenticação, CORS, Compose e movimentações evoluíram. Base do front-end: commit `b51e9ca0aed89a4c5758dfcf8f7eb1af023e633c` do repositório `MuriWolf/fabrica-projetos-vi`. Branch de revisão: `feat/ml-redistribution`.

As tasks **FE-ML-01 a FE-ML-12 estão implementadas para revisão** nesta alteração. A rodada de integração acrescenta a composição e o teste HTTP real. Seus critérios de aceite são também o roteiro de homologação; o resultado efetivamente executado está em [ML_REVIEW.md](ML_REVIEW.md). O backlog BE-ML abaixo identifica os itens já atendidos e os que continuam pendentes.

O navegador usa a sessão JWT existente para chamar `/api/redistribution`. A API .NET chama o serviço de ML, persiste sugestões e decide a transferência de estoque. A chave `X-Api-Key` pertence à comunicação entre servidores e não vai para variáveis públicas do Nuxt.

| Task | Entrega | Dependências |
|---|---|---|
| FE-ML-01 | Contratos, enums e validação | Contratos da API fornecida |
| FE-ML-02 | Adaptador HTTP autenticado | FE-ML-01 |
| FE-ML-03 | Navegação e layout de remanejamento | FE-ML-01 |
| FE-ML-04 | Listagem, filtros e identificação de entidades | FE-ML-02, FE-ML-03 |
| FE-ML-05 | Geração de sugestões parametrizada | FE-ML-01, FE-ML-02, FE-ML-03 |
| FE-ML-06 | Execução, avisos e metadados do modelo | FE-ML-02, FE-ML-04 |
| FE-ML-07 | Aceite com execução da transferência | FE-ML-04, FE-ML-06 |
| FE-ML-08 | Recusa justificada | FE-ML-04 |
| FE-ML-09 | Recuperação de erros e concorrência | FE-ML-05, FE-ML-07, FE-ML-08 |
| FE-ML-10 | Demonstração, compatibilidade e testes | FE-ML-01 a FE-ML-09 |
| FE-ML-11 | Composição local front + API + ML | Contrato do Compose atual |
| FE-ML-12 | Teste HTTP integrado com saldos e movimentos | FE-ML-11, banco descartável e modelo treinado |

## FE-ML-01 — Tipar o contrato e validar entradas

**Arquivos:** `app/types/redistribution.ts`, `app/utils/redistribution.ts`.

Representar execução, sugestão, modelo, parâmetros e localização. A API usa JSON camelCase e serializa enums numéricos; aceitar também os nomes textuais para compatibilidade. Enum desconhecido deve ficar sem classificação e não habilitar uma decisão.

| Enum | Valores da API |
|---|---|
| Situação da sugestão | `0 Pending`, `1 Accepted`, `2 Rejected`, `3 Superseded` |
| Situação da execução | `0 Succeeded`, `1 Failed` |
| Tipo de localização | `0 Pharmacy`, `1 HealthUnit` |

**Exemplo:** `status: 0, fromLocationKind: 0, toLocationKind: 1` significa sugestão pendente de farmácia para unidade de saúde. `status: 99` não pode se converter silenciosamente em pendente.

**Critérios de aceite:**

- Data opcional `asOf` em `AAAA-MM-DD`, com validade de calendário; `2026-02-30` é recusada.
- Campos vazios são omitidos; zero é preservado quando permitido. Não transformar campo vazio em `0`.
- Limites iguais ao DTO: `leadTimeDays` inteiro 0–30; `minShelfLifeDays` inteiro 0–365; `minTransferQty` inteiro 1–100000; `donorDemandZ` e `receiverDemandZ` 0–3; `maxDistanceKm` 0,1–100000.
- Quantidades, GUIDs e estados inválidos não podem habilitar aceite.
- A validação do navegador complementa a validação da API.

## FE-ML-02 — Consumir a API pelo transporte existente

**Arquivos:** `app/services/redistribution.ts`, `app/composables/useRedistribution.ts`; reutiliza `app/composables/useApi.ts`.

O serviço recebe um transporte injetável para permitir testes de contrato sem Nuxt ou banco. O composable usa `useApi()` em modo real e um adaptador separado em modo demonstração.

| Operação | Requisição |
|---|---|
| Listar sugestões | `GET /api/redistribution/suggestions?take=500&status=0` |
| Consultar execução | `GET /api/redistribution/runs/{id}` |
| Gerar sugestões | `POST /api/redistribution/runs` |
| Aceitar | `POST /api/redistribution/suggestions/{id}/accept` |
| Recusar | `POST /api/redistribution/suggestions/{id}/reject` |
| Consultar modelo | `GET /api/redistribution/model` |

**Critérios de aceite:** Bearer da sessão é reaproveitado; `401` segue o tratamento central existente; nenhum segredo ML é entregue ao navegador. POSTs usam `retry: 0`. Limites de espera definidos: leituras 30 s, decisões 45 s e geração 180 s. O limite do cliente não altera o timeout configurado no servidor .NET.

**Exemplo verificável:** com transporte falso, `rejectSuggestion(id, '  Sem transporte disponível  ')` emite exatamente um POST contendo `{ "reason": "Sem transporte disponível" }`.

## FE-ML-03 — Adicionar navegação e tela no padrão atual

**Arquivos:** `app/components/AppSidebar.vue`, `app/pages/redistribution/index.vue`.

Adicionar **Remanejamento ML** no menu desktop e mobile, com rota `/redistribution` protegida pelo middleware existente. Reutilizar layout `protected`, cards, tipografia, botões, badges, ícones, modais, tabelas e espaçamentos das telas de estoque/alertas.

**Critérios de aceite:**

- O link funciona após login e destaca a rota ativa nos dois tamanhos de tela.
- A página tem um único ponto de montagem; o layout não duplica o `<slot />` entre desktop e mobile.
- Carregamento, vazio, falha e dados são estados identificáveis.
- Campos e botões têm rótulos acessíveis; ações e filtros continuam utilizáveis no mobile.
- Não exigir `Admin`/`Manager`: o controller fornecido requer somente autenticação.

## FE-ML-04 — Listar e revisar sugestões

**Arquivos:** `app/pages/redistribution/index.vue`, `app/composables/useRedistribution.ts`, `app/services/redistribution.ts`.

Exibir medicamento, lote, origem, destino, quantidade, validade, dias até vencer e situação. Buscar nomes nos catálogos de medicamentos, lotes e unidades sem depender de `useStock.loadAll()`, que também consulta recursos não relacionados.

**Exemplo:** Omeprazol 20 mg, lote `L2607-6497`, 120 caixas (unidade do catálogo), origem `Farmácia · 1a6344ff…`, destino `UBS Lácio (mock)`, validade 19/11/2026. É uma fixture visual; não representa uma previsão executada.

**Critérios de aceite:**

- Busca textual e situação filtram a listagem; limpar filtros restaura a visão.
- Filtro por situação é enviado ao servidor para evitar filtrar somente os primeiros registros de todos os estados.
- Nomes ausentes usam tipo e ID como fallback. Farmácias não têm endpoint de catálogo nesta API.
- Datas de validade são exibidas sem mudança de dia por fuso horário.
- Paginação é local sobre o conjunto recebido; ao receber 500 registros, informar que a resposta pode estar limitada. Não alegar total global.
- `distanceKm: null` é exibido como distância indisponível, e não `0 km`.

## FE-ML-05 — Gerar sugestões com confirmação e parâmetros

**Arquivos:** `app/pages/redistribution/index.vue`, `app/components/redistribution/RunModal.vue`, `app/utils/redistribution.ts`, `app/services/redistribution.ts`.

Apresentar formulário de parâmetros opcionais e confirmar que a nova execução substitui **todas** as sugestões anteriores ainda pendentes. O endpoint é síncrono: aguardar sua resposta, sem inventar fila/job ou fazer polling de uma rota inexistente.

**Exemplo de corpo enviado:**

```json
{
  "asOf": "2026-10-26",
  "leadTimeDays": 2,
  "minShelfLifeDays": 7,
  "minTransferQty": 10,
  "donorDemandZ": 0.5,
  "receiverDemandZ": 0,
  "maxDistanceKm": 30
}
```

**Critérios de aceite:** botão bloqueado durante a operação; zero em `receiverDemandZ` preservado; campos vazios omitidos; sucesso exibe nova execução, limpa busca/situação anteriores e atualiza sugestões; `409` não causa repetição automática. A distância máxima só é efetiva quando o ML possui coordenadas, conforme seu contrato.

## FE-ML-06 — Explicar a execução e o modelo

**Arquivos:** `app/pages/redistribution/index.vue`, `app/composables/useRedistribution.ts`.

Exibir data de referência, horizonte, versão, tier, avisos e métricas retornadas. Possibilitar abrir a execução relacionada à sugestão pelo `runId`.

**Critérios de aceite:**

- `baseline` é apresentado como estimativa estatística e `lgbm` como modelo ML.
- `unitsAtRisk`, `unitsRescued` e `residualWasteUnits` aparecem como valores **estimados do plano**, não resultados já realizados.
- `alreadyExpiredBatches`, `noForecastPairs` e `warnings` não ficam ocultos.
- `coverageQ90`, quando existente, é métrica de cobertura do modelo; não é confiança individual da sugestão.
- Erro ao carregar o modelo não elimina sugestões persistidas que foram carregadas com sucesso.
- Não existe `GET /runs` para histórico completo; a UI consulta execuções por ID existente.

## FE-ML-07 — Aceitar e executar remanejamento

**Arquivos:** `app/pages/redistribution/index.vue`, `app/components/redistribution/SuggestionModal.vue`, `app/composables/useRedistribution.ts`.

Antes do POST, confirmar medicamento/lote, quantidade, origem e destino e deixar claro que aceitar executa uma transferência. A API é responsável pela transação e pelos movimentos de estoque; o navegador não cria uma segunda transferência.

**Exemplo:** aceitar 120 unidades de uma sugestão pendente. O backend reduz a origem em 120, aumenta o destino em 120 e registra `TransferOut`/`TransferIn`. A resposta passa a `status: 1` e informa `decidedAt`/`decidedBy`.

**Critérios de aceite:** uma requisição por confirmação, ações indisponíveis após decisão, retorno da API determina o estado exibido, falha de atualização secundária não apaga um aceite confirmado. Homologar saldos e os dois movimentos no ambiente integrado; o modo demonstração não simula o banco operacional nem altera os mocks de estoque existentes.

## FE-ML-08 — Recusar com justificativa

**Arquivos:** `app/pages/redistribution/index.vue`, `app/components/redistribution/SuggestionModal.vue`, `app/utils/redistribution.ts`, `app/composables/useRedistribution.ts`.

Exigir motivo com **3–500 caracteres depois de remover espaços nas extremidades**. Enviar somente `reason` para a rota de recusa e exibir motivo/autor/data retornados.

```json
{ "reason": "Transporte indisponível para essa rota nesta semana." }
```

**Critérios de aceite:** motivo vazio ou só espaços bloqueado; 2 caracteres bloqueados; 500 aceitos e 501 recusados; sucesso muda para `Rejected`; erro mantém texto digitado para correção. Não enviar a recusa duas vezes por duplo clique.

## FE-ML-09 — Tratar falhas, concorrência e resultado incerto

**Arquivos:** `app/utils/redistribution.ts`, `app/composables/useRedistribution.ts`, `app/pages/redistribution/index.vue`.

| Cenário | Comportamento esperado |
|---|---|
| `400` | Informar validação e permitir corrigir formulário |
| `401` | Limpar sessão e voltar ao login pelo fluxo existente |
| `403` | Informar falta de permissão, sem alterar estado local |
| `404` | Informar recurso não encontrado e permitir atualizar |
| `409` | Comunicar mudança de estado/estoque ou geração concorrente; atualizar dados |
| `503` | Indicar indisponibilidade do serviço; preservar resultados persistidos |
| Timeout, rede ou falha sem resposta conclusiva em POST | Informar que o resultado precisa ser conferido; bloquear novas mutações até uma reconciliação global bem-sucedida pelo botão Atualizar |

**Exemplo de aceite:** duas sessões abrem a mesma sugestão. A primeira aceita; a segunda recebe `409`, atualiza e passa a exibir “Aceita”, sem criar nova movimentação.

**Critérios de aceite:** não transformar ausência de resposta em certeza de falha; não apresentar sucesso antes da resposta; não usar retry automático nas operações que alteram estado; respostas antigas de filtros não sobrescrevem a seleção mais recente. Uma consulta filtrada não desbloqueia operações após resultado incerto, porque pode ocultar a execução cuja resposta foi perdida. Trocar de sessão descarta respostas da conta anterior.

## FE-ML-10 — Demonstração, compatibilidade e testes

**Arquivos:** `app/mocks/redistribution.ts`, `app/utils/stockMovements.ts`, `app/composables/useStock.ts`, `app/pages/movements/index.vue`, trechos de datas de `app/pages/index.vue`, `tests/`, `.env.example`, `README.md`.

Criar cenários reproduzíveis na data **26/10/2026**, com identificação visível de demonstração. O estado fica na sessão do front-end, sem chamar API real. Aceitar/recusar muda a fixture; gerar uma nova execução substitui pendentes. Recarregar completamente a aplicação reinicia o cenário.

**Exemplos concretos de verificação:**

- A primeira execução contém 120, 48 e 24 unidades de Omeprazol; `minTransferQty: 100` deixa apenas a sugestão de 120.
- Geração com restrição de validade que exclua todos os exemplos mostra resultado vazio.
- `GET /api/stockMovements` tanto em array quanto em `{ "items": [...] }` preserva `TransferIn` e `TransferOut`.
- Movimento sem `occurredAt` mostra “—”; não recebe a data de carregamento. O dashboard ordena movimentos sem data depois dos datados.
- Testes de contrato verificam rotas, métodos, body, ausência de retry e erros de domínio; testes do mock verificam estados e substituição de pendentes.

**Critérios de aceite:** `npm test`, `npm run typecheck` e `npm run build` passam; revisão desktop/mobile e homologação real têm evidência registrada separadamente em `ML_REVIEW.md`.

## FE-ML-11 — Executar a versão revisada na composição correta

**Arquivos:** `integration/compose.ml-review.yml`, `integration/README.md`, `.env.example`.

Construir o front-end deste checkout por um contexto explícito, ativar ML e job de treino e configurar navegador/SSR/proxy para o mesmo backend. Exemplo dentro da rede Docker: URL pública `/`, URL interna e destino do proxy `http://api:8080`.

**Critérios de aceite:** o modo mock fica desativado; a configuração não baixa silenciosamente uma `main` sem a feature; migrações/seed precedem o treinamento; a disponibilidade funcional é conferida por `/api/redistribution/model` com JWT, pois `/health` do ML pode responder mesmo sem modelo registrado.

## FE-ML-12 — Exercitar o fluxo HTTP real

**Arquivos:** `scripts/integration-ml.mjs`, `tests/api-transport.test.ts`, `integration/README.md`.

Executar os fontes reais de autenticação/transporte e do serviço de remanejamento contra a origem Nuxt e a API/ML reais, em base explicitamente descartável. Credenciais e endereços vêm de variáveis de ambiente. O relatório identifica a origem testada, as rotas e os status HTTP; não registra senhas, tokens ou headers de autenticação.

**Exemplo verificável:** autenticar, gerar uma análise real, aceitar uma sugestão e comparar saldos antes/depois; a origem diminui exatamente a quantidade aceita, o destino aumenta na mesma quantidade e surgem dois movimentos correlacionados. Recusar outra sugestão deve preservar os saldos. Repetir uma decisão deve retornar `409` sem duplicar movimentações.

**Critérios de aceite:** respostas reais das seis rotas e dos catálogos; JWT encaminhado pelo proxy; `401` sem sessão; modo mock detectado e recusado pelo script; transferência e recusa comprovadas; nenhuma sugestão é fabricada para fazer o teste passar. O resultado da execução e as versões testadas devem acompanhar a entrega.

**Resultado em 26/11/2026:** aprovado no build de produção Nuxt + .NET 9 + ML + PostgreSQL 17.12; última execução com 9 sugestões reais, transferência de 26 unidades de Hidroclorotiazida (origem 229→203; destino 0→26), recusa sem alteração de saldo e repetição bloqueada com `409`. Evidência em `integration/INTEGRATION_RESULT.json`. A composição Docker/PostgreSQL 16 e a revisão visual devem ser conferidas no ambiente da equipe.

## Backlog da API — situação após conferir o repositório atual

| Task | Prioridade / responsável sugerido | Entrega e exemplo concreto | Estado / limite atual |
|---|---|---|---|
| BE-ML-01 | P1 — backend | Expor nome/tipo de origem e destino no DTO, ou catálogo de farmácias; ex.: `fromLocationName: "Farmácia Central"` | O DTO atual só contém GUIDs e não há controller de farmácias |
| BE-ML-02 | P1 — backend | Paginação real de sugestões e listagem de execuções; ex.: `items`, `totalItems`, `page` ou cursor | `take` é limitado a 500 e não existe `GET /runs` |
| BE-ML-03 | Decisão de produto/backend | Definir se remanejamento deve restringir perfis | O backend atual já retorna role; o controller de remanejamento autoriza qualquer usuário autenticado, política respeitada pela tela |
| BE-ML-04 | Implementado e validado por HTTP/banco | Preencher o mesmo `transferId` e `occurredAt` nos dois movimentos do aceite ML | O patch complementar preenche o par no repositório transacional; o teste confirmou os valores persistidos |
| BE-ML-05 | P1 antes de múltiplas instâncias — backend | Lock distribuído para geração e proteção contra criação concorrente de estoque no destino | O bloqueio de geração atual é um `SemaphoreSlim` local ao processo; validar concorrência de mais de uma instância |
| BE-ML-06 | Atendido pela composição e suíte; validação por ambiente | Usar override, mesma base/modelo e teste HTTP FE-ML-12 | O resultado desta rodada está documentado; o ambiente de implantação da equipe deve executar a mesma verificação |
| BE-ML-07 | P1 — backend/produto | Revalidar validade e prazos na data do aceite; ex.: uma sugestão gerada antes do vencimento deve ser reavaliada se o lote vencer antes da confirmação | O aceite atual revalida estado e saldo, mas não a validade atual; a data histórica da análise não é a data da decisão |
| BE-ML-08 | P2 — backend | Oferecer idempotência e consulta direta de resultado por operação/sugestão; ex.: identificador de requisição que permita confirmar um POST cuja resposta se perdeu | Hoje o front bloqueia e reconcilia por leitura global, limitada a 500; não há garantia de recuperação individual de toda operação incerta |

Como reforço de BE-ML-08, validar também a recusa no servidor **depois de `Trim()`**: o DTO valida o tamanho antes de aparar, enquanto o front já bloqueia um motivo como `" x "`.

## Fontes do contrato

Na API fornecida: `mvp/Controllers/RedistributionController.cs`, `mvp/DTOs/Redistribution/`, `mvp/Enums/`, `mvp/Services/RedistributionService.cs`, `mvp/Repositories/RedistributionRepository.cs`, `mvp/DTOs/StockMovement/StockMovementResponseDTO.cs`, `mvp/Config/MlServiceSettings.cs`, `ml/src/redistml/config.py`, `ml/src/redistml/schemas.py`, `docs/MOCK_DATA.md`.

No front-end original: `app/composables/useApi.ts`, `app/composables/useAuth.ts`, `app/utils/api.ts`, `server/api/[...path].ts`, `app/pages/alerts/index.vue`, `app/pages/movements/index.vue`, `app/layouts/protected.vue`, `app/components/AppSidebar.vue`.
