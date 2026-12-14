// Compare calendar days in the user's local timezone, including both boundary days.
export function matchesDateRange(value, start, end) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || (start && end && start > end)) return false
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  return (!start || day >= start) && (!end || day <= end)
}
