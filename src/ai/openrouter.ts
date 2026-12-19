import { OpenRouter } from "@openrouter/sdk";
import * as errors from "@openrouter/sdk/models/errors";
import { z } from "zod";
import { config, openRouterModel, type Effort } from "../config/env.js";
import { logUsage } from "../store/cache.js";

/**
 * The only place the app talks to an AI model: Claude through OpenRouter.
 * Every call asks for JSON matching a zod schema; the reply is parsed and
 * validated here, so callers only ever see schema-valid objects.
 */

let client: OpenRouter | null = null;
function openRouter(): OpenRouter {
  client ??= new OpenRouter({
    apiKey: config.openRouterKey,
    appTitle: "CiteHire",
    timeoutMs: 10 * 60 * 1000,
    retryConfig: {
      strategy: "backoff",
      backoff: { initialInterval: 1000, maxInterval: 30_000, exponent: 2, maxElapsedTime: 120_000 },
      retryConnectionErrors: true,
    },
  });
  return client;
}

/** A failure with a message that is safe to show the reviewer. */
export class AIError extends Error {}

export interface StructuredCall<T> {
  schema: z.ZodType<T>;
  /** Schema name sent to the API (letters, digits, _ and -). */
  name: string;
  model: string;
  effort: Effort;
  maxTokens: number;
  /** Stable instructions; marked for prompt caching. */
  system: string;
  user: string;
  /** For the usage log. */
  kind: string;
  file?: string;
}

export async function structured<T>(call: StructuredCall<T>): Promise<T> {
  if (!config.openRouterKey) throw new AIError("OPENROUTER_API_KEY is not set.");
  // Shared sub-schemas (like Cite) as $defs refs, not inline copies: inline copies can push the
  // compiled strict-mode grammar over the provider's size limit.
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(call.schema, { reused: "ref" }) as Record<string, unknown>;

  const res = await openRouter().chat.send(
    {
      chatRequest: {
        model: openRouterModel(call.model),
        maxTokens: call.maxTokens,
        reasoning: { effort: call.effort },
        responseFormat: { type: "json_schema", jsonSchema: { name: call.name, strict: true, schema: jsonSchema } },
        // Only route to providers that honour every parameter, so the JSON schema is never silently dropped.
        provider: { requireParameters: true },
        messages: [
          { role: "system", content: [{ type: "text", text: call.system, cacheControl: { type: "ephemeral" } }] },
          { role: "user", content: call.user },
        ],
      },
    },
    { retryCodes: ["429", "5XX"] },
  );

  const choice = res.choices[0];
  await logUsage({ kind: call.kind, file: call.file, model: res.model, stop: choice?.finishReason, usage: res.usage });

  if (!choice) throw new AIError("The AI provider returned no answer.");
  if (choice.message.refusal || choice.finishReason === "content_filter") throw new AIError("The AI provider declined to process this request.");
  if (choice.finishReason === "length") throw new AIError("The AI answer was cut off (too long for one pass).");
  const text = typeof choice.message.content === "string" ? choice.message.content : (choice.message.content ?? []).map((p) => ("text" in p ? p.text : "")).join("");

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AIError("The AI response was not valid JSON.");
  }
  const parsed = call.schema.safeParse(json);
  if (!parsed.success) throw new AIError("The AI response did not match the required format.");
  return parsed.data;
}

/** Human-readable reason for an AI failure (the resume is then "not assessed", never 0). */
export function describeAIError(err: unknown): string {
  if (err instanceof AIError) return err.message;
  if (err instanceof errors.PaymentRequiredResponseError) return "The OpenRouter account is out of credits. Add credits, then click Retry failed.";
  if (err instanceof errors.UnauthorizedResponseError) return "AI provider authentication failed (check OPENROUTER_API_KEY).";
  if (err instanceof errors.TooManyRequestsResponseError) return "AI provider rate limit reached; retry later.";
  if (err instanceof errors.OpenRouterError) return `AI provider error ${err.statusCode}: ${providerMessage(err.body) ?? err.message}`.slice(0, 240);
  if (err instanceof errors.HTTPClientError) return "Could not reach the AI provider.";
  return `AI call failed: ${(err as Error)?.message?.slice(0, 200) ?? String(err)}`;
}

/** OpenRouter's message, preferring the upstream provider's own message (in metadata.raw) when there is one. */
function providerMessage(body: string): string | undefined {
  const parse = (s: string) => {
    try {
      return JSON.parse(s) as { error?: { message?: string; metadata?: { raw?: string } } };
    } catch {
      return undefined;
    }
  };
  const outer = parse(body)?.error;
  const raw = outer?.metadata?.raw;
  const inner = raw ? (parse(raw)?.error?.message ?? raw) : undefined;
  return inner ?? outer?.message;
}
