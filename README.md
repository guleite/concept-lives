# Concept Lives: plataforma de aulas ao vivo

Entrada (cadastro/login), página da aula (vídeo do YouTube, chat ao vivo, materiais para baixar) e **painel** para cuidar de tudo sem mexer em código.

| Página | Para que serve |
|---|---|
| `index.html` | Cadastro e login |
| `live.html` | A aula. Sem indicar qual, abre a que está ao vivo; depois a próxima agendada; depois a última |
| `admin.html` | Painel: lives, materiais, chat, pessoas e textos |

**Demonstração:** https://guleite.github.io/concept-lives/ e https://guleite.github.io/concept-lives/admin.html
(sem banco de dados: cada pessoa vê só o que faz no próprio navegador)

---

## Onde publicar

**HostGator guarda as páginas e o Supabase guarda os dados.** O GitHub fica como cópia do código e demonstração.

| | HostGator + Supabase | GitHub Pages + Supabase |
|---|---|---|
| Endereço | `conceptagencia.com.br/lives` | `guleite.github.io/concept-lives` |
| Permitido para o nosso uso | Sim | [O GitHub diz que não](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits): nem para enviar senhas, nem como hospedagem de negócio |
| Custo extra | R$ 0 (já pago) | R$ 0 |
| Código público | Não | Sim |
| Atualizar o site | Subir arquivos no cPanel (raro: o dia a dia é no painel) | Automático |

Só o WordPress não bastaria: hospedagem compartilhada não segura um chat ao vivo. Por isso o banco fica no Supabase nas duas opções.

---

## Passo a passo

### Parte 1: banco de dados (Supabase, uns 15 minutos)

1. Crie a conta em [supabase.com](https://supabase.com) → **New project** → região **São Paulo**.
2. **SQL Editor** → **New query** → cole todo o arquivo `supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email** → desligue **Confirm email** → salve.
4. **Authentication → URL Configuration**
   - Site URL: `https://conceptagencia.com.br/lives/`
   - Redirect URLs: `https://conceptagencia.com.br/lives/**`
5. Botão **Connect** (no topo): copie a **Project URL** e a **Publishable key** (`sb_publishable_...`).

> A chave *publishable* pode ficar no site. A chave *secret* nunca: nem no site, nem no GitHub, nem em mensagem.

### Parte 2: site na HostGator (uns 10 minutos)

1. cPanel → **Gerenciador de Arquivos** → abra a pasta onde está o WordPress (a que tem `wp-config.php`, em geral `public_html`).
2. Crie a pasta **lives** e entre nela.
3. **Carregar** → envie `concept-lives-hostgator.zip` → botão direito → **Extrair** → apague o zip.
4. Abra `assets/js/config.js` (botão direito → **Edit**), cole a URL e a chave nas duas linhas indicadas e salve:
   ```js
   supabaseUrl: "https://abcdefghijk.supabase.co",
   supabaseAnonKey: "sb_publishable_...",
   ```
5. Abra `https://conceptagencia.com.br/lives/`. Se o selo "Modo demonstração" sumiu, está ligado ao banco.

O WordPress não é afetado: ele só responde por endereços que não existem como pasta. Só não crie uma página do WordPress com o endereço `/lives`.

### Parte 3: virar administrador (uma vez)

1. Cadastre-se pela tela de entrada do site.
2. No Supabase, **SQL Editor**, rode com o seu e-mail:
   ```sql
   update public.leads set admin = true, equipe = true
   where email = 'seu-email@conceptagencia.com.br';
   ```
3. Entre em `https://conceptagencia.com.br/lives/admin.html`.

Os próximos administradores são liberados no próprio painel, em **Pessoas**.

### Parte 4: antes da primeira live

- **E-mail do "esqueci minha senha":** sem configurar, o Supabase só envia para a equipe do projeto. Crie um e-mail no cPanel (ex.: `lives@conceptagencia.com.br`) e preencha em **Authentication → Emails → SMTP Settings** (servidor `mail.conceptagencia.com.br`, porta `465`, usuário e senha do e-mail; confira os dados em cPanel → Contas de Email → Connect Devices).
- **Não deixar pausar:** no plano grátis o banco pausa após 1 semana sem uso. Em [cron-job.org](https://cron-job.org), crie uma visita a cada 3 dias a `https://SEU-PROJETO.supabase.co/rest/v1/configuracoes?select=chave&limit=1` com o cabeçalho `apikey: SUA_CHAVE_PUBLISHABLE`.
- **CRM:** veja abaixo.

---

## Usando o painel

| Quero… | Onde |
|---|---|
| Cadastrar uma live | **Lives → Nova live**. O link é criado a partir do título |
| Colocar no ar | **Entrar ao vivo** → cole o link do YouTube. O vídeo aparece para todos sem recarregar |
| Cadastrar material | Abra a live → **Materiais → Adicionar**. Envie o arquivo (até 50 MB) ou cole um link |
| Liberar um material durante a aula | Ligue **Liberado**. Aparece na tela de todos com aviso |
| Cuidar do chat | Abra a live → **Chat**: apagar mensagem, silenciar pessoa, responder, abrir e fechar |
| Ver quem entrou | Abra a live → **Presença** → **Baixar planilha** |
| Ver e exportar cadastros | **Pessoas** → busca, filtros e **Baixar planilha** (abre no Excel) |
| Dar acesso à equipe | **Pessoas** → clique no nome → selo no chat e acesso ao painel |
| Atender pedido de exclusão (LGPD) | **Pessoas** → clique no nome → **Excluir cadastro** |
| Mudar os textos da entrada | **Ajustes** |

No YouTube, crie a transmissão como **Não listada** e deixe **Permitir incorporação** ligado.

Os links aceitam UTM (`live.html?aula=minha-live&utm_source=instagram`), que fica salvo no cadastro.

---

## Ligar o CRM

**Edge Functions → Deploy a new function → Via editor** → nome `crm-lead` → cole `supabase/functions/crm-lead/index.ts` → **Deploy**. Depois, em **Secrets**, configure um caminho:

| CRM | Secrets |
|---|---|
| Qualquer CRM com webhook (Kommo, Pipedrive, n8n, Make, Zapier…) | `CRM_PROVIDER=webhook` · `CRM_WEBHOOK_URL=…` · (opcional) `CRM_WEBHOOK_TOKEN=…` |
| RD Station Marketing | `CRM_PROVIDER=rdstation` · `RD_API_KEY=…` |
| HubSpot | `CRM_PROVIDER=hubspot` · `HUBSPOT_TOKEN=…` |

O lead é enviado quando a pessoa entra na aula (`cadastro` na primeira vez, `acesso_live` nas próximas). Se falhar, ele continua salvo e aparece em **Pessoas → Erro no CRM**; o envio é tentado de novo na próxima entrada.

---

## Limites do plano grátis do Supabase

| Limite | Na prática |
|---|---|
| 200 conexões em tempo real | Acima disso o chat atualiza a cada 6 segundos. O Pro (US$ 25/mês) aguenta 500 |
| 5 GB de tráfego por mês | Um PDF de 5 MB baixado por 500 pessoas usa 2,5 GB. Para arquivos grandes, use link do Drive |
| 1 GB de arquivos, 50 MB cada | Vídeos: sempre por link |
| Pausa após 1 semana sem uso | Resolvido com a visita automática da Parte 4 |

---

## Atualizar o site depois

Envie os arquivos novos por cima dos antigos na pasta `lives`, **menos o `assets/js/config.js`** (é ele que tem as suas chaves).

Testar no computador, dentro da pasta do projeto:
```powershell
python -m http.server 5520
```
