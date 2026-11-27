# Integração com o backend atual

Backend de referência: `https://github.com/KaikeRenan/FabricaProjetosAgeisVI`,
commit `524a48239a0c9c3060da781a532610c293a4c11a`.

O contrato de remanejamento deste backend é compatível com o adaptador do
front-end. Esta composição e o teste HTTP verificam as pontas em conjunto:

**useAuth/useApi → proxy Nitro → API .NET/JWT → ML → PostgreSQL.**

O teste executa uma transferência real **em uma base de teste descartável**,
confere os saldos e as movimentações, e registra uma recusa sem movimentar saldo.
Ele não é um teste visual de navegador.

## Subir a cópia correta do front-end e o modelo treinado

O compose original do backend usa `main` do front-end como contexto remoto e
mantém ML/treino em profiles separados. Apenas executar o profile `frontend`
não ativa a feature local nem garante que exista modelo para inferência.

Use o override `compose.ml-review.yml` para buildar **o checkout desta revisão**.
O override configura o navegador para usar `/api`, e o servidor Nuxt para
encaminhar as chamadas a `http://api:8080`. A verificação de saúde do ML consulta
`/v1/model` com sua chave interna: um `/health` que apenas responda 200 não é
suficiente para liberar o front-end.

No diretório do backend, prepare `.env` a partir do exemplo. Configure segredos
próprios para o ambiente de teste; não use valores de produção. Para uma base
descartável, mantenha `SEED_DEMO_DATA=true` e usuários de bootstrap habilitados.
Use um nome exclusivo de projeto Compose para que os volumes não se confundam
com outra instalação; ajuste as portas publicadas se já estiverem ocupadas.

```bash
export FRONTEND_CONTEXT=/caminho/absoluto/fabrica-projetos-vi
export COMPOSE_PROJECT_NAME=ml-review-local

# Confirme um checkout local com a feature; não use uma URL Git ou a main antiga.
case "$FRONTEND_CONTEXT" in /*) ;; *) echo 'FRONTEND_CONTEXT deve ser absoluto'; exit 1 ;; esac
test -f "$FRONTEND_CONTEXT/app/pages/redistribution/index.vue" || exit 1

# Execute estes comandos no checkout do backend.
docker compose --profile ml -f docker-compose.yml -f "$FRONTEND_CONTEXT/integration/compose.ml-review.yml" up -d --build db
docker compose --profile ml -f docker-compose.yml -f "$FRONTEND_CONTEXT/integration/compose.ml-review.yml" run --rm migrate
docker compose --profile ml -f docker-compose.yml -f "$FRONTEND_CONTEXT/integration/compose.ml-review.yml" run --rm seed
docker compose --profile ml -f docker-compose.yml -f "$FRONTEND_CONTEXT/integration/compose.ml-review.yml" --profile jobs run --rm ml-train
docker compose -f docker-compose.yml -f "$FRONTEND_CONTEXT/integration/compose.ml-review.yml" --profile ml --profile frontend up -d --build --wait
```

O profile `ml` é habilitado em todos os comandos para que a dependência declarada
da API seja válida; nos primeiros comandos, apenas os serviços explicitamente
selecionados e suas dependências são iniciados. O treino ocorre antes da subida
conjunta do ML, API e front-end. Ele usa a mesma
base PostgreSQL que a API, por meio do usuário de leitura `ml_reader`, e grava no
volume `models` compartilhado com a inferência. O teste usa as sugestões geradas
por esse modelo; não fabrica respostas ou IDs de recomendação.

O `--wait` também aguarda o healthcheck do front-end: dentro do container,
`/login` deve responder `200` e `/api/redistribution/suggestions?take=1`, sem JWT,
deve responder `401` através do proxy. Isso confirma que o Nuxt atende HTTP e a
API terminou o bootstrap dos usuários antes de executar o teste de integração.
Cada requisição tem timeout de 5 segundos; o healthcheck tem intervalo de
5 segundos e tolera 24 falhas após a janela inicial de 15 segundos.

O backend atual já possui CORS configurável, papéis no login e paginação/data
das movimentações. O proxy continua sendo a configuração utilizada aqui porque
mantém os endereços internos de containers fora das requisições do navegador.

## Executar a verificação HTTP

Use Node 24 no diretório do front-end. O backend deve estar com a correção de
correlação de `TransferOut`/`TransferIn` entregue nesta revisão; os dois movimentos
passam a compartilhar `transferId` e `occurredAt`.

```bash
npm ci
export ML_INTEGRATION_DISPOSABLE=true
export ML_INTEGRATION_FRONTEND_URL=http://localhost:3000
export ML_INTEGRATION_EMAIL=operator@teste.com
read -r -s -p 'Senha do usuário de teste: ' ML_INTEGRATION_PASSWORD
export ML_INTEGRATION_PASSWORD
export ML_INTEGRATION_AS_OF=2026-10-26
export ML_INTEGRATION_REPORT_PATH=/caminho/absoluto/integration-result.json
npm run test:integration
```

Use o e-mail/senha realmente configurados no `.env` do backend. A data
`2026-10-26` corresponde ao conjunto histórico fornecido; ajuste-a quando usar
outro conjunto sincronizado. Os dados históricos são sintéticos e não representam
estoque operacional atual.

| Variável | Uso |
|---|---|
| `ML_INTEGRATION_DISPOSABLE` | Obrigatoriamente `true`; reconhece que o script alterará a base de teste |
| `ML_INTEGRATION_FRONTEND_URL` | Origem do Nuxt, sem `/api` ou outro caminho |
| `ML_INTEGRATION_EMAIL` / `ML_INTEGRATION_PASSWORD` | Credenciais da API real nesse ambiente de teste |
| `ML_INTEGRATION_AS_OF` | Data de referência opcional; omitida usa o padrão do serviço |
| `ML_INTEGRATION_REPORT_PATH` | Caminho opcional para evidência JSON sem senhas/tokens/headers |
| `ML_INTEGRATION_EXPECT_TRANSFER_ID` | Padrão exige correlação; `false` somente para medir uma versão anterior sem o patch backend |

O script aborta se a origem estiver em modo mock ou se a inferência não retornar
duas sugestões para verificar aceite e recusa. A ausência de recomendações não
será convertida em um resultado fictício de integração aprovada.

### Verificações executadas pelo script

1. Runtime do Nuxt com `useMocks=false` e API pública `/`.
2. Acesso sem JWT bloqueado com `401` pelo caminho do proxy.
3. Login/consulta do usuário pelos fontes `useAuth`; papel e JWT recebidos do backend.
4. Requisições autenticadas pelo fonte `useApi`, usando HTTP real e o proxy Nitro.
5. Modelo carregado, catálogos e sugestões com os contratos esperados.
6. Nova análise e consulta da execução persistida; filtros `status=0` e `runId`.
7. Aceite: débito/crédito exatos e dois movimentos, com tipo, quantidade e vínculo.
8. Segundo aceite: `409`, saldos e número de movimentos inalterados.
9. Recusa: motivo aparado persistido, sem alteração de estoque ou movimentações.
10. Leituras posteriores refletem os estados aceito/recusado.
11. JWT inválido: `401`, limpeza da sessão e solicitação de retorno ao login.

Os stubs do harness substituem apenas estado/cookies/router do Nuxt para executar
os fontes do cliente fora do navegador. Não substituem API .NET, serviço ML,
PostgreSQL, respostas de inferência ou a rota de proxy da instância testada.

## Limites que permanecem explícitos

O resultado executado nesta revisão está em [INTEGRATION_RESULT.json](INTEGRATION_RESULT.json)
e é explicado no [guia de revisão](../docs/ML_REVIEW.md). A cadeia HTTP real e os
dois comandos de prontidão passaram. O runtime local utilizou PostgreSQL 17.12;
o Compose usa PostgreSQL 16 e não pôde ser executado aqui por indisponibilidade
do Docker. Repita o roteiro nessa composição antes de incorporar a mudança ao
ambiente da equipe.

- O teste HTTP não comprova aparência, foco ou interações responsivas da interface.
- Farmácias ainda usam tipo/ID quando o backend não fornece seu nome por HTTP.
- Sugestões continuam limitadas a 500 por consulta, sem total/cursor.
- O estado de cada execução e a política de aceitação pertencem ao backend.
- Guarde a evidência gerada junto dos commits efetivamente testados; não aplique
  o resultado desta revisão a outra combinação de versões sem repetir o fluxo.
