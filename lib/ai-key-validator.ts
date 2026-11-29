import { GoogleGenAI } from "@google/genai";
import { AIProvider } from "@/lib/types";

export interface ProviderKeyValidationResult {
  valid: boolean;
  message: string;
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
    const ai = new GoogleGenAI({ apiKey });
    const models = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
    let lastError = "Chave Gemini inválida ou sem permissão.";

    for (const model of models) {
      try {
        await ai.models.generateContent({
          model,
          contents: "OK",
          config: {
            maxOutputTokens: 4,
            thinkingConfig: { thinkingBudget: 0 },
          },
        });
        return { valid: true, message: "Chave Google Gemini validada e ativa!" };
      } catch (err) {
        lastError =
          err instanceof Error ? err.message : "Erro ao validar chave Gemini.";
        if (/API_KEY_INVALID|API key not valid|401|403/i.test(lastError)) {
          return {
            valid: false,
            message:
              "Chave Gemini inválida ou revogada. Confira no Google AI Studio e tente novamente.",
          };
        }
      }
    }
    return { valid: false, message: lastError };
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
