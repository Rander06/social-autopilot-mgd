# Guia de Ativação e Uso — Vídeo & Reels (Cloud Run FFmpeg + R2)

Este guia cobre as duas etapas para habilitar **Instagram Reels** e **Facebook Reels** no **Social PilotFlow**:
1. **Ativação da infraestrutura (feita uma única vez pelo administrador do SaaS)**
2. **Uso no dia a dia pelo cliente dentro do painel**

---

## Parte 1 — Ativação em Produção (Administrador / Dono do SaaS)

### 1.1. Precisa instalar Docker no computador?
**Não.** O aviso do VS Code sugerindo instalar a extensão *Docker* aparece apenas porque o repositório contém `workers/reels-renderer/Dockerfile`.  
Como o build da imagem é executado na nuvem pelo **Google Cloud Build** (`gcloud run deploy --source .`), você não precisa instalar Docker Desktop nem a extensão do VS Code.

### 1.2. Deploy do Worker no Google Cloud Run
Pré-requisitos: conta Google Cloud com projeto criado, faturamento (Billing) ativo e [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) instalada.

*(Os comandos abaixo usam 1 linha por comando para funcionar direto tanto no **Prompt de Comando / Google Cloud SDK Shell (CMD)** quanto no **PowerShell**)*:

```cmd
# 1. Login e seleção do projeto GCP
gcloud auth login
gcloud config set project SEU_PROJETO_GCP

# 2. Habilitar APIs necessárias (uma única vez)
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# 3. Gerar chave secreta forte via Node.js (copie o código gerado como SUA_CHAVE_SECRETA)
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"

# 4. Entrar na pasta do worker e fazer deploy
cd /d workers\reels-renderer
gcloud run deploy pilotflow-reels-worker --source . --project SEU_PROJETO_GCP --region southamerica-east1 --allow-unauthenticated --memory 2Gi --cpu 2 --timeout 180 --set-env-vars REELS_RENDER_WORKER_SECRET="SUA_CHAVE_SECRETA"
```

Teste acessando no navegador `https://SUA-URL-DO-CLOUD-RUN/health` — o retorno esperado é:
```json
{"ok":true,"service":"pilotflow-reels-renderer"}
```

### 1.3. (Opcional) Trilhas Sonoras MP3 no Cloudflare R2
Para que as opções **Energético**, **Calmo** e **Corporativo** tenham música de fundo automática (o FFmpeg faz loop e *fade-out* automático):
1. Baixe 3 músicas instrumentais `.mp3` livres de direitos autorais (*royalty-free*, 15s–60s).
2. Envie para o seu bucket público no **Cloudflare R2** em uma pasta `audio/`:
   - `audio/energetic.mp3`
   - `audio/calm.mp3`
   - `audio/corporate.mp3`
3. Confirme que as URLs públicas (`https://pub-xxxx.r2.dev/audio/...`) abrem diretamente no navegador sem exigir login.

### 1.4. Variáveis de Ambiente na Vercel
Em **Vercel -> Projeto -> Settings -> Environment Variables**, cadastre:

```env
# Obrigatórias
REELS_RENDER_WORKER_URL=https://pilotflow-reels-worker-xxxx.a.run.app
REELS_RENDER_WORKER_SECRET=SUA_CHAVE_SECRETA

# Opcionais (trilhas automáticas por estilo no R2)
REELS_AUDIO_ENERGETIC_URL=https://pub-SEU_BUCKET.r2.dev/audio/energetic.mp3
REELS_AUDIO_CALM_URL=https://pub-SEU_BUCKET.r2.dev/audio/calm.mp3
REELS_AUDIO_CORPORATE_URL=https://pub-SEU_BUCKET.r2.dev/audio/corporate.mp3
```

Depois faça `git push` para a `main` (ou **Redeploy** na Vercel) e valide na aba **Visão Geral** do **Super Admin** se aparece:
> **`Worker Cloud Run (Reels): Conectado`**

---

## Parte 2 — Controle Exclusivo do Super Admin + Uso pelo Cliente

### Para o Super Admin:
- Em **Painel Super Admin → Visão Geral → Motor de Vídeo & Reels (Exclusivo Super Admin)**, você escolhe para todas as empresas (ou por empresa) entre **Motion Reels Econômico** ou **Google Veo**. Os clientes não enxergam nem alteram esse motor técnico.

### Para o Cliente no Painel:
1. **Confirmar conexões (Aba `Integrações`):**
   - Basta ter **Meta Graph API** (`META_ACCESS_TOKEN`, `IG_USER_ID`, `FB_PAGE_ID`) e **Cloudflare R2** salvos.
2. **Criar um Reel avulso (`Estúdio Manual`) ou recorrente (`Assuntos & Agenda`):**
   - Em **Redes Sociais & Locais de Publicação**, marque **Reel (Vídeo) (MP4 9:16)** no Instagram e/ou Facebook.
   - Escolha a **Trilha Sonora Automática** (*Energético*, *Corporativo*, *Calmo* ou *Sem áudio*).
3. **Visualizar e Publicar:**
   - No Estúdio Manual, clique em **Gerar Prévia** para assistir ao vídeo MP4 `1080×1920` diretamente no player (com botão para download) e depois clique em **Publicar Agora**.
   - Posts já publicados ficam com link de playback/download no **Histórico** (`▶ Assistir / Baixar Reels MP4`).
