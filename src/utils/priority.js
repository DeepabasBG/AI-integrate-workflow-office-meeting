const PRIORITY_RANK = { High: 1, Medium: 2, Low: 3 };

function normalizePriority(value) {
  const clean = String(value || "").trim().toLowerCase();
  if (clean === "high") return "High";
  if (clean === "low") return "Low";
  return "Medium";
}

function sortActionItemsByPriority(items) {
  return [...items].sort(
    (a, b) => (PRIORITY_RANK[a.priority] || 99) - (PRIORITY_RANK[b.priority] || 99)
  );
}

module.exports = { PRIORITY_RANK, normalizePriority, sortActionItemsByPriority };
