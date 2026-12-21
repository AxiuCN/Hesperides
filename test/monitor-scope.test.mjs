// 源监控的 runtime 范围：必须与消费方（Atlas-Plugin）的运行期口径一致
//
// 背景：每日档此前是「nanoka 全量 + 玉璃终局」，多监控了插件停抓的 gi 深渊/危战，
// 漏掉了三个前瞻源与两个口径辅助页——超前层源挂掉只能在周任务发现。本套件锁住构成。
import { mod, checker } from './_helper.mjs'

const { pickRuntimeChannels, CONSUMER_SKIP_IDS, CONSUMER_PREVIEW_IDS, CONSUMER_UTILITY_IDS, parseArgs, selectChannels } =
  await import(mod('tools/validate-sources.mjs'))

const { check, finish } = checker()

console.log('=== ① 合成频道：按消费方口径过滤 ===')
{
  const dirty = [
    { id: 'nanoka:gi:character', source: 'nanoka' },
    { id: 'nanoka:gi:tower', source: 'nanoka' },
    { id: 'nanoka:gi:leyline', source: 'nanoka' },
    { id: 'alioth:gi:abyss', source: 'alioth' },
    { id: 'alioth:gi:weapon', source: 'alioth' },
    { id: 'alioth:textmap:gi', source: 'alioth' },
    { id: 'lunaris:gi:tower', source: 'lunaris' },
    { id: 'lunaris:gi:leyline', source: 'lunaris' },
    { id: 'gensri:gi:stygian', source: 'gensri' },
    { id: 'gensri:gi:character', source: 'gensri' }
  ]
  const picked = pickRuntimeChannels(dirty, ['alioth:gi:abyss']).map((channel) => channel.id)
  check('保留 nanoka、玉璃终局、前瞻源与口径辅助页',
    ['nanoka:gi:character', 'alioth:gi:abyss', 'lunaris:gi:tower', 'lunaris:gi:leyline', 'gensri:gi:stygian']
      .every((id) => picked.includes(id)), picked.join(', '))
  check('剔除停抓页、玉璃非终局页 / TextMap 与未登记的源',
    !picked.includes('nanoka:gi:tower') && !picked.includes('nanoka:gi:leyline') &&
    !picked.includes('alioth:gi:weapon') && !picked.includes('alioth:textmap:gi') &&
    !picked.includes('gensri:gi:character'), picked.join(', '))
}

console.log('\n=== ② 清单本身 ===')
check('停抓清单是 gi 深渊/危战', CONSUMER_SKIP_IDS.has('nanoka:gi:tower') && CONSUMER_SKIP_IDS.has('nanoka:gi:leyline'))
check('前瞻源含月亮网深渊/剧诗与强度研究院危战', CONSUMER_PREVIEW_IDS.join(',') === 'lunaris:gi:tower,lunaris:gi:rolecombat,gensri:gi:stygian')
check('口径辅助页含成长曲线与危战期表', CONSUMER_UTILITY_IDS.join(',') === 'alioth:gi:grow-curves,lunaris:gi:leyline')

console.log('\n=== ③ 真实频道表 ===')
{
  const registry = await import(mod('src/sources/registry.mjs'))
  const picked = pickRuntimeChannels(registry.ALL_CHANNELS, registry.ENDGAME_CHANNEL_IDS).map((channel) => channel.id)
  check('玉璃终局全部在范围内', registry.ENDGAME_CHANNEL_IDS.filter((id) => id.startsWith('alioth:')).every((id) => picked.includes(id)))
  check('停抓页不在范围内', !picked.includes('nanoka:gi:tower') && !picked.includes('nanoka:gi:leyline'))
  check('前瞻源与口径辅助页都在范围内', [...CONSUMER_PREVIEW_IDS, ...CONSUMER_UTILITY_IDS].every((id) => picked.includes(id)))
  const nanoka = registry.ALL_CHANNELS.filter((channel) => channel.source === 'nanoka')
  check('nanoka 只少了停抓的两页', picked.filter((id) => id.startsWith('nanoka:')).length === nanoka.length - 2)
}

console.log('\n=== ④ --skip-source ===')
{
  const registry = await import(mod('src/sources/registry.mjs'))
  const args = parseArgs(['--scope', 'all', '--skip-source', 'gachabase', '--skip-source', 'lunaris'])
  check('--skip-source 可重复', args.skipSources.join(',') === 'gachabase,lunaris', args.skipSources.join(','))
  const all = await selectChannels({ scope: 'all' })
  const skipped = await selectChannels({ scope: 'all', skipSources: ['gachabase'] })
  const gachabase = registry.ALL_CHANNELS.filter((channel) => channel.source === 'gachabase' && channel.kind !== 'text')
  check('不传 --skip-source 时 all 仍含 GachaBase', all.some((channel) => channel.source === 'gachabase'))
  check('--skip-source 按源剔除频道', skipped.length === all.length - gachabase.length && !skipped.some((channel) => channel.source === 'gachabase'))
}

finish()
