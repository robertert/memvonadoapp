/**
 * Jedno miejsce, w którym stoi model Gemini i region Vertex AI.
 *
 * ID modelu było zaszyte w siedmiu wywołaniach w trzech serwisach
 * (`TranslationService`, `AvoQueryService`, `FileProcessingService`), a region
 * w trzech. Przy podmianie trzeba było trafić w każde z nich, a jedno
 * przeoczone zostaje w ścieżce, której nikt nie woła co dzień - i odzywa się
 * dopiero wtedy, gdy stary model przestanie odpowiadać.
 *
 * Dlaczego migracja: `gemini-2.5-flash` miał na Vertex AI datę wycofania
 * **20 października 2026**. Model jeszcze odpowiadał (udane wywołania w logach
 * z 30 listopada 2026), bo Google zastrzega, że "models may remain accessible
 * [...] after these dates have passed", ale chodził na doproszenie. Vertex AI
 * nie obiecuje przekierowania na następcę - w odróżnieniu od Gemini Developer
 * API, które od 1 grudnia 2026 przekierowuje żądania samo. U nas wyłączenie
 * oznaczałoby błąd z `generateContent` we wszystkich trzech ścieżkach naraz.
 *
 * Dlaczego `gemini-3.5-flash-lite`, a nie `gemini-3.8-flash`: Google wskazuje
 * oba jako następców, lite opisuje siebie jako "a suitable replacement model
 * for Gemini 2.5 Flash" i ma te same stawki co model wycofywany, a 3.8-flash
 * jest 2,5x droższy i od 1 stycznia 2027 pięć razy droższy na wyjściu.
 *
 * Dlaczego region przestał być `us-central1`: żaden z następców go nie
 * wymienia. Oba podają multi-region `us`, `eu` i `global`. Sama podmiana ID
 * zostawiłaby klienta wycelowanego w region, w którym tego modelu nie ma.
 *
 * Konsekwencja, o której trzeba wiedzieć przy czytaniu wywołań: lite ma
 * w breaking changes "Custom values for parameters like temperature, top-K, and
 * top-P aren't supported", więc `temperature` zniknęło ze wszystkich pięciu
 * `generationConfig`, które je ustawiały (0.1 w tłumaczeniach, 0.2 w plikach,
 * 0.7 w AVO). `maxOutputTokens` i `responseSchema` zostają - te są wspierane.
 */

/** Model używany we wszystkich wywołaniach Gemini. */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";

/** Region Vertex AI dla klienta `VertexAI`. Nie dotyczy Translation API. */
export const VERTEX_LOCATION = "global";

/**
 * Czy błąd z Vertex AI to wyczerpanie limitu (HTTP 429).
 *
 * Produkcja pokazała serię takich błędów 26 listopada 2026: Vertex zwrócił
 * `429 RESOURCE_EXHAUSTED`, a wywołujący dostawał `internal`, czyli komunikat
 * nie do odróżnienia od awarii kodu. Rozpoznajemy to po tekście, bo pakiet
 * `@google-cloud/vertexai` nie wystawia kodu statusu na wyrzucanym błędzie -
 * `code: 429` siedzi dopiero w `stackTrace` i `cause`.
 */
export function isVertexQuotaError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return text.includes("429") || text.includes("RESOURCE_EXHAUSTED");
}
