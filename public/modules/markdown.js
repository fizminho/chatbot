import { el } from "./dom.js";

function appendInline(parent, text) {
  const tick = String.fromCharCode(96);
  const pattern = new RegExp("(\\\\[[^\\\\]]+\\\\]\\\\(https:\\\\/\\\\/[^)\\\\s]+\\\\)|\\\\*\\\\*[^*]+\\\\*\\\\*|" + tick + "[^" + tick + "]+" + tick + "|\\\\*[^*]+\\\\*)", "g");
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) parent.append(document.createTextNode(text.slice(at, match.index)));
    const raw = match[0];
    let node;
    if (raw.startsWith("[")) {
      const parsed = raw.match(/^\\[([^\\]]+)\\]\\((https:\\/\\/[^)\\s]+)\\)$/);
      if (parsed) {
        try {
          const url = new URL(parsed[2]);
          if (url.protocol === "https:") {
            node = document.createElement("a");
            node.href = url.toString();
            node.target = "_blank";
            node.rel = "noopener noreferrer";
            node.textContent = parsed[1];
          }
        } catch { /* Invalid links remain text. */ }
      }
      if (!node) node = document.createTextNode(raw);
    } else if (raw.startsWith("**")) {
      node = document.createElement("strong");
      node.textContent = raw.slice(2, -2);
    } else if (raw.startsWith(tick)) {
      node = document.createElement("code");
      node.textContent = raw.slice(1, -1);
    } else {
      node = document.createElement("em");
      node.textContent = raw.slice(1, -1);
    }
    parent.append(node);
    at = match.index + raw.length;
  }
  if (at < text.length) parent.append(document.createTextNode(text.slice(at)));
}

function renderTable(lines) {
  const wrap = el("div", "table-scroll");
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const body = document.createElement("tbody");
  const cells = line => line.trim().replace(/^\\||\\|$/g, "").split("|").map(value => value.trim());
  const header = document.createElement("tr");
  for (const value of cells(lines[0])) header.append(el("th", "", value));
  head.append(header);
  for (const line of lines.slice(2)) {
    const row = document.createElement("tr");
    for (const value of cells(line)) {
      const cell = document.createElement("td");
      appendInline(cell, value);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  wrap.append(table);
  return wrap;
}

export function renderMarkdown(content) {
  const fragment = document.createDocumentFragment();
  const lines = String(content).replace(/\\r/g, "").split("\\n");
  for (let i = 0; i < lines.length;) {
    const line = lines[i], trim = line.trim();
    if (!trim) { i++; continue; }
    if (trim.startsWith(":::details ")) {
      const details = document.createElement("details");
      const summary = el("summary", "", trim.slice(11));
      const body = document.createElement("div"), inner = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ":::") inner.push(lines[i++]);
      if (i < lines.length) i++;
      body.append(renderMarkdown(inner.join("\\n")));
      details.append(summary, body);
      fragment.append(details);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && /^\\s*\\|?\\s*:?-{3,}/.test(lines[i + 1])) {
      const group = [line]; i += 2;
      while (i < lines.length && lines[i].includes("|")) group.push(lines[i++]);
      fragment.append(renderTable(group));
      continue;
    }
    if (/^#{1,4}\\s/.test(trim)) {
      const level = Math.min(4, trim.match(/^#+/)[0].length);
      const heading = document.createElement("h" + level);
      appendInline(heading, trim.replace(/^#{1,4}\\s*/, ""));
      fragment.append(heading); i++; continue;
    }
    if (/^[-*]\\s/.test(trim)) {
      const list = document.createElement("ul");
      while (i < lines.length && /^\\s*[-*]\\s/.test(lines[i])) {
        const item = document.createElement("li");
        appendInline(item, lines[i++].replace(/^\\s*[-*]\\s/, ""));
        list.append(item);
      }
      fragment.append(list); continue;
    }
    if (/^\\d+\\.\\s/.test(trim)) {
      const list = document.createElement("ol");
      while (i < lines.length && /^\\s*\\d+\\.\\s/.test(lines[i])) {
        const item = document.createElement("li");
        appendInline(item, lines[i++].replace(/^\\s*\\d+\\.\\s/, ""));
        list.append(item);
      }
      fragment.append(list); continue;
    }
    const paragraph = document.createElement("p");
    appendInline(paragraph, trim);
    fragment.append(paragraph); i++;
  }
  return fragment;
}
