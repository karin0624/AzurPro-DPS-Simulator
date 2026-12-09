import type { JsonValue } from "./timeline.ts";

export type Json = JsonValue;

export type FieldState = "observed" | "hypothesis" | "unknown" | "absent";

export type FieldEvidence = {
  path: string;
  state: FieldState;
  value?: Json;
  source?: string;
  reason?: string;
  replaced?: Json;
};

export function invalid(path: string, message: string): never {
  throw new Error(`${path || "/"} ${message}`);
}

export function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    invalid(path, "must be an object");
  return value as Record<string, unknown>;
}

export function shape(
  value: unknown,
  path: string,
  allowed: readonly string[],
): Record<string, unknown> {
  const object = record(value, path);
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) invalid(pointer(path, key), "is not supported");
  }
  return object;
}

export function string(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim())
    invalid(path, "must be a nonempty string");
  return value.trim();
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") invalid(path, "must be a boolean");
  return value;
}

export function number(
  value: unknown,
  path: string,
  minimum = 0,
  maximum = Infinity,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  )
    invalid(path, `must be a finite number from ${minimum} to ${maximum}`);
  return value;
}

export function integer(
  value: unknown,
  path: string,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  const parsed = number(value, path, minimum, maximum);
  if (!Number.isSafeInteger(parsed)) invalid(path, "must be an integer");
  return parsed;
}

export function list(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) invalid(path, "must be an array");
  return value;
}

export function optional<T>(
  value: unknown,
  path: string,
  read: (value: unknown, path: string) => T,
): T | undefined {
  return value === undefined ? undefined : read(value, path);
}

export function oneOf<T extends string>(
  value: unknown,
  path: string,
  choices: readonly T[],
): T {
  const selected = choices.find((choice) => choice === value);
  return selected ?? invalid(path, `must be one of ${choices.join(", ")}`);
}

export function pointer(path: string, key: string | number): string {
  return `${path}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

export function json(value: unknown, path: string): Json {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return number(value, path, -Infinity);
  if (typeof value === "string") return string(value, path);
  if (Array.isArray(value))
    return value.map((entry, index) => json(entry, pointer(path, index)));
  return Object.fromEntries(
    Object.entries(record(value, path)).map(([key, data]) => [
      string(key, path),
      json(data, pointer(path, key)),
    ]),
  );
}

export type CaseEvidence = {
  input: Record<string, Json>;
  evidence: FieldEvidence[];
  values: Record<string, unknown>;
};

function replaceEvidence(
  root: Record<string, Json>,
  path: string,
  value: Json,
  reason: string,
): Json | undefined {
  const keys = path
    .slice(1)
    .split("/")
    .map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));
  const first = keys[0];
  if (
    !path.startsWith("/") ||
    !first ||
    ["version", "id", "hypotheses"].includes(first)
  )
    invalid(path, "is not an overridable case field");
  const key = keys.pop() as string;
  let target: unknown = root;
  for (const part of keys) {
    const container = evidenceContainer(target, path);
    if (!Object.hasOwn(container, part)) invalid(path, "has a missing parent");
    target = container[part];
  }
  const container = evidenceContainer(target, path);
  const contents = evidenceValue(target);

  if (
    Array.isArray(contents) &&
    (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= contents.length)
  )
    invalid(path, "has an invalid array index");
  const replaced = Object.hasOwn(container, key) ? container[key] : undefined;
  Object.defineProperty(container, key, {
    value: { state: "hypothesis", value, reason },
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return replaced;
}

const fieldStates = ["observed", "hypothesis", "unknown", "absent"] as const;

function evidenceValue(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return value;
  const object = value as Record<string, unknown>;
  return object.state === "observed" || object.state === "hypothesis"
    ? object.value
    : value;
}

function evidenceContainer(value: unknown, path: string): Record<string, Json> {
  const contents = evidenceValue(value);
  const container = Array.isArray(contents) ? contents : record(contents, path);
  if (
    !Array.isArray(container) &&
    (container.state === "unknown" || container.state === "absent")
  )
    invalid(
      path,
      "has an unresolved parent. Replace the entire observed field.",
    );
  return container as Record<string, Json>;
}

function ownValue(
  value: Json | undefined,
  key: string | number,
): Json | undefined {
  if (value !== null && typeof value === "object" && Object.hasOwn(value, key))
    return (value as Record<string, Json>)[key];
}

function unwrap(
  value: Json,
  path: string,
  evidence: FieldEvidence[],
  replaced: ReadonlyMap<string, Json | undefined>,
  original?: Json,
): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value))
    return value.map((entry, index) =>
      unwrap(
        entry,
        pointer(path, index),
        evidence,
        replaced,
        ownValue(original, index),
      ),
    );

  const object = record(value, path);
  if (fieldStates.some((state) => state === object.state)) {
    const state = oneOf(object.state, pointer(path, "state"), fieldStates);
    const known = state === "observed" || state === "hypothesis";
    shape(
      value,
      path,
      known
        ? ["state", "value", "source", "reason"]
        : ["state", "source", "reason"],
    );
    const source = optional(object.source, pointer(path, "source"), string);
    const reason =
      state === "hypothesis"
        ? string(object.reason, pointer(path, "reason"))
        : optional(object.reason, pointer(path, "reason"), string);
    const knownValue = known
      ? json(object.value, pointer(path, "value"))
      : undefined;
    evidence.push({
      path,
      state,
      value: replaced.has(path)
        ? knownValue
        : (ownValue(original, "value") ?? knownValue),
      source,
      reason,
      replaced: replaced.get(path),
    });
    return knownValue === undefined
      ? undefined
      : unwrap(
          knownValue,
          path,
          evidence,
          replaced,
          ownValue(original, "value"),
        );
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      unwrap(
        entry,
        pointer(path, key),
        evidence,
        replaced,
        ownValue(original, key),
      ),
    ]),
  );
}

export function readEvidence(raw: unknown, hypothesis?: string): CaseEvidence {
  const input = record(json(raw, ""), "") as Record<string, Json>;
  if (input.version !== 1) invalid("/version", "must be 1");
  const values = structuredClone(input);
  const hypotheses =
    values.hypotheses === undefined
      ? {}
      : record(values.hypotheses, "/hypotheses");
  const replaced = new Map<string, Json | undefined>();
  if (hypothesis && !Object.hasOwn(hypotheses, hypothesis))
    invalid("/hypotheses", `does not define ${hypothesis}`);

  for (const [name, definition] of Object.entries(hypotheses)) {
    const path = pointer("/hypotheses", name);
    const entry = shape(definition, path, ["reason", "overrides"]);
    const reason = string(entry.reason, pointer(path, "reason"));
    const overrides = record(entry.overrides, pointer(path, "overrides"));
    if (!Object.keys(overrides).length)
      invalid(path, "must contain an override");
    if (name !== hypothesis) continue;
    const paths = Object.keys(overrides).sort();
    for (const [index, field] of paths.entries()) {
      if (paths[index + 1]?.startsWith(`${field}/`))
        invalid(field, "has an overlapping hypothesis override");
      const value = json(overrides[field], pointer(path, "overrides"));
      replaced.set(field, replaceEvidence(values, field, value, reason));
    }
  }
  delete values.hypotheses;
  const evidence: FieldEvidence[] = [];
  return {
    input,
    evidence,
    values: record(unwrap(values, "", evidence, replaced, input), ""),
  };
}
