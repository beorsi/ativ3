# UniMatrícula - Sistema de Matrículas

Protótipo do Laboratório 03 de Desenvolvimento de Interfaces Web. A aplicação oferece interfaces específicas para aluno, professor e secretaria, com Bootstrap 5, Supabase Auth e persistência exclusiva no PostgreSQL do Supabase.

## Como executar

Abra `index.html` com um servidor local (por exemplo, Live Server no VS Code). A aplicação exige conexão com um projeto Supabase configurado. A sessão permanece apenas em memória; ao atualizar a página, o usuário deverá entrar novamente.

## Configuração do Supabase

1. Crie um projeto no Supabase e execute `database/schema.sql` no SQL Editor.
2. Execute `database/02_api_functions.sql` para instalar as funções utilizadas pelo front-end.
3. Crie usuários em Authentication e registre o mesmo UUID na tabela `profiles`, com `name` e `role`.
4. Cadastre disciplinas em `subjects`.
5. Copie a URL e a chave pública publishable para `js/config.js`.
6. Nunca coloque uma chave secret ou `service_role` no navegador.

Se a API retornar `PGRST202` ao cancelar uma matrícula, execute novamente o arquivo [02_api_functions.sql](database/02_api_functions.sql) no SQL Editor do projeto configurado em `js/config.js`. O script instala a função de cancelamento e solicita a atualização do cache de esquema do PostgREST.

## Requisitos implementados

- Login por perfil, com Supabase Auth quando configurado.
- Aluno: consultar, buscar, incluir e cancelar disciplinas.
- Regras de até quatro obrigatórias, duas optativas e 60 alunos por disciplina.
- Confirmação da matrícula com simulação de notificação ao sistema de cobranças.
- Confirmação idempotente: somente alterações pendentes podem ser confirmadas, sem cobranças duplicadas.
- Alertas Bootstrap fechados automaticamente após dois segundos.
- Professor: visualizar suas turmas e alunos.
- Secretaria: acompanhar ofertas, vagas e estados; cadastrar disciplinas.
- Estados ativa (3 a 59 alunos), cancelada (menos de 3) e lotada (60).
- Persistência exclusiva no Supabase com RLS e funções transacionais.
- Interface responsiva em Bootstrap 5.

## Histórias de usuário

### HU01 - Autenticar usuário

Como usuário, quero entrar com e-mail e senha para acessar apenas as funções do meu perfil.

Critérios: credenciais inválidas exibem erro; credenciais válidas abrem o painel correspondente; sair encerra a sessão.

### HU02 - Realizar matrícula

Como aluno, quero selecionar disciplinas para montar minha matrícula do semestre.

Critérios: o sistema limita quatro obrigatórias e duas optativas; impede inscrição sem vaga; mostra créditos e disciplinas selecionadas.

### HU03 - Cancelar matrícula

Como aluno, quero remover uma disciplina durante o período de matrícula para alterar minha escolha.

Critérios: somente a própria matrícula pode ser cancelada e a vaga volta a ficar disponível.

### HU04 - Confirmar semestre

Como aluno, quero confirmar as escolhas para concluir a matrícula e iniciar a cobrança.

Critérios: deve haver ao menos uma disciplina; o sistema registra a confirmação e notifica o módulo de cobrança.

### HU05 - Consultar turma

Como professor, quero ver os alunos de minhas disciplinas para organizar as atividades acadêmicas.

Critérios: o professor visualiza somente suas turmas e a lista de matriculados.

### HU06 - Gerenciar currículo

Como secretaria, quero cadastrar e acompanhar disciplinas para preparar a oferta semestral.

Critérios: código é único; créditos são positivos; o painel apresenta número de inscritos e situação da oferta.

## Diagrama de casos de uso

![Diagrama de casos de uso](docs/casos-de-uso.png)

Fonte editável:

```mermaid
flowchart LR
  A[Aluno] --> L((Autenticar))
  A --> C((Consultar disciplinas))
  A --> M((Realizar matrícula))
  A --> X((Cancelar matrícula))
  A --> F((Confirmar semestre))
  P[Professor] --> L
  P --> T((Consultar turmas e alunos))
  S[Secretaria] --> L
  S --> G((Gerenciar disciplinas))
  S --> O((Acompanhar ofertas))
  F --> B[Sistema de cobranças]
```

## Diagrama de classes

![Diagrama de classes](docs/diagrama-de-classes.png)

Fonte editável:

```mermaid
classDiagram
  class Usuario { +UUID id +String nome +String email +autenticar() }
  class Aluno { +matricular() +cancelarMatricula() +confirmarSemestre() }
  class Professor { +consultarTurmas() }
  class Secretaria { +cadastrarDisciplina() +acompanharOferta() }
  class Curso { +UUID id +String nome +int creditos }
  class Disciplina { +UUID id +String codigo +String nome +int creditos +Tipo tipo +int vagas +situacao() }
  class PeriodoMatricula { +Date inicio +Date fim +estaAberto() }
  class Matricula { +UUID id +Status status +Date criadaEm +confirmar() +cancelar() }
  Usuario <|-- Aluno
  Usuario <|-- Professor
  Usuario <|-- Secretaria
  Curso "1" o-- "*" Disciplina
  Professor "1" --> "*" Disciplina
  Aluno "1" --> "*" Matricula
  Disciplina "1" --> "*" Matricula
  PeriodoMatricula "1" --> "*" Matricula
```

## Arquitetura

![Diagrama de arquitetura](docs/arquitetura.png)

Fonte editável:

```mermaid
flowchart TB
  UI[HTML + Bootstrap 5] --> APP[JavaScript / regras de negócio]
  APP --> AUTH[Supabase Auth]
  APP --> DB[(Supabase PostgreSQL)]
  DB --> RLS[Row Level Security]
```

## Estrutura

- `index.html`: páginas e componentes.
- `css/styles.css`: identidade visual responsiva.
- `js/app.js`: autenticação, regras, persistência e renderização.
- `js/config.js`: configuração pública do Supabase.
- `database/schema.sql`: banco, políticas RLS e validações principais.
- `database/02_api_functions.sql`: funções consumidas pela interface e notificação de cobrança.
- `docs/`: reservado para diagramas exportados e documentação complementar.

## Seed de alunos de teste

O script `scripts/seed-students.js` cria `aluno2@pucminas.br` até `aluno9@pucminas.br`, registra os perfis e matricula os usuários nas disciplinas ativas.

1. Copie `.env.example` para `.env`.
2. Preencha a URL, a Secret key do Supabase e uma senha temporária.
3. Se houver mais de quatro obrigatórias ou duas optativas, defina `SEED_SUBJECT_CODES`.
4. Execute `npm run seed:students` (não há dependências externas para instalar).

O arquivo `.env` é ignorado pelo Git. Nunca coloque a Secret key em `js/config.js` ou em código executado no navegador.
