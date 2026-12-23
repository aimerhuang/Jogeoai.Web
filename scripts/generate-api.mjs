import { readFile, writeFile, mkdir } from 'node:fs/promises'
import openapiTS, { astToString } from 'openapi-typescript'
const source = process.argv[2] || 'http://localhost:5260/openapi/v1.json'
const supplementSource =
  process.argv[3] ||
  (/^https?:\/\//.test(source) ? new URL('/swagger/v1/swagger.json', source).href : undefined)
if (!supplementSource) throw new Error('离线生成需同时传入 OpenAPI 与 Swagger JSON 文件。')
async function readSchema(location) {
  return /^https?:\/\//.test(location)
    ? await fetch(location, { signal: AbortSignal.timeout(15000) }).then(async (response) => {
        if (!response.ok) throw new Error(`OpenAPI 请求失败：HTTP ${response.status}`)
        return response.json()
      })
    : JSON.parse(await readFile(location, 'utf8'))
}
const [schema, supplement] = await Promise.all([readSchema(source), readSchema(supplementSource)])
// ASP.NET OpenAPI 保留 record 必填性；Swagger 正确描述 JsonStringEnumConverter
// 和 AnalyticsOpenApiOperationFilter。两者合并，避免生成数字枚举或遗漏筛选字段。
for (const [name, definition] of Object.entries(supplement.components?.schemas ?? {})) {
  if (
    schema.components.schemas[name] &&
    definition.type === 'string' &&
    Array.isArray(definition.enum)
  ) {
    schema.components.schemas[name] = definition
  }
}
for (const [path, methods] of Object.entries(supplement.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    const target = schema.paths[path]?.[method]
    if (!target || !Array.isArray(operation.parameters)) continue
    const parameters = new Map(
      (target.parameters ?? []).map((item) => [`${item.in}:${item.name}`, item]),
    )
    for (const item of operation.parameters) {
      if (!parameters.has(`${item.in}:${item.name}`))
        parameters.set(`${item.in}:${item.name}`, item)
    }
    target.parameters = [...parameters.values()]
  }
}
const output = new URL('../src/types/generated/api.ts', import.meta.url)
const ast = await openapiTS(schema, { alphabetize: true, defaultNonNullable: false })
await mkdir(new URL('.', output), { recursive: true })
await writeFile(output, '// 由 npm run api:generate 生成，请勿手动修改。\n' + astToString(ast))
console.log(`已生成 ${Object.keys(schema.paths).length} 个路径的类型：src/types/generated/api.ts`)
