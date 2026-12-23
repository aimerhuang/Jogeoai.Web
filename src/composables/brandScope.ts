let lastBrandId = ''

/**
 * 切换品牌后页面按 key 重建，但 URL query 仍是上一个品牌的筛选；其中提问、分组、竞品 ID 只属于原品牌，
 * 沿用会让后端返回 404。分析页初始化筛选时调用：与上次初始化时的品牌不同返回 true，调用方应丢弃这些 ID。
 * 首次进入（深链接、刷新）没有记录，保留 URL 中的筛选；品牌为空（加载中）不记录。
 */
export function brandChangedSinceLastPage(brandId: string): boolean {
  if (!brandId) return false
  const changed = lastBrandId !== '' && lastBrandId !== brandId
  lastBrandId = brandId
  return changed
}
