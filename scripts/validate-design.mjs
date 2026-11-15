// Dependency-free structural checks, NOT a full OpenAPI/MySQL/runtime validator.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'contracts/openapi.json'), 'utf8'));
const errors = [];
function check(value, at = '$') {
  if (!value || typeof value !== 'object') return;
  if (value.$ref) {
    const parts = value.$ref.replace(/^#\//, '').split('/');
    let target = spec;
    for (const part of parts) target = target?.[part];
    if (!target) errors.push(`Unresolved ref ${value.$ref} at ${at}`);
  }
  if (value.properties && value.required) {
    for (const key of value.required) if (!(key in value.properties)) errors.push(`Missing required property ${key} at ${at}`);
  }
  for (const [key, nested] of Object.entries(value)) check(nested, `${at}.${key}`);
}
check(spec);
const operations = new Set();
for (const [route, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    if (operations.has(op.operationId)) errors.push(`Duplicate operationId ${op.operationId}`);
    operations.add(op.operationId);
    for (const match of route.matchAll(/\{([^}]+)\}/g)) {
      if (!op.parameters?.some(p => p.in === 'path' && p.name === match[1] && p.required)) errors.push(`Missing path parameter ${route}`);
    }
    if (!Object.keys(op.responses).some(code => code.startsWith('2'))) errors.push(`No success response ${method} ${route}`);
  }
}
function walk(dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    if (entry.name === '.git' || entry.name === 'node_modules') return [];
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
for (const file of walk(root).filter(f => f.endsWith('.md'))) {
  const content = fs.readFileSync(file, 'utf8');
  for (const match of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const link = match[1].split('#')[0];
    if (!link || /^https?:/.test(link)) continue;
    if (!fs.existsSync(path.resolve(path.dirname(file), link))) errors.push(`Broken link ${file}: ${link}`);
  }
}
for (let i=1; i<=6; i++) if (!fs.existsSync(path.join(root, `docs/assignments/P${i}.md`))) errors.push(`Missing P${i}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`PASS: ${operations.size} API operations; refs, required fields, path parameters, local Markdown links and six assignments.`);
console.log('Not verified: application behavior, OpenAPI full-spec validation, SQL execution, cloud deployment.');
