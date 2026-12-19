import path from 'node:path'
import { contentHash, fetchText, log, readJson, runPool, sleep, writeJsonAtomic } from '../../core/io.mjs'
import { recordDir } from '../../core/paths.mjs'
import { CHANNEL_STATUS as STATUS } from '../../schema/index.mjs'
import { detailPath, pageUrl } from './channels.mjs'
import { decodePage } from './decode.mjs'

const HAN = /\p{Script=Han}/u

function label (row) {
  const name = row.display_name || row.name?.text || row.title?.text || ''
  return { name: typeof name === 'string' ? name : '', rarity: row.rarity ?? row.rarity_id ?? '' }
}

function catalogEntries (channel, data) {
  if (!Array.isArray(data.entries) || !data.entries.length) throw new Error('目录为空或形状不符')
  const ids = new Set()
  return data.entries.map(row => {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || ids.has(row.id)) {
      throw new Error(`目录记录键无效或重复：${row?.id}`)
    }
    ids.add(row.id)
    return { id: String(row.id), row, route: channel.detail ? detailPath(channel, row) : null }
  })
}

// 资源表由整页共享。每条记录只携带自己引用的资源，不复制其他条目的图片。
function catalogRecord (row, assets) {
  const iconHash = row.icon_path_hash || row.assets?.square_icon_path_hash ||
    row.assets?.small_icon_path_hash || row.assets?.icon_path_hash
  const used = {}
  function collect (obj) {
    for (const [key, value] of Object.entries(obj)) {
      if (value && typeof value === 'object') collect(value)
      else if (key.endsWith('_path_hash') && assets?.[value]) used[value] = assets[value]
    }
  }
  collect(row)
  return { ...row, icon: used[iconHash]?.url, refs: { assets: used } }
}

function sameRevision (a, b) {
  return a?.version === b.version && a.design_revision === b.design_revision && a.resource_revision === b.resource_revision
}

async function fetchDetail (entry, game, revision, fetchImpl) {
  const response = await fetchImpl(pageUrl(game, entry.route))
  if (!response.ok) throw new Error(`HTTP ${response.status || response.error}`)
  const { data, revision: actual } = decodePage(response.text, game)
  const row = entry.row
  if (!sameRevision(actual, revision) || (data.version_tag && data.version_tag !== revision.version)) {
    throw new Error('目录与详情版本不一致')
  }
  if (data.dto?.id !== (row.character_id ?? row.id) ||
      (row.depot_id != null && (data.depot_id !== row.depot_id || data.dto.depot_id !== row.depot_id))) {
    throw new Error('详情 ID 或技能组不符')
  }
  return data
}

/** 请求失败的条目整条沿用旧文件，成功的条目可在相同目录的重试中复用。 */
async function saveEntries (channel, options, previous, { entries, data, revision, indexHash, useDetailText }) {
  const { dataDir, mode, withDetails, fetchImpl = fetchText, concurrency = 4 } = options
  const dir = recordDir(dataDir, channel)
  const pending = new Set(previous.failedIds)
  const resume = mode !== 'full' && previous.indexHash === indexHash && pending.size > 0
  const rows = await runPool(entries, concurrency, async entry => {
    const { id, row, route } = entry
    const file = path.join(dir, id + '.json')
    const old = route ? await readJson(file) : null
    // 仅续抓同一目录中已知的失败项时复用其余记录。旧详情可能属于回滚前的另一份目录。
    if (resume && !pending.has(id) && old?.detail && old.sourceMeta?.detailHash === indexHash) {
      return { id, recordLabel: label(old), complete: true, skipped: true }
    }

    let detail = old?.detail
    let detailHash = pending.has(id) ? undefined : old?.sourceMeta?.detailHash
    let detailRevision = old?.sourceMeta?.detailRevision
    if (route && withDetails) {
      try {
        detail = await fetchDetail(entry, channel.game, revision, fetchImpl)
        if (useDetailText) {
          // 未命名的测试武器也有简中类别。保留原名空值，不用英文目录或网址补名。
          const category = detail.refs?.weapon_types?.[detail.dto.weapon_type_id]?.name?.text
          const name = label(detail.dto).name
          if (!HAN.test(name) && (!HAN.test(category) || (name && name === label(row).name))) {
            throw new Error('武器详情缺少简中文本')
          }
        }
        detailHash = indexHash
        detailRevision = revision
      } catch (error) {
        return { id, recordLabel: old && label(old), error: `条目 ${id} 详情失败：${error.message}` }
      } finally {
        if (options.delay !== false) await sleep(100 + Math.random() * 120)
      }
    }
    const record = useDetailText ? catalogRecord(detail.dto, detail.refs?.assets) : catalogRecord(row, data.refs?.assets)
    record.sourceMeta = { source: 'gachabase', language: 'chs', revision, route, detailHash, detailRevision }
    if (detail) record.detail = detail
    await writeJsonAtomic(file, record)
    return { id, recordLabel: label(record), complete: !route || detailHash === indexHash }
  })

  const failures = rows.filter(item => item.error)
  const skipped = rows.filter(item => item.skipped).length
  const saved = rows.filter(item => item.recordLabel)
  return {
    status: failures.length === rows.length ? STATUS.FAILED : STATUS.OK,
    records: saved.length, fetched: rows.length - skipped - failures.length, skipped,
    failed: failures.length, error: failures[0]?.error || '',
    ids: saved.map(item => item.id), labels: Object.fromEntries(saved.map(item => [item.id, item.recordLabel])),
    failedIds: failures.map(item => item.id), detailsComplete: rows.every(item => item.complete)
  }
}

async function harvestChannel (channel, options, previous) {
  const { game, page, endpoint } = channel
  const { dataDir, fetchImpl = fetchText, mode, withDetails } = options
  const healthy = [STATUS.OK, STATUS.SKIPPED].includes(previous.status) && !previous.error &&
    (!withDetails || !channel.detail || previous.detailsComplete)
  const incremental = mode !== 'full' && healthy
  const conditional = incremental && previous.lastModified
  const headers = conditional ? { 'if-modified-since': previous.lastModified } : {}
  const response = await fetchImpl(pageUrl(game, endpoint), { headers })
  const skip = { status: STATUS.SKIPPED, skipped: previous.records || 0 }
  if (response.status === 404) return { status: STATUS.ABSENT, error: 'HTTP 404' }
  if (response.status === 304 && conditional) return skip
  if (!response.ok || response.status === 304) throw new Error(`目录失败 HTTP ${response.status || response.error}`)

  // 返回体同时包含版本号、设计修订、资源修订和目录。版本不变的热修也会改变指纹。
  const indexHash = contentHash(response.text)
  if (incremental && indexHash === previous.indexHash) return skip
  const { data, revision } = decodePage(response.text, game)
  const meta = { indexHash, lastModified: response.lastModified || '', version: revision.version, revision }
  if (channel.kind === 'single') {
    const revisions = page === 'diff' ? data.revisions : data.timelineRevisions
    if (!Array.isArray(revisions) || !revisions.length ||
        !revisions.every(item => typeof (page === 'diff' ? item?.revision : item)?.version === 'string')) {
      throw new Error('更新记录或时间线无效')
    }
    await writeJsonAtomic(path.join(recordDir(dataDir, channel), '__index.json'), data)
    return { ...meta, status: STATUS.OK, records: 1, fetched: 1, ids: ['__index'], labels: {}, detailsComplete: true }
  }

  const entries = catalogEntries(channel, data)
  // 部分 chs 目录实际整页为英文或占位符。按整页判断，避免误删 Saber 等合法名称。
  const localized = entries.some(({ row }) => HAN.test(label(row).name))
  const weapon = game === 'gi' && page === 'weapon'
  if (!localized && !(weapon && withDetails)) {
    const hint = weapon ? '，可加 --with-details 读取简中详情' : ''
    return { status: STATUS.UNVERIFIED, error: 'chs 目录没有可验证的中文名称，保留旧记录' + hint }
  }
  const result = await saveEntries(channel, options, previous, { entries, data, revision, indexHash, useDetailText: !localized })
  return { ...meta, ...result }
}

export async function harvestGachaBaseChannels (channels, options) {
  const file = path.join(options.dataDir, 'manifest.json')
  const manifest = await readJson(file, { channels: {} })
  manifest.channels ||= {}
  const results = []
  for (const channel of channels) {
    const { id, source, game, page, pageKey, kind } = channel
    const previous = manifest.channels[id] || {}
    const startedAt = Date.now()
    let outcome
    try {
      outcome = await harvestChannel(channel, options, previous)
    } catch (error) {
      log.error(`频道 ${id} 异常：${error.message}`)
      outcome = { status: STATUS.FAILED, error: error.message, failed: 1 }
    }
    const result = { id, records: 0, fetched: 0, skipped: 0, failed: 0, periods: 0, error: '', ...outcome, ms: Date.now() - startedAt }
    const { status, error, records, ids, labels, detailsComplete, indexHash, lastModified, version, revision, failedIds } = result
    const saved = status === STATUS.OK
      ? { records, ids, labels, detailsComplete, indexHash, lastModified, version, revision }
      : previous
    manifest.channels[id] = {
      records: 0, ...saved, source, game, page, pageKey, kind, status, error, fetchedAt: new Date().toISOString(),
      ...(failedIds?.length && { failedIds, detailsComplete: false })
    }
    await writeJsonAtomic(file, manifest)
    results.push(result)
    options.onChannel?.(result)
    if (options.delay !== false && channel !== channels.at(-1)) await sleep(100 + Math.random() * 120)
  }
  return results
}
