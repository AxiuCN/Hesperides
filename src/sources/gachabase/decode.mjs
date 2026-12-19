import { parseJson } from '../../core/io.mjs'

// SvelteKit 的每个节点和分块各用一张 devalue 表。表内对象和数组存的是索引，
// 标量才是原值，连 Promise 的分块编号也要先查表。
function unpack (table, chunks = []) {
  if (!Array.isArray(table)) throw new Error('页面缺少数据表')
  const cache = []
  const pending = Symbol()
  function read (index) {
    if (index === -1) return undefined
    if (!Number.isInteger(index) || index < 0 || index >= table.length) throw new Error('页面数据索引无效')
    if (cache[index] === pending) throw new Error('页面数据存在循环引用')
    if (index in cache) return cache[index]
    cache[index] = pending
    const value = table[index]
    let result = value
    if (Array.isArray(value)) {
      if (value[0] === 'Promise') {
        const id = read(value[1])
        const [chunk, duplicate] = chunks.filter(row => row.id === id)
        if (!chunk || duplicate || chunk.error) throw new Error('页面数据分块缺失、重复或失败')
        result = unpack(chunk.data)
      } else {
        result = value.map(read)
      }
    } else if (value && typeof value === 'object') {
      result = Object.fromEntries(Object.entries(value).map(([key, ref]) => [key, read(ref)]))
    }
    cache[index] = result
    return result
  }
  return read(0)
}

/** 解包 GachaBase 简中 beta 页的 __data.json，不执行页面脚本。 */
export function decodePage (text, game) {
  if (typeof text !== 'string') throw new Error('页面响应缺少文本')
  const [root, ...chunks] = text.trim().split(/\r?\n/).map(parseJson)
  if (root?.type !== 'data' || !Array.isArray(root.nodes) || root.nodes.length < 2 ||
      chunks.some(row => row?.type !== 'chunk' || !Number.isInteger(row.id))) {
    throw new Error('页面响应格式无效')
  }
  if (root.nodes.some(node => node?.type === 'error')) throw new Error('页面节点返回错误')
  const layout = unpack(root.nodes[0]?.data)
  if (!layout?.gameId || layout.gameId !== game || layout.language !== 'chs' || layout.branch !== 'beta' || layout.invalidPath) {
    throw new Error('页面游戏、语言、分支或路径不符')
  }
  const revision = layout.revisions?.latest
  if (revision?.branch !== 'beta' || typeof revision.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(revision.version) ||
      ![revision.design_revision, revision.resource_revision].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('页面版本信息无效')
  }

  const page = unpack(root.nodes.at(-1)?.data, chunks)
  // 时间线直接给出修订列表，目录与详情则分别用 dataRequest 和 data 包装请求结果。
  if (Array.isArray(page?.timelineRevisions)) return { revision, data: page }
  const request = page?.dataRequest ?? page?.data
  if (request?.error || request?.redirect) throw new Error('页面数据请求出错或被重定向')
  const data = request?.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('页面缺少有效数据')
  if (data.version?.branch != null && data.version.branch !== 'beta') throw new Error('页面数据分支不符')
  return { revision, data }
}
