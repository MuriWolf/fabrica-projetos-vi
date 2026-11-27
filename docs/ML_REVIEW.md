# Revisão — remanejamento por ML

## O que esta alteração entrega

Nova tela autenticada `/redistribution`, acessível como **Remanejamento ML**, integrada aos seis endpoints de remanejamento da API .NET fornecida. Inclui consulta e filtros de sugestões, detalhe da execução, parâmetros de geração, metadados do modelo, aceite com confirmação, recusa justificada e recuperação de erros. O visual reutiliza o layout `protected` e os componentes Nuxt UI já presentes no projeto.

A integração mantém o backend como responsável pelo estoque e pela comunicação com o ML. Aceitar uma sugestão executa a transferência no modo real; o front-end não posta movimentos adicionais.

Base do front-end: `MuriWolf/fabrica-projetos-vi`, commit `b51e9ca0aed89a4c5758dfcf8f7eb1af023e633c`. Branch de revisão: `feat/ml-redistribution`. Backend atual conferido: `KaikeRenan/FabricaProjetosAgeisVI`, commit `524a48239a0c9c3060da781a532610c293a4c11a`. Os seis contratos de remanejamento são iguais aos do anexo original. Esta revisão atualiza as diferenças de infraestrutura, autenticação e movimentações. Tasks detalhadas e critérios de aceite: [ML_TASKS.md](ML_TASKS.md).

## Arquivos a revisar

| Área | Arquivos | Atenção na revisão |
|---|---|---|
| Tela | `app/pages/redistribution/index.vue`, `app/components/redistribution/RunModal.vue`, `app/components/redistribution/SuggestionModal.vue` | Coerência visual, estados, confirmações, filtros e conteúdo dos modais |
| Navegação | `app/components/AppSidebar.vue` | Novo item; um único slot de conteúdo nos dois breakpoints |
| Estado e integração | `app/composables/useRedistribution.ts` | Carga independente, concorrência, decisões e recuperação |
| Contrato HTTP | `app/services/redistribution.ts` | Rotas, bodies, timeout e POST sem retry |
| Tipos/validação | `app/types/redistribution.ts`, `app/utils/redistribution.ts` | Enums, opcionais, limites, datas e mensagens de erro |
| Demonstração | `app/mocks/redistribution.ts` | Fixture identificada, data fixa, sem chamadas reais |
| Compatibilidade | `app/utils/stockMovements.ts`, `app/composables/useStock.ts` | Array/página e datas ausentes |
| Movimentações existentes | `app/pages/movements/index.vue`, `app/pages/index.vue` | “—” para data ausente e ordenação defensiva |
| Configuração e testes | `.env.example`, `README.md`, `tests/`, `package.json` | Proxy e comandos reproduzíveis |
| Composição integrada | `integration/compose.ml-review.yml`, `integration/README.md` | Checkout local, ordem de inicialização, treino e prontidão funcional |
| Verificação HTTP | `scripts/integration-ml.mjs`, `tests/api-transport.test.ts`, `integration/INTEGRATION_RESULT.json` | Fontes reais do cliente, proxy, JWT, saldos e correlação dos movimentos |

## Revisar sem a API — demonstração

Use Node 24, versão adotada pelo `Dockerfile` existente.

```bash
npm ci
cp .env.example .env
npm run dev
```

No `.env`, mantenha:

```dotenv
NUXT_PUBLIC_USE_MOCKS=true
```

Abra `http://localhost:3000`, entre com um usuário de teste já presente no projeto, como `aluno@ages.edu.br` / `123456`, e abra **Remanejamento ML**. Essas credenciais são exclusivas do modo mock; não são credenciais da API real.

### Cenário determinístico

A referência do cenário é **26/10/2026**, compatível com o cartão de dados anexado. O uso dessa data é intencional: o conjunto histórico não é um retrato do estoque na data atual.

| Informação | Exemplo da fixture |
|---|---|
| Medicamento | Omeprazol 20 mg |
| Lote | `L2607-6497` |
| Validade | 19/11/2026 |
| Destinos | UBS Lácio (mock), UBS Vila Nova (mock) |
| Quantidades sugeridas | 120, 48 e 24 caixas, unidade do catálogo |
| Modelo exibido | `demo-20261026-baseline` |
| Tier | `baseline` — estimativa estatística |

IDs e dados de catálogo foram derivados dos CSVs anexados. **Sugestões, quantidades e decisões são fixtures da interface, não a saída de um treinamento ou uma inferência executada nesta revisão.** A aceitação no modo demonstração não altera o estoque real nem os mocks das telas de estoque/movimentações. O estado da demonstração é reiniciado quando a aplicação é completamente recarregada.

### Roteiro visual e funcional

1. Verificar título, item ativo no menu, cards, lista e indicação de demonstração.
2. Buscar `Omeprazol`, alternar situação e limpar filtros.
3. Abrir detalhes de uma sugestão; conferir origem/destino, validade e execução relacionada.
4. Aceitar a sugestão de 120 unidades e confirmar que desaparece das pendentes e aparece como aceita.
5. Recusar outra sugestão: testar texto vazio, `ok` e `Transporte indisponível para essa rota`.
6. Gerar nova execução; ler a confirmação de substituição das pendentes e conferir o estado “Substituída” das anteriores ainda abertas.
7. Gerar com quantidade mínima 100: permanece somente a sugestão de 120 unidades.
8. Gerar com quantidade mínima 1000: conferir resultado sem sugestões.
9. Repetir em viewport mobile e desktop; verificar menu, tabela, modais, foco e botões sem sobreposição.
10. Visitar Estoque, Movimentações e Alertas para conferir regressões de navegação após a mudança para um único slot.

## Revisar com a API e o ML reais

### Configuração do front-end

```dotenv
NUXT_PUBLIC_USE_MOCKS=false
NUXT_PUBLIC_API_BASE_URL=/
NUXT_API_PROXY_TARGET=http://localhost:5080
NUXT_API_BASE_URL=http://localhost:5080
```

O navegador acessa o proxy `/api` no próprio Nuxt. O proxy encaminha verbo, corpo, query e Bearer JWT para a API .NET. O backend atual também configura CORS com origens permitidas; o proxy conserva uma única origem e separa o endereço público do endereço interno da rede Docker.

Em Docker, `localhost` é o próprio container. Se a API estiver no serviço `api` da mesma rede, use `http://api:8080` em `NUXT_API_PROXY_TARGET` e `NUXT_API_BASE_URL`. Configure ambos de forma coerente para que SSR e navegador consultem o mesmo backend.

O `docker-compose.yml` do **repositório atual** contém `db`, `migrate`, `seed`, `api`, `frontend`, `ml` e `ml-train`. Os profiles de front-end, ML e treino são distintos. O contexto padrão do front-end é a branch remota `main`; para revisar esta feature, use o contexto desta cópia local ou um commit que efetivamente contenha a alteração. O [override e roteiro](../integration/README.md) fornecem a configuração correspondente, com treino antes de verificar disponibilidade do modelo.

### Pré-requisitos do servidor

- API .NET iniciada com migrações aplicadas, incluindo as tabelas de remanejamento.
- PostgreSQL com medicamentos, lotes, locais e estoques coerentes com a fonte usada pelo ML.
- Serviço ML acessível a partir da API .NET.
- Configuração .NET `MlService__BaseUrl` e `MlService__ApiKey`; API key mantida exclusivamente no servidor.
- Usuário autenticado na API real. O backend atual pode criar Admin/Manager/Operator via `BootstrapUsers`; as credenciais vêm do ambiente configurado. Usuários mock do Nuxt não autenticam na API real.
- Para homologar o cenário anexado, usar uma base de demonstração isolada e `asOf: "2026-10-26"`.

O serviço `redistml serve-demo` possui dados próprios para demonstração do ML; seus IDs não devem ser assumidos como existentes no banco da API. Para aceitar sugestões de ponta a ponta, sincronizar a base da API com a fonte real usada pelo ML.

### Exemplos HTTP para conferir contrato

Exemplos ilustrativos. Os GUIDs de execução e sugestão precisam ser obtidos de respostas da API do ambiente da equipe. O JWT é o token retornado pelo login.

```http
POST /api/redistribution/runs
Authorization: Bearer <JWT_DA_SESSAO>
Content-Type: application/json

{
  "asOf": "2026-10-26",
  "leadTimeDays": 2,
  "minShelfLifeDays": 7,
  "minTransferQty": 10
}
```

```http
GET /api/redistribution/suggestions?status=0&take=500
Authorization: Bearer <JWT_DA_SESSAO>
```

```http
GET /api/redistribution/runs/<RUN_ID_RETORNADO>
Authorization: Bearer <JWT_DA_SESSAO>
```

```http
POST /api/redistribution/suggestions/<SUGGESTION_ID_RETORNADO>/reject
Authorization: Bearer <JWT_DA_SESSAO>
Content-Type: application/json

{ "reason": "Transporte indisponível para essa rota nesta semana." }
```

```http
POST /api/redistribution/suggestions/<OUTRA_SUGGESTION_ID_PENDENTE>/accept
Authorization: Bearer <JWT_DA_SESSAO>
```

O aceite é uma alteração efetiva de estoque; execute esse exemplo somente na base de homologação escolhida. Não é necessário enviar quantidade ou criar `stockMovements` pelo navegador: a sugestão contém o plano e o backend executa a transação.

### Casos para repetir no ambiente da equipe

| Caso | Evidência de aceite |
|---|---|
| Login real | Requisições da nova tela com Bearer e sem API key do ML |
| Geração | `201`, execução persistida, sugestões exibidas e pendentes anteriores substituídas |
| Aceite | `200`, origem reduzida e destino aumentado na quantidade exata, dois movimentos de transferência |
| Recusa | `200`, motivo salvo, estoque sem alteração |
| Decisão repetida/concorrente | Segunda tentativa recebe `409` e UI atualiza o estado; o teste HTTP desta entrega cobre repetição sequencial |
| Estoque insuficiente | `409`, nenhuma transferência parcial |
| ML indisponível | `503` em geração/modelo, listagem persistida continua consultável |
| Sessão expirada | `401`, retorno ao login |
| Datas/locais incompletos | “—” para data ausente e tipo/ID para nome de local não disponível |
| Mais de 500 sugestões | Aviso de possível limite; não exibir um total global inventado |

## Compatibilidade e decisões de escopo

**Autorização.** O backend atual retorna `{ token, role }` no login e `id/email/cpf/role` no usuário; o `useAuth` existente já consome esses campos. O controller de remanejamento continua somente com `[Authorize]`, portanto permite ações a qualquer sessão autenticada. A restrição Admin/Manager da geração de alertas não se aplica ao remanejamento. Alterações futuras nessa política devem ser impostas pelo backend.

**Farmácias.** O DTO tem IDs e tipo de localização, e não há endpoint de farmácias. O frontend resolve unidades de saúde pelo catálogo e exibe fallback explícito para as demais. Não inventa nomes nem associa IDs de farmácias a unidades de saúde.

**Histórico e limite.** A API oferece consulta de execução por ID e lista de sugestões com `take` máximo 500. Não há total, cursor ou lista de execuções. A paginação da interface é local sobre os registros carregados.

**Movimentações.** O backend atual devolve `PagedResult` e expõe `occurredAt`/`transferId`; o front preserva esses dados e também aceita o array do snapshot antigo. O patch complementar no backend usa o mesmo GUID e instante para `TransferOut`/`TransferIn` de um aceite ML. Para respostas antigas, data ausente continua como “—”. Nenhum vínculo é fabricado no navegador.

**Datas e projeções.** Validade é exibida como dia de calendário. Dias até vencer vêm do contexto da execução. Quantidades estimadas e cobertura do modelo não são tratadas como resultados realizados ou probabilidade de acerto de uma sugestão.

**Concorrência.** POSTs não têm retry automático. A aplicação bloqueia duplo clique e trata conflitos, mas idempotência e consistência finais pertencem ao backend. Seu bloqueio de geração é local ao processo; múltiplas instâncias requerem melhoria específica. Respostas atrasadas de leituras ou de uma sessão anterior são descartadas. Após resultado incerto, geração e decisões ficam bloqueadas até **Atualizar** concluir a reconciliação global; uma leitura filtrada não libera o bloqueio.

**Timeout.** Leituras: 30 s; decisões: 45 s; geração: 180 s. A API .NET tem configuração própria (`MlService.TimeoutSeconds`, padrão 60 s). O maior limite no navegador não prolonga esse timeout. Falha de rede após envio de decisão pode representar resultado incerto, exigindo atualização antes de nova tentativa.

## Verificações da alteração

Execute no checkout da revisão:

```bash
npm test
npm run typecheck
npm run build
```

`npm test` usa o executor nativo do Node 24 para testes TypeScript, sem adicionar um framework de testes à aplicação. Os testes cobrem contrato HTTP, validação, enums, falhas, estados mock, compatibilidade de movimentações e o composable real com reatividade Vue e stubs das dependências Nuxt. Os cenários incluem ordem de respostas, troca de sessão, leitura durante decisão, atomicidade de consulta e bloqueio/reconciliação após resultado incerto.

### Resultado desta entrega — 26/11/2026

| Verificação | Estado |
|---|---|
| Testes automatizados | 78/78 aprovados em `npm test`, em 13 suítes; inclui normalização de movimentações, 14 cenários do composable e três testes com HTTP local e o handler real do proxy |
| Typecheck | `npm run typecheck` aprovado em 26/11/2026, incluindo tela e modais; sem avisos de autoimport duplicado |
| Build de produção | `npm run build` aprovado; bundles cliente/servidor e saída Nitro produzidos |
| Renderização no servidor (SSR) | Smoke check da saída de produção: `/redistribution`, `/`, `/movements` e `/alerts` responderam HTTP 200 com o conteúdo esperado para sessão sintética; visitante em `/redistribution` recebeu redirecionamento para login; um único título da nova página renderizado |
| Inspeção visual desktop/mobile | Pendente: o serviço de pré-visualização retornou `Dev server is unavailable`. Não foi possível confirmar aparência, foco e interações no navegador nesta sessão |
| Build do backend atual | `dotnet build -c Release` aprovado com o patch de correlação; zero erros e avisos |
| Contratos Python/SQL | Nove testes de `test_api.py` e `test_sql_contract.py` aprovados |
| API .NET + PostgreSQL + ML + Nuxt | Integração HTTP real aprovada em base descartável: 11 verificações, 25 respostas registradas, geração, aceite, recusa e autenticação |
| Docker Compose | Override revisado, YAML validado e os dois probes de prontidão aprovados contra os servidores reais; Docker não estava disponível para executar os containers nesta sessão |

### Evidência da integração real

O relatório [INTEGRATION_RESULT.json](../integration/INTEGRATION_RESULT.json) registra as versões e respostas obtidas. O teste usou o build de produção do Nuxt, os fontes reais de `useAuth`, `useApi` e `createRedistributionService`, o proxy Nitro, a API .NET e o serviço ML ligados ao mesmo PostgreSQL. Apenas o contexto de estado/cookies/router do Nuxt foi substituído para executar os fontes do cliente no Node; os servidores e as respostas de inferência foram reais.

O gerador atual do backend forneceu dados sintéticos: 30 medicamentos, 12.126 registros de estoque e 183.411 movimentações antes do aceite. O ML leu essa base com `ml_reader`; foi verificado que esse papel tem SELECT sobre estoque, mas não UPDATE nem leitura da tabela de usuários. O treino padrão registrou um modelo `lgbm` com 264 séries e 156 semanas de histórico. Nenhum tier foi forçado para fazer a integração passar.

A primeira execução gerou 10 sugestões e transferiu 91 unidades. O teste foi repetido na mesma base com asserções adicionais sobre IDs dos estoques e preservação dos demais saldos. Na **última execução**, a análise de referência `2026-10-26` gerou **9 sugestões**. Um usuário `Operator` aceitou **26 unidades de Hidroclorotiazida**, lote `L2608-3838`: o saldo da origem passou de **229 para 203** e o destino de **0 para 26**. Os outros estoques permaneceram inalterados. Foram criados exatamente dois movimentos, vinculados aos estoques corretos, com o mesmo `transferId` e `occurredAt`. O segundo aceite devolveu `409`, sem novo débito ou movimento. Outra sugestão foi recusada, com motivo persistido e saldos preservados. A consulta SQL dessa execução confirmou uma sugestão aceita, uma recusada e sete pendentes; as oito pendências da primeira execução ficaram substituídas. Ausência de JWT e JWT inválido devolveram `401`; o cliente limpou a sessão inválida.

O runtime local usou .NET SDK 9.0.321, Node 24 e PostgreSQL **17.12**. O Compose do projeto usa PostgreSQL **16**; a execução equivalente nessa versão/container permanece uma etapa de homologação da equipe. O teste HTTP não substitui a inspeção visual desktop/mobile nem valida um ambiente de produção diferente. Os testes com fixture/transporte controlado continuam identificados separadamente da transferência real.

## Limites e backlog

Os itens de API fora do escopo estão detalhados em [ML_TASKS.md](ML_TASKS.md): nomes de farmácias, paginação e histórico reais, política de papéis, concorrência entre instâncias, revalidação de validade no aceite e recuperação idempotente de operações. A correlação das movimentações, o roteiro de composição e a verificação HTTP foram atendidos nesta revisão. A feature foi preparada para revisão pela equipe; nenhuma publicação de produção faz parte desta alteração.

## Aplicar o patch na base inspecionada

O pacote de entrega inclui o código completo do front-end e um patch independente. Para revisar o patch em um clone limpo, use a mesma base:

```bash
git fetch origin
git switch -c feat/ml-redistribution b51e9ca0aed89a4c5758dfcf8f7eb1af023e633c
git apply --check /caminho/frontend-ml.patch
git apply /caminho/frontend-ml.patch
npm ci
npm test
npm run typecheck
npm run build
```

O patch deve ser aplicado uma única vez. O ZIP já contém as alterações aplicadas. Caso a branch principal tenha avançado, revise os conflitos sobre uma branch separada antes de incorporar a implementação. O trabalho desta entrega está em branch local; nenhum commit ou pull request foi publicado no GitHub.

O pacote também inclui `backend-ml-integration.patch`. Em um checkout limpo do backend de referência:

```bash
git switch -c fix/ml-transfer-integration 524a48239a0c9c3060da781a532610c293a4c11a
git apply --check /caminho/backend-ml-integration.patch
git apply /caminho/backend-ml-integration.patch
```

Essa correção usa colunas já presentes no backend; não acrescenta migração. Depois de aplicar os dois lados, siga `integration/README.md` para subir a composição e repetir `npm run test:integration`.
