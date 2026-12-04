// Bound initial layout work while keeping every record in the searchable document.
export function groupedSections(parts, estimatedHeight) {
  if (parts.length < 128) return parts.join("");
  const groups = [];
  for (let i = 0; i < parts.length; i += 32) {
    const group = parts.slice(i, i + 32);
    groups.push('<div class="record-group" style="--group-height:' +
      group.length * estimatedHeight + 'px">' + group.join("") + "</div>");
  }
  return groups.join("");
}
