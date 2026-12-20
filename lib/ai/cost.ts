import { config } from "@/lib/config";

export function estimateCostInr(
  inputTokens: number,
  outputTokens: number
): number {
  const { inputUsdPerMTok, outputUsdPerMTok, usdToInr } = config.ai.pricing;
  const usd =
    (inputTokens / 1_000_000) * inputUsdPerMTok +
    (outputTokens / 1_000_000) * outputUsdPerMTok;
  return Math.round(usd * usdToInr * 10_000) / 10_000;
}
