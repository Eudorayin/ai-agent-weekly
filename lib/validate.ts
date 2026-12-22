/**
 * 共享校验工具 —— 数据管道的"守门规则"集中在这里。
 *
 * 为什么要抽成一个独立文件：抓取层（第一层）和翻译层（第三层）都要校验，
 * 但它们校验的东西不同、又都不能各写一套（重复 = 迟早不一致）。把规则做成
 * 无依赖的纯函数放进这里，谁需要谁 import，实现"一处定义、多处生效"。
 *
 * 两层职责：
 *   - 入口（抓取层）：防"垃圾进"。数据一进来就筛，因为入库后会被很多消费者
 *     直接读取（比如 /stories 页面绕过翻译层直读数据库），晚拦不如早拦。
 *   - 出口（翻译层）：防"垃圾出"。所有源汇入周刊前最后一刀，统一截断畸形
 *     数组和超长文本，保护"写周刊"这一条路。
 *
 * 分析层（AI 生成）刻意不加硬校验：输出本就不规整、容易误伤，而且下游两层
 * 已经能兜住，重复设卡只增成本不增安全。
 */

/** 列表类字段（takeaways / concepts 等）的最大保留条数。 */
export const MAX_LIST_ITEMS = 8;
/** 单条文本字段的最大字符数，超出部分截断。 */
export const MAX_TEXT_CHARS = 2000;

/**
 * 标题/文本是否有效：去空白后非空。
 * 抓取层用来丢弃空标题条目。
 */
export function hasText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * 数值归一化：非数字、NaN、负数一律归 0。
 * 抓取层用来处理 API 返回的 points / comments / stars 等字段。
 */
export function safeNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * URL 兜底：只接受 http(s) 协议，否则退回 fallback。
 * 抓取层用来保证每条素材都有可点开的合法链接。
 */
export function safeUrl(value: string | null | undefined, fallback: string): string {
  if (hasText(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return value;
    } catch {
      // 非法 URL，落到下面的兜底
    }
  }
  return fallback;
}

/**
 * 解析 JSON 字符串数组并截断到 max 条：这是翻译层"出口兜底"的核心。
 * 模型偶尔会吐出 525 条 takeaways，这一刀保证进周刊的素材不会畸形。
 * 解析失败（非数组/坏 JSON）返回空数组，而不是让脏数据继续传播。
 */
export function clampList(value: string | null | undefined, max = MAX_LIST_ITEMS): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, max);
  } catch {
    return [];
  }
}

/**
 * 单条文本限长：防止一段失控的输出（比如整篇摘要塞进一个字段）污染周刊提示词。
 */
export function clampText(value: string | null | undefined, max = MAX_TEXT_CHARS): string {
  if (!hasText(value)) return '';
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
