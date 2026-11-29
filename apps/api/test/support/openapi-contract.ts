/**
 * Bộ kiểm tra response theo contracts/openapi.json, dùng chung cho test của apps/api.
 * Nằm ngoài src/ nên không vào bản build.
 */
import { readFileSync } from "node:fs";

// ---------- Kiểm tra response theo contracts/openapi.json (docs/10-test-plan.md) ----------
// Bộ kiểm tra tối thiểu cho các keyword mà schema Order/User/PageMeta dùng; không thêm dependency mới.
export type Schema = Record<string, unknown>;
export const OPENAPI = JSON.parse(
  readFileSync(new URL("../../../../contracts/openapi.json", import.meta.url), "utf8")
) as { components: { schemas: Record<string, Schema> }; paths: Record<string, Record<string, Schema>> };

const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  "date-time": /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
  email: /^[^@\s]+@[^@\s]+$/
};

export function contractErrors(value: unknown, schema: Schema, path = "$"): string[] {
  if (typeof schema.$ref === "string") {
    return contractErrors(value, OPENAPI.components.schemas[schema.$ref.split("/").pop() as string], path);
  }
  if (value === null) return schema.nullable === true ? [] : [`${path}: null không được phép`];
  const errs: string[] = [];
  const type = schema.type as string | undefined;
  const actual = Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  if (type && !(type === actual || (type === "number" && actual === "integer"))) {
    return [`${path}: cần ${type}, nhận ${actual}`];
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errs.push(`${path}: ngoài enum`);
  if (typeof value === "string") {
    const len = Array.from(value).length;
    if (typeof schema.minLength === "number" && len < schema.minLength) errs.push(`${path}: ngắn hơn minLength`);
    if (typeof schema.maxLength === "number" && len > schema.maxLength) errs.push(`${path}: dài hơn maxLength`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value)) errs.push(`${path}: sai pattern`);
    const fmt = FORMATS[schema.format as string];
    if (fmt && !fmt.test(value)) errs.push(`${path}: sai format ${String(schema.format)}`);
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) errs.push(`${path}: nhỏ hơn minimum`);
    if (typeof schema.maximum === "number" && value > schema.maximum) errs.push(`${path}: lớn hơn maximum`);
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, i) => errs.push(...contractErrors(item, schema.items as Schema, `${path}[${i}]`)));
  }
  if (actual === "object") {
    const obj = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const key of (schema.required ?? []) as string[]) {
      if (!(key in obj)) errs.push(`${path}.${key}: thiếu field bắt buộc`);
    }
    for (const [key, v] of Object.entries(obj)) {
      if (key in props) errs.push(...contractErrors(v, props[key], `${path}.${key}`));
      else if (schema.additionalProperties === false) errs.push(`${path}.${key}: field ngoài contract`);
    }
  }
  return errs;
}

/** Schema response JSON của một operation trong OpenAPI. */
export function responseSchema(path: string, method: string, status: string): Schema {
  const op = OPENAPI.paths[path][method] as { responses: Record<string, { content: Record<string, { schema: Schema }> }> };
  return op.responses[status].content["application/json"].schema;
}
