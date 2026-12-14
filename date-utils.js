function addMonthsClamped(value, months) {
  const [year, month, day] = value.split("-").map(Number);
  const target = new Date(year, month - 1 + months, 1, 12);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(target.getDate()).padStart(2, "0")}`;
}

function daysBetweenDateKeys(from, to) {
  const toUtc = value => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return (toUtc(to) - toUtc(from)) / 86_400_000;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { addMonthsClamped, daysBetweenDateKeys };
} else {
  globalThis.addMonthsClamped = addMonthsClamped;
  globalThis.daysBetweenDateKeys = daysBetweenDateKeys;
}
