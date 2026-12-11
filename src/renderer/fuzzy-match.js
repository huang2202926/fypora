export const PINYIN_INITIALS = Object.freeze({
  加: 'j', 粗: 'c', 斜: 'x', 体: 't', 删: 's', 除: 'c', 线: 'x',
  行: 'h', 内: 'n', 代: 'd', 码: 'm', 块: 'k', 插: 'c', 入: 'r',
  链: 'l', 接: 'j', 表: 'b', 格: 'g', 引: 'y', 用: 'y', 任: 'r',
  务: 'w', 列: 'l', 无: 'w', 序: 'x', 有: 'y', 清: 'q', 格: 'g',
  式: 's', 一: 'y', 二: 'e', 三: 's', 四: 's', 五: 'w', 六: 'l',
  级: 'j', 标: 'b', 题: 't', 普: 'p', 通: 't', 正: 'z', 文: 'w',
  段: 'd', 落: 'l', 新: 'x', 建: 'j', 打: 'd', 开: 'k', 保: 'b',
  存: 'c', 另: 'l', 为: 'w', 导: 'd', 出: 'c', 件: 'j', 夹: 'j',
  视: 's', 图: 't', 即: 'j', 时: 's', 源: 'y', 分: 'f', 栏: 'l',
  主: 'z', 浅: 'q', 色: 's', 深: 's', 跟: 'g', 随: 's', 系: 'x',
  统: 't', 专: 'z', 注: 'z', 字: 'z', 机: 'j', 侧: 'c', 边: 'b',
  外: 'w', 观: 'g', 偏: 'p', 好: 'h', 设: 's', 置: 'z', 查: 'c',
  找: 'z', 替: 't', 换: 'h', 快: 'k', 速: 's', 关: 'g', 闭: 'b',
  签: 'q', 页: 'y', 下: 'x', 选: 'x', 中: 'z', 当: 'd', 前: 'q',
  方: 'f', 空: 'k', 于: 'y', 撤: 'c', 销: 'x', 重: 'c', 做: 'z',
  剪: 'j', 切: 'q', 复: 'f', 制: 'z', 粘: 'z', 贴: 't', 全: 'q',
  最: 'z', 近: 'j', 模: 'm', 切: 'q', 隐: 'y', 藏: 'c', 显: 'x',
  示: 's', 到: 'd', 转: 'z', 跳: 't', 命: 'm', 令: 'l', 面: 'm',
  板: 'b', 档: 'd', 笔: 'b', 记: 'j', 目: 'm', 录: 'l',
  大: 'd', 纲: 'g', 预: 'y', 览: 'l', 帮: 'b', 助: 'z', 编: 'b',
  辑: 'j', 刷: 's', 删: 's', 移: 'y', 回: 'h', 收: 's', 站: 'z',
  拼: 'p', 写: 'x', 检: 'j', 查: 'c', 自: 'z', 动: 'd', 恢: 'h',
  态: 't', 状: 'z', 词: 'c', 数: 's', 上: 's', 一: 'y', 步: 'b',
  个: 'g', 整: 'z', 改: 'g', 变: 'b', 名: 'm', 称: 'c', 资: 'z',
  管: 'g', 理: 'l', 器: 'q', 片: 'p', 路: 'l', 径: 'j', 地: 'd',
  址: 'z', 实: 's', 现: 'x', 混: 'h', 合: 'h', 排: 'p', 版: 'b'
});

export function toPinyinInitials(text) {
  let result = '';
  for (const ch of String(text ?? '')) {
    if (Object.hasOwn(PINYIN_INITIALS, ch)) {
      result += PINYIN_INITIALS[ch];
    } else if (/[a-z0-9]/iu.test(ch)) {
      result += ch.toLowerCase();
    }
  }
  return result;
}

function subsequenceScore(haystack, needle) {
  if (!needle) return 0;
  let pos = 0;
  let gaps = 0;
  let lastMatch = -1;

  for (const ch of needle) {
    const found = haystack.indexOf(ch, pos);
    if (found < 0) return 0;
    if (lastMatch >= 0) {
      gaps += found - lastMatch - 1;
    }
    lastMatch = found;
    pos = found + 1;
  }
  return Math.max(10, 300 - gaps * 8);
}

export function fuzzyScore(text, query) {
  const normalizedQuery = String(query ?? '').trim().toLowerCase();
  if (!normalizedQuery) return 1;

  const normalizedText = String(text ?? '').toLowerCase();
  if (!normalizedText) return 0;

  const exactIndex = normalizedText.indexOf(normalizedQuery);
  if (exactIndex >= 0) {
    return 1000 - exactIndex + (exactIndex === 0 ? 200 : 0);
  }

  const initials = toPinyinInitials(text);
  if (initials) {
    const pinyinIndex = initials.indexOf(normalizedQuery);
    if (pinyinIndex >= 0) {
      return 700 - pinyinIndex + (pinyinIndex === 0 ? 100 : 0);
    }
    const pinyinSub = subsequenceScore(initials, normalizedQuery);
    if (pinyinSub > 0) {
      return pinyinSub + 100;
    }
  }

  return subsequenceScore(normalizedText, normalizedQuery);
}
