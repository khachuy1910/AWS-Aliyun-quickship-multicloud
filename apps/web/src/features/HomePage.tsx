import type { SyntheticEvent } from "react";
import { isPlainClick, navigate } from "../shared/ui";

export function HomePage({ workspace }: { workspace?: string }) {
  function connectLanding(event: SyntheticEvent<HTMLIFrameElement>) {
    const doc = event.currentTarget.contentDocument;
    if (!doc) return;

    if (workspace) {
      const links = doc.querySelectorAll<HTMLAnchorElement>(
        'a[href="/sender"], a[href="/sender/new"], a[href="/register"]',
      );
      for (const link of links) {
        if (link.pathname === "/sender/new" && workspace === "/sender") continue;
        link.setAttribute("href", workspace);
        const label = link.querySelector("[data-member-label]");
        if (label) label.textContent = "Mở không gian làm việc";
      }
    }

    // Keep the React session mounted when leaving the standalone landing document.
    doc.addEventListener("click", (click) => {
      if (click.defaultPrevented || !isPlainClick(click)) return;
      const anchor = (click.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      const href = anchor?.getAttribute("href");
      if (!anchor || !href?.startsWith("/") || anchor.origin !== location.origin ||
          anchor.target || anchor.hasAttribute("download")) return;
      click.preventDefault();
      navigate(href);
    });
  }

  return <iframe className="home-page" title="Trang chủ QuickShip"
    src="/landing.html" onLoad={connectLanding} />;
}
