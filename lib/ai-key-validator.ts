import { AIProvider } from "@/lib/types";

export interface ProviderKeyValidationResult {
  valid: boolean;
  message: string;
}

async function readGoogleErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: { message?: string; status?: string };
    };
    const msg = data?.error?.message?.trim() || "";
    const status = data?.error?.status?.trim() || "";
    return [status, msg].filter(Boolean).join(": ");
  } catch {
    return "";
  }
}

/**
 * Executa um ping real leve na API do provedor para comprovar que a chave é autêntica e ativa
 * antes de salvá-la ou liberar a entrada no sistema.
 */
export async function validateProviderApiKey(
  provider: AIProvider,
  rawApiKey: string
): Promise<ProviderKeyValidationResult> {
  const apiKey = rawApiKey.trim();
  if (!apiKey) {
    return {
      valid: false,
      message: `Informe uma chave válida de ${provider} antes de testar.`,
    };
  }

  if (provider === "GEMINI") {
    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        {
          headers: { "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(10_000),
        }
      );

      if (res.ok) {
        return { valid: true, message: "Chave Google Gemini validada e ativa!" };
      }

      const googleErr = await readGoogleErrorMessage(res);

      // Chaves AQ. geradas no Vertex AI Express Mode não funcionam no endpoint Gemini API (generativelanguage)
      if (apiKey.startsWith("AQ.")) {
        try {
          const vertexRes = await fetch(
            "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey,
              },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: "OK" }] }],
                generationConfig: { maxOutputTokens: 2 },
              }),
              signal: AbortSignal.timeout(10_000),
            }
          );
          if (vertexRes.ok) {
            return {
              valid: false,
              message:
                "Essa chave (AQ...) foi criada para o Vertex AI Express do Google Cloud, que usa outro endpoint. No Google AI Studio (aistudio.google.com/apikey), crie ou copie uma chave da Gemini API (ou use OpenAI / Claude).",
            };
          }
        } catch {
          // segue para tratamento padrão abaixo
        }
      }

      if (
        res.status === 401 ||
        res.status === 403 ||
        /API_KEY_INVALID|API key not valid/i.test(googleErr)
      ) {
        return {
          valid: false,
          message:
            "Chave Gemini inválida, expirada ou sem permissão. Confira no Google AI Studio e tente novamente.",
        };
      }

      if (res.status === 400 || /INVALID_ARGUMENT/i.test(googleErr)) {
        return {
          valid: false,
          message: apiKey.startsWith("AQ.")
            ? "A API do Google Gemini (generativelanguage) recusou essa chave AQ. Confira se ela foi gerada para a Gemini Developer API no Google AI Studio (não Vertex AI / OAuth) e sem restrições bloqueando a API Generative Language."
            : "A API do Google recusou essa chave (400 INVALID_ARGUMENT). Verifique se copiou a chave Gemini completa do Google AI Studio, sem espaços ou texto extra.",
        };
      }

      return {
        valid: false,
        message:
          googleErr ||
          `Erro ao validar chave Gemini (HTTP ${res.status}). Tente novamente.`,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao validar chave Gemini.";
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        return {
          valid: false,
          message:
            "Tempo esgotado ao testar conexão na API do Google Gemini (10s). Tente novamente.",
        };
      }
      return { valid: false, message: msg };
    }
  }

  if (provider === "OPENAI") {
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        return { valid: true, message: "Chave OpenAI validada e ativa!" };
      }
      if (res.status === 401) {
        return {
          valid: false,
          message: "Chave OpenAI inválida ou revogada (HTTP 401).",
        };
      }
      return {
        valid: false,
        message: `Chave OpenAI sem permissão ou erro na conta (HTTP ${res.status}).`,
      };
    } catch (err) {
      return {
        valid: false,
        message:
          err instanceof Error ? err.message : "Erro ao validar chave OpenAI.",
      };
    }
  }

  // CLAUDE (Anthropic)
  try {
    const res = await fetch("https://api.anthropic.com/v1/models", {
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      return {
        valid: true,
        message: "Chave Anthropic Claude validada e ativa!",
      };
    }
    if (res.status === 401) {
      return {
        valid: false,
        message: "Chave Anthropic Claude inválida ou revogada (HTTP 401).",
      };
    }
    return {
      valid: false,
      message: `Chave Anthropic inválida ou sem permissão (HTTP ${res.status}).`,
    };
  } catch (err) {
    return {
      valid: false,
      message:
        err instanceof Error
          ? err.message
          : "Erro ao validar chave Anthropic Claude.",
    };
  }
}
