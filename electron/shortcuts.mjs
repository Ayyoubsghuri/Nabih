/** The icon of Nabih's own shortcuts (desktop, Start menu, pinned on the taskbar) in the colour of the theme. Windows only. */
import fs from "node:fs";
import path from "node:path";

/** Where Windows keeps the shortcuts of this user. */
export const placesOf = (app) => {
  const roaming = app.getPath("appData");
  return [app.getPath("desktop"), path.join(roaming, "Microsoft", "Windows", "Start Menu", "Programs"), path.join(roaming, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar")];
};
const same = (a, b) => path.win32.normalize(String(a ?? "")).toLowerCase() === path.win32.normalize(String(b ?? "")).toLowerCase();

/** Gives the icon to each shortcut that opens this program. A shortcut of another program, or with an icon that the user chose, stays as it is. */
export function colourShortcuts({ shell, places, exe, icons, look }) {
  const icon = path.join(icons, `${look}.ico`), changed = [];
  if (!fs.existsSync(icon)) return changed;
  for (const dir of places) {
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => /\.lnk$/i.test(f));
    } catch {
      /* no such folder */
    }
    for (const f of files) {
      const file = path.join(dir, f);
      try {
        const link = shell.readShortcutLink(file);
        const ours = !link.icon || same(link.icon, exe) || same(path.win32.dirname(link.icon), icons);
        if (!same(link.target, exe) || !ours || same(link.icon, icon)) continue;
        if (shell.writeShortcutLink(file, "update", { ...link, icon, iconIndex: 0 })) changed.push(file);
      } catch {
        /* a shortcut that cannot be read or changed */
      }
    }
  }
  return changed;
}
