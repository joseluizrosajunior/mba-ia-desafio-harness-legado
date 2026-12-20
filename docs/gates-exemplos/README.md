# Exemplos de violação das regras próprias (G11 e G12)

Além das invariantes G1–G10, os gates (`./scripts/gates.sh`) barram duas
regras próprias do Balcão. Os arquivos `.modelo` desta pasta ficam fora de
`api/src/` e `web/src/` para nenhuma ferramenta os analisar; eles só viram
código quando aplicados de propósito, como descrito abaixo.

## G11 — `domain/` não importa outras camadas

Motivação: `api/src/domain/` guarda os tipos centrais do Balcão (chamado,
papéis, status) e é importado por praticamente todas as camadas. Se o domain
passar a importar `services/`, `http/`, `repositories/`, `config/`,
`integrations/`, `jobs/` ou `utils/`, ele deixa de ser a base estável do
projeto: qualquer mudança nessas camadas pode quebrar os tipos de todo mundo
e o risco de import circular (G9) aparece. Domain só importa domain (e
pacotes externos).

Exemplo: `g11-domain-importa-service.ts.modelo` importa
`../services/ticket-service`. Para aplicar e ver os gates falharem:

```bash
cp docs/gates-exemplos/g11-domain-importa-service.ts.modelo \
  api/src/domain/g11-domain-importa-service.ts
./scripts/gates.sh
```

A lista final de violações traz a linha:

```
G11 api/src/domain/g11-domain-importa-service.ts
```

(Como o arquivo aplicado não é importado por ninguém, a G10 também o acusa
como arquivo sem uso; isso é esperado.)

Para desfazer: `rm api/src/domain/g11-domain-importa-service.ts`

## G12 — `repositories/` não importa `services/` nem `http/`

Motivação: `api/src/repositories/` é a camada de acesso a dados: ela recebe
pedidos dos services e fala com o banco. Se um repository importar
`services/` ou `http/`, a dependência inverte — a regra de negócio e a
camada web passam a ser conhecidas pelo acesso a dados, os testes unitários
dos services ficam acoplados ao banco e o risco de import circular (G9)
aparece. Repositories podem importar `domain/` e `config/`; quem conhece
services e http são as camadas acima deles.

Exemplo: `g12-repository-importa-service.ts.modelo` importa
`../services/ticket-service`. Para aplicar e ver os gates falharem:

```bash
cp docs/gates-exemplos/g12-repository-importa-service.ts.modelo \
  api/src/repositories/g12-repository-importa-service.ts
./scripts/gates.sh
```

A lista final de violações traz a linha:

```
G12 api/src/repositories/g12-repository-importa-service.ts
```

(Como o arquivo aplicado não é importado por ninguém, a G10 também o acusa
como arquivo sem uso; isso é esperado.)

Para desfazer: `rm api/src/repositories/g12-repository-importa-service.ts`
