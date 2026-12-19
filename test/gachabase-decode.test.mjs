import { isDeepStrictEqual } from 'node:util'
import { checker, mod } from './_helper.mjs'

const { decodePage } = await import(mod('src/sources/gachabase/decode.mjs'))
const { check, finish } = checker()

// 保留 __data.json 的局部索引与跨行 Promise，手写最小表以免测试复刻解码逻辑。
const layout = [
  { gameId: 1, language: 2, branch: 3, revisions: 4 }, 'hsr', 'chs', 'beta', { latest: 5 },
  { branch: 3, version: 6, design_revision: 7, resource_revision: 8 }, '4.7.55', 17442969, 17425164
]
const catalog = [{ dataRequest: 1, streamed: 3 }, ['Promise', 2], 7, true]
const chunk = {
  type: 'chunk', id: 7,
  data: [
    { error: 1, redirect: 1, data: 2 }, null, { entries: 3, filters: 4 }, [5], [],
    { id: 6, name: 7, display_name: -1 }, 1001, { text: 8 }, '三月七'
  ]
}
function response (page, chunks = []) {
  const nodes = [{ type: 'data', data: layout }, null, { type: 'data', data: page }]
  return [{ type: 'data', nodes }, ...chunks].map(row => JSON.stringify(row)).join('\r\n') + '\r\n'
}

const text = response(catalog, [{ type: 'chunk', id: 2, data: [null] }, chunk])
const { revision, data } = decodePage(text, 'hsr')
check('按 Promise 引用的编号匹配分块，保留原始修订信息', isDeepStrictEqual(revision,
  { branch: 'beta', version: '4.7.55', design_revision: 17442969, resource_revision: 17425164 }))
check('解包目录、嵌套名称、空数组与未定义字段', isDeepStrictEqual(data,
  { entries: [{ id: 1001, name: { text: '三月七' }, display_name: undefined }], filters: [] }))
const detail = response([{ data: 1 }, ['Promise', 2], 7], [{ ...chunk, data: [{ data: 1 }, { dto: 2 }, { id: 3 }, 1001] }])
check('详情以 data 引用分块', decodePage(detail, 'hsr').data.dto.id === 1001)
const inline = [{ dataRequest: 1, streamed: 2 }, { data: 3 }, false, { entries: 4 }, []]
check('同步目录不要求分块', isDeepStrictEqual(decodePage(response(inline), 'hsr').data, { entries: [] }))
check('同步时间线保留直接返回的字段', isDeepStrictEqual(
  decodePage(response([{ timelineRevisions: 1 }, [2], { branch: 3 }, 'release']), 'hsr').data,
  { timelineRevisions: [{ branch: 'release' }] }))

for (const [name, input] of [
  ['非 JSON', '<html>'],
  ['游戏错配', text.replace('"hsr"', '"gi"')],
  ['语言错配', text.replace('"chs"', '"en"')],
  ['分支错配', text.replace('"beta"', '"release"')],
  ['数据与页面分支不一致', response([{ dataRequest: 1 }, { data: 2 }, { version: 3 }, { branch: 4 }, 'release'])],
  ['修订号缺失', text.replace('17425164', 'null')],
  ['分块截断', response(catalog)],
  ['分块重复', response(catalog, [chunk, chunk])],
  ['请求失败', response(catalog, [{ ...chunk, error: [500] }])],
  ['页面重定向', response([{ dataRequest: 1 }, { redirect: 2, data: 3 }, '/home', {}])],
  ['索引越界', response([{ dataRequest: 2 }])],
  ['循环引用', response([{ dataRequest: 0 }])]
]) {
  let error
  try { decodePage(input, 'hsr') } catch (e) { error = e }
  check(`拒绝${name}`, error instanceof Error && /[\u4e00-\u9fff]/.test(error.message))
}

finish()
