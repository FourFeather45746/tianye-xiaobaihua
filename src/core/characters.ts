/**
 * 角色名录（data/characters.json）。
 *
 * 名录回答"这个人存不存在"，立绘表（portrait-moods.json）回答"这个人能不能画"。
 * T5.1 把这两件事混成一个白名单，结果是：姥姥姥爷、野孩子头领、接生婆子这些
 * **只活在剪影里、只可能在 present 里出场**的人物，一写进剧本就被判成"角色名打错了"。
 *
 * 分开之后三种情况各走各的：
 *   名录里有、有立绘  → 画
 *   名录里有、没立绘  → 放行，运行时跳过并提示"只在背景层"（这是正确写法）
 *   名录里没有        → 报错（这才是错字）
 *
 * core 不认识路径：这里只吃已经读进来的数据，读盘在 src/characters-source.ts。
 */

export interface CharacterEntry {
  id: string;
  /** 给作者看的名字（"姥姥姥爷""养父（老头）"），报错提示里直接用它 */
  name: string;
  /** 立绘角色 id（对应 manifest.portraits 的键）；null = 剪影人物，只有背景层 */
  portrait: string | null;
  chapters: string[];
  note?: string;
}

export interface CharacterRoster {
  entries: readonly CharacterEntry[];
  /** 主 id → 条目（别名不在这里，别名走 aliases 解析） */
  byId: ReadonlyMap<string, CharacterEntry>;
  /** 别名 → 主 id。characters.json 里的优先于 portrait-moods.json 里的（后者更旧） */
  aliases: Readonly<Record<string, string>>;
  /** 排序后的主 id，用于报错文案 */
  ids: readonly string[];
  /** 有名字但没立绘的人——报错时点给作者："你写的是不是这类角色？" */
  withoutPortrait: readonly CharacterEntry[];
}

const ID_RE = /^[a-z][a-z0-9_]*$/;

function fail(message: string): never {
  throw new Error(`[角色名录] ${message}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 把 data/characters.json 的原始对象变成可查询的名录。
 *
 * 这里做的是"跑一次就再也不必担心"的数据体检：id 重复、别名指向不存在的人、
 * portrait 写成空字符串——这些错误如果留到运行时，表现都是"画面里少了个人"，没人查得出来。
 */
export function createRoster(raw: unknown): CharacterRoster {
  if (!isRecord(raw)) fail('顶层必须是一个对象（{ characters: [...], aliases: {...} }）');

  const rawList = raw['characters'];
  if (!Array.isArray(rawList)) fail('characters 必须是数组');
  if (rawList.length === 0) fail('characters 是空的——名录至少要有一个角色');

  const entries: CharacterEntry[] = [];
  const byId = new Map<string, CharacterEntry>();

  for (let i = 0; i < rawList.length; i += 1) {
    const item: unknown = rawList[i];
    if (!isRecord(item)) fail(`characters[${i}] 必须是对象`);

    const id = item['id'];
    const name = item['name'];
    const portrait = item['portrait'];

    if (typeof id !== 'string' || !ID_RE.test(id)) {
      fail(`characters[${i}].id 非法：${JSON.stringify(id)}（只允许小写字母、数字、下划线）`);
    }
    if (typeof name !== 'string' || name.trim().length === 0) {
      fail(`characters[${i}]（${id}）缺少 name——报错提示要靠它说话`);
    }
    if (portrait !== null && typeof portrait !== 'string') {
      fail(`characters[${i}]（${id}）.portrait 只能是立绘 id 或 null（null = 剪影人物）`);
    }
    if (typeof portrait === 'string' && portrait.length === 0) {
      fail(`characters[${i}]（${id}）.portrait 是空字符串——没有立绘就写 null`);
    }
    if (byId.has(id)) fail(`角色 id 重复：${id}`);

    const chapters = Array.isArray(item['chapters'])
      ? item['chapters'].filter((c): c is string => typeof c === 'string')
      : [];

    const entry: CharacterEntry = {
      id,
      name: name.trim(),
      portrait: portrait as string | null,
      chapters,
      note: typeof item['note'] === 'string' ? item['note'] : undefined,
    };
    entries.push(entry);
    byId.set(id, entry);
  }

  const aliases: Record<string, string> = {};
  const rawAliases = raw['aliases'];
  if (rawAliases !== undefined) {
    if (!isRecord(rawAliases)) fail('aliases 必须是对象（别名 → 主 id）');
    for (const [alias, target] of Object.entries(rawAliases)) {
      if (typeof target !== 'string') fail(`aliases.${alias} 必须是字符串`);
      if (!byId.has(target)) fail(`aliases.${alias} 指向不存在的角色 ${target}`);
      if (byId.has(alias)) fail(`别名 ${alias} 与主 id 重名——这会让"按 id 查"的结果取决于查哪张表`);
      aliases[alias] = target;
    }
  }

  return {
    entries,
    byId,
    aliases,
    ids: [...byId.keys()].sort(),
    withoutPortrait: entries.filter((e) => e.portrait === null),
  };
}

/**
 * 这个 id（可能是别名）是不是名录里的人，是的话返回条目。
 *
 * 名字写错时返回 undefined —— 调用方据此区分"查无此人"（错误）和"有名字没立绘"（正常）。
 */
export function findCharacter(
  roster: CharacterRoster,
  role: string,
  extraAliases: Readonly<Record<string, string>> = {},
): CharacterEntry | undefined {
  // characters.json 的别名更新，覆盖 portrait-moods 里的旧别名
  const alias = roster.aliases[role] ?? extraAliases[role] ?? role;
  return roster.byId.get(alias);
}

/** 报错文案用：把没立绘的人列出来，作者一眼能认出"我写的是不是这一类" */
export function describeSilhouettes(roster: CharacterRoster): string {
  const names = roster.withoutPortrait.map((e) => `${e.id}（${e.name}）`);
  return names.length === 0 ? '（名录里没有剪影人物）' : names.join(' / ');
}
