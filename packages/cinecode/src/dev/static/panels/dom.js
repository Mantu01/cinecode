// Safe DOM construction helpers without raw HTML interpolation

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}

export function btn(label, title, onClick, className = "") {
  const button = el("button", className, label);
  button.type = "button";
  if (title) button.title = title;
  if (onClick) button.addEventListener("click", onClick);
  return button;
}

export function kvRow(key, value) {
  const row = el("div", "kv-row");
  row.appendChild(el("span", "kv-key", key));
  row.appendChild(el("span", "", String(value ?? "-")));
  return row;
}

export function triggerDownload(filename, blobOrUrl) {
  const link = el("a");
  const isString = typeof blobOrUrl === "string";
  const url = isString ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (!isString) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
