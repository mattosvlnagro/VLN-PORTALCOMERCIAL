# Portal Comercial WK

Portal novo, separado do **carteira-faturamento-vilanova**, que lê o faturamento e a carteira
**direto da API do WK Radar** (sem cópia no Supabase). O portal atual não é alterado.

O que veio do portal atual:

- **Design**: componentes `src/components/ui`, `painel.tsx` (cabeçalho, cartões, gráficos, tabela), `filters-bar.tsx`, `styles.css`, logos e menu lateral.
- **Controle de acesso do Supabase**: login, recuperação de senha, `user_roles` e `page_permissions`
  (mesmo projeto Supabase, os mesmos usuários). As páginas deste portal usam chaves com prefixo `wk_`
  (`wk_faturamento`, `wk_carteira`), então as liberações não se misturam com as do portal atual.
  Administradores veem tudo; os demais são liberados em **Usuários e Acessos**.

Do Supabase o portal usa **só o login e as permissões** — nenhum dado de faturamento passa por ele.

## Modo sem login (temporário)

Enquanto o login não é configurado, o `.env` vem com `VITE_SEM_LOGIN=1`: no `npm run dev` o portal
abre direto na página **Conexão WK**, sem pedir usuário. Isso **só funciona na sua máquina**: em um
build publicado (`npm run build`) a opção é ignorada e o login volta a ser obrigatório.

## Primeiros passos

```bash
copy .env.example .env   # (no Windows; no Linux/Mac: cp) e preencha as variáveis do WK
npm install
npm run dev
```

Abra **Conexão WK** (sem login no modo local): a página mostra quais variáveis estão
preenchidas (nunca os valores), testa o login da Radar.API, lista as rotas que o WK publica
(Swagger) e permite consultar rotas REST e
operações SOAP de **consulta** para conferir o formato das respostas.

## Variáveis (ver `.env.example`)

| Variável | Para quê |
| --- | --- |
| `WK_API_URL`, `WK_EMPRESA`, `WK_USUARIO`, `WK_SENHA`, `WK_ID_INTEGRADOR` | Radar.API (REST, token) |
| `WK_SOAP_URL`, `WK_BASE`, `WK_GUID` | Serviços WCF (SOAP) — opcionais |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | só para a página Usuários e Acessos |

Na publicação (Netlify), cadastre as mesmas variáveis em *Site configuration → Environment variables*.

## Segurança

- O acesso ao WK é **somente leitura**: operações SOAP de gravação são bloqueadas e o REST só faz `GET`.
- As credenciais ficam no servidor (`src/lib/wk.server.ts`); o navegador nunca as recebe.
- Troque a senha do WK e as chaves do Supabase que já foram compartilhadas em imagem (pauta, item 5).

## Próximos passos (pauta técnica)

1. Reaproveitar o conector do Painel de Custos, se existir.
2. Confirmar as rotas de faturamento por NF e de carteira, filtro por período e paginação.
3. Preencher as páginas **Faturamento** e **Carteira** (`src/routes/_authenticated/`) com essas rotas.
