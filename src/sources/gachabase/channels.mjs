/** 官网默认的最新 beta 快照。/all 是分类合并目录，星铁书籍另有独立的 ID 空间。 */
const PAGES = {
  gi: {
    character: 'characters',
    weapon: 'weapons',
    artifact: 'artifacts',
    item: 'inventory/all',
    book: 'archive/books',
    readable: 'archive/readables',
    tutorial: 'tutorials/all',
    diff: 'changelog'
  },
  hsr: {
    character: 'characters',
    lightcone: 'lightcones',
    relicset: 'relics',
    planar: 'planar-ornaments',
    item: 'items/all',
    book: 'items/books',
    tutorial: 'tutorials/all',
    diff: 'changelog'
  },
  zzz: {
    character: 'agents',
    weapon: 'w-engines',
    bangboo: 'bangboo',
    equipment: 'drive-discs',
    item: 'items/all',
    monster: 'enemies/all',
    tutorial: 'tutorials/all',
    achievement: 'achievements/normal',
    'achievement-arcade': 'achievements/arcade',
    'achievement-mewmew': 'achievements/mewmew',
    diff: 'changelog',
    timeline: 'timeline'
  }
}

export const GACHABASE_CHANNELS = Object.entries(PAGES).flatMap(([game, pages]) =>
  Object.entries(pages).map(([page, endpoint]) => {
    const single = page === 'diff' || page === 'timeline'
    return {
      id: `gachabase:${game}:${page}`,
      source: 'gachabase',
      game,
      page,
      pageKey: page,
      kind: single ? 'single' : 'page',
      endpoint,
      detail: !single && page !== 'item' && !page.startsWith('achievement')
    }
  }))

// 列表有 /all，详情必须使用分类路径。
const TUTORIALS = {
  gi: { 1: 'elements', 2: 'adventure', 3: 'enemies', 4: 'system' },
  hsr: { 1: 'battle', 2: 'adventure', 3: 'system', 4: 'simulated-universe', 5: 'currency-wars' },
  zzz: { 10000: 'combat-rules', 20000: 'stage-gameplay', 30000: 'hollow-exploration', 40000: 'neighborhood-info', 50000: 'ridu-encyclopedia', 60000: 'enemy-intelligence' }
}
const ENEMIES = { 1: 'normal', 2: 'elite', 3: 'boss', 4: 'notorious-boss' }

export function pageUrl (game, endpoint) {
  return `https://${game}.gachabase.net/${endpoint}/beta/__data.json?lang=chs`
}

export function detailPath ({ game, page, endpoint }, row) {
  const slug = row.slug || String(row.id)
  if (typeof slug !== 'string' || !/^[a-z0-9_-]+$/i.test(slug)) throw new Error(`条目 ${row.id} 的详情路径无效`)
  if (game === 'gi' && page === 'character') {
    // 旅行者的记录 id 按元素区分，网址和详情则用角色 id + 技能组。
    const suffix = row.multi_depot ? `/${row.depot_id}` : ''
    const route = `characters/${row.character_id}${suffix}/${slug}`
    if (!Number.isSafeInteger(row.character_id) || !Number.isSafeInteger(row.depot_id) || row.href !== '/' + route) {
      throw new Error(`角色 ${row.id} 的技能组或路径不符`)
    }
    return route
  }
  if (page === 'tutorial') {
    const category = TUTORIALS[game][row.tutorial_type_id ?? row.tutorial_category_id]
    endpoint = 'tutorials/' + (category || (game === 'zzz' ? 'other-tutorials' : 'other'))
  }
  if (page === 'monster') {
    if (!ENEMIES[row.strength_id]) throw new Error(`敌人 ${row.id} 的分类无效`)
    endpoint = 'enemies/' + ENEMIES[row.strength_id]
  }
  return `${endpoint}/${row.id}/${slug}`
}
