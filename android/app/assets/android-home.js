"use strict";

// Follow the native capability check. The home button opens the existing
// controls only; it cannot grant access, start a service or capture a screen.
{
  const home = document.getElementById("quick-home");
  const open = document.getElementById("quick-open");
  const settingsButton = document.getElementById("settings");
  function syncHome() {
    home.hidden = open.hidden;
    home.disabled = settingsButton.disabled;
  }
  const changes = new MutationObserver(syncHome);
  changes.observe(open, { attributes: true, attributeFilter: ["hidden"] });
  changes.observe(settingsButton, { attributes: true, attributeFilter: ["disabled"] });
  syncHome();
  home.addEventListener("click", () => open.click());
}
