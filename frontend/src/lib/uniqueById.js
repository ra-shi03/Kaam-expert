/** Drops repeated entries with the same _id (a list must never show one booking twice). */
export function uniqueById(list) {
  const seen = new Set()
  return (Array.isArray(list) ? list : []).filter((item) => {
    const id = String(item?._id ?? '')
    if (!id) return true
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}
