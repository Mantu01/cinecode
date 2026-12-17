"use client";

import { useEffect } from "react";

function copyFallback(text: string, done: () => void) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "true");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  document.body.removeChild(area);
  done();
}

export function CodeCopy() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onClick = (event: MouseEvent) => {
      const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-copy-code]");
      if (!button) return;
      const code = button.closest(".code-block")?.querySelector("code")?.textContent ?? "";
      const done = () => {
        button.textContent = "Copied";
        button.dataset.copied = "true";
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          button.textContent = "Copy";
          delete button.dataset.copied;
        }, 1600);
      };
      if (!code) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(code).then(done, () => copyFallback(code, done));
      } else {
        copyFallback(code, done);
      }
    };

    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      if (timer) clearTimeout(timer);
    };
  }, []);

  return null;
}
