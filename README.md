# Concept Lives: plataforma de aulas ao vivo

Página de cadastro/login com animação + página da aula com vídeo do YouTube, chat ao vivo e material para baixar.
Os leads ficam salvos no **Supabase** e são enviados ao **CRM** da Concept Agência Digital.

**Demonstração online:** https://guleite.github.io/concept-lives/
(roda em modo demonstração: crie uma conta qualquer para entrar; os dados ficam só no seu navegador)

```
├── index.html                 ← entrada (login / cadastro / esqueci a senha)
├── live.html                  ← aula: vídeo, chat ao vivo, quem está assistindo, downloads
├── assets/
│   ├── js/config.js           ← ÚNICO arquivo que precisa ser editado
│   ├── js/…                   ← lógica (não precisa mexer)
│   ├── css/style.css          ← visual (cores e fontes no topo do arquivo)
│   └── img/                   ← logos e favicon da Concept
└── supabase/
    ├── schema.sql             ← cria o banco inteiro (colar no SQL Editor)
    └── functions/crm-lead/    ← envia o lead ao CRM (Edge Function)
```

- **Sem dependências e sem etapa de build:** HTML, CSS e JavaScript puros. É só subir os arquivos para a hospedagem.
- **Fonte:** Archivo (Google Fonts, licença livre).
- **Modo demonstração:** sem o Supabase configurado, o site funciona normalmente, mas os dados ficam só no navegador de quem testa.

---

## Quanto custa por mês

| Peça | Onde | Custo |
|---|---|---|
| Site (HTML estático) | Hostinger/HostGator já contratada, num subdomínio como `lives.conceptagencia.com.br` | **R$ 0** |
| Banco, login, chat em tempo real | Supabase plano Free | **R$ 0** |
| Envio ao CRM | Edge Function do Supabase (500 mil chamadas/mês no Free) | **R$ 0** |
| Vídeo | YouTube (live "Não listada") | **R$ 0** |

**Limites do Supabase Free que importam aqui:**

1. **Até 200 pessoas ao mesmo tempo no chat em tempo real.** Acima disso, o site muda sozinho para um plano B e atualiza o chat a cada 6 segundos. Para uma live grande, dá para subir para o **Pro (US$ 25/mês)** só no mês do evento: ele aguenta 500 conexões.
2. **O projeto pausa depois de 7 dias sem uso.** Para evitar, crie um "ping" gratuito no [cron-job.org](https://cron-job.org) a cada 3 dias:
   `GET https://SEU-PROJETO.supabase.co/rest/v1/lives?select=id&limit=1` com o header `apikey: SUA_CHAVE_PUBLICA`.
3. **E-mails de autenticação:** o envio padrão do Supabase é bem limitado. Por isso, desligue a confirmação de e-mail (passo 3). Para o "esqueci minha senha" funcionar com volume, configure um SMTP próprio (e-mail da Hostinger ou Resend, grátis até 3.000/mês).
4. **5 GB de tráfego/mês:** hospede os PDFs e planilhas na Hostinger ou no Google Drive, não no Storage do Supabase.
5. **2 projetos grátis por conta.**

---

## Colocar no ar (passo a passo)

### 1. Criar o projeto no Supabase
[supabase.com](https://supabase.com) → New project → região **South America (São Paulo)**.

### 2. Criar o banco
**SQL Editor** → New query → cole todo o `supabase/schema.sql` → **Run**.
Isso cria as tabelas `leads`, `lives`, `materiais`, `chat_mensagens` e `acessos`, as regras de segurança, o tempo real e uma aula de exemplo.

### 3. Configurar o login
- **Authentication → Sign In / Providers → Email:** desligue **Confirm email**. Assim a pessoa entra na aula na hora em que se cadastra.
- **Authentication → URL Configuration:**
  - Site URL: `https://lives.conceptagencia.com.br`
  - Redirect URLs: `https://lives.conceptagencia.com.br/**`

### 4. Ligar o site ao Supabase
**Project Settings → API Keys** → copie a *Project URL* e a chave pública (*publishable* ou *anon*) para `assets/js/config.js`:
```js
supabaseUrl: "https://abcdefghijk.supabase.co",
supabaseAnonKey: "sb_publishable_...",
```
> A chave pública pode ficar no site. **Nunca** coloque a chave `service_role`/secret no site nem no repositório.

### 5. Ligar o CRM
**Edge Functions → Deploy a new function → Via editor** → nome `crm-lead` → cole `supabase/functions/crm-lead/index.ts` → **Deploy**.
Depois, em **Edge Functions → Secrets**, configure **um** dos caminhos abaixo:

| CRM | Secrets |
|---|---|
| Qualquer CRM com webhook (Kommo, Pipedrive, RD CRM, n8n, Make, Zapier…) | `CRM_PROVIDER=webhook` · `CRM_WEBHOOK_URL=…` · (opcional) `CRM_WEBHOOK_TOKEN=…` |
| RD Station Marketing | `CRM_PROVIDER=rdstation` · `RD_API_KEY=…` |
| HubSpot | `CRM_PROVIDER=hubspot` · `HUBSPOT_TOKEN=…` |

O lead é enviado quando a pessoa entra na aula: primeiro como **`cadastro`** e, nas aulas seguintes, como **`acesso_live`** (no máximo 1 vez a cada 6h por aula).
Se o envio falhar, o lead **não se perde**: ele continua na tabela `leads` com `crm_status = 'erro'` e o motivo em `crm_erro`.

### 6. Publicar na Hostinger
hPanel → **Domínios → Subdomínios** → crie `lives` → **Gerenciador de Arquivos** → na pasta do subdomínio envie `index.html`, `live.html` e a pasta `assets/` (a pasta `supabase/` **não** vai para a hospedagem) → ative o **SSL**.

### 7. YouTube
Crie a transmissão como **Não listada** (só quem está logado no site encontra) e deixe **Permitir incorporação** ligado. Copie o ID ou o link da live.

---

## No dia da live (tudo pelo Table Editor do Supabase, sem mexer em código)

| Quero… | Faça |
|---|---|
| Mostrar contagem regressiva | `lives`: `status = agendada` e `inicio_em` com data/hora |
| Colocar o vídeo no ar | `lives`: cole o link em `youtube_id` e mude `status` para `ao_vivo`. Aparece para todos **sem recarregar** |
| Liberar um material na hora | `materiais`: `liberado = true`. Aparece na tela de todos com aviso |
| Responder como Concept no chat | `leads`: `equipe = true` no seu cadastro. Suas mensagens ganham o selo "Concept" |
| Apagar uma mensagem | `chat_mensagens`: exclua a linha. Some na hora para todos |
| Fechar o chat | `lives`: `chat_aberto = false` |
| Ter várias aulas | uma linha por aula em `lives`; link: `live.html?aula=slug-da-aula` |
| Exportar leads | `leads` → Export to CSV (consultas prontas no fim do `schema.sql`) |

Os links aceitam UTM (`?utm_source=instagram&utm_campaign=aula1`), que vai junto com o lead para o CRM.

---

## E o Lovable?

Não é obrigatório: o Supabase funciona com qualquer site, e este já está pronto e no visual da Concept.
O plano **Pro** do Lovable permite duas formas de usá-lo:

- **Recriar este site no Lovable** (em React), ligado ao **mesmo projeto Supabase** (Lovable → Integrations → Supabase). A vantagem é que a equipe passa a editar por prompt e a hospedagem com domínio próprio já está incluída no Pro. O custo é que cada alteração consome créditos.
- **Usar o Lovable Cloud** em vez de um Supabase próprio: é mais simples de conectar, mas o banco fica dentro da conta do Lovable e o uso acima da franquia mensal consome créditos.

Para gastar o mínimo, a melhor combinação é **site na Hostinger + Supabase Free próprio**.

---

## Testar localmente

Dentro da pasta do projeto:
```powershell
python -m http.server 5520
```
Depois abra http://localhost:5520 no navegador.
