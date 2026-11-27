/**
 * Niezmiennik bezpieczeństwa: tożsamość wołającego nigdy nie przychodzi
 * w payloadzie.
 *
 * Przegląd wykazał 18 akcji, które brały `userId` z `request.data` i nie
 * sprawdzały go względem `request.auth.uid` - czyli dowolny zalogowany
 * użytkownik czytał i zapisywał dane dowolnego innego (`submitPoints` nadawał
 * punkty ligowe, `updateUserSettings` zmieniał obce ustawienia,
 * `getUserProfile` czytał obcy profil). Guard w handlerze naprawia jeden
 * przypadek; usunięcie pola ze schematu naprawia całą klasę, bo schematy są
 * `.strict()` i obcy `userId` staje się `invalid-argument` zanim dotknie
 * serwisu.
 *
 * Ten test nie zna listy akcji - skanuje **wszystkie** schematy żądań
 * w pakiecie typów. Nowy schemat z polem `userId` oblewa build bez dopisywania
 * go gdziekolwiek, a każdy wyjątek musi być nazwany i uzasadniony niżej.
 */

import * as fs from "fs";
import * as path from "path";
import { z } from "zod";

/**
 * Schematy, w których `userId` celowo oznacza **kogoś innego** niż wołający.
 *
 * Wołający jest w nich brany z tokena, a uprawnienie do działania na wskazanym
 * użytkowniku sprawdza serwis (dla edytorów talii: `DeckService` wymusza
 * owner-only). Konwencja dla nowych akcji tego rodzaju to `targetUserId` -
 * patrz `GetPublicUserProfileRequestSchema` i `ToggleFollowRequestSchema`,
 * które dzięki niej w ogóle nie trafiają do tej listy.
 */
const IDENTITY_IS_A_TARGET_NOT_THE_CALLER = new Set([
  // userId = edytor do dodania/usunięcia; właścicielem musi być request.auth.uid
  "AddDeckEditorRequestSchema",
  "RemoveDeckEditorRequestSchema",
  // Martwy schemat bez handlera i bez akcji w DOMAIN_ACTIONS (sprzed przeglądu,
  // zostawiony nietknięty). Nie ma callable, więc nie ma czego zabezpieczać.
  "AddPlaceholderDataRequestSchema",
]);

const TYPES_ROOT = path.join(__dirname, "../../../memvocado-types/schemas");

/**
 * Wszystkie pliki JS pakietu typów, które mogą zawierać schematy żądań.
 *
 * `schemas/api/` idzie przed `schemas/`, bo `api_refs.js` i `index.js` to
 * barrele re-eksportujące te same obiekty - deduplikacja niżej zachowuje
 * pierwsze trafienie, więc ta kolejność daje w raporcie plik, w którym schemat
 * jest naprawdę zdefiniowany, zamiast barrela.
 */
function schemaModulePaths(): string[] {
  const dirs = [path.join(TYPES_ROOT, "api"), TYPES_ROOT];
  const files: string[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const entries = fs
      .readdirSync(dir)
      .filter((entry) => entry.endsWith(".js"))
      .sort();
    for (const entry of entries) files.push(path.join(dir, entry));
  }
  return files;
}

interface FoundSchema {
  module: string;
  exportName: string;
  schema: z.ZodTypeAny;
}

/**
 * Zbierz każdy eksport `*RequestSchema` z pakietu typów, bez duplikatów.
 *
 * Ten sam obiekt schematu jest widoczny pod kilkoma ścieżkami (moduł źródłowy
 * + barrele), a trzykrotnie powtórzona ta sama porażka tylko zaciemnia raport.
 */
function collectRequestSchemas(): FoundSchema[] {
  const found: FoundSchema[] = [];
  const seen = new Set<unknown>();

  for (const file of schemaModulePaths()) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require(file) as Record<string, unknown>;
    for (const [exportName, value] of Object.entries(mod)) {
      if (!exportName.endsWith("RequestSchema")) continue;
      if (!(value instanceof z.ZodType)) continue;
      if (seen.has(value)) continue;
      seen.add(value);
      found.push({
        module: path.relative(TYPES_ROOT, file),
        exportName,
        schema: value as z.ZodTypeAny,
      });
    }
  }
  return found;
}

/**
 * Nazwy pól najbardziej zewnętrznego obiektu schematu.
 *
 * Rozpakowuje `.strict()`, `.refine()` i `.optional()`, bo
 * `GetTranslationSuggestionsRequestSchema` jest `ZodEffects` nad obiektem,
 * a nie samym obiektem - bez tego test cicho by go pomijał.
 */
function topLevelKeys(schema: z.ZodTypeAny): string[] | null {
  let current: z.ZodTypeAny = schema;
  for (let i = 0; i < 10; i++) {
    if (current instanceof z.ZodObject) {
      return Object.keys(current.shape as Record<string, unknown>);
    }
    const def = current._def as { schema?: z.ZodTypeAny; innerType?: z.ZodTypeAny };
    const next = def.schema ?? def.innerType;
    if (!next) return null;
    current = next;
  }
  return null;
}

const requestSchemas = collectRequestSchemas();

describe("request schemas never carry the caller's identity", () => {
  it("finds the request schemas at all (guards against a silently empty sweep)", () => {
    expect(requestSchemas.length).toBeGreaterThan(40);
  });

  it("resolves the field list of every request schema", () => {
    const opaque = requestSchemas
      .filter((s) => topLevelKeys(s.schema) === null)
      .map((s) => `${s.module}:${s.exportName}`);

    // A schema this sweep cannot read is a schema it cannot vouch for.
    expect(opaque).toEqual([]);
  });

  it.each(
    requestSchemas
      .filter((s) => !IDENTITY_IS_A_TARGET_NOT_THE_CALLER.has(s.exportName))
      .map((s) => [`${s.module}:${s.exportName}`, s] as const)
  )("%s does not accept a userId field", (_label, found) => {
    const keys = topLevelKeys(found.schema) ?? [];
    expect(keys).not.toContain("userId");
  });

  it("rejects an injected userId at runtime, not just in the type", () => {
    // Spot-check the mechanism the whole invariant rests on: `.strict()` turns
    // an unexpected identity field into invalid-argument before any service
    // sees it. If a schema ever loses .strict(), removing the field is not
    // enough and this fails.
    const checked = requestSchemas.filter(
      (s) => !IDENTITY_IS_A_TARGET_NOT_THE_CALLER.has(s.exportName)
    );
    const accepting: string[] = [];

    for (const { module, exportName, schema } of checked) {
      const result = schema.safeParse({ userId: "someone-else" });
      if (result.success) accepting.push(`${module}:${exportName}`);
    }

    expect(accepting).toEqual([]);
  });
});
