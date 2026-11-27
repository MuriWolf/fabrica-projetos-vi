# Fábrica de Projetos Ágeis VI — Frontend

Aplicação Nuxt 4 + Nuxt UI para gerenciamento de estoque de medicamentos.

## Instalação

```bash
npm install
cp .env.example .env
npm run dev
```

A aplicação roda em `http://localhost:3000`.

## Docker

O `Dockerfile` usa build multi-stage com `node:24-alpine`: o estágio de build
executa `npm ci` e `npm run build`, e a imagem final contém `.output` e `.env`,
rodando com o usuário `node` na porta `3000`.

O `.env` é copiado para a imagem e carregado no start pelo Node
(`--env-file=.env`). Se o arquivo não existir, o build cria um `.env` vazio e
os valores padrão do `nuxt.config.ts` são usados. Como o arquivo fica
armazenado na imagem, evite incluir segredos nele.

```bash
cp .env.example .env   # opcional: define os valores embutidos
docker build -t fabrica-projetos-vi .
docker run --rm -p 3000:3000 fabrica-projetos-vi
```

A aplicação fica disponível em `http://localhost:3000`.

Como o `.env` faz parte da imagem, alterações no arquivo exigem um novo build.
Ainda assim, variáveis passadas em tempo de execução têm precedência e podem
sobrescrever os valores embutidos sem rebuild:

```bash
docker run --rm -p 3000:3000 \
  -e NUXT_PUBLIC_API_BASE_URL=http://localhost:5080 \
  -e NUXT_PUBLIC_USE_MOCKS=false \
  fabrica-projetos-vi
```

Também é possível usar `--env-file` com outro arquivo de variáveis:

```bash
docker run --rm -p 3000:3000 --env-file .env fabrica-projetos-vi
```

Para apontar para um backend em execução na máquina host, lembre-se de que
`localhost` dentro do container é o próprio container. Use
`host.docker.internal` (no Linux, adicione
`--add-host=host.docker.internal:host-gateway`) ou o nome do serviço em uma rede
Docker:

```bash
docker run --rm -p 3000:3000 \
  --add-host=host.docker.internal:host-gateway \
  -e NUXT_PUBLIC_API_BASE_URL=http://host.docker.internal:5080 \
  -e NUXT_PUBLIC_USE_MOCKS=false \
  fabrica-projetos-vi
```

### Stack completa com o backend

Para subir front-end, API e PostgreSQL juntos, use o compose do repositório
backend. Ele clona este repositório público durante o build, então não é
necessário ter o front-end clonado localmente.

No repositório backend:

```bash
cp .env.example .env        # preencha as senhas/chaves
docker compose --profile frontend up --build
```

Sem o profile `frontend`, o compose sobe apenas banco e API:

```bash
docker compose up --build
```

Acesse `http://localhost:3000`. O compose define `NUXT_PUBLIC_USE_MOCKS=false`
e `NUXT_PUBLIC_API_BASE_URL=http://localhost:5080` em runtime, sobrescrevendo o
`.env` embutido na imagem. Se a porta `3000` estiver ocupada, use
`FRONTEND_PORT=3001` no comando do compose.

Para builds reproduzíveis, fixe uma tag ou commit em `FRONTEND_CONTEXT` no
`.env` do backend:

```dotenv
FRONTEND_CONTEXT=https://github.com/MuriWolf/fabrica-projetos-vi.git#v1.0.0
```

## Configuração

| Variável | Padrão | Descrição |
|---|---|---|
| `NUXT_PUBLIC_API_BASE_URL` | `http://localhost:5080` | URL base usada pelo navegador |
| `NUXT_API_BASE_URL` | — | URL usada pelo SSR/container (ex.: `http://api:8080`); vazio usa a pública |
| `NUXT_API_PROXY_TARGET` | `http://localhost:5080` | Destino do proxy Nitro `/api` |
| `NUXT_PUBLIC_USE_MOCKS` | `true` | Usa os mocks JSON locais em vez da API |

Enquanto o backend não estiver pronto, mantenha `NUXT_PUBLIC_USE_MOCKS=true`.
Quando ele estiver disponível, defina como `false`, configure
`NUXT_PUBLIC_API_BASE_URL` para o navegador e `NUXT_API_BASE_URL` para o SSR.

Se o navegador não conseguir acessar o backend diretamente, use o proxy
same-origin do Nitro:

```dotenv
NUXT_PUBLIC_API_BASE_URL=/
NUXT_API_PROXY_TARGET=http://api:8080
```

### Usuários de teste

| E-mail | Senha | CPF | Perfil |
|---|---|---|---|
| `aluno@ages.edu.br` | `123456` | `529.982.247-25` | Operator |
| `professor@ages.edu.br` | `abcd1234` | `111.444.777-35` | Operator |
| `admin@example.com` | `admin` | `123.456.789-09` | Admin |

Os dados mock armazenam o CPF apenas com dígitos. A interface o formata como
`000.000.000-00` e valida os dois dígitos verificadores antes de salvar.

### Cadastro

A página `/register` cria uma conta com e-mail, CPF e senha e autentica o
usuário automaticamente.

- **Modo mock:** os cadastros ficam em memória durante a sessão atual da
  aplicação. Eles são perdidos após recarregar a página por completo depois de
  sair.
- **API real:** usa `POST /api/users` seguido de `POST /api/auth/login`.
- Conflitos `409` são exibidos como “E-mail já cadastrado.” ou
  “CPF já cadastrado.” conforme o campo informado pelo backend.

### Perfil no modo real

O backend armazena e-mail, CPF, papel (`role`) e senha. Nome e telefone não
fazem parte do modelo de usuário do frontend. O papel vem do backend e é
exibido como `Administrador`, `Gerente` ou `Operador`.

Salvar no modo real exige a senha da conta porque `PUT /api/users/{id}` requer
`email`, `password` e `cpf`. O campo de senha aceita a senha atual (para mantê-la)
ou uma nova (para alterá-la). O frontend nunca envia `role` no cadastro nem na
atualização de perfil.

## Scripts

```bash
npm run dev        # servidor de desenvolvimento
npm run build      # build de produção
npm run preview    # pré-visualização do build de produção
npm run typecheck  # verificação de tipos TypeScript
npm test           # testes de contrato, estados mock e compatibilidade
```

## Remanejamento por ML

A rota **`/redistribution`**, disponível no menu **Remanejamento ML**, integra a
API .NET de remanejamento ao mesmo layout e aos mesmos componentes Nuxt UI das
telas existentes. Permite consultar e filtrar sugestões, ver a execução e o
modelo, gerar um novo plano com parâmetros opcionais, aceitar uma transferência
com confirmação e recusar com justificativa.

**Aceitar executa a transferência no modo real.** A API .NET altera os saldos e
cria os movimentos; o front-end envia somente a decisão. Uma nova geração
substitui as sugestões anteriores ainda pendentes, conforme a confirmação da
interface. O controller fornecido exige autenticação e não restringe ações por
papel.

### Revisão com demonstração

Com `NUXT_PUBLIC_USE_MOCKS=true`, entre com um usuário mock existente e abra
`/redistribution`. O cenário é determinístico, com referência em **26/10/2026**,
Omeprazol 20 mg e sugestões fictícias de 120, 48 e 24 unidades. O indicador de
demonstração identifica esse modo. As decisões ficam na sessão e não alteram
estoques reais nem os mocks das outras telas. Recarregar completamente a
aplicação reinicia o cenário.

### Integração com o backend atual

Contrato conferido com `KaikeRenan/FabricaProjetosAgeisVI`, commit
`524a48239a0c9c3060da781a532610c293a4c11a`. Os seis endpoints de
remanejamento e seus DTOs são compatíveis com esta implementação.

O `.env.example` agora usa o proxy Nitro por padrão; os padrões de
`nuxt.config.ts` permanecem iguais. Configure:

```dotenv
NUXT_PUBLIC_USE_MOCKS=false
NUXT_PUBLIC_API_BASE_URL=/
NUXT_API_PROXY_TARGET=http://localhost:5080
NUXT_API_BASE_URL=http://localhost:5080
```

Em Docker, substitua as duas URLs internas por `http://api:8080` quando `api`
for o nome do serviço na mesma rede. O navegador usa `/api` na origem do Nuxt.
O backend atual também permite origens configuradas por CORS. `MlService__BaseUrl` e
`MlService__ApiKey` são configurados exclusivamente no servidor .NET.

O Compose atual possui os profiles `frontend`, `ml` e `jobs`. O profile
`frontend` sozinho não ativa o ML nem treina o primeiro modelo. Além disso,
seu contexto padrão baixa a branch `main` do front-end, que não inclui esta
alteração enquanto ela não for incorporada ao repositório remoto.

Use o [roteiro de integração e override](integration/README.md) para construir
esta cópia revisada do front-end, aplicar migrações/seed, treinar o ML e iniciar
os serviços com endereços coerentes. Para o conjunto histórico de demonstração,
use `asOf: "2026-10-26"` e mantenha API e ML na mesma base.

A comunicação foi validada com o build de produção do Nuxt, API .NET 9,
serviço ML e PostgreSQL em uma base descartável. O teste usa os fontes reais
de autenticação e do adaptador, passa pelo proxy e confere os saldos,
os dois movimentos correlacionados, a recusa e o bloqueio de decisão repetida.
O patch complementar do backend preenche `transferId`/`occurredAt` no par do
aceite. Evidências e diferenças do runtime estão no
[relatório da integração](integration/INTEGRATION_RESULT.json) e no guia abaixo.

### Material de revisão

- [Tasks com exemplos, critérios de aceite e dependências](docs/ML_TASKS.md).
- [Guia de revisão, configuração, exemplos HTTP e limites conhecidos](docs/ML_REVIEW.md).
- [Composição e teste HTTP de integração com o backend atual](integration/README.md).
- [Evidência da execução real e versões testadas](integration/INTEGRATION_RESULT.json).

A listagem está sujeita ao limite de 500 sugestões da API. Nomes de farmácias,
histórico paginado de execuções e recuperação idempotente de operações ainda
dependem de evolução do backend. A versão atual retorna movimentações
paginadas com `occurredAt` e `transferId`; o patch complementar do backend
preenche um vínculo comum para os dois movimentos gerados pelo aceite de ML.
O front também aceita o array do snapshot antigo e usa “—” para datas ausentes.
