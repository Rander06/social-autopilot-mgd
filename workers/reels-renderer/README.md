# Worker de Renderização Reels (Google Cloud Run)

Microserviço leve em Node.js + FFmpeg responsável por montar arquivos `.mp4` verticais (`1080×1920`, H.264/AAC, `30fps`) compatíveis com **Instagram Reels**, **Facebook Reels** e **TikTok Video**.

## 1. Deploy rápido no Google Cloud Run

Entre nesta pasta e execute (substituindo `SEU_PROJETO_GCP` e `SUA_CHAVE_SECRETA`):

```bash
cd workers/reels-renderer

gcloud run deploy pilotflow-reels-worker \
  --source . \
  --project SEU_PROJETO_GCP \
  --region southamerica-east1 \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 2 \
  --timeout 180 \
  --set-env-vars REELS_RENDER_WORKER_SECRET="SUA_CHAVE_SECRETA"
```

> **Importante:** o endpoint exige o cabeçalho `Authorization: Bearer SUA_CHAVE_SECRETA` configurado acima para impedir uso externo não autorizado.

## 2. Variáveis na Vercel (Social PilotFlow SaaS)

Após o deploy do Cloud Run retornar a URL (ex.: `https://pilotflow-reels-worker-xxxx.a.run.app`), adicione na Vercel e faça **Redeploy**:

```env
REELS_RENDER_WORKER_URL=https://pilotflow-reels-worker-xxxx.a.run.app
REELS_RENDER_WORKER_SECRET=SUA_CHAVE_SECRETA
```

*(Opcional: caso deseje trilhas sonoras padrão por estilo sem depender do cliente enviar áudio, configure também `REELS_AUDIO_ENERGETIC_URL`, `REELS_AUDIO_CALM_URL` e `REELS_AUDIO_CORPORATE_URL` apontando para MP3s públicos no seu R2.)*
